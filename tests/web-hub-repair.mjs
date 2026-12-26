// 任务 #182：html-hub 深链 `#/entries?entry=<id>&peek=<字段 key>` 直接打开 Peek 画廊并显示内容。
// 回归背景：v17 之后，常驻的旧版本 serve 进程 / 缓存旧前端把紧凑的 html-hub 字段值按 v17 前形状
// 回写（演示丢了 data 链接、风格 slots 为空），真实内容还在同归属的卡片级 long-data 里但字段值
// 与它们断了链——用户打开深链只看到空画廊 / 空编辑器（「无法成功显示」）。
// 这里复现这个存量形状：建好字段后停服，把字段值改成无链接空形状并把版本退回 17；
// 新版本启动跑 v18 修复迁移（按演示名认领归属下同名卡片级长记录），深链应直接显示卡片，
// 点开卡片能读到原始源码并渲染预览。
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { freePort } from './helpers.mjs';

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

function startServe(port, env) {
  const child = spawn(process.execPath, [BIN, 'serve', '--port', String(port), '--no-open'], { env, cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
  const log = [];
  child.stdout.on('data', (c) => log.push(String(c)));
  child.stderr.on('data', (c) => log.push(String(c)));
  return { child, log };
}

async function stopServe(child) {
  if (!child || child.exitCode !== null) return;
  await new Promise((resolve) => {
    child.once('exit', resolve);
    child.kill();
    setTimeout(resolve, 3000);
  });
}

/** 把库里的 html-hub 字段值改回「旧进程回写后的形状」：无 data / sig / historyCount、slots 全空；版本退回 17。 */
function stripHubFieldValue(dbPath, ownerId) {
  const db = new DatabaseSync(dbPath);
  const row = db.prepare('SELECT value FROM field_data WHERE id = ?').get(ownerId);
  const doc = JSON.parse(String(row.value));
  for (const demo of doc.demos) {
    delete demo.data;
    delete demo.sig;
    for (const style of demo.styles) {
      style.slots = { html: '', css: '', js: '' };
      style.history = [];
      delete style.historyCount;
    }
  }
  db.prepare('UPDATE field_data SET value = ? WHERE id = ?').run(JSON.stringify(doc), ownerId);
  db.prepare("UPDATE meta SET value = '17' WHERE key = 'schema_version'").run();
  db.exec('PRAGMA user_version = 17');
  db.close();
}

test('web hub 修复：深链直达 peek，旧形状回写后 v18 迁移认领长记录，画廊卡片可点开显示源码与预览', { skip, timeout: 240_000 }, async () => {
  const { chromium } = await import('playwright-core');
  const home = await mkdtemp(join(tmpdir(), 'nx-sk-hub-repair-'));
  const dbPath = join(home, 'nxsk.db');
  const env = { ...process.env, NX_SK_HOME: home, NX_SK_STORE_DB: dbPath };
  delete env.NX_SK_PASSPHRASE;
  let port = await freePort();
  let base = `http://127.0.0.1:${port}`;
  let serve = startServe(port, env);
  let browser;
  try {
    await waitUp(base);
    const api = (path, method = 'GET', body) => fetch(`${base}${path}`, {
      method, headers: body ? { 'content-type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    }).then(async (r) => { const j = await r.json(); if (!j.ok) throw new Error(`${method} ${path}: ${j.error}`); return j.data; });

    const created = await api('/api/entries', 'POST', { title: '深链显示用例', desc: 'html-hub 深链直达 + v18 修复' });
    await api(`/api/entries/${created.id}/blocks`, 'POST', { name: '原型库', type: 'html-hub' });
    await api('/api/html-hub/demos', 'POST', {
      entry: created.id, field: '原型库', demo: 'login-btn', label: '登录按钮', desc: '登录场景',
      style: 'minimal', tags: 'button,login',
      'code-html': '<button id="hi" type="button">登录</button>',
      'code-css': '#hi{padding:8px 14px}',
    });
    // 再存一版（把旧源码推进编辑历史），修复后 historyCount 应回到 1
    await api('/api/html-hub/code', 'POST', {
      entry: created.id, field: '原型库', demo: 'login-btn', style: 'minimal',
      'code-html': '<button id="hi" type="button">登录中</button>',
    });
    const before = await api(`/api/entries/${created.id}`);
    const fieldKey = before.structure.find((n) => n.label === '原型库').key;
    // 通过 long-data 列表拿到字段值行 id（owner）
    const card = await api(`/api/html-hub/demo?entry=${encodeURIComponent(created.id)}&field=${encodeURIComponent('原型库')}&demo=login-btn&all-styles=1`);
    assert.equal(card.styles[0].slots.html, '<button id="hi" type="button">登录中</button>');
    const longRows = await api('/api/long-data');
    const ownerId = longRows.items[0].fieldDataId;
    assert.match(ownerId, /^d_/);

    // 停服 → 把字段值改成「旧进程回写后的空形状」并把版本退回 17（下次启动触发 v18 修复）
    await stopServe(serve.child);
    stripHubFieldValue(dbPath, ownerId);

    port = await freePort();
    base = `http://127.0.0.1:${port}`;
    serve = startServe(port, env);
    await waitUp(base);

    // v18 修复迁移已跑：字段值重新挂上演示级 data 链接，长记录内容没丢
    const healed = await api(`/api/entries/${created.id}`);
    const demo = healed.values[fieldKey].demos[0];
    assert.match(demo.data, /^long-data:ld_/, 'v18 迁移应把演示与同名卡片级长记录重新连上');
    assert.match(demo.sig, /^[0-9a-f]{12}$/);
    assert.equal(demo.styles[0].historyCount, 1);

    // 用户报的深链：直达字段 Peek，画廊卡片显示占位，点开卡片读到原始源码并渲染预览
    browser = await chromium.launch({ executablePath: CHROME, headless: true });
    const context = await browser.newContext({ viewport: { width: 1440, height: 950 } });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

    await page.goto(`${base}/#/entries?entry=${created.id}&peek=${encodeURIComponent(fieldKey)}`, { waitUntil: 'networkidle' });
    await page.locator('.hub-peek').waitFor({ timeout: 15_000 });
    await page.locator('.hub-gallery').waitFor({ timeout: 10_000 });
    assert.equal(await page.locator('.hub-card').count(), 1, '深链应直接打开画廊并列出卡片');
    assert.equal(await page.locator('.hub-card-title').innerText(), '登录按钮');
    assert.match(await page.locator('.hub-card-preview-placeholder').innerText(), /点击打开查看预览/);
    await page.locator('.hub-card-title').click();
    await page.locator('.hub-editor').waitFor({ timeout: 10_000 });
    await page.waitForFunction(() => (document.querySelector('.hub-code-area')?.value || '') === '<button id="hi" type="button">登录中</button>', null, { timeout: 10_000 });
    const frame = page.locator('.hub-preview-col .hub-preview iframe').contentFrame();
    await frame.locator('#hi').waitFor({ timeout: 10_000 });
    assert.equal(await frame.locator('#hi').innerText(), '登录中');
    assert.deepEqual(errors, [], `浏览器报错：${errors.join(' | ')}`);
  } catch (e) {
    throw new Error(`${e?.message || e}\n服务端日志:\n${serve.log.join('')}`);
  } finally {
    if (browser) await browser.close();
    await stopServe(serve.child);
  }
});
