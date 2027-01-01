// 任务 #91：artifact（AI 回答字段化）真机回归。
// 覆盖：空态 → 载入示例 → 保存 → 刷新 → Peek 打开/关闭 → 30+ block 渲染 → 未知 type 兜底不崩 → 删除归档。
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const BIN = join(ROOT, 'bin', 'nx-sk.mjs');
const CHROME = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe']
  .find((p) => existsSync(p));
const skip = !CHROME ? '本机没有 Chrome（用 NX_SK_CHROME 指定）' : false;

async function waitUp(base) {
  for (let i = 0; i < 160; i += 1) {
    try { const r = await fetch(`${base}/api/bootstrap`); if (r.ok) return; } catch { /* up soon */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`服务没起来: ${base}`);
}

test('web artifact：字段化回答在主页只留摘要，详情全在 Peek', { skip, timeout: 240_000 }, async () => {
  const { chromium } = await import('playwright-core');
  const home = await mkdtemp(join(tmpdir(), 'nx-sk-artifact-'));
  const port = 8180 + Math.floor(Math.random() * 19);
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
      method,
      headers: body ? { 'content-type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    }).then(async (r) => { const j = await r.json(); if (!j.ok) throw new Error(`${method} ${path}: ${j.error}`); return j.data; });

    const created = await api('/api/entries', 'POST', { title: 'Artifact 用例', 'view-mode': 'doc' });
    await api(`/api/entries/${created.id}/blocks`, 'POST', { name: 'artifact', type: 'artifact' });
    // v16：字段 key 由系统生成（哈希），按名称取 key。
    const artifactKey = async () => (await api(`/api/entries/${created.id}`)).structure.find((n) => n.label === 'artifact')?.key;
    const K = await artifactKey();
    browser = await chromium.launch({ executablePath: CHROME, headless: true });
    const page = await browser.newPage({ viewport: { width: 1440, height: 950 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto(`${base}/#/entries?entry=${created.id}`, { waitUntil: 'networkidle' });
    // 任务 #216：空态重字段在文档正文里先是一个按钮，点开才是控件本体（含「载入示例」）。
    await page.locator('.doc-peek-btn').filter({ hasText: 'artifact' }).click();
    await page.locator('.art-empty').waitFor({ timeout: 15_000 });

    // 空态：1 次点击载入示例（写入 draft 并打开 Peek）
    await page.getByRole('button', { name: '载入示例 Artifact' }).click();
    await page.locator('.art-peek').waitFor({ timeout: 15_000 });
    const peek = await page.evaluate(() => ({
      blocks: document.querySelectorAll('.art-block').length,
      types: new Set([...document.querySelectorAll('.art-block')].map((x) => x.getAttribute('data-block-type'))).size,
      title: document.querySelector('.art-peek .peek-head strong')?.textContent,
    }));
    assert.equal(peek.blocks, 35, `block 数不对：${peek.blocks}`);
    assert.equal(peek.types, 30, `字段类型不齐：${peek.types}`);
    assert.equal(peek.title, '把 AI 的回答变成可操作的字段');

    // 1 次点击勾选清单，且状态要随 artifact 落盘（不是 Peek 内的临时 state）
    await page.locator('.art-check-row:not(.on)').first().click();
    await page.waitForTimeout(120);

    // 保存到服务端（先关 Peek，侧边 Peek 不遮正文但会盖住右上保存按钮）
    await page.keyboard.press('Escape');
    await page.locator('.art-peek').waitFor({ state: 'detached', timeout: 5000 });
    await page.getByRole('button', { name: '保存', exact: true }).click();
    await page.waitForTimeout(900);
    const saved = await api(`/api/entries/${created.id}`);
    assert.equal(saved.values[K].title, '把 AI 的回答变成可操作的字段');
    assert.equal(saved.values[K].fields.length, 35);
    const savedChecks = saved.values[K].fields.find((f) => f.type === 'checklist');
    assert.ok(savedChecks && savedChecks.items.filter((x) => x.checked).length >= 3, '清单勾选没有随 artifact 落盘');

    // 主页只剩摘要 chip；点击 chip 再打开
    assert.equal(await page.locator('.art-chip').isVisible(), true);
    await page.locator('.art-chip').click();
    await page.locator('.art-peek').waitFor({ timeout: 5000 });

    // 未知 block type 降级，不白屏
    await api(`/api/entries/${created.id}`, 'PATCH', { set: { artifact: { v: 1, title: '未知块', fields: [{ type: 'no_such_block', id: 'x', text: '兜底文本' }] } } });
    // Peek 子页现在有深链路由：先关掉再刷新，避免刷新后自动重开盖住入口卡。
    await page.keyboard.press('Escape');
    await page.locator('.art-peek').waitFor({ state: 'detached', timeout: 5000 });
    await page.reload({ waitUntil: 'networkidle' });
    await page.locator('.art-chip').waitFor({ timeout: 15_000 });
    await page.locator('.art-chip').click();
    await page.locator('.art-unknown').waitFor({ timeout: 5000 });
    assert.ok((await page.locator('.art-unknown').innerText()).includes('no_such_block'));

    // card 模式同样只露摘要卡，点卡仍进 Peek
    await api(`/api/entries/${created.id}`, 'PATCH', { 'view-mode': 'card' });
    await page.keyboard.press('Escape');
    await page.locator('.art-peek').waitFor({ state: 'detached', timeout: 5000 });
    await page.reload({ waitUntil: 'networkidle' });
    await page.locator('.art-chip').waitFor({ timeout: 15_000 });
    await page.locator('.art-chip').click();
    await page.locator('.art-peek').waitFor({ timeout: 5000 });
    await page.keyboard.press('Escape');
    await page.locator('.art-peek').waitFor({ state: 'detached', timeout: 5000 });

    // 390 窄屏：side Peek 必须按 86vw 铺开，不能沿用桌面的 62% 分栏
    await page.setViewportSize({ width: 390, height: 844 });
    await page.reload({ waitUntil: 'networkidle' });
    await page.locator('.art-chip').waitFor({ timeout: 15_000 });
    await page.locator('.art-chip').click();
    await page.locator('.art-peek').waitFor({ timeout: 5000 });
    const narrowW = await page.locator('.art-peek').evaluate((el) => el.getBoundingClientRect().width);
    assert.ok(narrowW >= 390 * 0.8, `窄屏 Peek 太窄：${narrowW}px`);

    // 删除字段块 → 结构归档，不再渲染
    await api(`/api/entries/${created.id}/blocks/${K}`, 'DELETE');
    const after = await api(`/api/entries/${created.id}`);
    assert.equal(after.structure.some((n) => n.label === 'artifact'), false);
    assert.deepEqual(errors, [], `浏览器报错：${errors.join(' | ')}`);
  } catch (e) {
    throw new Error(`${e?.message || e}\n服务端日志:\n${log.join('')}`);
  } finally {
    if (browser) await browser.close();
    child.kill();
  }
});
