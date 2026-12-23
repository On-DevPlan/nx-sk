// 任务 #164：条目置顶（= 默认条目 / pin）落在目录栏里，正文视图不再出现置顶条。
//
// 钉四件事：
//   1. 正文视图没有 .pinbar（用户原话「正文视图不该出现顶置」）；
//   2. 目录栏每个条目行都有置顶图钉，已置顶那一条常显（.on + aria-pressed）；
//   3. 点行尾图钉 = 写回 settings.defaultEntry（与 CLI / status 同一份），再点取消；刷新仍保持；
//   4. 右键菜单仍能置顶 / 取消置顶，标签说的是置顶。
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
  const child = spawn(process.execPath, [BIN, 'serve', '--port', String(port), '--no-open'], { env, cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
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

async function defaultEntryOf(base) {
  const boot = await (await fetch(`${base}/api/bootstrap`)).json();
  const settings = boot.settings || boot.data?.settings || {};
  return String(settings.defaultEntry || '');
}

const noPlaywright = !(await havePlaywright());
const skip = noPlaywright ? 'playwright-core 未安装' : (chromePath() ? false : '本机没有 Chrome');

test('条目置顶在目录栏：正文无置顶条，行尾图钉切换 defaultEntry', { skip, timeout: 240_000 }, async () => {
  const { chromium } = await import('playwright-core');
  const home = await mkdtemp(join(tmpdir(), 'nx-sk-pin-'));
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const { child, log } = startServer(port, home);
  let browser;
  try {
    await waitUp(base);
    const mk = async (title, parent) => {
      const res = await fetch(`${base}/api/entries`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ title, desc: `${title} 的说明`, ...(parent ? { parent } : {}) }),
      }).then((r) => r.json());
      assert.equal(res.ok, true, JSON.stringify(res));
      return res.data;
    };
    const root = await mk('GO-AI附属', null);
    await mk('子条目甲', root.id);
    const other = await mk('别的条目', null);
    const setRes = await fetch(`${base}/api/settings`, {
      method: 'PATCH', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ set: { defaultEntry: root.id } }),
    }).then((r) => r.json());
    assert.equal(setRes.ok, true, '先置顶根条目');

    browser = await chromium.launch({ executablePath: chromePath(), headless: true });
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto(`${base}/#/entries?entry=${encodeURIComponent(other.id)}`, { waitUntil: 'networkidle' });

    const row = (id) => page.locator(`.sb-tree .sb-row[data-entry-id="${id}"]`);
    await row(other.id).waitFor({ timeout: 15_000 });

    // ① 正文视图不再有置顶条。
    assert.equal(await page.locator('.pinbar').count(), 0, '正文视图不该再出现置顶条（.pinbar）');
    assert.equal(await page.locator('.main .pinbar').count(), 0, 'main 里没有置顶条');

    // ② 目录栏每个条目行都有置顶图钉；已置顶那一条常显。
    const toggles = page.locator('.sb-tree .sb-pin-toggle');
    assert.equal(await toggles.count(), 3, '三个条目各有一颗置顶图钉');
    const rootToggle = row(root.id).locator('.sb-pin-toggle');
    const otherToggle = row(other.id).locator('.sb-pin-toggle');
    assert.ok((await rootToggle.getAttribute('class') || '').includes('on'), '默认条目那一行图钉应常显 .on');
    assert.equal(await rootToggle.getAttribute('aria-pressed'), 'true');
    assert.equal(await page.locator('.sb-tree .sb-pin-toggle.on').count(), 1, '只有默认条目处于置顶态');
    const svgBox = await rootToggle.locator('svg').evaluate((el) => {
      const r = el.getBoundingClientRect();
      return [r.width, r.height];
    });
    assert.deepEqual(svgBox, [14, 14], '图钉图标按 md(14px) 渲染');

    // 点非当前条目的图钉只切置顶，不该把当前打开的条目跳走（stopPropagation）。
    const child = await (async () => {
      const boot = await (await fetch(`${base}/api/bootstrap`)).json();
      const tree = boot.tree || boot.data?.tree || [];
      return tree.find((n) => n.title === '子条目甲');
    })();
    assert.ok(child?.id, '应能在树里找到子条目');
    await row(child.id).hover();
    await row(child.id).locator('.sb-pin-toggle').click();
    await page.waitForFunction(
      (id) => document.querySelector(`.sb-row[data-entry-id="${id}"] .sb-pin-toggle.on`) !== null,
      child.id,
      { timeout: 10_000 },
    );
    assert.equal(await defaultEntryOf(base), child.id, '点子条目图钉应置顶该子条目');
    assert.match(page.url(), new RegExp(`entry=${other.id}`), '点置顶图钉不该跳转当前条目');

    // ③ 点「别的条目」行尾图钉 → 置顶转移；写回的是同一个 settings.defaultEntry。
    await row(other.id).hover();
    await otherToggle.click();
    await page.waitForFunction(
      (id) => document.querySelector(`.sb-row[data-entry-id="${id}"] .sb-pin-toggle.on`) !== null,
      other.id,
      { timeout: 10_000 },
    );
    assert.equal(await defaultEntryOf(base), other.id, '点图钉应把 defaultEntry 写到该条目');
    assert.equal(await page.locator('.sb-tree .sb-pin-toggle.on').count(), 1, '置顶只保留一条');
    assert.equal(await rootToggle.getAttribute('aria-pressed'), 'false');

    // 刷新后置顶仍在（是落盘的设置，不是前端临时状态）。
    await page.reload({ waitUntil: 'networkidle' });
    await row(other.id).waitFor({ timeout: 15_000 });
    assert.ok((await row(other.id).locator('.sb-pin-toggle').getAttribute('class') || '').includes('on'), '刷新后置顶应保持');
    assert.equal(await page.locator('.pinbar').count(), 0, '刷新后正文仍无置顶条');

    // ④ 再点一次取消置顶。
    await row(other.id).hover();
    await row(other.id).locator('.sb-pin-toggle').click();
    await page.waitForFunction(
      () => document.querySelectorAll('.sb-tree .sb-pin-toggle.on').length === 0,
      null,
      { timeout: 10_000 },
    );
    assert.equal(await defaultEntryOf(base), '', '再点图钉应清空 defaultEntry');
    assert.equal(await row(other.id).locator('.sb-pin-toggle').getAttribute('aria-pressed'), 'false');

    // ⑤ 右键菜单仍能置顶（标签用「置顶」口径）。
    await row(root.id).click({ button: 'right' });
    const pinItem = page.locator('.ant-dropdown-menu-item').filter({ hasText: '置顶（设为默认条目）' }).first();
    await pinItem.waitFor({ timeout: 10_000 });
    await pinItem.click();
    await page.waitForFunction(
      (id) => document.querySelector(`.sb-row[data-entry-id="${id}"] .sb-pin-toggle.on`) !== null,
      root.id,
      { timeout: 10_000 },
    );
    assert.equal(await defaultEntryOf(base), root.id, '右键菜单置顶也要写回 defaultEntry');

    assert.deepEqual(errors, [], `浏览器报错：${errors.join(' | ')}`);
  } catch (e) {
    throw new Error(`${e?.message || e}\n服务端日志:\n${log.join('')}`);
  } finally {
    if (browser) await browser.close();
    child.kill();
  }
});
