// Runs the real bundled extension against a synthetic Gemini DOM, no Google account required.
import { chromium } from 'playwright';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import assert from 'node:assert/strict';

const profile = await mkdtemp(join(tmpdir(), 'gmr-test-'));
const ext = resolve('dist');
let context;
try {
  const launchOptions = {
    headless: true,
    args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
    ...(process.env.GMR_CHROMIUM_PATH ? { executablePath: process.env.GMR_CHROMIUM_PATH } : { channel: 'chromium' })
  };
  context = await chromium.launchPersistentContext(profile, launchOptions);
  await context.route('https://gemini.google.com/app/gmr-test', route => route.fulfill({
    contentType: 'text/html; charset=utf-8',
    headers: { 'content-security-policy': "require-trusted-types-for 'script'" },
    body: `<!doctype html><html><head><style>
      .code-block-decoration { display: flex; justify-content: space-between; align-items: center; }
      .buttons { display: flex; align-items: center; gap: 4px; }
      .download-wrap { display: flex; flex-direction: column; }
    </style></head><body class="light-theme">
    <aside id="outside-sidebar">Sidebar</aside>
    <chat-app-banners class="app-upsell-banner" id="upsell-banner">Get the Gemini App</chat-app-banners>
    <div class="buttons-container" id="upsell-only-container"><get-app-button id="upsell-btn"><button>ダウンロード</button></get-app-button></div>
    <div class="buttons-container" id="mixed-container"><get-app-button><button>ダウンロード</button></get-app-button><button id="keep-btn">Other</button></div>
    <desktop-get-app-button id="desktop-upsell-btn"><button>Get App</button></desktop-get-app-button>
    <model-response><message-content><div class="markdown">
      <p id="raw">~~removed~~<br>- [x] done<br>- [ ] pending<br><br>| Left | Center | Right |<br>| :--- | :---: | ---: |<br>| 1 | 2 | 3 |</p>
      <p id="inline-ext">++挿入文字++ と 2^10^ と H~2~O</p>
      <p id="deflist">用語\n: 定義の本文</p>
      <p id="gemini-fn">本文<response-element class="no-md"><link-block><a href="https://www.google.com/search?q=%E8%84%9A%E6%B3%A8%E3%81%AE%E6%9C%AC%E6%96%87">^1</a></link-block></response-element></p>
      <p id="search-links">
        <a id="wrapped-link" href="https://www.google.com/search?q=https://github.com/atuy1219/Gemini-markdown-renderer/releases/tag/v1.0.0">Releases v1.0.0</a>
        <a id="normal-search" href="https://www.google.com/search?q=mermaid+syntax">Mermaid 検索</a>
      </p>
      <p id="dup-links">現在 [<response-element class="no-md"><!----><link-block><a href="https://chatgpt.com">https://chatgpt.com</a></link-block></response-element>](<response-element class="no-md"><link-block><a href="https://chatgpt.com">https://chatgpt.com</a></link-block></response-element>)、[<a href="https://chat.openai.com">https://chat.openai.com</a>](<a href="https://chat.openai.com">https://chat.openai.com</a>)、および <code>[https://chatgpt.com](https://chatgpt.com)</code> と <code>[support.google.com/gemini/answer/17209137](https://support.google.com/gemini/answer/17209137)</code> と <code>[Google](https://google.com)</code> と [https://example.org](https://example.org) と [https://a.example.com](https://b.example.com) の確認。</p>
      <p id="native"><strong>Native</strong><span class="katex">x²</span></p>
      <p id="math-inline">Formula: $x^2$.</p>
      <p id="math-block">$$<br>\\frac{1}{2}<br>$$</p>
      <p id="plain">普通の文章です。</p>
      <p id="streaming-fence">\`\`\`mermaid<br>flowchart TD<br>A --&gt;</p>
      <p id="xss">**safe** &lt;img src=x onerror=alert(1)&gt; &lt;script&gt;window.__xss=1&lt;/script&gt;</p>
      <ul>
        <li id="task">[x] native task</li>
        <li id="task-wrapped-done"><p>[x] <b>完了</b>タスク</p></li>
        <li id="task-wrapped-todo"><p>[ ] 未完了</p></li>
      </ul>
      <code-block id="kotlin-block">
        <div class="code-block-decoration"><span>Kotlin</span><div class="buttons"><button>Copy</button></div></div>
        <pre><code class="language-kotlin"><span class="native-kw">fun</span> main() { println("Hello") }</code></pre>
      </code-block>
      <code-block id="mermaid-block">
        <div class="code-block-decoration">
          <span>コード スニペット</span>
          <div class="buttons">
            <div class="download-wrap" id="dl-wrap" onclick="window.__dlClicks = (window.__dlClicks || 0) + 1"><button>Download</button></div>
            <div class="copy-wrap"><button>Copy Mermaid</button></div>
          </div>
        </div>
        <pre><code>flowchart TD\nA[Input] --&gt; B[Output]</code></pre>
      </code-block>
      <code-block id="mermaid-nolabel">
        <div class="code-block-decoration"><button>Copy</button></div>
        <pre><code>sequenceDiagram\nAlice-&gt;&gt;Bob: Hello</code></pre>
      </code-block>
      <code-block id="mermaid-invalid">
        <div class="code-block-decoration"><span>mermaid</span><div class="buttons"><button>Copy</button></div></div>
        <pre><code class="language-mermaid">flowchart TD\nA --&gt; --&gt; --&gt;</code></pre>
      </code-block>
      <code-block id="mermaid-unsafe">
        <div class="code-block-decoration"><span>mermaid</span></div>
        <pre><code class="language-mermaid">%%{init: {}}%%\ngraph TD\nA --&gt; B</code></pre>
      </code-block>
      <blockquote id="alert"><p>[!WARNING]<br>Backup your files.</p></blockquote>
      <blockquote id="alert-rich-warning"><p>[!WARNING]<br><code>stdio</code> では <code>print()</code> を避けてください。</p></blockquote>
      <blockquote id="alert-rich-tip"><p>[!TIP]</p><p><b>設定例:</b> <code>"env": {}</code></p></blockquote>
      <p id="ref">Source[^1].</p><p id="def">[^1]: A note.</p><hr>
      <p id="stream">**before**</p>
    </div></message-content></model-response>
    <model-response><message-content><div class="markdown" id="busy-root" aria-busy="true">
      <code-block id="mermaid-busy">
        <div class="code-block-decoration"><span>コード スニペット</span><div class="buttons"><button>Copy</button></div></div>
        <pre><code>flowchart LR\nBusyStart --&gt; BusyEnd</code></pre>
      </code-block>
    </div></message-content></model-response>
    <dual-model-response><message-content><div class="md-content" id="md-content-only" aria-busy="false" style="--animation-duration: 400ms; --fade-animation-function: ease-out;">
      <p id="span-inline" dir="ltr" data-path-to-node="0" class="first-token"><span class>++挿入トークン++</span><span> と 2^8^ と H~2~O</span></p>
      <p id="span-deflist"><span _ngcontent-ng-c123="">用語2</span><br><span>: トークン定義</span></p>
      <p id="span-styled-keep"><span style="color: red">++keep-raw++</span></p>
      <blockquote id="span-rich-alert"><p><span class>[!TIP]</span><br><span><code>span</code> 内でも動作します。</span></p></blockquote>
      <code-block id="md-content-mermaid">
        <div class="code-block-decoration"><span>mermaid</span><div class="buttons"><button>Copy</button></div></div>
        <pre><code class="language-mermaid">flowchart LR
MD --&gt; OK</code></pre>
      </code-block>
    </div></message-content></dual-model-response>
    <div data-root-style="light">
      <section data-test-id="user-query" id="new-ui-user-query">
        <div data-testid="user-prompt-content"><p id="new-ui-user-p"><span class="x1ghz6dp x1717udv">++user-should-stay-raw++</span></p></div>
      </section>
      <section data-test-id="model-response" data-turn-status="settled" id="new-ui-settled-turn">
        <div data-model-response-turn-id="r_new_ui_1">
          <div data-inline-copy-host="">
            <div><p id="new-ui-inline" class="x9f619 xeuugli" dir="ltr"><span class="x1ghz6dp x1717udv x17kjdy0">++新UI挿入++ と 2^16^</span></p></div>
            <section data-test-id="confirmation-action-card" id="new-ui-confirm-card">
              <p id="new-ui-card-p"><span class="x1ghz6dp">++card-raw++</span></p>
              <pre id="new-ui-card-pre"><code>flowchart LR
ToolA --&gt; ToolB</code></pre>
            </section>
            <div><p id="new-ui-fn-ref" class="x9f619" dir="ltr"><span class="x1ghz6dp x1717udv">Ref[^newfn].</span></p></div>
            <div><p id="new-ui-fn-def" class="x9f619" dir="ltr"><span class="x1ghz6dp x1717udv">[^newfn]: New UI footnote.</span></p></div>
            <blockquote id="new-ui-alert" class="x1ghz6dp" dir="ltr">
              <div aria-hidden="true" class="x9f619 x10l6tqk" style="--x-width: 1.3px;"></div>
              <div class="x9f619">
                <p dir="ltr"><span class="x1ghz6dp x1717udv">[!NOTE]
新UIの<code>alert</code>テスト</span></p>
              </div>
            </blockquote>
            <ul>
              <li id="new-ui-task" class="x9f619">
                <div aria-hidden="true" data-hide-from-message-actions=""><svg viewBox="0 0 10 10"><circle cx="5" cy="5" r="2"></circle></svg></div>
                <div class="x9f619"><div class="x9f619"><p dir="ltr"><span class="x1ghz6dp">[x] 新UI<b>タスク</b></span></p></div></div>
              </li>
            </ul>
            <div data-testid="code-block" id="new-ui-mermaid" translate="no">
              <div data-suppress-highlight-to-ask="" style="display: flex; justify-content: space-between; align-items: center;">
                <span class="x1ghz6dp">Mermaid</span>
                <div class="x78zum5 x6s0dn4" style="display: flex; align-items: center; gap: 4px;">
                  <button type="button" data-testid="download-code-button" aria-label="コードをダウンロードする"><span aria-hidden="true">arrow_circle_down</span></button>
                  <button type="button" data-testid="gem-copy-button" aria-label="コードをコピー"><span aria-hidden="true">content_copy</span></button>
                </div>
              </div>
              <div dir="ltr" role="presentation">
                <div role="region" aria-label="Mermaid" class="base-ui-disable-scrollbar x9f619">
                  <div role="presentation">
                    <pre dir="ltr"><code data-testid="code-content" class="x1ghz6dp">flowchart LR
NewUI --&gt; Rendered</code></pre>
                  </div>
                </div>
              </div>
            </div>
            <div data-testid="code-block" id="new-ui-js" translate="no">
              <div data-suppress-highlight-to-ask="">
                <span class="x1ghz6dp">JavaScript</span>
                <div><button type="button" data-testid="gem-copy-button">Copy</button></div>
              </div>
              <div dir="ltr" role="presentation">
                <div role="region" aria-label="JavaScript">
                  <pre dir="ltr"><code data-testid="code-content">const x = 1;</code></pre>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>
      <section data-test-id="model-response" data-turn-status="streaming" id="new-ui-streaming-turn">
        <div data-model-response-turn-id="r_new_ui_2">
          <div data-testid="code-block" id="new-ui-streaming-mermaid" translate="no">
            <div data-suppress-highlight-to-ask="">
              <span class="x1ghz6dp">Mermaid</span>
              <div><button type="button" data-testid="gem-copy-button">Copy</button></div>
            </div>
            <div dir="ltr" role="presentation">
              <div role="region" aria-label="Mermaid">
                <pre dir="ltr"><code data-testid="code-content">flowchart LR
StreamWait --&gt; SettledOK</code></pre>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div></body></html>`
  }));

  const page = await context.newPage();
  await page.goto('https://gemini.google.com/app/gmr-test');

  // 1. GFM raw markdown replacement + table alignment + inline extensions + definition list
  await page.locator('.gmr-markdown table').waitFor();
  assert.equal(await page.locator('.gmr-markdown del').textContent(), 'removed');
  assert.equal(await page.locator('.gmr-markdown th[align="center"]').textContent(), 'Center');
  assert.equal(await page.locator('.gmr-markdown th[align="right"]').textContent(), 'Right');
  assert.equal(await page.locator('.gmr-markdown input:checked').count(), 1);
  assert.equal(await page.locator('#inline-ext + .gmr-markdown ins').textContent(), '挿入文字');
  assert.equal(await page.locator('#inline-ext + .gmr-markdown sup').textContent(), '10');
  assert.equal(await page.locator('#inline-ext + .gmr-markdown sub').textContent(), '2');
  assert.equal(await page.locator('#deflist + .gmr-markdown dl dt').textContent(), '用語');
  assert.equal(await page.locator('#deflist + .gmr-markdown dl dd').textContent(), '定義の本文');

  // 2. Recovered Gemini footnote (Google Search link -> superscript ref + footnotes section)
  assert.equal(await page.locator('#gemini-fn .gmr-fn-ref a').textContent(), '1');
  assert.equal(await page.locator('#gemini-fn .gmr-fn-ref a').getAttribute('title'), '脚注の本文');
  assert.match(await page.locator('#gemini-fn + .gmr-recovered-footnotes li').textContent(), /脚注の本文/);
  assert.equal(await page.locator('#gemini-fn response-element').isVisible(), false);

  // 2b. Unwrapped Google Search redirect link vs normal Google Search link
  assert.equal(
    await page.locator('#wrapped-link').getAttribute('href'),
    'https://github.com/atuy1219/Gemini-markdown-renderer/releases/tag/v1.0.0'
  );
  assert.equal(await page.locator('#wrapped-link').getAttribute('rel'), 'noopener noreferrer');
  assert.equal(
    await page.locator('#normal-search').getAttribute('href'),
    'https://www.google.com/search?q=mermaid+syntax'
  );

  // 2c. Duplicate [URL](URL) links & inline <code> auto-links cleaned, while non-matching markdown syntax stays intact
  assert.equal(
    await page.locator('#dup-links').textContent(),
    '現在 https://chatgpt.com、https://chat.openai.com、および https://chatgpt.com と support.google.com/gemini/answer/17209137 と [Google](https://google.com) と https://example.org と [https://a.example.com](https://b.example.com) の確認。'
  );
  assert.equal(await page.locator('#dup-links a').count(), 3);
  assert.deepEqual(
    await page.locator('#dup-links code').allTextContents(),
    ['https://chatgpt.com', 'support.google.com/gemini/answer/17209137', '[Google](https://google.com)']
  );

  // 3. Task lists including Gemini's <li><p>[x] <b>...</b></p></li> DOM + decoration tag change detection
  assert.equal(await page.locator('model-response .gmr-task input:checked').count(), 2);
  assert.equal(await page.locator('model-response .gmr-task input:not(:checked)').count(), 1);
  assert.equal(await page.locator('#task-wrapped-done + .gmr-task b').textContent(), '完了');
  assert.equal(await page.locator('#task-wrapped-todo + .gmr-task').textContent(), '未完了');
  // Replace <b> with <em> keeping identical textContent: generation-based cache must detect and re-render.
  await page.locator('#task-wrapped-done p').evaluate(p => {
    const b = p.querySelector('b');
    const em = document.createElement('em');
    em.textContent = b.textContent;
    b.replaceWith(em);
  });
  await page.locator('#task-wrapped-done + .gmr-task em').waitFor();
  assert.equal(await page.locator('#task-wrapped-done + .gmr-task em').textContent(), '完了');

  // 4. Native math, plain text, and unclosed fences remain untouched
  assert.equal(await page.locator('#native .katex').isVisible(), true);
  assert.equal(await page.locator('#math-inline').isVisible(), true);
  assert.equal(await page.locator('#math-inline + .gmr-markdown').count(), 0);
  assert.equal(await page.locator('#math-block').isVisible(), true);
  assert.equal(await page.locator('#math-block + .gmr-markdown').count(), 0);
  assert.equal(await page.locator('#plain').isVisible(), true);
  assert.equal(await page.locator('#plain + .gmr-markdown').count(), 0);
  assert.equal(await page.locator('#streaming-fence').isVisible(), true);
  assert.equal(await page.locator('#streaming-fence + .gmr-markdown').count(), 0);

  // 5. HTML sanitization
  await page.locator('#xss + .gmr-markdown strong').waitFor();
  assert.equal(await page.locator('#xss + .gmr-markdown img, #xss + .gmr-markdown script').count(), 0);
  assert.equal(await page.evaluate(() => window.__xss), undefined);

  // 6. Native regular code block is NOT replaced or re-highlighted
  assert.equal(await page.locator('#kotlin-block pre').isVisible(), true);
  assert.equal(await page.locator('#kotlin-block pre').getAttribute('data-gmr-hidden'), null);
  assert.equal(await page.locator('#kotlin-block .native-kw').isVisible(), true);
  assert.equal(await page.locator('#kotlin-block .gmr-code').count(), 0);
  assert.equal(await page.locator('#kotlin-block').getByRole('button', { name: 'Copy', exact: true }).isVisible(), true);

  // 7. GitHub Alerts (both plain and inline-formatted) & plain footnotes
  await page.locator('#alert + .gmr-markdown .markdown-alert-warning').waitFor();
  assert.equal(await page.locator('#alert-rich-warning + .gmr-markdown .markdown-alert-warning .markdown-alert-title').textContent(), 'Warning');
  assert.equal(await page.locator('#alert-rich-warning + .gmr-markdown .markdown-alert-warning code').first().textContent(), 'stdio');
  assert.doesNotMatch(await page.locator('#alert-rich-warning + .gmr-markdown').textContent(), /\[!WARNING\]/);
  assert.equal(await page.locator('#alert-rich-tip + .gmr-markdown .markdown-alert-tip .markdown-alert-title').textContent(), 'Tip');
  assert.equal(await page.locator('#alert-rich-tip + .gmr-markdown .markdown-alert-tip b').textContent(), '設定例:');
  assert.equal(await page.locator('#alert-rich-tip + .gmr-markdown .markdown-alert-tip code').textContent(), '"env": {}');
  const footnote = page.locator('.gmr-markdown a[data-footnote-ref]').first();
  await footnote.waitFor();
  assert.equal(await footnote.evaluate(a => Boolean(document.getElementById(a.hash.slice(1)))), true);

  // 8. Streaming markdown update
  await page.locator('#stream + .gmr-markdown strong').waitFor();
  await page.locator('#stream').evaluate(n => { n.textContent = '**after**'; });
  await page.waitForFunction(() => document.querySelector('#stream + .gmr-markdown strong')?.textContent === 'after');

  // 9. Mermaid header icon placed OUTSIDE #dl-wrap, horizontally to the left of Download, and clicking does NOT trigger download
  await page.locator('#mermaid-block .gmr-diagram-body svg').waitFor({ timeout: 20000 });
  await page.locator('#mermaid-nolabel .gmr-diagram-body svg').waitFor({ timeout: 20000 });
  assert.equal(await page.locator('iframe.gmr-sandbox-worker').count(), 1);
  assert.equal(await page.locator('#mermaid-block .gmr-diagram-bar').count(), 0);
  assert.equal(await page.locator('#dl-wrap .gmr-icon-btn').count(), 0);
  assert.equal(await page.locator('#mermaid-block .code-block-decoration > span').textContent(), 'Mermaid');

  const headerToggle = page.locator('#mermaid-block .code-block-decoration .buttons > .gmr-icon-btn');
  assert.equal(await headerToggle.isVisible(), true);
  const [toggleBox, dlBox] = await Promise.all([headerToggle.boundingBox(), page.locator('#dl-wrap').boundingBox()]);
  assert.ok(toggleBox.x < dlBox.x, 'Toggle icon should be to the left of Download');
  assert.ok(Math.abs((toggleBox.y + toggleBox.height / 2) - (dlBox.y + dlBox.height / 2)) < 8, 'Toggle icon should be horizontally aligned with Download');

  await headerToggle.click();
  assert.equal(await page.evaluate(() => window.__dlClicks ?? 0), 0);
  assert.equal(await page.locator('#mermaid-block pre').isVisible(), true);
  assert.equal(await headerToggle.getAttribute('aria-label'), '図を表示');

  await headerToggle.click();
  assert.equal(await page.evaluate(() => window.__dlClicks ?? 0), 0);
  assert.equal(await page.locator('#mermaid-block pre').isVisible(), false);
  assert.equal(await page.locator('#mermaid-block .gmr-diagram-body svg').isVisible(), true);
  assert.equal(await headerToggle.getAttribute('aria-label'), 'コードを表示');

  // Rapid updates verify cancellation of superseded renders and single header icon
  await page.locator('#mermaid-block pre code').evaluate(n => { n.textContent = 'flowchart LR\nIntermediateA --> IntermediateB'; });
  await page.locator('#mermaid-block pre code').evaluate(n => { n.textContent = 'flowchart LR\nUpdatedStart --> UpdatedEnd'; });
  await page.locator('#mermaid-block .gmr-diagram-body svg', { hasText: 'UpdatedEnd' }).waitFor({ timeout: 20000 });
  assert.equal(await page.locator('#mermaid-block .gmr-icon-btn').count(), 1);

  // 10. Invalid Mermaid cleans up diagram & header icon and leaves native <pre> visible
  await page.waitForFunction(() => document.querySelectorAll('#mermaid-invalid .gmr-diagram').length === 0, { timeout: 20000 });
  assert.equal(await page.locator('#mermaid-invalid .gmr-icon-btn').count(), 0);
  assert.equal(await page.locator('#mermaid-invalid pre').isVisible(), true);
  assert.equal(await page.locator('#mermaid-invalid pre').getAttribute('data-gmr-hidden'), null);
  assert.equal(await page.locator('#mermaid-unsafe .gmr-diagram').count(), 0);
  assert.equal(await page.locator('#mermaid-unsafe pre').isVisible(), true);

  // 11. Mutations outside response root do not interfere, and aria-busy="true" defers until cleared
  await page.locator('#outside-sidebar').evaluate(n => { n.textContent = 'Sidebar updated'; });
  assert.equal(await page.locator('#mermaid-busy .gmr-diagram').count(), 0);
  assert.equal(await page.locator('#mermaid-busy pre').isVisible(), true);
  await page.locator('#busy-root').evaluate(n => n.setAttribute('aria-busy', 'false'));
  await page.locator('#mermaid-busy .gmr-diagram-body svg', { hasText: 'BusyEnd' }).waitFor({ timeout: 20000 });
  assert.equal(await page.locator('#mermaid-busy .code-block-decoration > span').textContent(), 'Mermaid');

  // 12. Theme class toggle on document.body triggers re-render cleanly
  const beforeSvgId = await page.locator('#mermaid-busy .gmr-diagram-body > svg').getAttribute('id');
  await page.evaluate(() => {
    document.body.classList.remove('light-theme');
    document.body.classList.add('dark-theme');
  });
  await page.waitForFunction(prev => {
    const cur = document.querySelector('#mermaid-busy .gmr-diagram-body > svg')?.getAttribute('id');
    return Boolean(cur && cur !== prev);
  }, beforeSvgId, { timeout: 20000 });

  // 13. App download upsell prompts are hidden while non-upsell buttons stay visible
  assert.equal(await page.locator('#upsell-banner').isVisible(), false);
  assert.equal(await page.locator('#upsell-btn').isVisible(), false);
  assert.equal(await page.locator('#upsell-only-container').isVisible(), false);
  assert.equal(await page.locator('#desktop-upsell-btn').isVisible(), false);
  assert.equal(await page.locator('#mixed-container').isVisible(), true);
  assert.equal(await page.locator('#keep-btn').isVisible(), true);

  // 14. Desktop browser keeps its own UA and does not install mobile DNR override rule
  const desktopWorker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker', { timeout: 10000 });
  const desktopRules = await desktopWorker.evaluate(() => chrome.declarativeNetRequest.getDynamicRules());
  assert.equal(desktopRules.length, 0);

  // 15. Mobile browser context receives desktop navigator.userAgent & DNR header override while keeping mobile viewport
  const mobileProfile = await mkdtemp(join(tmpdir(), 'gmr-mobile-test-'));
  const mobileUa = 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/135.0.0.0 Mobile Safari/537.36';
  let mobileContext;
  try {
    mobileContext = await chromium.launchPersistentContext(mobileProfile, {
      ...launchOptions,
      args: [...launchOptions.args, `--user-agent=${mobileUa}`],
      viewport: { width: 412, height: 915 },
      userAgent: mobileUa,
    });
    const mobileWorker = mobileContext.serviceWorkers()[0] || await mobileContext.waitForEvent('serviceworker', { timeout: 10000 });
    await mobileWorker.evaluate(async () => {
      for (let i = 0; i < 40; i++) {
        const rules = await chrome.declarativeNetRequest.getDynamicRules();
        if (rules.length > 0) return;
        await new Promise(r => setTimeout(r, 50));
      }
    });
    const mobileRules = await mobileWorker.evaluate(() => chrome.declarativeNetRequest.getDynamicRules());
    assert.equal(mobileRules.length, 1);
    assert.equal(mobileRules[0].action.type, 'modifyHeaders');
    assert.equal(mobileRules[0].condition.urlFilter, '||gemini.google.com/');
    await mobileContext.route('https://gemini.google.com/app/gmr-mobile-test', route => route.fulfill({
      contentType: 'text/html; charset=utf-8',
      body: '<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><p>Mobile test</p></body></html>'
    }));
    const mobilePage = await mobileContext.newPage();
    await mobilePage.goto('https://gemini.google.com/app/gmr-mobile-test');
    const mobileEnv = await mobilePage.evaluate(() => ({
      ua: navigator.userAgent,
      platform: navigator.platform,
      mobileFlag: navigator.userAgentData ? navigator.userAgentData.mobile : false,
      innerWidth: window.innerWidth,
    }));
    assert.match(mobileEnv.ua, /X11; Linux x86_64/);
    assert.doesNotMatch(mobileEnv.ua, /Android|Mobile/);
    assert.equal(mobileEnv.platform, 'Linux x86_64');
    assert.equal(mobileEnv.mobileFlag, false);
    assert.equal(mobileEnv.innerWidth, 412);
  } finally {
    await mobileContext?.close();
    await rm(mobileProfile, { recursive: true, force: true });
  }

  // 16. Gemini's newer .md-content container (without .markdown), dual-model-response, and streaming <span> token wrappers
  await page.locator('#span-inline + .gmr-markdown ins').waitFor();
  assert.equal(await page.locator('#span-inline + .gmr-markdown ins').textContent(), '挿入トークン');
  assert.equal(await page.locator('#span-inline + .gmr-markdown sup').textContent(), '8');
  assert.equal(await page.locator('#span-inline + .gmr-markdown sub').textContent(), '2');
  assert.equal(await page.locator('#span-deflist + .gmr-markdown dl dt').textContent(), '用語2');
  assert.equal(await page.locator('#span-deflist + .gmr-markdown dl dd').textContent(), 'トークン定義');
  assert.equal(await page.locator('#span-styled-keep').isVisible(), true);
  assert.equal(await page.locator('#span-styled-keep + .gmr-markdown').count(), 0);
  assert.equal(await page.locator('#span-rich-alert + .gmr-markdown .markdown-alert-tip code').textContent(), 'span');
  assert.doesNotMatch(await page.locator('#span-rich-alert + .gmr-markdown').textContent(), /\[!TIP\]/);
  await page.locator('#md-content-mermaid .gmr-diagram-body svg').waitFor({ timeout: 20000 });

  // 17. New React + Base UI + StyleX Gemini Web DOM
  assert.equal(await page.locator('#new-ui-user-p + .gmr-markdown').count(), 0);
  assert.equal(await page.locator('#new-ui-inline + .gmr-markdown ins').textContent(), '新UI挿入');
  assert.equal(await page.locator('#new-ui-inline + .gmr-markdown sup').textContent(), '16');
  const newUiFnRef = page.locator('#new-ui-settled-turn .gmr-markdown a[data-footnote-ref]').first();
  await newUiFnRef.waitFor();
  assert.equal(await newUiFnRef.evaluate(a => Boolean(document.getElementById(a.hash.slice(1)))), true);
  // Confirmation action card inside response turn stays untouched
  assert.equal(await page.locator('#new-ui-card-p + .gmr-markdown').count(), 0);
  assert.equal(await page.locator('#new-ui-confirm-card .gmr-diagram').count(), 0);
  assert.equal(await page.locator('#new-ui-card-pre').isVisible(), true);
  // New UI blockquote alert strips decorative aria-hidden bar and [!NOTE] marker
  assert.equal(await page.locator('#new-ui-alert + .gmr-markdown .markdown-alert-note .markdown-alert-title').textContent(), 'Note');
  assert.equal(await page.locator('#new-ui-alert + .gmr-markdown .markdown-alert-note code').textContent(), 'alert');
  assert.doesNotMatch(await page.locator('#new-ui-alert + .gmr-markdown').textContent(), /\[!NOTE\]/);
  assert.equal(await page.locator('#new-ui-alert + .gmr-markdown .markdown-alert-note > [aria-hidden="true"]').count(), 0);
  // New UI task list item strips decorative SVG bullet and renders checkbox
  assert.equal(await page.locator('#new-ui-task + .gmr-task input:checked').count(), 1);
  assert.equal(await page.locator('#new-ui-task + .gmr-task b').textContent(), 'タスク');
  assert.equal(await page.locator('#new-ui-task + .gmr-task svg').count(), 0);
  // New UI code-block Mermaid renders, mounts header toggle before download button, and toggles cleanly
  await page.locator('#new-ui-mermaid .gmr-diagram-body svg', { hasText: 'Rendered' }).waitFor({ timeout: 20000 });
  const newUiToggle = page.locator('#new-ui-mermaid .gmr-icon-btn');
  assert.equal(await newUiToggle.isVisible(), true);
  await newUiToggle.click();
  assert.equal(await page.locator('#new-ui-mermaid pre').isVisible(), true);
  await newUiToggle.click();
  assert.equal(await page.locator('#new-ui-mermaid pre').isVisible(), false);
  // Non-Mermaid new UI code-block stays untouched
  assert.equal(await page.locator('#new-ui-js .gmr-diagram').count(), 0);
  assert.equal(await page.locator('#new-ui-js pre').isVisible(), true);
  // data-turn-status="streaming" defers Mermaid until "settled"
  assert.equal(await page.locator('#new-ui-streaming-mermaid .gmr-diagram').count(), 0);
  assert.equal(await page.locator('#new-ui-streaming-mermaid pre').isVisible(), true);
  await page.locator('#new-ui-streaming-turn').evaluate(n => n.setAttribute('data-turn-status', 'settled'));
  await page.locator('#new-ui-streaming-mermaid .gmr-diagram-body svg', { hasText: 'SettledOK' }).waitFor({ timeout: 20000 });

  console.log('Browser smoke test passed');
} finally {
  await context?.close();
  await rm(profile, { recursive: true, force: true });
}
