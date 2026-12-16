import { parseMarkdown } from './markdown.mjs';
import DOMPurify from 'dompurify';
import { MAX_CODE, hasMarkdown, normalizeLanguage, safeDiagram, hasFootnotePair, parseGeminiFootnoteLink, normalizeHttpUrl, isSameHttpUrl, cleanInlineCodeAutoLinks, unwrapGeminiSearchUrl, parseAlertMarker, quoteMarkdown } from './rules.mjs';

const OWN = 'data-gmr-owned', HIDDEN = 'data-gmr-hidden';
const RESPONSE_HOST = 'model-response, dual-model-response, message-content, section[data-test-id="model-response"]';
const ROOT = 'message-content :is(.markdown, .md-content), message-content:is(.markdown, .md-content), :is(model-response, dual-model-response) .presented-response-container :is(.markdown, .md-content), section[data-test-id="model-response"] [data-model-response-turn-id]';
const USER_QUERY = 'user-query, [data-test-id="user-query"]';
const EXCLUDED_CONTAINER = '[data-test-id="confirmation-action-card"]';
const CODE_BLOCK_HOST = 'code-block, .formatted-code-block-internal-container, .code-block, [data-testid="code-block"]';
const SVG_NS = 'http://www.w3.org/2000/svg';
const QUEUE_TIMEOUT_MS = 60000;
const EXEC_TIMEOUT_MS = 15000;
const BUSY_FALLBACK_MS = 2500;
const MAX_TIMEOUT_RETRIES = 2;

const entries = new Map();
const settledMermaidCache = new WeakMap();
const timeoutRetryCount = new WeakMap();
const nodeVersion = new WeakMap();
const busyFallbackTimers = new WeakMap();
const pending = new Set();
let timer = 0;

// Shared persistent sandbox iframe for fast Mermaid rendering (no 800ms delay, no per-diagram 5MB reload).
let workerFrame = null;
let workerReady = false;
const workerQueue = [];
const pendingRenders = new Map();
let renderSeq = 0;

const darkMedia = matchMedia('(prefers-color-scheme: dark)');
function isDarkTheme() {
  const nodes = [document.documentElement, document.body];
  for (const n of nodes) {
    if (!n) continue;
    if (n.classList.contains('dark-theme') || n.getAttribute('data-theme') === 'dark') return true;
    if (n.classList.contains('light-theme') || n.getAttribute('data-theme') === 'light') return false;
  }
  const rootStyle = document.querySelector('[data-root-style]')?.getAttribute('data-root-style');
  if (rootStyle === 'dark') return true;
  if (rootStyle === 'light') return false;
  return darkMedia.matches;
}
let lastTheme = isDarkTheme();

const own = node => { node.setAttribute(OWN, ''); return node; };
const isOwn = n => (n.nodeType === 1 ? n : n.parentElement)?.closest(`[${OWN}]`);

function bumpAncestors(node, stopAt) {
  for (let n = node; n; n = n.parentElement) {
    if (n.nodeType === 1) nodeVersion.set(n, (nodeVersion.get(n) ?? 0) + 1);
    if (n === stopAt) break;
  }
}

function clearBusyFallback(root) {
  const id = busyFallbackTimers.get(root);
  if (id) {
    clearTimeout(id);
    busyFallbackTimers.delete(root);
  }
}

function scheduleBusyFallback(root) {
  clearBusyFallback(root);
  const id = setTimeout(() => {
    busyFallbackTimers.delete(root);
    if (!root.isConnected || isOwn(root)) return;
    const isDark = isDarkTheme();
    for (const pre of root.querySelectorAll('pre')) if (isResponseCodePre(pre, root)) processCode(pre, isDark);
  }, BUSY_FALLBACK_MS);
  busyFallbackTimers.set(root, id);
}

function makeSvgIcon(type) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '20');
  svg.setAttribute('height', '20');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2.1');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  const add = (tag, attrs) => {
    const el = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    svg.append(el);
  };
  if (type === 'code') {
    add('polyline', { points: '16.5 18 22 12 16.5 6' });
    add('polyline', { points: '7.5 6 2 12 7.5 18' });
  } else {
    add('rect', { x: '2.5', y: '3', width: '7.5', height: '5.5', rx: '1.2' });
    add('rect', { x: '14', y: '15.5', width: '7.5', height: '5.5', rx: '1.2' });
    add('rect', { x: '14', y: '3', width: '7.5', height: '5.5', rx: '1.2' });
    add('path', { d: 'M10 5.75h4' });
    add('path', { d: 'M6.25 8.5v9.75H14' });
  }
  return svg;
}

function ensureWorker() {
  if (workerFrame && workerFrame.isConnected) return;
  workerReady = false;
  workerFrame = document.createElement('iframe');
  own(workerFrame);
  workerFrame.title = 'Mermaid renderer sandbox';
  workerFrame.className = 'gmr-sandbox-worker';
  workerFrame.setAttribute('sandbox', 'allow-scripts');
  workerFrame.referrerPolicy = 'no-referrer';
  workerFrame.src = chrome.runtime.getURL('mermaid.html');
  (document.body ?? document.documentElement).append(workerFrame);
}

function flushWorkerQueue() {
  if (!workerReady || !workerFrame?.contentWindow) return;
  while (workerQueue.length) {
    const msg = workerQueue.shift();
    const req = pendingRenders.get(msg.id);
    if (!req) continue;
    req.sent = true;
    workerFrame.contentWindow.postMessage(msg, '*');
  }
}

function clearReqTimeouts(req) {
  if (req.queueTimeout) { clearTimeout(req.queueTimeout); req.queueTimeout = 0; }
  if (req.execTimeout) { clearTimeout(req.execTimeout); req.execTimeout = 0; }
}

window.addEventListener('message', e => {
  if (!workerFrame || e.source !== workerFrame.contentWindow || e.origin !== 'null') return;
  if (e.data?.type === 'gmr:ready') {
    workerReady = true;
    flushWorkerQueue();
    return;
  }
  const req = pendingRenders.get(e.data?.id);
  if (!req || e.data?.nonce !== req.nonce) return;
  if (e.data.type === 'gmr:started') {
    if (req.queueTimeout) { clearTimeout(req.queueTimeout); req.queueTimeout = 0; }
    if (!req.execTimeout) {
      req.execTimeout = setTimeout(() => {
        pendingRenders.delete(req.id);
        workerFrame?.contentWindow?.postMessage({ type: 'gmr:cancel', id: req.id, nonce: req.nonce }, '*');
        const err = new Error('Sandbox render timed out (15s)');
        err.stage = 'timeout';
        err.diagramType = null;
        req.reject(err);
      }, EXEC_TIMEOUT_MS);
    }
    return;
  }
  clearReqTimeouts(req);
  pendingRenders.delete(req.id);
  if (e.data.type === 'gmr:not-mermaid') {
    req.resolve({ notMermaid: true });
  } else if (e.data.type === 'gmr:rendered' && typeof e.data.svg === 'string') {
    req.resolve({ svg: e.data.svg, diagramType: e.data.diagramType ?? null });
  } else {
    const err = new Error(typeof e.data?.message === 'string' ? e.data.message : 'Mermaid render failed');
    err.stage = e.data?.stage ?? 'render';
    err.diagramType = e.data?.diagramType ?? null;
    req.reject(err);
  }
});

function renderMermaidInSandbox(text, isDark, { autoDetect = false } = {}) {
  ensureWorker();
  const id = ++renderSeq;
  const nonce = crypto.randomUUID();
  const req = { id, nonce, sent: false, queueTimeout: 0, execTimeout: 0, resolve: null, reject: null };
  const promise = new Promise((resolve, reject) => {
    req.resolve = resolve;
    req.reject = reject;
    req.queueTimeout = setTimeout(() => {
      pendingRenders.delete(id);
      if (req.sent) workerFrame?.contentWindow?.postMessage({ type: 'gmr:cancel', id, nonce }, '*');
      const err = new Error('Sandbox queue timed out (60s)');
      err.stage = 'timeout';
      err.diagramType = null;
      reject(err);
    }, QUEUE_TIMEOUT_MS);
    pendingRenders.set(id, req);
    const msg = { type: 'gmr:render', id, nonce, text, dark: isDark, autoDetect };
    if (workerReady && workerFrame?.contentWindow) {
      req.sent = true;
      workerFrame.contentWindow.postMessage(msg, '*');
    } else {
      workerQueue.push(msg);
    }
  });
  const cancel = () => {
    const active = pendingRenders.get(id);
    if (!active) return;
    clearReqTimeouts(active);
    pendingRenders.delete(id);
    if (active.sent && workerFrame?.contentWindow) {
      workerFrame.contentWindow.postMessage({ type: 'gmr:cancel', id, nonce }, '*');
    }
  };
  return { promise, cancel };
}

function sanitizeSvg(svgHtml) {
  const clean = DOMPurify.sanitize(svgHtml, {
    RETURN_DOM_FRAGMENT: true,
    USE_PROFILES: { svg: true, svgFilters: true },
    FORBID_TAGS: ['a', 'foreignObject', 'image', 'script'],
    ADD_ATTR: ['href', 'xlink:href']
  });
  for (const n of clean.querySelectorAll('[href], [xlink\\:href]')) {
    for (const a of ['href', 'xlink:href']) {
      if (n.hasAttribute(a) && !/^#[\w:.-]+$/.test(n.getAttribute(a))) n.removeAttribute(a);
    }
  }
  for (const st of clean.querySelectorAll('style')) {
    if (/@import|url\s*\(\s*['"]?(?:https?:|data:|\/\/)/i.test(st.textContent ?? '')) st.remove();
  }
  return clean.querySelector('svg') ? clean : null;
}

function createIconButton(initialShowingCode = false) {
  const btn = document.createElement('button');
  own(btn);
  btn.type = 'button';
  btn.className = 'gmr-icon-btn';
  const update = showingCode => {
    const label = showingCode ? '図を表示' : 'コードを表示';
    btn.title = label;
    btn.setAttribute('aria-label', label);
    btn.setAttribute('aria-pressed', String(showingCode));
    btn.replaceChildren(makeSvgIcon(showingCode ? 'diagram' : 'code'));
  };
  update(initialShowingCode);
  return { btn, update };
}

function lowestCommonAncestor(a, b, limit) {
  const ancestors = new Set();
  for (let n = a; n; n = n.parentElement) {
    ancestors.add(n);
    if (n === limit) break;
  }
  for (let n = b; n; n = n.parentElement) {
    if (ancestors.has(n)) return n;
    if (n === limit) break;
  }
  return limit;
}

function findHeaderLabel(header) {
  for (const el of header.querySelectorAll(':scope > span, span')) {
    if (el.closest('button, .buttons, gem-icon-button, pre, code, [data-gmr-owned]')) continue;
    if ((el.textContent ?? '').trim()) return el;
  }
  return null;
}

function isResponseCodePre(pre, root) {
  if (isOwn(pre) || pre.closest(EXCLUDED_CONTAINER)) return false;
  if (root.matches('[data-model-response-turn-id]')) {
    return Boolean(pre.closest('[data-testid="code-block"]'));
  }
  return true;
}

function findCodeBlockHeader(host, pre) {
  const legacy = host.querySelector('.code-block-decoration, .code-block-header, .snippet-clipboard-content-header, [class*="code-block-header"], [class*="decoration"]');
  if (legacy && !legacy.contains(pre)) return legacy;
  if (host.matches('[data-testid="code-block"]')) {
    for (const child of host.children) {
      if (child.contains(pre) || isOwn(child)) continue;
      if (child.hasAttribute('data-suppress-highlight-to-ask') || child.querySelector('button, span')) return child;
    }
  }
  return null;
}

function findHeaderSlot(pre) {
  const host = pre.closest(CODE_BLOCK_HOST);
  if (!host) return null;
  const header = findCodeBlockHeader(host, pre);
  if (!header || header.contains(pre)) return null;
  const labelEl = findHeaderLabel(header);
  const buttons = [...header.querySelectorAll('button:not([data-gmr-owned])')];
  if (buttons.length >= 2) {
    // Place outside individual button wrapper components (e.g. download button) in the shared horizontal action row.
    const lca = lowestCommonAncestor(buttons[0], buttons[1], header);
    let firstItem = buttons[0];
    while (firstItem.parentElement && firstItem.parentElement !== lca) firstItem = firstItem.parentElement;
    return { container: lca, before: firstItem, pushRight: lca === header, labelEl };
  }
  if (buttons.length === 1) {
    let item = buttons[0];
    while (item.parentElement && item.parentElement !== header && item.parentElement.children.length === 1) {
      item = item.parentElement;
    }
    return { container: item.parentElement ?? header, before: item, pushRight: item.parentElement === header, labelEl };
  }
  return { container: header, before: null, pushRight: true, labelEl };
}

function remove(source) {
  const old = entries.get(source);
  if (old) { old.dispose?.(); old.view.remove(); for (const n of old.sources ?? [source]) n.removeAttribute(HIDDEN); entries.delete(source); }
  source.removeAttribute(HIDDEN);
}
function install(source, view, key, sources = [source], hideSources = true) {
  own(view);
  sources.at(-1).after(view);
  const entry = { view, key, sources, dispose: null };
  entries.set(source, entry);
  if (hideSources) for (const n of sources) n.setAttribute(HIDDEN, '');
  return entry;
}
function textWithBreaks(node) {
  if (node.nodeType === Node.TEXT_NODE) return node.nodeValue ?? '';
  if (node.nodeType !== Node.ELEMENT_NODE) return '';
  if (node.tagName === 'BR') return '\n';
  if (node.hasAttribute(OWN)) return '';
  return Array.from(node.childNodes, textWithBreaks).join('');
}
const PLAIN_SPAN_CLASSES = new Set(['ng-star-inserted', 'fade-in', 'token', 'first-token']);
function isPlainSpan(node) {
  if (node.tagName !== 'SPAN') return false;
  for (const attr of node.attributes) {
    const name = attr.name;
    if (name === 'class') {
      for (const cls of node.classList) {
        if (!PLAIN_SPAN_CLASSES.has(cls) && !/^fade-/.test(cls) && !/^token-/.test(cls) && !/^x[a-z0-9]{5,7}$/.test(cls)) return false;
      }
      continue;
    }
    if (name === 'dir' || name.startsWith('_ngcontent-') || name.startsWith('_nghost-') || name === 'data-path-to-node' || name === 'data-index-in-node') {
      continue;
    }
    return false;
  }
  return true;
}
function plain(el) {
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_ELEMENT, {
    acceptNode(node) {
      return node.hasAttribute(OWN) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT;
    }
  });
  while (walker.nextNode()) {
    const cur = walker.currentNode;
    if (cur.tagName !== 'BR' && !isPlainSpan(cur)) return false;
  }
  return true;
}
function firstTextNode(node) {
  if (node.nodeType === Node.TEXT_NODE) return node.nodeValue?.trim() ? node : null;
  if (node.nodeType !== Node.ELEMENT_NODE || node.hasAttribute(OWN) || node.hasAttribute('data-hide-from-message-actions')) return null;
  for (const child of node.childNodes) {
    const found = firstTextNode(child);
    if (found) return found;
  }
  return null;
}
function language(pre) {
  const code = pre.querySelector('code') ?? pre;
  const wrapper = pre.closest(CODE_BLOCK_HOST);
  for (const n of [code, pre, wrapper]) {
    if (!n) continue;
    const candidate = n.getAttribute('data-language') || n.getAttribute('lang') || [...n.classList].find(c => /^(?:language-|lang-)/.test(c));
    if (candidate && normalizeLanguage(candidate)) return normalizeLanguage(candidate);
  }
  if (wrapper) {
    const region = pre.closest('[role="region"][aria-label]');
    if (region && wrapper.contains(region)) {
      const candidate = normalizeLanguage(region.getAttribute('aria-label') ?? '');
      if (candidate) return candidate;
    }
  }
  const host = pre.closest('code-block, [data-testid="code-block"]') ?? wrapper;
  if (host) {
    const header = findCodeBlockHeader(host, pre);
    if (header) {
      const labelEl = findHeaderLabel(header);
      const candidate = labelEl ? normalizeLanguage(labelEl.textContent ?? '') : '';
      if (candidate) return candidate;
    }
    for (const el of host.querySelectorAll('.code-block-decoration span, .code-block-header span, .snippet-clipboard-content-header span, [class*="code-block-header"] span, [class*="decoration"] span')) {
      if (el.closest('button, pre, code')) continue;
      const candidate = normalizeLanguage(el.textContent ?? '');
      if (candidate) return candidate;
    }
  }
  return '';
}
function plainCode(text, lang) {
  const pre = document.createElement('pre'); pre.className = 'gmr-code';
  const code = document.createElement('code');
  if (lang) code.className = `language-${lang}`;
  code.textContent = text;
  pre.append(code);
  return pre;
}

function diagram(text, fallback = null, { headerSlot = null, isDark = isDarkTheme(), autoDetect = false, onReady = () => {}, onNotMermaid = () => {}, onFail = () => {}, onToggle = () => {} } = {}) {
  if (!safeDiagram(text)) return { view: fallback, dispose: () => {} };
  const view = document.createElement('div'); view.className = 'gmr-diagram';
  if (!fallback) view.classList.add('gmr-diagram-pending');

  const body = document.createElement('div'); body.className = 'gmr-diagram-body'; body.hidden = true;
  const { btn: toggle, update: updateToggle } = createIconButton(false);

  let bar = null;
  let mountedInHeader = false;
  let originalLabel = null;
  const labelEl = headerSlot?.labelEl ?? null;
  if (headerSlot) {
    toggle.hidden = true;
    if (headerSlot.pushRight) toggle.classList.add('gmr-icon-push-right');
    if (headerSlot.before && headerSlot.before.parentElement === headerSlot.container) {
      headerSlot.container.insertBefore(toggle, headerSlot.before);
    } else {
      headerSlot.container.append(toggle);
    }
    mountedInHeader = true;
  } else {
    bar = document.createElement('div'); bar.className = 'gmr-diagram-bar'; bar.hidden = true;
    bar.append(toggle);
  }

  let ready = false, disposed = false, showingCode = false;
  const job = renderMermaidInSandbox(text, isDark, { autoDetect });

  toggle.addEventListener('click', e => {
    e.preventDefault();
    e.stopPropagation();
    showingCode = !showingCode;
    body.hidden = showingCode;
    if (fallback) fallback.hidden = !showingCode;
    if (mountedInHeader) view.hidden = showingCode;
    updateToggle(showingCode);
    onToggle(showingCode);
  });

  job.promise.then(res => {
    if (disposed) return;
    if (res?.notMermaid) {
      if (mountedInHeader) toggle.remove();
      onNotMermaid();
      return;
    }
    const clean = sanitizeSvg(res.svg);
    if (!clean) {
      const err = new Error('Sanitized SVG was empty on host');
      err.stage = 'host-sanitize';
      err.diagramType = res.diagramType ?? null;
      throw err;
    }
    ready = true;
    if (res.diagramType) view.setAttribute('data-gmr-diagram-type', res.diagramType);
    body.replaceChildren(clean);
    view.classList.remove('gmr-diagram-pending');
    body.hidden = false;
    if (fallback) fallback.hidden = true;
    if (mountedInHeader) toggle.hidden = false;
    else if (bar) bar.hidden = false;
    if (labelEl && labelEl.textContent.trim().toLowerCase() !== 'mermaid') {
      originalLabel = labelEl.textContent;
      labelEl.textContent = 'Mermaid';
    }
    onReady(res.diagramType ?? null);
  }).catch(err => {
    if (disposed || ready) return;
    const stage = err?.stage ?? 'render';
    const dtype = err?.diagramType ?? 'unknown';
    const detail = err?.message ?? 'error';
    console.warn(`[GMR] Mermaid render failed (type=${dtype}, stage=${stage}): ${detail}`);
    if (mountedInHeader) toggle.remove();
    if (labelEl && originalLabel !== null) labelEl.textContent = originalLabel;
    onFail(err);
  });

  if (bar && fallback) view.append(bar, body, fallback);
  else if (bar) view.append(bar, body);
  else if (fallback) view.append(body, fallback);
  else view.append(body);

  return {
    view,
    dispose: () => {
      disposed = true;
      job.cancel();
      if (mountedInHeader) toggle.remove();
      if (labelEl && originalLabel !== null) labelEl.textContent = originalLabel;
    }
  };
}

function renderMarkdown(text, isDark) {
  const result = document.createElement('div'); result.className = 'gmr-markdown';
  const html = parseMarkdown(text);
  result.append(DOMPurify.sanitize(html, { RETURN_DOM_FRAGMENT: true,
    ALLOWED_TAGS: ['p','br','hr','h1','h2','h3','h4','h5','h6','strong','b','em','i','del','s','ins','blockquote','ul','ol','li','dl','dt','dd','input','pre','code','table','thead','tbody','tr','th','td','a','div','span','section','sup','sub'],
    ALLOWED_ATTR: ['href','title','class','type','checked','disabled','start','align','id','aria-label','aria-describedby','aria-hidden','data-footnote-ref','data-footnote-backref','data-footnotes'], ALLOW_DATA_ATTR: false, FORBID_ATTR: ['style','name'] }));
  const allowedClass = /^(?:markdown-alert(?:-(?:note|tip|important|warning|caution|title))?|footnotes?|footnote-(?:ref|backref)|data-footnote-backref|sr-only|mx-inline-(?:ins|sup|sub))$/;
  for (const n of result.querySelectorAll('[class]')) {
    const classes = [...n.classList].filter(c => allowedClass.test(c) || (n.tagName === 'CODE' && /^language-[a-z0-9_+.#-]+$/i.test(c)));
    if (classes.length) n.className = classes.join(' '); else n.removeAttribute('class');
  }
  for (const input of result.querySelectorAll('input')) { if (input.type !== 'checkbox') input.remove(); else input.disabled = true; }
  // Footnote anchors are scoped to this replacement, not to the host document.
  const ids = new Map();
  for (const n of result.querySelectorAll('[id]')) {
    const old = n.id; n.id = `gmr-${crypto.randomUUID()}`;
    if (!ids.has(old)) ids.set(old, n.id);
  }
  for (const n of result.querySelectorAll('[aria-describedby]')) {
    const mapped = n.getAttribute('aria-describedby').split(/\s+/).map(id => ids.get(id)).filter(Boolean);
    if (mapped.length) n.setAttribute('aria-describedby', mapped.join(' ')); else n.removeAttribute('aria-describedby');
  }
  for (const a of result.querySelectorAll('a')) {
    const rawHref = a.getAttribute('href') ?? '';
    const href = unwrapGeminiSearchUrl(rawHref) ?? rawHref;
    if (href !== rawHref) a.setAttribute('href', href);
    if (href.startsWith('#') && ids.has(href.slice(1))) {
      const id = ids.get(href.slice(1)); a.setAttribute('href', `#${id}`);
      a.addEventListener('click', e => { e.preventDefault(); document.getElementById(id)?.scrollIntoView({ block: 'nearest' }); });
    } else if (!/^(?:https?:\/\/|mailto:)/i.test(href)) a.removeAttribute('href');
    else a.rel = 'noopener noreferrer';
  }
  const disposers = [];
  for (const pre of [...result.querySelectorAll('pre')]) {
    const code = pre.querySelector('code'); if (!code) continue;
    const lang = language(pre), source = code.textContent;
    const next = plainCode(source, lang);
    if (lang === 'mermaid') { const d = diagram(source, next, { isDark }); pre.replaceWith(d.view); disposers.push(d.dispose); }
    else pre.replaceWith(next);
  }
  return { view: result, dispose: () => disposers.forEach(fn => fn()) };
}
function processPlain(el, isDark, sources = [el], override = null) {
  const text = override ?? sources.map(textWithBreaks).join('\n'), key = `md:${text}:${isDark}`;
  const prev = entries.get(el);
  if (prev?.key === key && prev.view.isConnected && prev.sources.length === sources.length && prev.sources.every((n, i) => n === sources[i])) return;
  if (prev) remove(el);
  if ((override === null && !sources.every(plain)) || !hasMarkdown(text)) return;
  try { const rendered = renderMarkdown(text, isDark); const entry = install(el, rendered.view, key, sources); entry.dispose = rendered.dispose; } catch (e) { console.debug('[GMR] Markdown fallback', e); }
}
function processRichAlert(quote, isDark) {
  // Support Gemini-rendered blockquotes containing inline <code>, <b>, <a>, etc.
  // Use mutation generation number so tag/attribute/text changes are detected without innerHTML serialization.
  const first = firstTextNode(quote);
  const marker = first ? parseAlertMarker(first.nodeValue ?? '') : null;
  const key = `alert:${nodeVersion.get(quote) ?? 0}:${isDark}`;
  const prev = entries.get(quote);
  if (!marker) {
    if (prev) remove(quote);
    return false;
  }
  if (prev?.key === key && prev.view.isConnected) return true;
  if (prev) remove(quote);

  const clone = quote.cloneNode(true);
  for (const ownEl of clone.querySelectorAll(`[${OWN}]`)) ownEl.remove();
  for (const dec of clone.querySelectorAll(':scope > [aria-hidden="true"]')) {
    if (!dec.textContent.trim()) dec.remove();
  }
  const cloneFirst = firstTextNode(clone);
  if (cloneFirst) {
    cloneFirst.nodeValue = (cloneFirst.nodeValue ?? '').slice(marker.length);
    if (!cloneFirst.nodeValue.trim()) {
      let parent = cloneFirst.parentElement;
      let next = cloneFirst.nextSibling;
      cloneFirst.remove();
      while (parent && parent !== clone && parent.tagName === 'SPAN' && !parent.textContent.trim() && !parent.querySelector('img, svg, input, code')) {
        next = parent.nextSibling;
        const up = parent.parentElement;
        parent.remove();
        parent = up;
      }
      if (next?.nodeType === Node.ELEMENT_NODE && next.tagName === 'BR') next.remove();
      if (parent && parent !== clone && parent.tagName === 'P' && !parent.textContent.trim() && !parent.querySelector('img, svg, input, code')) {
        parent.remove();
      }
    }
  }
  processGeminiSearchLinks(clone);
  processInlineCodeAutoLinks(clone);
  processDuplicateLinks(clone);

  const wrapper = document.createElement('div');
  wrapper.className = 'gmr-markdown';
  const alertBox = document.createElement('div');
  alertBox.className = `markdown-alert markdown-alert-${marker.type}`;
  const title = document.createElement('p');
  title.className = 'markdown-alert-title';
  title.textContent = marker.title;
  alertBox.append(title, ...clone.childNodes);
  wrapper.append(alertBox);
  install(quote, wrapper, key);
  return true;
}
function processCode(pre, isDark) {
  const code = pre.querySelector('code') ?? pre;
  const text = textWithBreaks(code), lang = language(pre);
  const explicitMermaid = lang === 'mermaid';
  const autoDetect = !explicitMermaid && (!lang || lang === 'plaintext');
  // Leave code blocks with an explicit non-Mermaid language (e.g. python, kotlin) untouched.
  if (!explicitMermaid && !autoDetect) {
    if (entries.has(pre)) remove(pre);
    return;
  }
  const key = `mermaid:${text}:${isDark}`;
  if (settledMermaidCache.get(pre) === key) return;
  const prev = entries.get(pre);
  if (prev?.key === key && prev.view.isConnected) return;
  if (prev) remove(pre);
  if (!text.trim() || text.length > MAX_CODE) return;
  if (!safeDiagram(text)) {
    settledMermaidCache.set(pre, key);
    if (explicitMermaid) {
      console.warn('[GMR] Mermaid skipped (stage=safety): diagram exceeds size limit or contains disallowed directives/URLs');
    }
    return;
  }
  const d = diagram(text, null, {
    headerSlot: findHeaderSlot(pre),
    isDark,
    autoDetect,
    onReady: () => {
      timeoutRetryCount.delete(pre);
      pre.setAttribute(HIDDEN, '');
    },
    onNotMermaid: () => {
      timeoutRetryCount.delete(pre);
      settledMermaidCache.set(pre, key);
      remove(pre);
    },
    onFail: err => {
      if (err?.stage === 'timeout') {
        const rec = timeoutRetryCount.get(pre);
        const attempts = rec?.key === key ? rec.count + 1 : 1;
        timeoutRetryCount.set(pre, { key, count: attempts });
        if (attempts >= MAX_TIMEOUT_RETRIES) {
          settledMermaidCache.set(pre, key);
          console.warn(`[GMR] Mermaid timeout retry limit reached (${MAX_TIMEOUT_RETRIES}); keeping native code`);
        }
      } else {
        settledMermaidCache.set(pre, key);
      }
      remove(pre);
    },
    onToggle: showingCode => {
      if (showingCode) pre.removeAttribute(HIDDEN);
      else pre.setAttribute(HIDDEN, '');
    }
  });
  const entry = install(pre, d.view, key, [pre], false);
  entry.dispose = d.dispose;
}
function processTask(li) {
  // Support both plain <li>[x] item</li> and Gemini's <li><p>[x] <b>item</b></p></li> (without nested lists/blocks).
  if (li.querySelector('ul, ol, pre, code-block, [data-testid="code-block"], table, blockquote, math, .katex')) {
    if (entries.has(li)) remove(li);
    return false;
  }
  const first = firstTextNode(li);
  const match = first ? /^\s*\[([ xX])\]\s+/.exec(first.nodeValue ?? '') : null;
  const key = `task:${nodeVersion.get(li) ?? 0}`;
  const old = entries.get(li);
  if (old?.key === key && old.view.isConnected) return true;
  if (old) remove(li);
  if (!match) return false;
  const item = document.createElement('li'); item.className = 'gmr-task';
  const check = document.createElement('input'); check.type = 'checkbox'; check.checked = match[1].toLowerCase() === 'x'; check.disabled = true;
  const clone = li.cloneNode(true);
  for (const ownEl of clone.querySelectorAll(`[${OWN}], [data-hide-from-message-actions]`)) ownEl.remove();
  const cloneFirst = firstTextNode(clone);
  if (cloneFirst) cloneFirst.nodeValue = (cloneFirst.nodeValue ?? '').replace(/^\s*\[[ xX]\]\s+/, '');
  const content = document.createElement('span'); content.className = 'gmr-task-body';
  let children = [...clone.childNodes];
  while (true) {
    const meaningful = children.filter(n => n.nodeType !== Node.TEXT_NODE || n.nodeValue.trim());
    if (meaningful.length === 1 && meaningful[0].nodeType === Node.ELEMENT_NODE && (meaningful[0].tagName === 'DIV' || meaningful[0].tagName === 'P')) {
      children = [...meaningful[0].childNodes];
    } else {
      break;
    }
  }
  content.append(...children);
  item.append(check, content);
  install(li, item, key);
  return true;
}
function processGeminiFootnotes(root) {
  // Recover footnotes that Gemini converted into <a href="https://www.google.com/search?q=...">^1</a>.
  for (const p of root.querySelectorAll('p')) {
    if (isOwn(p) || p.closest(EXCLUDED_CONTAINER) || p.closest('pre, code-block, [data-testid="code-block"], code, table, blockquote')) continue;
    const links = [...p.querySelectorAll('a[href^="https://www.google.com/search?"]')].filter(a => !isOwn(a));
    const found = [];
    for (const a of links) {
      const parsed = parseGeminiFootnoteLink(a.textContent ?? '', a.getAttribute('href') ?? '');
      if (!parsed) continue;
      const host = a.closest('response-element') ?? a.closest('link-block') ?? a;
      if (p.contains(host)) found.push({ host, ...parsed });
    }
    const key = `gfn:${found.map(f => `${f.label}:${f.body}`).join('|')}`;
    const prev = entries.get(p);
    if (!found.length) {
      if (prev?.key.startsWith('gfn:')) remove(p);
      continue;
    }
    if (prev?.key === key && prev.view.isConnected) continue;
    if (prev) remove(p);

    const section = document.createElement('section');
    section.className = 'gmr-markdown footnotes gmr-recovered-footnotes';
    const ol = document.createElement('ol');
    const inlineRefs = [];
    const hiddenHosts = [];

    for (const f of found) {
      const refId = `gmr-fnref-${crypto.randomUUID()}`;
      const defId = `gmr-fn-${crypto.randomUUID()}`;
      const sup = document.createElement('sup');
      own(sup);
      sup.className = 'gmr-fn-ref';
      const refLink = document.createElement('a');
      refLink.id = refId;
      refLink.href = `#${defId}`;
      refLink.title = f.body;
      refLink.textContent = f.label;
      refLink.setAttribute('data-footnote-ref', '');
      refLink.addEventListener('click', e => {
        e.preventDefault();
        document.getElementById(defId)?.scrollIntoView({ block: 'nearest' });
      });
      sup.append(refLink);
      f.host.after(sup);
      f.host.setAttribute(HIDDEN, '');
      inlineRefs.push(sup);
      hiddenHosts.push(f.host);

      const li = document.createElement('li');
      li.id = defId;
      const textSpan = document.createElement('span');
      textSpan.textContent = `${f.body} `;
      const back = document.createElement('a');
      back.href = `#${refId}`;
      back.className = 'footnote-backref';
      back.textContent = '↩';
      back.setAttribute('aria-label', '本文へ戻る');
      back.addEventListener('click', e => {
        e.preventDefault();
        document.getElementById(refId)?.scrollIntoView({ block: 'nearest' });
      });
      li.append(textSpan, back);
      ol.append(li);
    }
    section.append(ol);
    const entry = install(p, section, key, [p], false);
    entry.dispose = () => {
      for (const sup of inlineRefs) sup.remove();
      for (const host of hiddenHosts) host.removeAttribute(HIDDEN);
    };
  }
}
function processGeminiSearchLinks(root) {
  // Unwrap Gemini's Google Search redirect links when q is a single direct http(s) URL.
  for (const a of root.querySelectorAll('a[href^="https://www.google.com/search?"], a[href^="https://google.com/search?"]')) {
    if (isOwn(a) || a.closest(EXCLUDED_CONTAINER) || a.closest('pre, code-block, [data-testid="code-block"], code')) continue;
    const direct = unwrapGeminiSearchUrl(a.getAttribute('href') ?? '');
    if (!direct) continue;
    a.setAttribute('href', direct);
    a.setAttribute('rel', 'noopener noreferrer');
  }
}
function processInlineCodeAutoLinks(root) {
  // Restore inline <code> corrupted by Gemini's server-side auto-linker (e.g. `[https://chatgpt.com](https://chatgpt.com)`).
  for (const code of root.querySelectorAll('code')) {
    if (isOwn(code) || code.closest(EXCLUDED_CONTAINER) || code.closest('pre, code-block, [data-testid="code-block"]')) continue;
    const walker = document.createTreeWalker(code, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      const val = node.nodeValue ?? '';
      if (!val.includes('](')) continue;
      const cleaned = cleanInlineCodeAutoLinks(val);
      if (cleaned !== val) node.nodeValue = cleaned;
    }
  }
}
function prevSiblingNonEmpty(node) {
  let n = node?.previousSibling ?? null;
  while (n && (n.nodeType === Node.COMMENT_NODE || (n.nodeType === Node.TEXT_NODE && !n.nodeValue))) n = n.previousSibling;
  return n;
}
function nextSiblingNonEmpty(node) {
  let n = node?.nextSibling ?? null;
  while (n && (n.nodeType === Node.COMMENT_NODE || (n.nodeType === Node.TEXT_NODE && !n.nodeValue))) n = n.nextSibling;
  return n;
}
function linkNodeUrl(node) {
  if (!node || node.nodeType !== Node.ELEMENT_NODE) return null;
  const a = node.tagName === 'A' ? node : (node.querySelectorAll('a').length === 1 ? node.querySelector('a') : null);
  if (!a || (node !== a && node.textContent.trim() !== a.textContent.trim())) return null;
  const textUrl = normalizeHttpUrl(a.textContent ?? '');
  const href = a.getAttribute('href') ?? '';
  const hrefUrl = normalizeHttpUrl(unwrapGeminiSearchUrl(href) ?? href);
  if (textUrl && (!hrefUrl || textUrl === hrefUrl)) return textUrl;
  return null;
}
function processDuplicateLinks(root) {
  // Collapse redundant [https://example.com](https://example.com) pairs into a single link.
  for (const a of [...root.querySelectorAll('a')]) {
    if (!a.isConnected || a.closest(EXCLUDED_CONTAINER) || a.closest('pre, code-block, [data-testid="code-block"], code')) continue;
    const host = a.closest('response-element') ?? a.closest('link-block') ?? a;
    if (!host.isConnected || !root.contains(host)) continue;
    const u1 = linkNodeUrl(host);
    if (!u1) continue;

    const prev = prevSiblingNonEmpty(host);
    const next = nextSiblingNonEmpty(host);
    // Pattern 1: [<a>U</a>](<a>U</a>)
    if (prev?.nodeType === Node.TEXT_NODE && prev.nodeValue.endsWith('[') && next?.nodeType === Node.TEXT_NODE && next.nodeValue === '](') {
      const second = nextSiblingNonEmpty(next);
      const after = nextSiblingNonEmpty(second);
      const u2 = linkNodeUrl(second);
      if (u2 && isSameHttpUrl(u1, u2) && after?.nodeType === Node.TEXT_NODE && after.nodeValue.startsWith(')')) {
        prev.nodeValue = prev.nodeValue.slice(0, -1);
        next.remove();
        second.remove();
        after.nodeValue = after.nodeValue.slice(1);
        continue;
      }
    }
    // Pattern 2: [<a>U</a>](U)
    if (prev?.nodeType === Node.TEXT_NODE && prev.nodeValue.endsWith('[') && next?.nodeType === Node.TEXT_NODE) {
      const m = /^\]\((https?:\/\/[^\s)]+)\)/.exec(next.nodeValue);
      if (m && isSameHttpUrl(u1, m[1])) {
        prev.nodeValue = prev.nodeValue.slice(0, -1);
        next.nodeValue = next.nodeValue.slice(m[0].length);
        continue;
      }
    }
    // Pattern 3: [U](<a>U</a>)
    if (prev?.nodeType === Node.TEXT_NODE && next?.nodeType === Node.TEXT_NODE && next.nodeValue.startsWith(')')) {
      const m = /\[(https?:\/\/[^\s\]]+)\]\($/.exec(prev.nodeValue);
      if (m && isSameHttpUrl(m[1], u1)) {
        prev.nodeValue = prev.nodeValue.slice(0, -m[0].length);
        next.nodeValue = next.nodeValue.slice(1);
      }
    }
  }
  // Pattern 4: Plain text [U](U) inside mixed-DOM text nodes.
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const textNodes = [];
  let current;
  while ((current = walker.nextNode())) {
    if (!current.nodeValue?.includes('](')) continue;
    const parent = current.parentElement;
    if (!parent || isOwn(parent) || parent.closest(EXCLUDED_CONTAINER) || parent.closest('a, pre, code-block, [data-testid="code-block"], code, script, style')) continue;
    textNodes.push(current);
  }
  const re = /\[(https?:\/\/[^\s\]]+)\]\((https?:\/\/[^\s)]+)\)/g;
  for (const node of textNodes) {
    const value = node.nodeValue ?? '';
    re.lastIndex = 0;
    let m, last = 0;
    const frag = document.createDocumentFragment();
    let replaced = false;
    while ((m = re.exec(value))) {
      if (!isSameHttpUrl(m[1], m[2])) continue;
      const href = normalizeHttpUrl(m[1]);
      if (!href) continue;
      if (m.index > last) frag.append(value.slice(last, m.index));
      const link = document.createElement('a');
      own(link);
      link.href = href;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = m[1];
      frag.append(link);
      last = m.index + m[0].length;
      replaced = true;
    }
    if (replaced) {
      if (last < value.length) frag.append(value.slice(last));
      node.replaceWith(frag);
    }
  }
}
function process(root, isDark) {
  if (!root.isConnected || isOwn(root)) return;
  root.classList.add('gmr-native');
  if (plain(root)) { processPlain(root, isDark); return; }
  if (entries.has(root)) remove(root);
  // Join adjacent raw paragraphs only when they form a table or fenced block.
  const grouped = new Set();
  // Preserve native quotes except GitHub alerts (both plain and inline-formatted blockquotes).
  for (const quote of root.querySelectorAll('blockquote')) {
    if (isOwn(quote) || quote.closest(EXCLUDED_CONTAINER) || quote.closest('pre,code-block,[data-testid="code-block"],table') || quote.parentElement?.closest('blockquote')) continue;
    const lines = [...quote.childNodes].filter(n => n.nodeType !== Node.TEXT_NODE || n.textContent.trim());
    const simple = lines.every(n => n.nodeType === Node.TEXT_NODE || (n.nodeType === Node.ELEMENT_NODE && (n.tagName === 'BR' || (n.tagName === 'P' && plain(n)))));
    const raw = simple ? lines.map(textWithBreaks).join('\n') : '';
    const md = quoteMarkdown(raw);
    if (md) { processPlain(quote, isDark, [quote], md); quote.querySelectorAll('p').forEach(n => grouped.add(n)); }
    else if (processRichAlert(quote, isDark)) { quote.querySelectorAll('p').forEach(n => grouped.add(n)); }
    else if (entries.has(quote)) remove(quote);
  }
  // Task list items (including Gemini's <li><p>[x] <b>...</b></p></li> and new-UI <li><div>...<p>...</p></div></li>).
  for (const li of root.querySelectorAll('li')) {
    if (isOwn(li) || li.closest(EXCLUDED_CONTAINER) || li.closest('pre, code-block, [data-testid="code-block"], code, table, math, .katex, .math-inline, .math-block, blockquote')) continue;
    if (processTask(li)) li.querySelectorAll('p').forEach(n => grouped.add(n));
  }
  const paragraphBlock = p => {
    const parent = p.parentElement;
    if (parent && parent !== root && parent.tagName === 'DIV' && !parent.closest(EXCLUDED_CONTAINER)) {
      const ownChildren = [...parent.children].filter(c => !isOwn(c));
      if (ownChildren.length === 1 && ownChildren[0] === p) return parent;
    }
    return p;
  };
  const singlePlainParagraph = node => {
    if (!node || node.nodeType !== 1 || isOwn(node) || node.closest(EXCLUDED_CONTAINER)) return null;
    if (node.tagName === 'P') return plain(node) ? node : null;
    if (node.tagName === 'DIV') {
      const ownChildren = [...node.children].filter(c => !isOwn(c));
      if (ownChildren.length === 1 && ownChildren[0].tagName === 'P' && plain(ownChildren[0])) return ownChildren[0];
    }
    return null;
  };
  // Footnote references and definitions must enter one parse, never cross native mixed DOM.
  for (const parent of new Set([...root.querySelectorAll('p')].map(n => paragraphBlock(n).parentElement))) {
    if (!parent || isOwn(parent) || parent.closest(EXCLUDED_CONTAINER) || parent.closest('blockquote,pre,code-block,[data-testid="code-block"],table,li')) continue;
    let run = [];
    let runBlocks = [];
    const flush = () => {
      const text = run.map(textWithBreaks).join('\n\n');
      if (run.length && hasFootnotePair(text) && hasMarkdown(text)) {
        for (const n of run.slice(1)) if (entries.has(n)) remove(n);
        processPlain(run[0], isDark, runBlocks, text); run.forEach(n => grouped.add(n));
      }
      run = [];
      runBlocks = [];
    };
    for (const n of parent.children) {
      if (isOwn(n)) continue;
      const para = singlePlainParagraph(n);
      if (para && !grouped.has(para)) { run.push(para); runBlocks.push(n); } else flush();
      if (run.length >= 100) flush();
    }
    flush();
  }
  for (const first of root.querySelectorAll('p')) {
    if (grouped.has(first) || isOwn(first) || !plain(first) || first.closest(EXCLUDED_CONTAINER) || first.closest('pre, code-block, [data-testid="code-block"], table, math, .katex, blockquote')) continue;
    const firstText = textWithBreaks(first);
    const fence = !hasMarkdown(firstText) && /^ {0,3}(`{3,}|~{3,})/.exec(firstText);
    const table = firstText.includes('|');
    if (!fence && !table) continue;
    const firstBlock = paragraphBlock(first);
    const run = [first];
    const runBlocks = [firstBlock];
    let next = firstBlock.nextElementSibling;
    while (next && run.length < 100) {
      if (isOwn(next)) { next = next.nextElementSibling; continue; }
      const para = singlePlainParagraph(next);
      if (!para) break;
      const t = textWithBreaks(para);
      if (!fence && !t.includes('|')) break;
      run.push(para);
      runBlocks.push(next);
      if (fence && new RegExp('^ {0,3}' + fence[1][0] + '{' + fence[1].length + ',}\\s*$', 'm').test(t)) break;
      next = next.nextElementSibling;
    }
    const combined = run.map(textWithBreaks).join('\n');
    if (run.length > 1 && hasMarkdown(combined) && (fence || /^\s*\|?\s*:?-{3,}:?\s*\|/m.test(combined))) {
      for (const n of run.slice(1)) if (entries.has(n)) remove(n);
      processPlain(first, isDark, runBlocks, combined); run.forEach(n => grouped.add(n));
    }
  }
  for (const el of root.querySelectorAll('p')) {
    if (grouped.has(el) || isOwn(el) || el.closest(EXCLUDED_CONTAINER) || el.closest('pre, code-block, [data-testid="code-block"], code, table, math, .katex, .math-inline, .math-block, blockquote')) continue;
    if (plain(el)) processPlain(el, isDark); else if (entries.has(el) && !entries.get(el).key.startsWith('gfn:')) remove(el);
  }
  processGeminiFootnotes(root);
  processGeminiSearchLinks(root);
  processInlineCodeAutoLinks(root);
  processDuplicateLinks(root);
  // Defer Mermaid rendering while Gemini is still streaming this response (aria-busy="true" or non-settled turn status),
  // with an inactivity fallback so diagrams still render if busy state is never cleared.
  const turnStatus = root.closest('section[data-test-id="model-response"]')?.getAttribute('data-turn-status');
  const isBusy = root.getAttribute('aria-busy') === 'true'
    || Boolean(root.closest('[aria-busy="true"]'))
    || (turnStatus != null && turnStatus !== 'settled');
  if (isBusy) {
    if ([...root.querySelectorAll('pre')].some(pre => isResponseCodePre(pre, root))) scheduleBusyFallback(root);
  } else {
    clearBusyFallback(root);
    for (const pre of root.querySelectorAll('pre')) if (isResponseCodePre(pre, root)) processCode(pre, isDark);
  }
}
function add(root) {
  if (!root || isOwn(root) || root.closest(USER_QUERY)) return;
  const outer = root.parentElement?.closest(ROOT);
  pending.add(outer && !isOwn(outer) && !outer.closest(USER_QUERY) ? outer : root);
}
function schedule() {
  if (timer) return;
  timer = setTimeout(() => {
    timer = 0;
    for (const [source, entry] of entries) if (!source.isConnected || !source.closest(RESPONSE_HOST) || !entry.view.isConnected || entry.sources.some(n => !n.isConnected)) remove(source);
    const roots = [...pending]; pending.clear();
    if (!roots.length) return;
    const isDark = isDarkTheme();
    for (const root of roots) { try { process(root, isDark); } catch (e) { console.debug('[GMR] native fallback', e); } }
  }, 200);
}
function scan() { document.querySelectorAll(ROOT).forEach(add); schedule(); }
function onThemeMaybeChanged() {
  const next = isDarkTheme();
  if (next === lastTheme) return;
  lastTheme = next;
  scan();
}
new MutationObserver(records => {
  let shouldSchedule = false;
  for (const m of records) {
    if (isOwn(m.target)) continue;
    if (m.type === 'attributes') {
      if (m.target.nodeType === 1) {
        if (m.target.matches(ROOT)) {
          add(m.target);
          shouldSchedule = true;
        } else {
          const nested = m.target.querySelectorAll(ROOT);
          if (nested.length) { nested.forEach(add); shouldSchedule = true; }
        }
      }
      continue;
    }
    if (m.type === 'childList') {
      const added = [...m.addedNodes], removed = [...m.removedNodes];
      if ((added.length || removed.length) && [...added, ...removed].every(n => isOwn(n))) continue;
      if (removed.length && entries.size) shouldSchedule = true;
      for (const n of added) {
        if (n.nodeType !== 1 || isOwn(n)) continue;
        if (n.matches(ROOT)) { add(n); shouldSchedule = true; }
        const nested = n.querySelectorAll(ROOT);
        if (nested.length) { nested.forEach(add); shouldSchedule = true; }
      }
    }
    const el = m.target.nodeType === 1 ? m.target : m.target.parentElement;
    const root = el?.closest(ROOT);
    if (root) {
      bumpAncestors(el, root);
      add(root);
      shouldSchedule = true;
    }
  }
  if (shouldSchedule) schedule();
}).observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['aria-busy', 'data-turn-status'] });

const themeObserver = new MutationObserver(onThemeMaybeChanged);
themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'data-theme'] });
if (document.body) themeObserver.observe(document.body, { attributes: true, attributeFilter: ['class', 'data-theme'] });
darkMedia.addEventListener('change', onThemeMaybeChanged);
scan();
