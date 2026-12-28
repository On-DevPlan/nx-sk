// 任务 #194：清理旧的「文字」资料（kind: text 归一成任务草稿）——删除要真的落盘。
//
// 钉三件事：
//   1. 老的 text 条目在资料袋里以「任务 · 草稿」列出；
//   2. 点「移除」立刻落盘（不能只改本地草稿：刷新又回来等于删不掉），刷新后确实没了；
//   3. 软删（已删除）从当前清单收进可展开的「已删除 N 条（可找回）」栏，展开后还能找回。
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

async function waitUp(base, tries = 200) {
  for (let i = 0; i < tries; i += 1) {
    try { const r = await fetch(`${base}/api/bootstrap`); if (r.ok) return; } catch { /* 还没起来 */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`服务没起来: ${base}`);
}

const noPlaywright = !(await havePlaywright());
const skip = noPlaywright ? 'playwright-core 未安装' : (chromePath() ? false : '本机没有 Chrome');

test('source 清理：移除旧文字立刻落盘、软删收进可找回栏', { skip, timeout: 240_000 }, async () => {
  const { chromium } = await import('playwright-core');
  const home = await mkdtemp(join(tmpdir(), 'nx-sk-src-remove-'));
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const env = { ...process.env, NX_SK_HOME: home, NX_SK_STORE_DB: join(home, 'nxsk.db') };
  delete env.NX_SK_PASSPHRASE;
  const child = spawn(process.execPath, [BIN, 'serve', '--port', String(port), '--no-open'], {
    env, cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'],
  });
  const log = [];
  child.stdout.on('data', (c) => log.push(String(c)));
  child.stderr.on('data', (c) => log.push(String(c)));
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
  let sourceKey = '';
  const readSource = async (id) => {
    const got = await api(`/api/entries/${encodeURIComponent(id)}`);
    const def = (got.entryFields || []).find((f) => f.type === 'source');
    assert.ok(def, '条目应自带 source 字段');
    return { key: def.key, items: got.values[def.key] || [] };
  };

  try {
    await waitUp(base);
    const created = await api('/api/entries', 'POST', { title: '旧文字清理', desc: '任务 #194' });
    const id = created.id;
    const got0 = await api(`/api/entries/${encodeURIComponent(id)}`);
    sourceKey = (got0.entryFields || []).find((f) => f.type === 'source').key;
    // 造两条旧形态的文字资料（老 UI 的「文字」区块）。
    await api(`/api/entries/${encodeURIComponent(id)}`, 'PATCH', {
      set: {
        [sourceKey]: [
          { id: 's_old1', kind: 'text', name: '旧文字一', text: '这是一段之前产生的文本', addedAt: '2026-12-20T10:00:00.000Z' },
          { id: 's_old2', kind: 'text', name: '旧文字二', text: '第二段旧文本', addedAt: '2026-12-21T10:00:00.000Z' },
        ],
      },
    });

    browser = await chromium.launch({ executablePath: chromePath(), headless: true });
    const page = await browser.newPage({ viewport: { width: 1440, height: 950 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    const openDrawer = async () => {
      await page.goto(`${base}/#/entries?entry=${encodeURIComponent(id)}`, { waitUntil: 'networkidle' });
      await page.locator('.source-field .src-composer .source-strip').waitFor({ timeout: 15_000 });
      await page.locator('.source-field .src-composer .source-strip').click();
      await page.locator('.source-drawer').waitFor({ timeout: 10_000 });
    };
    await openDrawer();

    // ① 旧文字以「任务 · 草稿」列出（只读兼容后的形态）。
    await page.locator('.source-drawer .source-item').first().waitFor({ timeout: 10_000 });
    const listText = (await page.locator('.source-drawer .source-items').innerText()).replace(/\s+/g, ' ');
    assert.match(listText, /旧文字一.*?草稿/, `旧文字应显示为任务草稿：${listText}`);
    assert.match(listText, /旧文字二/);

    // ② 点「移除」立刻落盘：服务端马上少一条，刷新后也不会回来。
    await page.locator('.source-drawer .source-item').filter({ hasText: '旧文字一' }).first().click();
    await page.locator('.source-view-head button[aria-label="移除"]').click();
    await page.waitForFunction(
      () => ![...document.querySelectorAll('.source-drawer .source-items .source-item')].some((n) => /旧文字一/.test(n.textContent || '')),
      null,
      { timeout: 10_000 },
    );
    let src = await readSource(id);
    assert.equal(src.items.some((x) => x.id === 's_old1'), false, '移除应立即落盘（服务端不再有 s_old1）');
    assert.equal(src.items.length, 1, '袋里应只剩 1 条');

    // 刷新页面重新打开资料袋：被移除的那条不该回来。
    await openDrawer();
    await page.locator('.source-drawer .source-item').first().waitFor({ timeout: 10_000 });
    const afterReload = (await page.locator('.source-drawer .source-items').innerText()).replace(/\s+/g, ' ');
    assert.match(afterReload, /旧文字二/);
    assert.doesNotMatch(afterReload, /旧文字一/, '刷新后已移除的条目不能再出现');

    // ③ 软删（任务面板「删除」）：从当前清单收进「已删除 N 条（可找回）」栏，刷新后仍能找回。
    await page.locator('.source-drawer .source-item').filter({ hasText: '旧文字二' }).first().click();
    await page.getByRole('button', { name: '删除（软删，可找回）' }).click();
    await page.waitForFunction(
      () => /已删除的 1 条/.test(document.querySelector('.source-drawer .source-items')?.textContent || ''),
      null,
      { timeout: 10_000 },
    );
    assert.equal(
      await page.locator('.source-drawer .source-item:not(.old)').count(),
      0,
      '软删的条目不再混在当前清单里',
    );
    src = await readSource(id);
    assert.equal(src.items.find((x) => x.id === 's_old2').status, 'deleted', '软删状态应落盘');

    await openDrawer();
    await page.locator('.source-drawer .source-old-toggle').filter({ hasText: '已删除的 1 条（可找回）' }).click();
    await page.locator('.source-drawer .source-item.old').filter({ hasText: '旧文字二' }).click();
    await page.getByRole('button', { name: '改回待领取' }).click();
    await page.waitForFunction(
      () => [...document.querySelectorAll('.source-drawer .source-item:not(.old)')].some((n) => /旧文字二/.test(n.textContent || '')),
      null,
      { timeout: 10_000 },
    );
    src = await readSource(id);
    assert.equal(src.items.find((x) => x.id === 's_old2').status, 'pending', '软删找回为待领取');

    assert.deepEqual(errors, [], `浏览器报错：${errors.join(' | ')}`);
  } catch (e) {
    throw new Error(`${e?.message || e}\n服务端日志:\n${log.join('')}`);
  } finally {
    if (browser) await browser.close();
    child.kill();
  }
});
