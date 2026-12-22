// 任务 #150：条目头收口——标题高度回到单行高度，已移除字段不再常驻主页面。
//
// 用户口径（附图）：顶部「名称 / desc / ＋添加字段 / 已从本条目移除：文本1 恢复 …」很乱，
// 标题 textarea 被全局 min-height(56px) + resize 把手撑成一大块，已移除字段又一直挂在
// 标题下方。现在：① 标题按内容自适应、单行高度 32px；② 主页面不再渲染移除条，
// 恢复入口收进「更多 → 恢复已移除字段」，弹窗里照常可恢复（值一直在）。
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

function chromePath() {
  const fromEnv = process.env.NX_SK_CHROME;
  if (fromEnv && existsSync(fromEnv)) return fromEnv;
  const cands = process.platform === 'win32'
    ? ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe']
    : ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'];
  return cands.find((p) => existsSync(p)) || null;
}

async function havePlaywright() {
  try { await import('playwright-core'); return true; } catch { return false; }
}

function startServer(port, home) {
  const env = { ...process.env, NX_SK_HOME: home, NX_SK_STORE_DB: join(home, 'nxsk.db') };
  delete env.NX_SK_PASSPHRASE;
  const child = spawn(process.execPath, [BIN, 'serve', '--port', String(port), '--no-open'], {
    env, cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'],
  });
  const log = [];
  child.stdout.on('data', (c) => log.push(String(c)));
  child.stderr.on('data', (c) => log.push(String(c)));
  return { child, log };
}

async function waitUp(base, tries = 200) {
  for (let i = 0; i < tries; i += 1) {
    try { const r = await fetch(`${base}/api/bootstrap`); if (r.ok) return; } catch { /* 还没起来 */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`服务没起来: ${base}`);
}

const noPlaywright = !(await havePlaywright());
const skip = noPlaywright ? 'playwright-core 未安装' : (chromePath() ? false : '本机没有 Chrome');

test('条目头收口：标题高度正确，已移除字段不常驻，恢复走「更多」弹窗', { skip, timeout: 240_000 }, async () => {
  const { chromium } = await import('playwright-core');
  const home = await mkdtemp(join(tmpdir(), 'nx-sk-detached-'));
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const { child, log } = startServer(port, home);
  let browser;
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
    const created = await api('/api/entries', 'POST', { title: '条目头用例' });
    const added = await api(`/api/entries/${created.id}/blocks`, 'POST', { name: '文本 1', type: 'text', value: '初值' });
    const key = added.added.key;
    await api(`/api/entries/${created.id}/blocks/${encodeURIComponent(key)}`, 'DELETE');
    const afterRemove = await api(`/api/entries/${created.id}`);
    assert.equal(afterRemove.detachedFields.length, 1, '夹具：字段应已脱离');

    browser = await chromium.launch({ executablePath: chromePath(), headless: true });
    const page = await browser.newPage({ viewport: { width: 1360, height: 900 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto(`${base}/#/entries`, { waitUntil: 'networkidle' });
    await page.locator('.sb-tree .sb-row').filter({ hasText: '条目头用例' }).first().click();
    await page.waitForSelector('.entry-title-input', { timeout: 15_000 });

    // ① 标题不再是 56px 的大框，单行状态高度为 32px，且没有 resize 把手。
    const title = await page.locator('.entry-title-input').evaluate((el) => {
      const cs = getComputedStyle(el);
      return { h: el.getBoundingClientRect().height, minH: cs.minHeight, resize: cs.resize };
    });
    assert.equal(title.minH, '0px', '全局 textarea min-height 不该再撑高标题');
    assert.equal(title.resize, 'none', '标题不该带拖拽把手');
    assert.ok(title.h >= 28 && title.h <= 36, `单行标题高度应接近 32px，实际 ${title.h}`);

    // ② 主页面没有常驻的「已从本条目移除」管理条。
    assert.equal(await page.locator('.detached-bar').count(), 0, '主页面不该再有 detached-bar');
    assert.equal(await page.getByText('已从本条目移除').count(), 0, '主页面不该常驻已移除字段文案');

    // ③ 恢复入口在「更多」菜单里，点开盘窗恢复后字段原样回来、弹窗自动收起。
    await page.getByRole('button', { name: '更多条目操作' }).click();
    const restoreEntry = page.getByRole('menuitem', { name: /恢复已移除字段（1）/ });
    await restoreEntry.waitFor({ timeout: 5_000 });
    await restoreEntry.click();
    const dialog = page.locator('.dialog');
    await dialog.waitFor({ timeout: 5_000 });
    assert.match(await dialog.innerText(), /已移除字段（1）/);
    await dialog.getByRole('button', { name: '恢复', exact: true }).click();
    await dialog.waitFor({ state: 'detached', timeout: 10_000 });

    const restored = await api(`/api/entries/${created.id}`);
    assert.equal(restored.detachedFields.length, 0, '恢复后不再有脱离字段');
    assert.ok(restored.structure.some((n) => n.label === '文本 1'), '字段回到结构树');
    assert.equal(restored.values[key], '初值', '值原样回来');
    assert.deepEqual(errors, [], `浏览器报错：${errors.join(' | ')}`);
  } catch (e) {
    throw new Error(`${e?.message || e}\n服务端日志:\n${log.join('')}`);
  } finally {
    if (browser) await browser.close();
    child.kill();
  }
});
