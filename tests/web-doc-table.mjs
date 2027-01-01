// `table` 字段的文档模式口径（任务 #216 · owner 要求 #7）：它是**多维表格**，不是 md 表格。
//
// 钉三件事：
//   ① 文档视图里保留自己的表格控件（`.tablefield`），不退化成一个 Peek 按钮；
//   ② 卡片视图里它**不参与**只读 md 合并（是 run 的硬边界），自己仍是可编辑的表格；
//   ③ 文档视图里就地改单元格 → 保存后回读一致（证明它在文档里真的能编辑，不是只读展示）。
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
const CHROME = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe'].find((p) => existsSync(p));
const skip = !CHROME ? '本机没有 Chrome（用 NX_SK_CHROME 指定）' : false;

async function waitUp(base) {
  for (let i = 0; i < 160; i += 1) {
    try { const r = await fetch(`${base}/api/bootstrap`); if (r.ok) return; } catch { /* up soon */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`服务没起来: ${base}`);
}

const COLS = [
  { key: 'name', label: '名称', type: 'text' },
  { key: 'qty', label: '数量', type: 'number' },
];
const ROWS = [{ name: '甲', qty: 2 }, { name: '乙', qty: 10 }];

test('web 文档 v3：table 是多维表格——文档里保留表格控件、卡片里不并入只读 md', { skip, timeout: 240_000 }, async () => {
  const { chromium } = await import('playwright-core');
  const home = await mkdtemp(join(tmpdir(), 'nx-sk-doc-tbl-'));
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const env = { ...process.env, NX_SK_HOME: home, NX_SK_STORE_DB: join(home, 'nxsk.db') };
  delete env.NX_SK_PASSPHRASE;
  const child = spawn(process.execPath, [BIN, 'serve', '--port', String(port), '--no-open'], { env, cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
  const log = [];
  child.stdout.on('data', (c) => log.push(String(c)));
  child.stderr.on('data', (c) => log.push(String(c)));
  let browser;
  try {
    await waitUp(base);
    const api = (path, method = 'GET', body) => fetch(`${base}${path}`, {
      method, headers: body ? { 'content-type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined,
    }).then(async (r) => { const j = await r.json(); if (!j.ok) throw new Error(`${method} ${path}: ${j.error}`); return j.data; });

    const entry = await api('/api/entries', 'POST', { title: 'table 文档口径', 'view-mode': 'doc' });
    const add = (body) => api(`/api/entries/${entry.id}/blocks`, 'POST', body).then((r) => r.added.key);
    // 表格夹在两段文字之间：卡片视图里它必须把 md 合并切成两段
    const kA = await add({ name: '文本 前', type: 'text', 'doc-style': 'p', value: '表前一句' });
    const kT = await add({ name: '任务表', type: 'table' });
    const kB = await add({ name: '文本 后', type: 'text', 'doc-style': 'p', value: '表后一句' });
    await api(`/api/entries/${entry.id}`, 'PATCH', { set: { [kT]: { columns: COLS, rows: ROWS } } });

    browser = await chromium.launch({ executablePath: CHROME, headless: true });
    const page = await browser.newPage({ viewport: { width: 1440, height: 950 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

    // ① 文档视图：table 块里是自己的表格控件，不是 Peek 按钮
    await page.goto(`${base}/#/entries?entry=${entry.id}`, { waitUntil: 'networkidle' });
    await page.locator('.board-doc.doc-board').waitFor({ timeout: 15_000 });
    const tblBlock = page.locator(`.doc-blk[data-block="${kT}"]`);
    await tblBlock.locator('.tablefield').waitFor({ timeout: 20_000 });
    assert.equal(await tblBlock.locator('.tablefield').count(), 1, '文档视图里 table 应保留自己的表格控件');
    assert.equal(await tblBlock.locator('.doc-peek-btn').count(), 0, 'table 不能被收成一个 Peek 按钮（多维表格要就地编辑）');
    // 单元格值真的渲染出来了
    await page.waitForFunction((key) => {
      const blk = document.querySelector(`.doc-blk[data-block="${key}"]`);
      return !!blk && (blk.textContent || '').includes('乙');
    }, kT, { timeout: 15_000 });

    // ② 就地改一个单元格 → Ctrl+S → 服务端回读
    const firstCell = tblBlock.locator('[data-tbl-table] input[type="text"]').first();
    await firstCell.click();
    await firstCell.fill('甲改');
    await firstCell.press('Enter');
    await page.waitForTimeout(200);
    await page.keyboard.press('Control+s');
    let savedRow = null;
    for (let i = 0; i < 60; i += 1) {
      const v = (await api(`/api/entries/${entry.id}`)).values[kT];
      savedRow = v?.rows?.[0]?.name;
      if (savedRow === '甲改') break;
      await page.waitForTimeout(200);
    }
    assert.equal(savedRow, '甲改', '文档视图里改的单元格要能保存（不是只读展示）');

    // ③ 卡片视图：table 不并入只读 md，而是自己一个可编辑块；两侧文字各自成为一段合并 md
    await api(`/api/entries/${entry.id}`, 'PATCH', { 'view-mode': 'card' });
    await page.reload({ waitUntil: 'networkidle' });
    await page.locator('.board-tree').waitFor({ timeout: 15_000 });
    await page.waitForFunction(() => !!document.querySelector('.board-tree .tablefield'), null, { timeout: 20_000 });
    const card = await page.evaluate((keys) => {
      const merged = [...document.querySelectorAll('.doc-merged')].map((m) => (m.getAttribute('data-merged-keys') || '').split(' '));
      return {
        merged,
        tableBlocks: document.querySelectorAll('.board-tree .tablefield').length,
        // .tablefield 根元素自己就带 data-tbl-table，不能拿它当「里面有表格」的判据；
        // 用「表头 + 输入控件」证明它是可编辑的真实表格（不是只读壳）。
        tableEditable: !!document.querySelector('.board-tree .tablefield .tf-head')
          && document.querySelectorAll('.board-tree .tablefield input').length > 0,
        mergedHasTable: merged.some((ks) => ks.includes(keys.tbl)),
      };
    }, { a: kA, tbl: kT, b: kB });
    assert.equal(card.tableBlocks, 1, '卡片视图里 table 仍是自己的表格块');
    assert.equal(card.tableEditable, true, '卡片里的表格仍可编辑');
    assert.equal(card.mergedHasTable, false, 'table 不能被并进只读 md（它是 run 的硬边界）');
    assert.deepEqual(card.merged, [[kA], [kB]], `两侧文字各自成为一段合并 md（实际 ${JSON.stringify(card.merged)}）`);
    assert.deepEqual(errors, [], `浏览器报错：${errors.join(' | ')}`);
  } catch (e) {
    throw new Error(`${e?.message || e}\n服务端日志:\n${log.join('')}`);
  } finally {
    if (browser) await browser.close();
    child.kill();
  }
});
