// 任务 #159：md 字段正页收成「一个实时编辑面」——不再拆编辑框 + 预览框两块。
//
// 钉住的是用户原话那件事（「实时编辑功能 而不是一个编辑一个预览面板 太分散」）：
//   · 页面上只有一个可编辑面（CodeMirror），没有旧 textarea / .md-preview；
//   · markdown 边写边排版：标题放大、粗体/行内代码带样式，光标不在的行隐藏语法标记；
//   · 待办 `[ ]` 是可点的复选框，点一下写回正文的 `[x]`；
//   · 图片不在当前行时渲染成缩略图（能解析附件 id），点开放大；
//   · 从附件库插入图片落在光标处；
//   · 文档模式下沿用阅读级字号、没有图库与工具条；
//   · 全程零浏览器报错。
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { freePort } from './helpers.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const BIN = join(ROOT, 'bin', 'nx-sk.mjs');
const CHROME = process.env.NX_SK_CHROME && existsSync(process.env.NX_SK_CHROME)
  ? process.env.NX_SK_CHROME
  : ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium']
    .find((p) => existsSync(p));
const skip = !CHROME ? '本机没有 Chrome（用 NX_SK_CHROME 指定）' : false;

const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAFgwJ/lK3vZQAAAABJRU5ErkJggg==';

async function waitUp(base) {
  for (let i = 0; i < 160; i += 1) {
    try { const r = await fetch(`${base}/api/bootstrap`); if (r.ok) return; } catch { /* up soon */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`服务没起来: ${base}`);
}

test('web md 实时编辑：单面编辑 / 边写边排版 / 待办写回 / 图片内联与插入 / 文档模式', { skip, timeout: 240_000 }, async () => {
  const { chromium } = await import('playwright-core');
  const home = await mkdtemp(join(tmpdir(), 'nx-sk-md-live-'));
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const env = { ...process.env, NX_SK_HOME: home, NX_SK_STORE_DB: join(home, 'nxsk.db') };
  delete env.NX_SK_PASSPHRASE;
  const child = spawn(process.execPath, [BIN, 'serve', '--port', String(port), '--no-open'], { env, cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
  const log = [];
  child.stdout.on('data', (c) => log.push(String(c)));
  child.stderr.on('data', (c) => log.push(String(c)));
  let browser;
  let page;

  const api = (path, method = 'GET', body) => fetch(`${base}${path}`, {
    method,
    headers: body ? { 'content-type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  }).then(async (r) => {
    const j = await r.json();
    if (!j.ok) throw new Error(`${method} ${path}: ${j.error}`);
    return j.data;
  });

  try {
    await waitUp(base);
    const att1 = await api('/api/files', 'POST', { content: `data:image/png;base64,${PNG}`, name: '现场一.png' });
    const PNG2 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
    const att2 = await api('/api/files', 'POST', { content: `data:image/png;base64,${PNG2}`, name: '现场二.png' });

    const created = await api('/api/entries', 'POST', { title: 'md 实时编辑用例' });
    const id = created.id;
    await api(`/api/entries/${id}/blocks`, 'POST', { name: '正文', type: 'md' });
    const initial = [
      '开头一段。',
      '',
      '## 背景',
      '',
      '**粗体** 与 `代码`',
      '',
      '- [ ] 待办一',
      '- [x] 待办二',
      '',
      `![现场](${att1.id})`,
    ].join('\n');
    await api(`/api/entries/${id}`, 'PATCH', { set: { 正文: initial } });

    const mdKey = (await api(`/api/entries/${id}`)).structure.find((n) => n.label === '正文')?.key;
    const valueOf = async () => (await api(`/api/entries/${id}`)).values[mdKey];
    const waitValue = async (fn, timeout = 10_000) => {
      const end = Date.now() + timeout;
      let last;
      while (Date.now() < end) {
        try {
          const v = await valueOf();
          if (fn(v)) return v;
        } catch (e) { last = e; }
        await new Promise((r) => setTimeout(r, 150));
      }
      throw last || new Error('等待落库超时');
    };

    browser = await chromium.launch({ executablePath: CHROME, headless: true });
    page = await browser.newPage({ viewport: { width: 1440, height: 950 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(`${m.text()} @ ${m.location().url}`); });

    await page.goto(`${base}/#/entries?entry=${id}`, { waitUntil: 'networkidle' });
    await page.locator('.md-live .cm-content').waitFor({ timeout: 15_000 });

    // 一个编辑面：旧 textarea / 预览框/编辑切换按钮都不该再出现
    const shape = await page.evaluate(() => ({
      editors: document.querySelectorAll('.md-live .cm-content[contenteditable="true"]').length,
      textareas: document.querySelectorAll('.md-field textarea').length,
      previews: document.querySelectorAll('.md-field .md-preview').length,
      h2Count: document.querySelectorAll('.md-live .cm-md-h2').length,
      h2Text: (document.querySelector('.md-live .cm-md-h2')?.textContent || '').trim(),
      h2Size: document.querySelector('.md-live .cm-md-h2')
        ? parseFloat(getComputedStyle(document.querySelector('.md-live .cm-md-h2')).fontSize) : 0,
      bodySize: document.querySelector('.md-live .cm-line')
        ? parseFloat(getComputedStyle(document.querySelector('.md-live .cm-line')).fontSize) : 0,
      strong: document.querySelectorAll('.md-live .cm-md-strong').length,
      code: document.querySelectorAll('.md-live .cm-md-inline-code').length,
      tasks: document.querySelectorAll('.md-live input.md-task').length,
      taskChecked: [...document.querySelectorAll('.md-live input.md-task')].map((el) => el.checked),
      imgs: [...document.querySelectorAll('.md-live img.md-live-img')].map((el) => el.getAttribute('src') || ''),
      toolSelect: !!document.querySelector('.md-field .md-tools select'),
    }));
    assert.equal(shape.editors, 1, '应只有一个实时编辑面');
    assert.equal(shape.textareas, 0, '不该再有独立的编辑 textarea');
    assert.equal(shape.previews, 0, '不该再有独立的预览面板');
    assert.equal(shape.h2Count, 1, '标题行应有 cm-md-h2 排版类');
    assert.equal(shape.h2Text, '背景', `光标不在标题行时应隐藏 ## 标记：${JSON.stringify(shape.h2Text)}`);
    assert.ok(shape.h2Size > shape.bodySize, `标题应比正文大：h2=${shape.h2Size} body=${shape.bodySize}`);
    assert.ok(shape.strong >= 1, '粗体应有实时样式');
    assert.ok(shape.code >= 1, '行内代码应有实时样式');
    assert.equal(shape.tasks, 2, '两条待办应渲染成可点复选框');
    assert.deepEqual(shape.taskChecked, [false, true], '待办勾选状态应与正文一致');
    assert.equal(shape.imgs.length, 1, '不在当前行的图片应内联渲染成缩略图');
    assert.ok(shape.imgs[0].includes(att1.id) || shape.imgs[0].includes('/api/files'), `图片应解析到附件地址：${shape.imgs[0]}`);
    assert.equal(shape.toolSelect, true, '卡片模式应有附件库插入入口');

    // 待办：点一下复选框 = 写回正文那一行（不需要先保存，保存后落库）
    const box = page.locator('.md-live input.md-task').first();
    await box.click();
    await page.waitForFunction(() => document.querySelectorAll('.md-live input.md-task')[0]?.checked === true, null, { timeout: 5_000 });

    // 实时编辑：在末尾敲字，编辑器里立刻出现；保存后落到服务端
    const content = page.locator('.md-live .cm-content');
    await content.click();
    await page.keyboard.press('Control+End');
    await page.keyboard.type('\n\nLIVE-EDIT-159');
    await page.waitForFunction(() => (document.querySelector('.md-live .cm-content')?.textContent || '').includes('LIVE-EDIT-159'), null, { timeout: 5_000 });
    // 光标现在在新增的普通行上；标题行仍未聚焦，隐藏标记仍生效
    assert.equal((await page.locator('.md-live .cm-md-h2').first().textContent()).trim(), '背景');

    // 从附件库插入第二张图到光标处（Ctrl+End 之后）
    await page.keyboard.press('Control+End');
    await page.locator('.md-field .md-tools select').selectOption(att2.id);
    const afterInsert = await page.evaluate(() => document.querySelector('.md-live .cm-content')?.textContent || '');
    assert.ok(afterInsert.includes(`![现场二.png](${att2.id})`), '从附件库插入的图片引用应出现在正文里');

    // 工具栏「插入图片」文件选择：上传后插到光标处（异步链不变）
    await page.locator('.md-field input[type="file"]').setInputFiles({
      name: '上传图.png',
      mimeType: 'image/png',
      buffer: Buffer.from(PNG, 'base64'),
    });
    await page.waitForFunction(
      () => /!\[上传图\.png\]\(f_[a-z0-9]+\)/.test(document.querySelector('.md-live .cm-content')?.textContent || ''),
      null,
      { timeout: 10_000 },
    );

    // Ctrl+V 粘贴截图：剪贴板里有图片 → 上传并在光标处插入引用
    await page.evaluate((b64) => {
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const dt = new DataTransfer();
      dt.items.add(new File([bytes], 'clip.png', { type: 'image/png' }));
      const ev = new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true });
      document.querySelector('.md-live .cm-content')?.dispatchEvent(ev);
    }, PNG);
    await page.waitForFunction(
      () => /!\[clip\.png\]\(f_[a-z0-9]+\)/.test(document.querySelector('.md-live .cm-content')?.textContent || ''),
      null,
      { timeout: 10_000 },
    );

    await page.getByRole('button', { name: '保存', exact: true }).click();
    const saved = await waitValue((v) => v.includes('LIVE-EDIT-159') && v.includes(att2.id)
      && v.includes('- [x] 待办一') && /!\[上传图\.png\]\(f_[a-z0-9]+\)/.test(v)
      && /!\[clip\.png\]\(f_[a-z0-9]+\)/.test(v));
    assert.ok(saved.includes('- [x] 待办一'), `复选框没有写回正文：${saved}`);
    assert.ok(saved.includes('LIVE-EDIT-159'), '新增文字没有落库');
    assert.ok(saved.includes(`![现场二.png](${att2.id})`), '插入的图片引用没有落库');

    // 把光标移走，四处图片引用（初始一张 + 插入两张 + 粘贴一张）都应渲染成内联缩略图
    await content.click();
    await page.keyboard.press('Control+Home');
    await page.waitForFunction(() => document.querySelectorAll('.md-live img.md-live-img').length === 4, null, { timeout: 5_000 });

    // 文档模式（任务 #216）：md 是重字段 → 主层只显示一个按钮，点开 Peek 才是完整编辑面。
    await api(`/api/entries/${id}`, 'PATCH', { 'view-mode': 'doc' });
    await page.reload({ waitUntil: 'networkidle' });
    const mdBtn = page.locator('.board-doc .doc-peek-btn').filter({ hasText: '正文' }).first();
    await mdBtn.waitFor({ timeout: 15_000 });
    const beforeOpen = await page.evaluate(() => ({
      inlineEditors: document.querySelectorAll('.board-doc .md-live .cm-content').length,
      summary: document.querySelector('.board-doc .doc-peek-btn .doc-peek-summary')?.textContent || '',
    }));
    assert.equal(beforeOpen.inlineEditors, 0, '文档主层不再铺开 md 编辑器（重字段 = 按钮）');
    assert.ok(beforeOpen.summary.length > 0, 'md 按钮应带内容摘要');
    await mdBtn.click();
    await page.locator('.doc-md-peek .md-live .cm-content').waitFor({ timeout: 15_000 });
    const docInfo = await page.evaluate(() => {
      const h2 = document.querySelector('.doc-md-peek .md-live .cm-md-h2');
      const gallery = document.querySelector('.doc-md-peek .md-gallery');
      const tools = document.querySelector('.doc-md-peek .md-tools');
      return {
        editors: document.querySelectorAll('.doc-md-peek .md-live .cm-content').length,
        previews: document.querySelectorAll('.doc-md-peek .md-field .md-preview').length,
        h2Size: h2 ? parseFloat(getComputedStyle(h2).fontSize) : 0,
        galleryDisplay: gallery ? getComputedStyle(gallery).display : 'none',
        toolsDisplay: tools ? getComputedStyle(tools).display : 'none',
      };
    });
    assert.equal(docInfo.editors, 1, 'Peek 里应是单编辑面');
    assert.equal(docInfo.previews, 0, '不该有独立预览面板');
    assert.ok(docInfo.h2Size >= 22, `Peek 里的标题应按阅读级放大：${docInfo.h2Size}`);
    assert.notEqual(docInfo.galleryDisplay, 'none', 'Peek 里保留图片图库');
    assert.notEqual(docInfo.toolsDisplay, 'none', 'Peek 里保留 md 工具条');
    await page.keyboard.press('Escape');
    await page.locator('.doc-md-peek').waitFor({ state: 'detached', timeout: 5_000 });

    assert.deepEqual(errors, [], `浏览器报错：${errors.join(' | ')}`);
  } catch (e) {
    if (!log.length) throw e;
    throw new Error(`${e?.message || e}\n服务端日志:\n${log.join('')}`);
  } finally {
    if (browser) await browser.close();
    child.kill();
  }
});
