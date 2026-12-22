// 任务 #146：全局 Ctrl/⌘+S 归内置保存——不弹浏览器「保存网页（为 HTML）」。
//
// 钉三件事：
//   ① 条目页改完字段按 Ctrl+S：触发与顶栏「保存」同一条保存链（PATCH 落盘、草稿变干净）；
//   ② keydown 被 preventDefault（浏览器默认的保存网页动作被拦掉）；
//   ③ 设置页按 Ctrl+S：触发页面已有的「保存」链（PATCH /api/settings）。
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

test('web Ctrl+S：拦掉浏览器保存网页，触发条目/设置的内置保存', { skip, timeout: 240_000 }, async () => {
  const { chromium } = await import('playwright-core');
  const home = await mkdtemp(join(tmpdir(), 'nx-sk-save-key-'));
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
    const api = (p, method = 'GET', body) => fetch(`${base}${p}`, {
      method, headers: body ? { 'content-type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined,
    }).then(async (r) => { const j = await r.json(); if (!j.ok) throw new Error(`${method} ${p}: ${j.error}`); return j.data; });

    const created = await api('/api/entries', 'POST', { title: 'Ctrl+S 用例' });
    await api(`/api/entries/${created.id}/blocks`, 'POST', { name: '备注', type: 'text' });
    const dump = await api(`/api/entries/${created.id}`);
    const key = dump.structure.find((n) => n.label === '备注')?.key;
    assert.ok(key, 'text 字段没有建出来');

    browser = await chromium.launch({ executablePath: CHROME, headless: true });
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

    await page.goto(`${base}/#/entries?entry=${created.id}`, { waitUntil: 'networkidle' });
    const input = page.locator(`[data-block="${key}"] input[type="text"]`);
    await input.waitFor({ timeout: 15_000 });
    await input.fill('按 Ctrl+S 存下来的内容');
    await page.waitForTimeout(80);
    assert.ok(await page.getByText(/1 处改动未保存/).isVisible(), '改动后应提示未保存');

    // 在 App 的监听器之后挂一个探针，读它有没有 preventDefault。
    await page.evaluate(() => {
      window.__saveKey = { prevented: false, count: 0 };
      window.addEventListener('keydown', (e) => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
          window.__saveKey.count += 1;
          window.__saveKey.prevented = e.defaultPrevented;
        }
      });
    });
    await input.focus();
    const patched = page.waitForResponse((r) => r.request().method() === 'PATCH' && r.url().includes(`/api/entries/${created.id}`), { timeout: 10_000 });
    await page.keyboard.press('Control+s');
    const res = await patched;
    assert.equal(res.status(), 200, 'Ctrl+S 应触发条目 PATCH 保存');
    await page.waitForTimeout(300);

    const probe = await page.evaluate(() => window.__saveKey);
    assert.equal(probe.count, 1, '全局只应响应一次 Ctrl+S');
    assert.equal(probe.prevented, true, 'Ctrl+S 必须 preventDefault（拦掉浏览器保存网页）');
    const saved = await api(`/api/entries/${created.id}`);
    assert.equal(saved.values[key], '按 Ctrl+S 存下来的内容', 'Ctrl+S 应把草稿落到服务端');
    assert.equal(await page.getByText(/处改动未保存/).count(), 0, '保存后不应再显示未保存提示');
    await page.getByText(/已保存 1 处改动/).waitFor({ timeout: 5000 });

    // 设置页：Ctrl+S 走页面已有的保存（PATCH /api/settings）。
    await page.goto(`${base}/#/settings`, { waitUntil: 'networkidle' });
    await page.locator('.settings').waitFor({ timeout: 15_000 });
    const settingsPatched = page.waitForResponse((r) => r.request().method() === 'PATCH' && r.url().includes('/api/settings'), { timeout: 10_000 });
    await page.keyboard.press('Control+s');
    const sres = await settingsPatched;
    assert.equal(sres.status(), 200, 'Ctrl+S 应触达 /api/settings 保存');
    await page.getByText('设置已保存').waitFor({ timeout: 5000 });

    assert.deepEqual(errors, [], `浏览器报错：${errors.join(' | ')}`);
  } catch (e) {
    throw new Error(`${e?.message || e}\n服务端日志:\n${log.join('')}`);
  } finally {
    if (browser) await browser.close();
    child.kill();
  }
});
