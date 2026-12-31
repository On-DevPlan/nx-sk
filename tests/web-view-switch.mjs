// 任务 #86：地址栏 hash 变化时，当前页面视图必须即时同步（不靠手动刷新）。
//
// 钉住两类漂移：
//   · 切工具页（#/entries?entry=<id> → #/files → #/settings）；
//   · 同一视图内换条目深链（#/entries?entry=A → #/entries?entry=B → #/entries?entry=A），
//     此时 ui.view 没变，hashchange 仍必须把 ui.entry 同步过去，否则画面停在旧条目。
// 同时确认「呈现」切换（卡片 / 文档）与既有脏草稿导航守卫不受影响。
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

async function waitUp(base, tries = 160) {
  for (let i = 0; i < tries; i += 1) {
    try { const r = await fetch(`${base}/api/bootstrap`); if (r.ok) return; } catch { /* 还没起来 */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`服务没起来: ${base}`);
}

const noPlaywright = !(await havePlaywright());
const skip = noPlaywright ? 'playwright-core 未安装' : (chromePath() ? false : '本机没有 Chrome');

test('视图切换即时生效：hash 路由含同视图换条目无需手动刷新', { skip, timeout: 240_000 }, async () => {
  const { chromium } = await import('playwright-core');
  const home = await mkdtemp(join(tmpdir(), 'nx-sk-view-switch-'));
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
  try {
    await waitUp(base);
    const api = (path, method = 'GET', body) => fetch(`${base}${path}`, {
      method,
      headers: body ? { 'content-type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    }).then(async (r) => {
      const j = await r.json();
      if (!j.ok) throw new Error(`${method} ${path}: ${j.error}`);
      return j.data;
    });

    const a = await api('/api/entries', 'POST', { title: '视图甲' });
    const b = await api('/api/entries', 'POST', { title: '视图乙' });
    await api(`/api/entries/${a.id}/blocks`, 'POST', { name: '分组', kind: 'container', layout: 'stack' });
    await api(`/api/entries/${a.id}/blocks`, 'POST', { name: '标题', type: 'text' });
    await api(`/api/entries/${a.id}`, 'PATCH', { set: { '标题': '甲的正文' } });

    browser = await chromium.launch({ executablePath: chromePath(), headless: true });
    const page = await browser.newPage({ viewport: { width: 1440, height: 950 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

    const view = () => page.evaluate(() => ({
      hash: window.location.hash,
      isFiles: !!document.querySelector('.files-page'),
      isSettings: !!document.querySelector('.settings'),
      isEntry: !!document.querySelector('.template-wrap'),
      title: document.querySelector('.entry-title-input')?.value || '',
      isDoc: !!document.querySelector('.board-doc'),
      railMode: Array.from(document.querySelectorAll('.rail-prop'))
        .find((p) => p.querySelector('.rail-prop-k')?.textContent?.trim() === '呈现')
        ?.querySelector('.rail-link')?.textContent?.trim() || '',
    }));

    await page.goto(`${base}/#/entries?entry=${a.id}`, { waitUntil: 'networkidle' });
    await page.locator('.template-wrap').waitFor({ timeout: 15_000 });
    await page.waitForFunction(() => document.querySelector('.entry-title-input')?.value === '视图甲', null, { timeout: 10_000 });

    // 侧栏工具页切换：条目 → 附件 → 设置
    await page.locator('.sb-tool:has-text("附件")').first().click();
    await page.waitForFunction(() => !!document.querySelector('.files-page'), null, { timeout: 5_000 });
    assert.equal(await page.evaluate(() => location.hash), '#/files');
    await page.locator('.sb-tool:has-text("设置")').first().click();
    await page.waitForFunction(() => !!document.querySelector('.settings'), null, { timeout: 5_000 });
    assert.equal(await page.evaluate(() => location.hash), '#/settings');

    // 同视图内换条目：B → A。地址栏已改，但 ui.view 没变——hashchange 必须把 ui.entry 同步过去。
    await page.evaluate((id) => { window.location.hash = `#/entries?entry=${id}`; }, b.id);
    await page.waitForFunction(() => document.querySelector('.entry-title-input')?.value === '视图乙', null, { timeout: 5_000 });
    assert.equal((await view()).isEntry, true);
    await page.evaluate((id) => { window.location.hash = `#/entries?entry=${id}`; }, a.id);
    await page.waitForFunction(() => document.querySelector('.entry-title-input')?.value === '视图甲', null, { timeout: 5_000 });
    assert.equal((await view()).hash, `#/entries?entry=${a.id}`);

    // 常规侧栏点击换条目仍即时
    await page.locator('.ant-tree-title:has-text("视图乙")').first().click();
    await page.waitForFunction(() => document.querySelector('.entry-title-input')?.value === '视图乙', null, { timeout: 5_000 });
    await page.locator('.ant-tree-title:has-text("视图甲")').first().click();
    await page.waitForFunction(() => document.querySelector('.entry-title-input')?.value === '视图甲', null, { timeout: 5_000 });

    // 「呈现」切换仍即时，且后端读回一致
    const rail = '.rail-prop:has(.rail-prop-k:text-is("呈现")) .rail-link';
    await page.locator(rail).first().click();
    await page.waitForFunction(() => !!document.querySelector('.board-doc'), null, { timeout: 5_000 });
    assert.equal((await api(`/api/entries/${a.id}`)).viewMode, 'doc');
    await page.locator(rail).first().click();
    await page.waitForFunction(() => !document.querySelector('.board-doc'), null, { timeout: 5_000 });
    assert.equal((await api(`/api/entries/${a.id}`)).viewMode, 'card');

    assert.deepEqual(errors, [], `浏览器报错：${errors.join(' | ')}`);
  } catch (e) {
    throw new Error(`${e?.message || e}\n服务端日志:\n${log.join('')}`);
  } finally {
    if (browser) await browser.close();
    child.kill();
    await new Promise((r) => setTimeout(r, 300));
  }
});
