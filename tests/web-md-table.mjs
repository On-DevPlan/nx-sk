// 任务 #162：md 字段实时编辑器里的 GFM 表格要**真的渲染成表格**，并且点一下能改。
//
// 用户原话：「md的表格的实时预览+编辑有问题 没渲染表格」（截图里表格是 `| 变量 | … |` 的
// 原始竖线文本 + `| --- |` 分隔行）。这里钉住：
//   · 光标不在表格里时，整块是一个真 `<table>`：表头 / 表体 / 对齐 / 行内代码、粗体、
//     删除线、链接都按排版显示，分隔行与竖线不再出现；
//   · 点某个单元格 → 整张表露出 markdown 源码并把该格源码选中；直接打字替换该格；
//   · 光标移出表格 → 重新收成渲染后的表格，改的值不丢；
//   · 保存后新值落库；文档模式仍渲染表格（阅读级字号）；全程零浏览器报错。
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

async function waitUp(base) {
  for (let i = 0; i < 160; i += 1) {
    try { const r = await fetch(`${base}/api/bootstrap`); if (r.ok) return; } catch { /* up soon */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`服务没起来: ${base}`);
}

test('web md 表格：实时预览渲染成真表格 + 点格改源码 + 移出恢复', { skip, timeout: 240_000 }, async () => {
  const { chromium } = await import('playwright-core');
  const home = await mkdtemp(join(tmpdir(), 'nx-sk-md-table-'));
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
    const created = await api('/api/entries', 'POST', { title: 'md 表格用例' });
    const id = created.id;
    await api(`/api/entries/${id}/blocks`, 'POST', { name: '正文', type: 'md' });
    const initial = [
      '说明段落。',
      '',
      '| 变量 | 默认值 | 说明 |',
      '| --- | :---: | ---: |',
      '| `GO_AI` | **粗体** | [文档](https://example.com/a) |',
      '| 第二项 | 旧值 | 尾注 ~~删~~ |',
      '',
      '尾段。',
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
    await page.locator('.md-live .md-live-table table').waitFor({ timeout: 10_000 });

    const rendered = await page.evaluate(() => {
      const root = document.querySelector('.md-live .md-live-table');
      const ths = [...(root?.querySelectorAll('thead th') || [])];
      const trs = [...(root?.querySelectorAll('tbody tr') || [])];
      const firstRow = trs[0];
      const td0 = root?.querySelector('tbody td');
      const cmText = document.querySelector('.md-live .cm-content')?.textContent || '';
      return {
        tables: document.querySelectorAll('.md-live .md-live-table table').length,
        header: ths.map((e) => e.textContent || ''),
        rows: trs.map((tr) => [...tr.querySelectorAll('td')].map((td) => td.textContent || '')),
        alignHead2: ths[1] ? getComputedStyle(ths[1]).textAlign : '',
        alignBody2: firstRow?.children[1] ? getComputedStyle(firstRow.children[1]).textAlign : '',
        alignBody3: firstRow?.children[2] ? getComputedStyle(firstRow.children[2]).textAlign : '',
        border: td0 ? `${getComputedStyle(td0).borderTopWidth} ${getComputedStyle(td0).borderTopStyle}` : '',
        code: root?.querySelector('tbody td code')?.textContent || '',
        strong: root?.querySelector('tbody td strong')?.textContent || '',
        linkHref: root?.querySelector('tbody td a')?.getAttribute('href') || '',
        del: root?.querySelector('tbody td del')?.textContent || '',
        srcLines: document.querySelectorAll('.md-live .cm-md-table-src').length,
        rawDelimiterVisible: cmText.includes('| ---'),
        rawPipesVisible: /^\s*\|/m.test(cmText),
      };
    });
    assert.equal(rendered.tables, 1, '应渲染出一张真 <table>');
    assert.deepEqual(rendered.header, ['变量', '默认值', '说明'], `表头不对：${JSON.stringify(rendered.header)}`);
    assert.deepEqual(rendered.rows, [
      ['GO_AI', '粗体', '文档'],
      ['第二项', '旧值', '尾注 删'],
    ], `表体内容不对：${JSON.stringify(rendered.rows)}`);
    assert.equal(rendered.alignHead2, 'center', `表头列对齐应生效：${rendered.alignHead2}`);
    assert.equal(rendered.alignBody2, 'center', `表体列对齐应生效：${rendered.alignBody2}`);
    assert.equal(rendered.alignBody3, 'right', `表体右对齐应生效：${rendered.alignBody3}`);
    assert.ok(/solid/.test(rendered.border) && !/^0px/.test(rendered.border), `表格应有可见边框：${rendered.border}`);
    assert.equal(rendered.code, 'GO_AI', '单元格行内代码应去掉反引号');
    assert.equal(rendered.strong, '粗体', '单元格粗体应去掉 **');
    assert.equal(rendered.linkHref, 'https://example.com/a', '单元格链接应可点');
    assert.equal(rendered.del, '删', '单元格删除线应去掉 ~~');
    assert.equal(rendered.srcLines, 0, '渲染状态下不该露出表格源码行');
    assert.equal(rendered.rawDelimiterVisible, false, '渲染状态下分隔行 | --- | 不该显示');
    assert.equal(rendered.rawPipesVisible, false, '渲染状态下不该出现原始竖线表格源码');

    // 点「旧值」那一格 → 整张表露出源码 + 该格源码被选中
    const td = page.locator('.md-live .md-live-table tbody td', { hasText: '旧值' }).first();
    const box = await td.boundingBox();
    assert.ok(box && box.width > 0 && box.height > 0, '找不到「旧值」单元格');
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await page.waitForFunction(() => document.querySelectorAll('.md-live .md-live-table table').length === 0
      && document.querySelectorAll('.md-live .cm-md-table-src').length >= 4, null, { timeout: 5_000 });

    const sourceMode = await page.evaluate(() => ({
      srcLines: [...document.querySelectorAll('.md-live .cm-md-table-src')].map((e) => e.textContent || ''),
      selected: window.getSelection()?.toString() || '',
      cmText: document.querySelector('.md-live .cm-content')?.textContent || '',
    }));
    assert.equal(sourceMode.srcLines.length, 4, `点单元格后应露出表头+分隔+两行表体：${JSON.stringify(sourceMode.srcLines)}`);
    assert.ok(sourceMode.srcLines.some((l) => l.includes('| --- | :---: | ---: |')), `源码里应能看到分隔行：${JSON.stringify(sourceMode.srcLines)}`);
    assert.ok(sourceMode.selected.includes('旧值'), `点击后应选中该格源码：${JSON.stringify(sourceMode.selected)}`);

    // 直接打字 = 替换选中的那一格（竖线与其它格不动）
    await page.keyboard.type('新值');
    await page.waitForFunction(() => (document.querySelector('.md-live .cm-content')?.textContent || '').includes('新值'), null, { timeout: 5_000 });
    const edited = await page.evaluate(() => document.querySelector('.md-live .cm-content')?.textContent || '');
    assert.ok(edited.includes('| 第二项 | 新值 | 尾注 ~~删~~ |'), `改字后源码行应只替换那一格：${JSON.stringify(edited)}`);

    // 光标移出表格（到文末尾段）→ 重新收成渲染后的表格，新值生效
    await page.keyboard.press('Control+End');
    await page.waitForFunction(() => document.querySelectorAll('.md-live .md-live-table table').length === 1
      && document.querySelectorAll('.md-live .cm-md-table-src').length === 0, null, { timeout: 5_000 });
    const afterEdit = await page.evaluate(() => ({
      rows: [...document.querySelectorAll('.md-live .md-live-table tbody tr')].map((tr) => [...tr.querySelectorAll('td')].map((td) => td.textContent || '')),
      rawDelimiterVisible: (document.querySelector('.md-live .cm-content')?.textContent || '').includes('| ---'),
    }));
    assert.deepEqual(afterEdit.rows[1], ['第二项', '新值', '尾注 删'], `移出后表格应显示新值：${JSON.stringify(afterEdit.rows)}`);
    assert.equal(afterEdit.rawDelimiterVisible, false, '回到渲染态后分隔行仍应隐藏');

    // 保存落库
    await page.getByRole('button', { name: '保存', exact: true }).click();
    const saved = await waitValue((v) => v.includes('| 第二项 | 新值 | 尾注 ~~删~~ |'));
    assert.ok(saved.includes('| `GO_AI` | **粗体** | [文档](https://example.com/a) |'), '其它行不应被改坏');

    // 文档模式（任务 #216）：md 字段是按钮 → 点开 Peek 里仍是真表格（阅读级字号）
    await api(`/api/entries/${id}`, 'PATCH', { 'view-mode': 'doc' });
    await page.reload({ waitUntil: 'networkidle' });
    const mdBtn = page.locator('.board-doc .doc-peek-btn').first();
    await mdBtn.waitFor({ timeout: 15_000 });
    assert.equal(await page.locator('.board-doc .md-live .cm-content').count(), 0, '文档主层不铺 md 编辑器');
    await mdBtn.click();
    await page.locator('.doc-md-peek .md-live .cm-content').waitFor({ timeout: 15_000 });
    await page.locator('.doc-md-peek .md-live .md-live-table table').waitFor({ timeout: 10_000 });
    const docInfo = await page.evaluate(() => {
      const th = document.querySelector('.doc-md-peek .md-live .md-live-table thead th');
      return {
        tables: document.querySelectorAll('.doc-md-peek .md-live .md-live-table table').length,
        thSize: th ? parseFloat(getComputedStyle(th).fontSize) : 0,
        cell: document.querySelector('.doc-md-peek .md-live .md-live-table tbody tr:nth-child(2) td:nth-child(2)')?.textContent || '',
      };
    });
    assert.equal(docInfo.tables, 1, 'Peek 里应渲染表格');
    assert.ok(docInfo.thSize >= 13.5, `表格应按阅读级字号：${docInfo.thSize}`);
    assert.equal(docInfo.cell, '新值', '表格应显示改后的值');

    assert.deepEqual(errors, [], `浏览器报错：${errors.join(' | ')}`);
  } catch (e) {
    if (!log.length) throw e;
    throw new Error(`${e?.message || e}\n服务端日志:\n${log.join('')}`);
  } finally {
    if (browser) await browser.close();
    child.kill();
  }
});
