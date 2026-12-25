// 任务 #152：内置「原始资料」袋（fill: optional）不该在条目底部单起一条
// 「另有 1 项已标不填、不计入完整度：原始资料」提示——它是暂存区，不是用户回避的字段。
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

test('条目底部提示：内置原始资料袋不单起「已标不填」大块区域', { skip, timeout: 240_000 }, async () => {
  const { chromium } = await import('playwright-core');
  const home = await mkdtemp(join(tmpdir(), 'nx-sk-source-hints-'));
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
  try {
    await waitUp(base);
    // 一条只有内置 source 袋（fill: optional）的条目：没有普通缺失项，也没有真正被标不填的字段。
    const created = await api('/api/entries', 'POST', { title: '原始资料提示用例' });
    const one = await api(`/api/entries/${created.id}`);
    assert.ok(one.excluded.some((m) => m.fill === 'optional'), '夹具：内置原始资料袋应在 excluded 里');
    assert.equal(one.missing.length, 0, '夹具：不该有普通缺失字段');

    browser = await chromium.launch({ executablePath: chromePath(), headless: true });
    const page = await browser.newPage({ viewport: { width: 1360, height: 900 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto(`${base}/#/entries?entry=${created.id}`, { waitUntil: 'networkidle' });
    await page.locator('.entry-title-input').waitFor({ timeout: 15_000 });
    // 用户评审 N03：空 source 在卡片里默认折叠成一行（字段名 +「空」+ 写入），不再铺一台空输入框。
    await page.locator('.source-collapsed').first().waitFor({ timeout: 15_000 });
    assert.equal(await page.locator('.src-composer').count(), 0, '空 source 默认应收成一行，不渲染输入框');
    await page.waitForTimeout(300);

    // ① 只有原始资料袋时，底部不再出现「另有 1 项已标不填」的空旷提示块。
    assert.equal(await page.locator('.entry-hints').count(), 0, '不该为内置原始资料袋单起底部提示块');
    assert.equal(await page.getByText(/已标不填/).count(), 0, '不该出现「已标不填：原始资料」');

    // ② 真有普通未填字段时，底部提示仍照常显示（不误伤 missing）。
    const added = await api(`/api/entries/${created.id}/blocks`, 'POST', { name: '备注', type: 'text' });
    assert.ok(added.added.key);
    await page.reload({ waitUntil: 'networkidle' });
    await page.locator('.entry-hints').waitFor({ timeout: 10_000 });
    assert.match(await page.locator('.entry-hints').innerText(), /还有 1 项没填（不影响使用）：备注/);
    assert.equal(await page.getByText(/已标不填/).count(), 0, '原始资料袋仍不该混进「已标不填」');


    assert.deepEqual(errors, [], `浏览器报错：${errors.join(' | ')}`);
  } catch (e) {
    throw new Error(`${e?.message || e}\n服务端日志:\n${log.join('')}`);
  } finally {
    if (browser) await browser.close();
    child.kill();
  }
});
