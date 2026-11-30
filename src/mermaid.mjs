import mermaid from 'mermaid';
import DOMPurify from 'dompurify';
import { safeDiagram } from './rules.mjs';

const target = document.getElementById('diagram');
const cancelled = new Map();
let seq = 0;
let lastDark = null;
let queue = Promise.resolve();

function stageError(stage, message, diagramType = null) {
  const err = new Error(message);
  err.stage = stage;
  err.diagramType = diagramType;
  return err;
}

function ensureInitialized(dark) {
  const isDark = Boolean(dark);
  if (lastDark === isDark) return;
  lastDark = isDark;
  document.documentElement.classList.toggle('dark', isDark);
  mermaid.initialize({
    startOnLoad: false,
    securityLevel: 'strict',
    htmlLabels: false,
    theme: isDark ? 'dark' : 'default',
    maxTextSize: 12000,
    maxEdges: 250,
    suppressErrorRendering: true,
    flowchart: { htmlLabels: false }
  });
}

function detectDiagramType(text) {
  try {
    const type = mermaid.detectType(text);
    return type && type !== 'error' ? type : null;
  } catch {
    return null;
  }
}

function isCancelled(id, nonce) {
  return cancelled.get(id) === nonce;
}

function renderOne(id, nonce, text, dark, autoDetect = false, onStart = () => {}) {
  const run = async () => {
    if (isCancelled(id, nonce)) {
      cancelled.delete(id);
      return { cancelled: true };
    }
    onStart();
    if (!safeDiagram(text)) {
      if (autoDetect) return { notMermaid: true };
      throw stageError('safety', 'Diagram blocked by size or safety policy');
    }
    ensureInitialized(dark);
    const diagramType = detectDiagramType(text);
    if (!diagramType) {
      if (autoDetect) return { notMermaid: true };
      throw stageError('detect', 'Unrecognized Mermaid diagram type');
    }
    if (isCancelled(id, nonce)) {
      cancelled.delete(id);
      return { cancelled: true };
    }
    const renderId = `gmr-m-${++seq}`;
    let svg;
    try {
      ({ svg } = await mermaid.render(renderId, text, target));
    } catch (err) {
      throw stageError('render', err?.message ?? String(err ?? 'Render failed'), diagramType);
    } finally {
      target.replaceChildren();
    }
    if (isCancelled(id, nonce)) {
      cancelled.delete(id);
      return { cancelled: true };
    }
    // Sanitize inside the isolated sandbox before sending SVG back.
    const clean = DOMPurify.sanitize(svg, {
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
    const svgEl = clean.querySelector('svg');
    if (!svgEl) throw stageError('sanitize', 'Sanitized SVG was empty', diagramType);
    return { svg: svgEl.outerHTML, diagramType };
  };
  const next = queue.catch(() => {}).then(run);
  queue = next.catch(() => {});
  return next;
}

window.addEventListener('message', e => {
  if (e.source !== parent || e.origin !== 'https://gemini.google.com' || typeof e.data?.nonce !== 'string') return;
  const { type, id, nonce, text, dark, autoDetect } = e.data;
  if (type === 'gmr:cancel') {
    cancelled.set(id, nonce);
    return;
  }
  if (type !== 'gmr:render') return;
  const send = (msgType, data = {}) => parent.postMessage({ type: msgType, id, nonce, ...data }, e.origin);
  renderOne(id, nonce, text, dark, Boolean(autoDetect), () => send('gmr:started'))
    .then(res => {
      cancelled.delete(id);
      if (res.cancelled) return;
      if (res.notMermaid) send('gmr:not-mermaid');
      else send('gmr:rendered', { svg: res.svg, diagramType: res.diagramType });
    })
    .catch(err => {
      cancelled.delete(id);
      target.replaceChildren();
      send('gmr:error', {
        stage: err?.stage ?? 'render',
        diagramType: err?.diagramType ?? null,
        message: String(err?.message ?? err ?? 'Unknown error').slice(0, 300)
      });
    });
});

if (parent && parent !== window) {
  parent.postMessage({ type: 'gmr:ready' }, '*');
}
