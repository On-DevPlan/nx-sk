// 任务 #91：画布滚轮缩放的「突然跳转」回归（Playwright 真机探针）。
//
// 钉住四件事（修复前都在 .tool/91/ 量化过）：
//   1. 标准滚轮一格（deltaY=±100，deltaMode=0）= ±10%，方向不变（向上滚 = 放大）；
//   2. 触控板式微小 delta（deltaY=±3）按比例折算，不再被当成一整格 10% 甩出去；
//   3. 相机落盘等手势停下（180ms）才发 PATCH，连续滚动只落最终位置；
//   4. 滚外围主区（main.body 顶部）不动相机；切条目再切回相机能恢复。
// 隔离纪律：端口由内核分配，NX_SK_HOME / NX_SK_STORE_DB 指临时目录。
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

/** 派发一个 wheel 事件到画布中心（deltaMode 显式 0，与真实浏览器同口径）。 */
function wheelAt(page, center, deltaY) {
  return page.evaluate(({ x, y, dy }) => {
    const el = document.elementFromPoint(x, y);
    el.dispatchEvent(new WheelEvent('wheel', {
      deltaY: dy, deltaMode: 0, clientX: x, clientY: y, bubbles: true, cancelable: true,
    }));
  }, { x: center.x, y: center.y, dy: deltaY });
}

function cameraOf(page) {
  return page.evaluate(() => {
    const el = document.querySelector('[data-testid="canvas-stage"]');
    return el ? JSON.parse(el.getAttribute('data-canvas-camera') || '{}') : null;
  });
}

test('web canvas 滚轮：一格 10%、小 delta 按比例、相机停稳才落盘、外围滚动不串扰', { skip, timeout: 240_000 }, async () => {
  const { chromium } = await import('playwright-core');
  const home = await mkdtemp(join(tmpdir(), 'nx-sk-canvas-wheel-'));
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
  const pageErrors = [];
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

    // —— 造一条画布条目（显式 view-mode，摄像头初始 (500,260,1)）——
    const created = await api('/api/entries', 'POST', { title: '滚轮用例', 'view-mode': 'canvas' });
    const keys = [];
    for (let i = 0; i < 3; i += 1) {
      const b = await api(`/api/entries/${created.id}/blocks`, 'POST', { name: `块${i}`, type: 'text' });
      keys.push(b.added.key);
    }
    await api(`/api/entries/${created.id}`, 'PATCH', {
      canvas: {
        positions: { [keys[0]]: { x: 80, y: 200 }, [keys[1]]: { x: 400, y: 200 }, [keys[2]]: { x: 720, y: 200 } },
        links: [],
        camera: { x: 500, y: 260, scale: 1 },
      },
    });

    browser = await chromium.launch({ executablePath: CHROME, headless: true });
    const page = await browser.newPage({ viewport: { width: 1440, height: 950 } });
    page.on('pageerror', (e) => pageErrors.push(e.message));
    await page.goto(`${base}/#/entries?entry=${created.id}`, { waitUntil: 'networkidle' });
    await page.locator('[data-testid="canvas-stage"]').waitFor({ timeout: 10_000 });
    await page.waitForTimeout(400);
    const center = await page.evaluate(() => {
      const r = document.querySelector('[data-testid="canvas-stage"]').getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    });
    await page.mouse.move(center.x, center.y);

    // ① 标准滚轮一格 = 10%（向上滚 = 放大；与修复前同向，不破坏老习惯）
    const c0 = await cameraOf(page);
    assert.equal(c0.scale, 1);
    await wheelAt(page, center, -100);
    await page.waitForTimeout(120);
    const c1 = await cameraOf(page);
    assert.ok(Math.abs(c1.scale - 1.1) < 0.001, `一格 deltaY=-100 应 = 1.1，实际 ${c1.scale}`);

    // ② 触控板微小 delta（deltaY=-3）按比例 ≈ +0.28%，绝不再被当成一格
    const before3 = (await cameraOf(page)).scale;
    await wheelAt(page, center, -3);
    await page.waitForTimeout(120);
    const after3 = (await cameraOf(page)).scale;
    const step = after3 / before3;
    assert.ok(step > 1.0005 && step < 1.012,
      `deltaY=-3 应约 ×1.0028，实际 ×${step.toFixed(5)}（修复前是 ×1.1）`);
    // 24 个小步 ≈ 1.05 格；同一窗口里甩 24 个小步也不会瞬间顶到上限
    for (let i = 0; i < 23; i += 1) await wheelAt(page, center, -3);
    await page.waitForTimeout(120);
    const after24 = (await cameraOf(page)).scale;
    assert.ok(Math.abs(after24 - 1.1 * 1.1 ** 0.7) < 0.05,
      `24 个小步应约 ×1.07，实际 ${after24.toFixed(3)}`);

    // ③ 相机落盘：手势停下后 180ms 才 PATCH——停稳前服务端还是旧值，停稳后等于画面
    const settled = await cameraOf(page);
    const mid = await api(`/api/entries/${created.id}`);
    assert.notEqual(mid.canvas?.camera?.scale, settled.scale, '滚动进行中服务端还应是旧相机');
    await page.waitForTimeout(600);
    const stored = await api(`/api/entries/${created.id}`);
    assert.ok(Math.abs(stored.canvas.camera.scale - settled.scale) < 0.01,
      `停稳后服务端应等于画面相机，画面 ${settled.scale.toFixed(3)} / 服务端 ${stored.canvas.camera.scale}`);

    // ④ 滚外围主区（main.body 顶部条带，不在画布上）：相机一字不动
    const beforeOuter = await cameraOf(page);
    await page.mouse.move(40, 16);
    await wheelAt(page, { x: 40, y: 16 }, 120);
    await page.waitForTimeout(300);
    const afterOuter = await cameraOf(page);
    assert.deepEqual(afterOuter, beforeOuter, '画布外滚动不该动相机');
    await page.mouse.move(center.x, center.y);

    // ⑤ 切条目再切回：相机从服务端恢复（落盘值），不回灌成更旧的值
    const other = await api('/api/entries', 'POST', { title: '切走用例', 'view-mode': 'canvas' });
    await page.evaluate((id) => { window.location.hash = `#/entries?entry=${id}`; }, other.id);
    await page.waitForFunction(() => {
      const el = document.querySelector('[data-testid="canvas-stage"]');
      if (!el) return false;
      const r = el.getBoundingClientRect();
      return r.width > 50 && r.height > 50;
    }, null, { timeout: 30_000 });
    await page.waitForTimeout(500);
    await page.evaluate((id) => { window.location.hash = `#/entries?entry=${id}`; }, created.id);
    await page.waitForFunction(() => {
      const el = document.querySelector('[data-testid="canvas-stage"]');
      if (!el) return false;
      const r = el.getBoundingClientRect();
      return r.width > 50 && r.height > 50;
    }, null, { timeout: 30_000 });
    await page.waitForTimeout(500);
    const restored = await cameraOf(page);
    assert.ok(Math.abs(restored.scale - settled.scale) < 0.01,
      `切回应恢复落盘相机 ${settled.scale.toFixed(3)}，实际 ${restored.scale}`);

    assert.deepEqual(pageErrors, [], 'pageerror 应为空');
  } finally {
    if (browser) await browser.close();
    child.kill();
  }
});
