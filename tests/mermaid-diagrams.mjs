// Verifies all built-in Mermaid diagram types via Mermaid's official detectType API inside the real extension sandbox.
import { chromium } from 'playwright';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import assert from 'node:assert/strict';

const DIAGRAMS = [
  ['flowchart', 'flowchart TD\nA[Start] --> B[End]'],
  ['graph', 'graph LR\nA --> B'],
  ['sequence', 'sequenceDiagram\nAlice->>Bob: Hello'],
  ['class', 'classDiagram\nAnimal <|-- Duck'],
  ['state', 'stateDiagram-v2\n[*] --> Active'],
  ['er', 'erDiagram\nCUSTOMER ||--o{ ORDER : places'],
  ['journey', 'journey\n  title My day\n  section Work\n    Code: 5: Me'],
  ['gantt', 'gantt\n  title Plan\n  section A\n  Task1 :a1, 2026-01-01, 3d'],
  ['pie', 'pie title Pets\n  "Dogs" : 50\n  "Cats" : 50'],
  ['quadrant', 'quadrantChart\n  title Reach\n  x-axis Low --> High\n  y-axis Low --> High\n  A: [0.3, 0.6]'],
  ['requirement', 'requirementDiagram\n  requirement req_one {\n    id: 1\n    text: "the sample text"\n    risk: high\n    verifymethod: test\n  }'],
  ['gitGraph', 'gitGraph\n  commit\n  branch dev\n  checkout dev\n  commit'],
  ['c4', 'C4Context\n  title System\n  Person(u, "User")'],
  ['mindmap', 'mindmap\n  root((Central))\n    A\n    B'],
  ['timeline', 'timeline\n  title History\n  2024 : A\n  2025 : B'],
  ['sankey', 'sankey-beta\nA,B,10'],
  ['xychart', 'xychart-beta\n  title "Sales"\n  x-axis [jan, feb]\n  y-axis "Rev" 0 --> 100\n  bar [40, 80]'],
  ['block', 'block-beta\n  a["A"] b["B"]'],
  ['packet', 'packet-beta\n  0-15: "Header"\n  16-31: "Body"'],
  ['kanban', 'kanban\n  todo[Todo]\n    t1[Task 1]'],
  ['architecture', 'architecture-beta\n  service api(server)[API]'],
  ['radar', 'radar-beta\n  title Skills\n  axis A, B, C\n  curve c1{1, 2, 3}'],
  ['treemap', 'treemap-beta\n"Root"\n  "A": 10\n  "B": 20']
];

const NON_MERMAID = [
  ['plain-js', 'const x = 1;\nconsole.log(x);'],
  ['plain-py', 'def add(a, b):\n    return a + b'],
  ['plain-json', '{"ok": true, "count": 3}']
];

function escapeHtml(s) {
  return s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

const profile = await mkdtemp(join(tmpdir(), 'gmr-diagrams-'));
const ext = resolve('dist');
let context;
try {
  const launchOptions = {
    headless: true,
    args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
    ...(process.env.GMR_CHROMIUM_PATH ? { executablePath: process.env.GMR_CHROMIUM_PATH } : { channel: 'chromium' })
  };
  context = await chromium.launchPersistentContext(profile, launchOptions);
  const blocksHtml = [
    ...DIAGRAMS.map(([id, src]) => `<code-block id="d-${id}"><div class="code-block-decoration"><span>コード スニペット</span><div class="buttons"><button>Copy</button></div></div><pre><code>${escapeHtml(src)}</code></pre></code-block>`),
    ...NON_MERMAID.map(([id, src]) => `<code-block id="n-${id}"><div class="code-block-decoration"><span>コード スニペット</span><div class="buttons"><button>Copy</button></div></div><pre><code>${escapeHtml(src)}</code></pre></code-block>`),
    `<code-block id="bad-mermaid"><div class="code-block-decoration"><span>mermaid</span><div class="buttons"><button>Copy</button></div></div><pre><code class="language-mermaid">flowchart TD\nA --&gt; --&gt; --&gt;</code></pre></code-block>`
  ].join('\n');

  await context.route('https://gemini.google.com/app/gmr-diagrams', route => route.fulfill({
    contentType: 'text/html; charset=utf-8',
    body: `<!doctype html><html><body><model-response><message-content><div class="markdown">${blocksHtml}</div></message-content></model-response></body></html>`
  }));

  const page = await context.newPage();
  const warnings = [];
  page.on('console', msg => {
    if (msg.type() === 'warning' && msg.text().includes('[GMR]')) warnings.push(msg.text());
  });

  await page.goto('https://gemini.google.com/app/gmr-diagrams');

  // Verify every built-in Mermaid diagram type auto-detects and renders a sanitized SVG.
  for (const [id] of DIAGRAMS) {
    const svg = page.locator(`#d-${id} .gmr-diagram-body > svg`);
    await svg.waitFor({ timeout: 25000 });
    assert.equal(await page.locator(`#d-${id} .code-block-decoration > span`).textContent(), 'Mermaid', `${id} header label`);
    assert.equal(await page.locator(`#d-${id} .gmr-diagram-body script, #d-${id} .gmr-diagram-body foreignObject`).count(), 0, `${id} sanitized`);
  }

  // Verify unlabeled non-Mermaid blocks stay native and do not render diagrams.
  for (const [id] of NON_MERMAID) {
    assert.equal(await page.locator(`#n-${id} .gmr-diagram`).count(), 0, `${id} should not render`);
    assert.equal(await page.locator(`#n-${id} pre`).isVisible(), true, `${id} pre visible`);
    assert.equal(await page.locator(`#n-${id} .code-block-decoration > span`).textContent(), 'コード スニペット', `${id} header unchanged`);
  }

  // Verify explicit invalid Mermaid falls back cleanly and logs a single structured warning.
  await page.waitForFunction(() => document.querySelectorAll('#bad-mermaid .gmr-diagram').length === 0, { timeout: 20000 });
  assert.equal(await page.locator('#bad-mermaid pre').isVisible(), true);
  assert.ok(
    warnings.some(w => /Mermaid render failed \(type=flowchart-v2, stage=render\):/.test(w)),
    `Expected structured Mermaid render warning, got: ${JSON.stringify(warnings)}`
  );
  assert.equal(warnings.length, 1, `Expected exactly 1 warning (for bad-mermaid), got: ${JSON.stringify(warnings)}`);

  console.log(`All ${DIAGRAMS.length} Mermaid diagram types rendered and verified`);
} finally {
  await context?.close();
  await rm(profile, { recursive: true, force: true });
}
