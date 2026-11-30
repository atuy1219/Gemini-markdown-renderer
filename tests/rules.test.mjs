import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hasMarkdown, normalizeLanguage, looksLikeMermaid, safeDiagram, hasFootnotePair, parseGeminiFootnoteLink, quoteMarkdown } from '../src/rules.mjs';

test('GFM, inline, and definition list markers', () => {
  for (const s of [
    '| a | b |\n| --- | --- |\n| 1 | 2 |',
    '- [x] done',
    '~~removed~~',
    '++inserted++',
    '2^10^',
    'H~2~O',
    '用語\n: 定義の本文',
    'https://example.com',
    'foo@example.com',
    '**bold**',
    '```mermaid\ngraph TD\nA --> B\n```'
  ]) assert.equal(hasMarkdown(s), true, s);
});

test('plain text, native math, and streaming fences stay native', () => {
  for (const s of [
    '普通の文。',
    'C++ is fast',
    'a == b',
    '```mermaid\ngraph TD\nA -->',
    '~~unfinished',
    '\\(x+y\\)',
    '\\[x+y\\]',
    'Formula: $x^2$.',
    '$$\n\\frac{1}{2}\n$$',
    '$$\na * b * c\n$$',
    '$$\nunfinished'
  ]) assert.equal(hasMarkdown(s), false, s);
});

test('languages and Mermaid header detection', () => {
  for (const [a, b] of [
    ['language-python', 'python'],
    ['C++', 'cpp'],
    ['Mermaid', 'mermaid'],
    ['mermaid.js', 'mermaid'],
    ['plain text', 'plaintext'],
    ['bad language!', '']
  ]) assert.equal(normalizeLanguage(a), b);
  assert.equal(looksLikeMermaid('flowchart TD\nA --> B'), true);
  assert.equal(looksLikeMermaid('sequenceDiagram\nA->>B: hi'), true);
  assert.equal(looksLikeMermaid('fn main() { println!("Hello"); }'), false);
});

test('Mermaid safety and size', () => {
  assert.equal(safeDiagram('flowchart TD\n A --> B'), true);
  assert.equal(safeDiagram('sequenceDiagram\n A->>B: hello'), true);
  for (const s of [
    '%%{init: {}}%%\ngraph TD',
    '---\nconfig:\n---',
    'flowchart TD\nclick A "https://example.com"',
    'flowchart TD\n A[<img src=x>]',
    'x'.repeat(12001)
  ]) assert.equal(safeDiagram(s), false, s);
});

test('footnote pairing, Gemini search-link footnotes, and native alerts', () => {
  assert.equal(hasFootnotePair('Text[^1].\n\n[^1]: Explanation'), true);
  assert.equal(hasFootnotePair('Text[^1].'), false);
  assert.equal(hasMarkdown('Text[^1].\n\n[^1]: Explanation'), true);
  assert.deepEqual(
    parseGeminiFootnoteLink('^1', 'https://www.google.com/search?q=%E8%84%9A%E6%B3%A8%E3%81%AE%E6%9C%AC%E6%96%87'),
    { label: '1', body: '脚注の本文' }
  );
  assert.equal(parseGeminiFootnoteLink('リンク', 'https://www.google.com/search?q=test'), null);
  assert.equal(parseGeminiFootnoteLink('^1', 'https://www.google.com/search?q=mailto%3Auser%40example.com'), null);
  assert.equal(quoteMarkdown('[!WARNING]\nBack up files.'), '> [!WARNING]\n> Back up files.');
  assert.equal(quoteMarkdown('Regular quote'), null);
});
