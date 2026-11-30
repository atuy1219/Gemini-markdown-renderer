import { Marked } from 'marked';
import markedAlert from 'marked-alert';
import markedFootnote from 'marked-footnote';
import markedExtendedInline from '@fsegurai/marked-extended-inline';

// Standard PHP Markdown Extra / Pandoc definition list block extension (Term\n: Definition).
const definitionListExtension = {
  extensions: [{
    name: 'definitionList',
    level: 'block',
    start(src) {
      return src.match(/^[^\n:][^\n]*\n:[ \t]+\S/m)?.index;
    },
    tokenizer(src) {
      const rule = /^((?:[^\n:][^\n]*\n(?::[ \t]+[^\n]+(?:\n|$))+)+)/;
      const match = rule.exec(src);
      if (!match) return;
      const raw = match[1];
      const items = [];
      const itemRule = /^([^\n:][^\n]*)\n((?::[ \t]+[^\n]+(?:\n|$))+)/gm;
      let m;
      while ((m = itemRule.exec(raw))) {
        const term = m[1].trim();
        const defs = m[2].trim().split('\n').map(line => line.replace(/^:[ \t]+/, '').trim()).filter(Boolean);
        items.push({
          termTokens: this.lexer.inlineTokens(term),
          defTokensList: defs.map(d => this.lexer.inlineTokens(d))
        });
      }
      if (!items.length) return;
      return { type: 'definitionList', raw, items };
    },
    renderer(token) {
      const inner = token.items.map(item => {
        const dt = `<dt>${this.parser.parseInline(item.termTokens)}</dt>`;
        const dds = item.defTokensList.map(tokens => `<dd>${this.parser.parseInline(tokens)}</dd>`).join('');
        return dt + dds;
      }).join('');
      return `<dl>${inner}</dl>\n`;
    }
  }]
};

// Existing public plugin syntaxes only. Native highlight (==...==) stays disabled. Raw HTML is escaped.
const escapeHtml = s => s.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
const parser = new Marked({ gfm: true, breaks: false, async: false });
parser.use(
  markedAlert(),
  markedFootnote(),
  markedExtendedInline({ marks: { mark: false, ins: true, sup: true, sub: true } }),
  definitionListExtension,
  { renderer: { html(token) { return escapeHtml(token.text ?? token.raw ?? ''); } } }
);
export const parseMarkdown = text => parser.parse(text);
