export const MAX_CODE = 80_000;
export const MAX_DIAGRAM = 12_000;
const aliases = { 'c++': 'cpp', 'c#': 'csharp', 'f#': 'fsharp', 'objective-c': 'objectivec', 'shell script': 'bash', 'plain text': 'plaintext', 'text': 'plaintext', 'node.js': 'javascript', 'html/xml': 'xml', 'mermaid.js': 'mermaid', 'shell': 'bash' };
const ALERT_TITLES = { note: 'Note', tip: 'Tip', important: 'Important', warning: 'Warning', caution: 'Caution' };
export function normalizeLanguage(s = '') {
  const lang = s.trim().toLowerCase().replace(/^(?:language-|lang-)/, '');
  return (Object.hasOwn(aliases, lang) ? aliases[lang] : undefined) ?? (/^[a-z0-9_+.#-]{1,40}$/.test(lang) ? lang : '');
}
export function looksLikeMermaid(s = '') {
  const first = s.trimStart().split('\n', 1)[0]?.trim() ?? '';
  return /^(?:(?:flowchart|graph)\s+(?:TB|TD|BT|RL|LR)\b|(?:sequenceDiagram|classDiagram(?:-v2)?|stateDiagram(?:-v2)?|erDiagram|gantt|journey|gitGraph|mindmap|timeline)\b|pie(?:\s+showData|\s+title\b|\s*$))/.test(first);
}
export function hasMarkdown(s) {
  if (typeof s !== 'string' || !s.trim() || s.length > MAX_CODE) return false;
  // Do not reinterpret raw math or incomplete fenced blocks as prose.
  if ((/\\[([]/.test(s) || /^\s*\$\$/m.test(s)) && !/^\s*(?:`{3,}|~{3,})/m.test(s)) return false;
  const fence = /^( {0,3})(`{3,}|~{3,})[^\n]*$/gm;
  let opening = null, m;
  while ((m = fence.exec(s))) {
    if (!opening) opening = m[2];
    else if (m[2][0] === opening[0] && m[2].length >= opening.length && m[0].trim() === m[2]) opening = null;
  }
  if (opening) return false;
  if (hasFootnotePair(s)) return true;
  if (/^\S[^\n]*\n:[ \t]+\S/m.test(s)) return true;
  return /^(?: {0,3})(?:#{1,6}\s|[-*+]\s+\[[ xX]\]\s|[-*+]\s+|\d+[.)]\s+|>\s|`{3,}|~{3,})/m.test(s) ||
    /^\s*\|?.+\|.+\n\s*\|?\s*:?-{3,}:?\s*\|/m.test(s) ||
    /(?:~~[^~\n]+~~|(?<!~)~[^~\s\n][^~\n]*~(?!~)|\+\+[^+\s\n](?:[^+\n]*[^+\s\n])?\+\+|(?<!\[)\^[^\^\s\n](?:[^\^\n]*[^\^\s\n])?\^|\*\*[^*\n]+\*\*|__[^_\n]+__|(?<!\*)\*[^*\n]+\*(?!\*)|`[^`\n]+`|\[[^\]\n]+\]\([^)\n]+\)|(?:https?:\/\/|www\.)[^\s]+|\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b)/i.test(s);
}
export function hasFootnotePair(s) {
  const definitions = new Set([...s.matchAll(/^ {0,3}\[\^([^\]\n]+)\]:/gm)].map(m => m[1].toLowerCase()));
  return [...s.matchAll(/\[\^([^\]\n]+)\](?!:)/g)].some(m => definitions.has(m[1].toLowerCase()));
}
export function parseGeminiFootnoteLink(text = '', href = '') {
  const match = /^\^([a-zA-Z0-9_-]{1,20})$/.exec(text.trim());
  if (!match || !href) return null;
  try {
    const url = new URL(href);
    if (url.hostname !== 'www.google.com' || url.pathname !== '/search') return null;
    const body = (url.searchParams.get('q') ?? '').trim();
    if (!body || /^(?:https?:\/\/|mailto:|\[https?:\/\/)/i.test(body)) return null;
    return { label: match[1], body };
  } catch {
    return null;
  }
}
export function normalizeHttpUrl(s = '') {
  const trimmed = s.trim();
  if (!/^https?:\/\/\S+$/i.test(trimmed)) return null;
  try {
    const target = new URL(trimmed);
    if ((target.protocol !== 'https:' && target.protocol !== 'http:') || (!target.hostname.includes('.') && target.hostname !== 'localhost')) return null;
    return target.href;
  } catch {
    return null;
  }
}
export function isSameHttpUrl(a = '', b = '') {
  const ua = normalizeHttpUrl(a);
  const ub = normalizeHttpUrl(b);
  return Boolean(ua && ub && ua === ub);
}
export function cleanInlineCodeAutoLinks(s = '') {
  return s.replace(/\[([^\s\]\n]+)\]\((https?:\/\/[^\s)\n]+)\)/g, (full, label, href) => {
    if (isSameHttpUrl(label, href)) return label;
    if (href === `https://${label}` || href === `http://${label}` || href === `https://${label}/` || href === `http://${label}/`) return label;
    return full;
  });
}
export function unwrapGeminiSearchUrl(href = '') {
  if (!href) return null;
  try {
    const url = new URL(href);
    if ((url.hostname !== 'www.google.com' && url.hostname !== 'google.com') || url.pathname !== '/search') return null;
    const q = (url.searchParams.get('q') ?? '').trim();
    if (!/^https?:\/\/\S+$/i.test(q)) return null;
    const target = new URL(q);
    if ((target.protocol !== 'https:' && target.protocol !== 'http:') || !target.hostname.includes('.')) return null;
    if ((target.hostname === 'www.google.com' || target.hostname === 'google.com') && target.pathname === '/search') return null;
    return target.href;
  } catch {
    return null;
  }
}
export function parseAlertMarker(s = '') {
  const m = /^\s*\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\](?:[ \t]*\n|[ \t]+|$)/i.exec(s);
  if (!m) return null;
  const type = m[1].toLowerCase();
  return { type, title: ALERT_TITLES[type], length: m[0].length };
}
export function quoteMarkdown(s) {
  if (!/^\[!(?:NOTE|TIP|IMPORTANT|WARNING|CAUTION)\](?:\s|$)/i.test(s.trim())) return null;
  return s.trim().split('\n').map(line => `> ${line}`).join('\n');
}
export function safeDiagram(s) {
  return typeof s === 'string' && s.trim().length > 0 && s.length <= MAX_DIAGRAM &&
    !/^\s*---\s*$/m.test(s) && !/%%\s*\{|^\s*click\s|(?:\b(?:https?:\/\/|javascript:|data:|url\s*\()|<\s*(?:img|iframe|script|object|svg)\b)|@\{[^}]*\b(?:img|image|icon)\s*:/im.test(s);
}
