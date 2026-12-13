// 任务 #42：侧栏面板内的光标不该是分割线的拖拽样式。
//
// 钉住四件事：
//   · 页面加载后、没有拖拽时，body 不带 col-resizing（带了 = 全站恒为 col-resize，含面板内部）；
//   · 鼠标在侧栏面板内部（头部 / 树区）时 computed cursor 不是 col-resize；
//   · 分割线热区（.sb-resizer）本身仍是 col-resize（这是合理的拖拽把手）；
//   · 真实拖一场：拖拽中 body.col-resizing 在，松手后摘掉；宽度确实变了。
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

test('web 侧栏：面板内不是分割线拖拽光标，拖拽才全局变光标', { skip, timeout: 240_000 }, async () => {
  const { chromium } = await import('playwright-core');
  const home = await mkdtemp(join(tmpdir(), 'nx-sk-sbcursor-'));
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
    browser = await chromium.launch({ executablePath: CHROME, headless: true });
    const page = await browser.newPage({ viewport: { width: 1440, height: 950 } });
    await page.goto(`${base}/#/entries`, { waitUntil: 'networkidle' });
    const sb = page.locator('.sb');
    await sb.waitFor({ timeout: 15_000 });

    // 鼠标悬停后取命中元素的 computed cursor（CSS 光标不改系统指针，这是最接近真值的读法）。
    const cursorAt = async (x, y) => {
      await page.mouse.move(x, y);
      await page.waitForTimeout(80);
      return page.evaluate(([px, py]) => {
        const el = document.elementFromPoint(px, py);
        return el ? getComputedStyle(el).cursor : null;
      }, [x, y]);
    };

    // ① 刚加载、没有任何拖拽：body 不带 col-resizing（#42 的根因是壳的常驻监听把它挂死在 body 上）
    assert.equal(await page.evaluate(() => document.body.classList.contains('col-resizing')), false,
      '页面刚加载 body 就带着 col-resizing（全站会恒为拖拽光标）');

    const sbBox = await sb.boundingBox();
    const treeBox = await page.locator('.sb-tree').boundingBox();
    const rzBox = await page.locator('.sb-resizer').boundingBox();
    assert.ok(sbBox && treeBox && rzBox, '侧栏 / 树 / 热区应有几何');

    // ② 面板内部（头部、树区左缘内侧）：不是 col-resize
    const headCursor = await cursorAt(sbBox.x + 30, sbBox.y + 10);
    assert.notEqual(headCursor, 'col-resize', `侧栏头部不该是拖拽光标（实际 ${headCursor}）`);
    const treeCursor = await cursorAt(treeBox.x + 8, treeBox.y + Math.min(30, treeBox.height - 4));
    assert.notEqual(treeCursor, 'col-resize', `侧栏树区内部不该是拖拽光标（实际 ${treeCursor}）`);

    // ③ 分割线热区本身仍是 col-resize（把手的合理命中区，不能修没了）
    const rzCursor = await cursorAt(rzBox.x + rzBox.width / 2, rzBox.y + 200);
    assert.equal(rzCursor, 'col-resize', `分割线热区应是 col-resize（实际 ${rzCursor}）`);

    // ④ 真实拖一场：拖拽中全局挂 col-resizing，松手后摘掉，宽度确实变了
    const w0 = (await sb.boundingBox()).width;
    await page.mouse.move(rzBox.x + rzBox.width / 2, rzBox.y + 200);
    await page.mouse.down();
    await page.mouse.move(rzBox.x + rzBox.width / 2 + 40, rzBox.y + 200, { steps: 5 });
    await page.waitForTimeout(120);
    assert.equal(await page.evaluate(() => document.body.classList.contains('col-resizing')), true,
      '拖拽中 body 应挂 col-resizing（全局换光标）');
    await page.mouse.up();
    await page.waitForTimeout(200);
    assert.equal(await page.evaluate(() => document.body.classList.contains('col-resizing')), false,
      '松手后 body 仍带着 col-resizing（拖完光标卡死）');
    const w1 = (await sb.boundingBox()).width;
    assert.ok(w1 > w0 + 20, `拖拽应把侧栏拖宽：${w0} → ${w1}`);
    // 面板内部的非热区仍不是拖拽光标
    const afterCursor = await cursorAt(w1 / 2, sbBox.y + 10);
    assert.notEqual(afterCursor, 'col-resize', `松手后面板内部仍被拖拽光标罩住（实际 ${afterCursor}）`);
  } catch (e) {
    throw new Error(`${e?.message || e}\n服务端日志:\n${log.join('')}`);
  } finally {
    if (browser) await browser.close();
    child.kill();
  }
});