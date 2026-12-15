// 任务 #108：全局光标不能被「左右箭头」（col-resize）常驻污染。
//
// 背景：`body.col-resizing` 这个类会让全站（含所有子元素）强制 col-resize 光标 +
// user-select:none。侧栏拖拽钩子（useSidebarShell）曾经在**常驻的** window 监听 effect 里
// 挂这个类（只在 effect 卸载时才摘），于是页面一加载 body 就永久带着它——
// 用户看到的就是「光标全变成左右移动的箭头」，正文也选不中了。
//
// 这里钉两件事：
//   ① 首屏 body 不带 col-resizing（普通元素光标是 auto、user-select 不是 none）；
//   ② 真拖一次侧栏拖拽线：拖拽中 body 带类且光标是 col-resize，松手后类被摘掉、宽度仍落盘。
// 顺带钉住「别的 splitter 拖拽时不被侧栏误摘类」（四个组件共用同一个类名）。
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

/** 读 body 上的类与「普通元素」的实际光标/可选中性（探针元素：不该被任何组件的样式改到）。 */
const probe = () => ({
  bodyClass: document.body.className,
  cursor: getComputedStyle(document.body).cursor,
  userSelect: getComputedStyle(document.body).userSelect,
});

async function waitUp(base) {
  for (let i = 0; i < 160; i += 1) {
    try { const r = await fetch(`${base}/api/bootstrap`); if (r.ok) return; } catch { /* up soon */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`服务没起来: ${base}`);
}

test('web 光标：body 不常驻 col-resizing；侧栏拖拽时才有，松手即摘', { skip, timeout: 240_000 }, async () => {
  const { chromium } = await import('playwright-core');
  const home = await mkdtemp(join(tmpdir(), 'nx-sk-cursor-'));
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
    browser = await chromium.launch({ executablePath: CHROME, headless: true });
    const page = await browser.newPage({ viewport: { width: 1440, height: 950 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

    await page.goto(base, { waitUntil: 'networkidle' });
    await page.locator('.sb-resizer').waitFor({ timeout: 15_000 });
    await page.waitForTimeout(400);

    // ① 首屏：body 不带 col-resizing，光标是默认箭头（不是左右箭头），正文可选。
    const idle = await page.evaluate(probe);
    assert.ok(!idle.bodyClass.includes('col-resizing'),
      `首屏 body 就常驻了 col-resizing（bodyClass="${idle.bodyClass}"）——全站光标会被压成左右箭头`);
    assert.notEqual(idle.cursor, 'col-resize', `首屏光标就是 col-resize：${idle.cursor}`);
    assert.notEqual(idle.userSelect, 'none', `首屏 user-select 被禁用了：${idle.userSelect}`);

    // ② 拖一次侧栏拖拽线：拖拽中要有类（光标才是左右箭头），松手后必须摘掉。
    const resizer = await page.locator('.sb-resizer').boundingBox();
    assert.ok(resizer, '没有侧栏拖拽线');
    const rx = resizer.x + resizer.width / 2;
    const ry = resizer.y + resizer.height / 2;
    await page.mouse.move(rx, ry);
    await page.mouse.down();
    await page.mouse.move(rx + 40, ry, { steps: 6 });
    const during = await page.evaluate(probe);
    assert.ok(during.bodyClass.includes('col-resizing'),
      `拖拽中 body 没有 col-resizing（bodyClass="${during.bodyClass}"）——拖拽时没有左右箭头光标`);
    assert.equal(during.cursor, 'col-resize', `拖拽中光标应为 col-resize：${during.cursor}`);
    await page.mouse.up();
    await page.waitForTimeout(300);

    const after = await page.evaluate(probe);
    assert.ok(!after.bodyClass.includes('col-resizing'),
      `松手后 col-resizing 没摘掉（bodyClass="${after.bodyClass}"）——光标会永久卡成左右箭头`);
    assert.notEqual(after.cursor, 'col-resize', `松手后光标仍是 col-resize：${after.cursor}`);

    // ③ 宽度真的落了盘（拖拽功能没被这次改动带坏）。
    const saved = await page.evaluate(() => localStorage.getItem('nx-sk-sidebar-w'));
    assert.ok(saved && Number(saved) > 264, `侧栏宽度没落盘或没变：${saved}`);

    // ④ 别的 splitter 拖拽时，侧栏的 up 监听不能把别人的类摘掉：
    //    条目页的 .col-splitter 也用 col-resizing，两者是共用类名。
    //    条目列表列只在「侧栏不是展开态」时出现（App.tsx: listHidden），
    //    所以先建一条目、刷新让目录树认到它，再把侧栏收成 icon 轨。
    await api('/api/entries', 'POST', { title: '光标用例条目', desc: ' splitter 拖拽' });
    await page.reload({ waitUntil: 'networkidle' });
    await page.locator('.sb-resizer').waitFor({ timeout: 15_000 });
    await page.getByRole('button', { name: '收起为 icon 轨' }).click();
    await page.locator('.col-splitter').waitFor({ timeout: 10_000 });
    const sp = await page.locator('.col-splitter').boundingBox();
    assert.ok(sp, '条目页没有分栏拖拽线');
    const sx = sp.x + sp.width / 2;
    const sy = sp.y + sp.height / 2;
    await page.mouse.move(sx, sy);
    await page.mouse.down();
    await page.mouse.move(sx + 30, sy, { steps: 6 });
    const during2 = await page.evaluate(probe);
    assert.ok(during2.bodyClass.includes('col-resizing'),
      `条目页分栏拖拽中 body 没有 col-resizing（bodyClass="${during2.bodyClass}"）`);
    await page.mouse.up();
    await page.waitForTimeout(300);
    const after2 = await page.evaluate(probe);
    assert.ok(!after2.bodyClass.includes('col-resizing'),
      `条目页分栏松手后 col-resizing 没摘掉（bodyClass="${after2.bodyClass}"）`);

    assert.deepEqual(errors, [], `浏览器报错：${errors.join(' | ')}`);
  } catch (e) {
    throw new Error(`${e?.message || e}\n服务端日志:\n${log.join('')}`);
  } finally {
    if (browser) await browser.close();
    child.kill();
  }
});
