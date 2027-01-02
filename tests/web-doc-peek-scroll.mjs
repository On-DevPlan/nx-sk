// 任务 #97：文档模式「图文（md）字段 Peek 预览」滚动回归。
//
// 修复前实测：.doc-md-peek-body 的 clientHeight=2680 / scrollHeight=2680 / overflowY=visible，
// 而 .peek 外壳 overflow:hidden、body overflow:hidden —— 真实 wheel 后所有祖先 scrollTop 恒为 0，
// 长文底部永远不可见。修复后由 .doc-md-peek-body 接管 flex:1;min-height:0;overflow-y:auto，
// wheel 与键盘都能滚到正文底部，且 side/center/fullpage 三态与画布滚轮缩放不回归。
//
// 隔离纪律：临时 NX_SK_HOME / NX_SK_STORE_DB + 内核分配端口，绝不碰主人 7866 与真实数据。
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
const MARKER = 'BOTTOM_MARKER_UNIQUE_97';

const LONG_TEXT = [
  '# 滚动验证标题',
  '',
  '这是图文（md）字段 Peek 预览的滚动验证正文。',
  ...Array.from({ length: 90 }, (_, i) => `${String(i + 1).padStart(3, '0')} 行：步骤说明与长段落文本，用于验证内容超出视口时滚轮/键盘能否滚动到文档底部。`),
  '',
  MARKER,
].join('\n');

async function waitUp(base) {
  for (let i = 0; i < 160; i += 1) {
    try { const r = await fetch(`${base}/api/bootstrap`); if (r.ok) return; } catch { /* up soon */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`服务没起来: ${base}`);
}

test('web 图文 Peek 滚动：超长正文真实 wheel 与键盘均可滚到底，三态与画布手势不回归', { skip, timeout: 240_000 }, async () => {
  const { chromium } = await import('playwright-core');
  const home = await mkdtemp(join(tmpdir(), 'nx-sk-doc-peek-scroll-'));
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
      method, headers: body ? { 'content-type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    }).then(async (r) => { const j = await r.json(); if (!j.ok) throw new Error(`${method} ${path}: ${j.error}`); return j.data; });

    const created = await api('/api/entries', 'POST', { title: '图文 Peek 滚动用例', 'view-mode': 'doc' });
    const added = await api(`/api/entries/${created.id}/blocks`, 'POST', { name: '图文', type: 'md' });
    await api(`/api/entries/${created.id}`, 'PATCH', { set: { [added.added.key]: LONG_TEXT } });

    browser = await chromium.launch({ executablePath: CHROME, headless: true });
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    await page.goto(`${base}/#/entries?entry=${created.id}`, { waitUntil: 'networkidle' });
    await page.locator('.board-doc .doc-peek-btn').filter({ hasText: '图文' }).click();
    await page.waitForSelector('.doc-md-peek .md-live .cm-content', { timeout: 15_000 });
    await page.waitForTimeout(300);

    const measure = () => page.evaluate((marker) => {
      const b = document.querySelector('.doc-md-peek-body');
      const bottom = [...document.querySelectorAll('.doc-md-peek .cm-line')].find((n) => n.textContent.includes(marker));
      const r = bottom?.getBoundingClientRect();
      return {
        scrollTop: b?.scrollTop ?? -1,
        clientHeight: b?.clientHeight ?? 0,
        scrollHeight: b?.scrollHeight ?? 0,
        overflowY: b ? getComputedStyle(b).overflowY : '',
        bottomVisible: !!(r && r.top >= 42 && r.bottom <= window.innerHeight),
      };
    }, MARKER);

    const initial = await measure();
    assert.ok(initial.scrollHeight > initial.clientHeight + 500, `长文应超出视口：${JSON.stringify(initial)}`);
    assert.equal(initial.scrollTop, 0, '打开时应在顶部');

    // ① 真实滚轮（整页态）
    await page.mouse.move(900, 500);
    await page.mouse.wheel(0, 600);
    await page.waitForTimeout(200);
    const wheeled = await measure();
    assert.equal(wheeled.overflowY, 'auto', '滚动容器应接管 overflow-y');
    assert.ok(wheeled.scrollTop > 0, `真实 wheel 应使 scrollTop > 0：${JSON.stringify(wheeled)}`);
    for (let i = 0; i < 6; i += 1) { await page.mouse.wheel(0, 600); await page.waitForTimeout(60); }
    await page.waitForTimeout(150);
    assert.equal((await measure()).bottomVisible, true, '滚轮滚动后应能看到底部标记');

    // ② 键盘（Ctrl+End 到文末）
    await page.locator('.doc-md-peek .md-live .cm-content').click();
    await page.keyboard.press('Control+End');
    await page.waitForTimeout(250);
    assert.equal((await measure()).bottomVisible, true, '键盘 Ctrl+End 后应能看到底部标记');

    // ③ 三种 Peek 形态都可滚动
    for (const mode of ['side', 'center', 'fullpage']) {
      await page.locator('.doc-md-peek .peek-mode-trigger').click();
      await page.locator(`.doc-md-peek [data-peek-row="${mode}"]`).click();
      await page.waitForTimeout(250);
      const p = await measure();
      await page.mouse.move(p.clientHeight > 800 ? 1200 : 720, 500);
      await page.mouse.wheel(0, 600);
      await page.waitForTimeout(200);
      assert.ok((await measure()).scrollTop > 0, `${mode} 形态下真实 wheel 应滚动`);
    }

    // ④ 关闭后背景滚动解锁、三态胶囊仍在、画布滚轮缩放不回归
    await page.keyboard.press('Escape');
    await page.locator('.doc-md-peek').waitFor({ state: 'detached', timeout: 5000 });
    assert.equal(await page.evaluate(() => getComputedStyle(document.body).overflow), 'visible', '关闭 Peek 后应解锁 body 滚动');
    assert.deepEqual(await page.locator('.view-seg-item').allTextContents(), ['卡片', '文档', '画布'], '三段胶囊视图应保留');
    await page.locator('.view-seg-item').filter({ hasText: '画布' }).first().click();
    await page.waitForSelector('[data-testid="canvas-stage"]', { timeout: 10_000 });
    const cam0 = await page.evaluate(() => JSON.parse(document.querySelector('[data-testid="canvas-stage"]').getAttribute('data-canvas-camera') || '{}'));
    await page.evaluate(() => {
      const el = document.querySelector('[data-testid="canvas-stage"]');
      const r = el.getBoundingClientRect();
      const x = r.left + r.width / 2, y = r.top + r.height / 2;
      document.elementFromPoint(x, y).dispatchEvent(new WheelEvent('wheel', {
        deltaY: -100, deltaMode: 0, clientX: x, clientY: y, bubbles: true, cancelable: true,
      }));
    });
    await page.waitForTimeout(150);
    const cam1 = await page.evaluate(() => JSON.parse(document.querySelector('[data-testid="canvas-stage"]').getAttribute('data-canvas-camera') || '{}'));
    assert.ok(cam1.scale > cam0.scale, `画布滚轮缩放应不回归：${JSON.stringify({ cam0, cam1 })}`);
    assert.deepEqual(errors, [], `浏览器报错：${errors.join(' | ')}`);
  } catch (e) {
    if (!log.length) throw e;
    throw new Error(`${e?.message || e}\n服务端日志:\n${log.join('')}`);
  } finally {
    if (browser) await browser.close().catch(() => {});
    child.kill();
  }
});
