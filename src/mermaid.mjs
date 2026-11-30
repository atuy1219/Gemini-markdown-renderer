import mermaid from 'mermaid';
import DOMPurify from 'dompurify';
import { safeDiagram } from './rules.mjs';

const target = document.getElementById('diagram');
let seq = 0;
let lastDark = null;
let queue = Promise.resolve();

function renderOne(text, dark) {
  const run = async () => {
    if (!safeDiagram(text)) throw Error('Unsupported diagram');
    const isDark = Boolean(dark);
    if (lastDark !== isDark) {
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
    const renderId = `gmr-m-${++seq}`;
    const { svg } = await mermaid.render(renderId, text, target);
    target.replaceChildren();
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
    if (!svgEl) throw Error('No SVG');
    return svgEl.outerHTML;
  };
  const next = queue.catch(() => {}).then(run);
  queue = next.catch(() => {});
  return next;
}

window.addEventListener('message', e => {
  if (e.source !== parent || e.origin !== 'https://gemini.google.com' || e.data?.type !== 'gmr:render' || typeof e.data.nonce !== 'string') return;
  const { id, nonce, text, dark } = e.data;
  const send = (type, data = {}) => parent.postMessage({ type, id, nonce, ...data }, e.origin);
  renderOne(text, dark)
    .then(svg => send('gmr:rendered', { svg }))
    .catch(() => {
      target.replaceChildren();
      send('gmr:error');
    });
});

if (parent && parent !== window) {
  parent.postMessage({ type: 'gmr:ready' }, '*');
}
