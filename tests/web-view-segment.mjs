// 任务 #88：呈现方式（卡片 / 文档 / 画布）的**一个**胶囊分段控件 + 即时切换 + 画布占满内容区。
//
// 覆盖五件事（都是真机实测，不靠截图猜）：
//   1. 即时切换：把「改视图模式」那次 PATCH **卡住不放**，画面仍要立刻换（不等服务端回话）；
//   2. 胶囊形态：三段一个整体、选中段白底、未选中段灰浅底、圆角（取 computed style）；
//   3. 画布占满内容区：画布容器宽高 ≈ 内容区（main.body）宽高，右栏不占画布面积，
//      且画布态仍能切走（画布工具条里有分段控件）；
//   4. 切走再切回：画布布局与块间链接正确还原（不许丢布局）；
//   5. 脏草稿守门三态：有未保存改动时切条目仍弹确认框，取消后留在原条目。
//
// 隔离纪律：独立 NX_SK_HOME（隔离 store/数据目录）+ 独立端口（7900-7999），
// 绝不碰主人的 7866 / 5180 实例。
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { mkdtemp } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const BIN = join(ROOT, 'bin', 'nx-sk.mjs');
const CHROME = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe']
  .find((p) => existsSync(p));
const skip = !CHROME ? '本机没有 Chrome（用 NX_SK_CHROME 指定）' : false;

/** 端口必须落在 7900-7999（隔离纪律）。 */
async function freePortInRange(lo, hi) {
  for (let i = 0; i < 80; i += 1) {
    const p = lo + Math.floor(Math.random() * (hi - lo + 1));
    const ok = await new Promise((resolve) => {
      const srv = createServer();
      srv.once('error', () => resolve(false));
      srv.listen(p, '127.0.0.1', () => srv.close(() => resolve(true)));
    });
    if (ok) return p;
  }
  throw new Error(`${lo}-${hi} 里没有空闲端口`);
}

async function waitUp(base) {
  for (let i = 0; i < 200; i += 1) {
    try { const r = await fetch(`${base}/api/bootstrap`); if (r.ok) return; } catch { /* up soon */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`服务没起来: ${base}`);
}

/** rgb(255,255,255) 之类的「白」与「浅灰」的判定（不写死具体色值）。 */
function isWhite(rgb) {
  const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(rgb || '');
  if (!m) return false;
  const [r, g, b] = [Number(m[1]), Number(m[2]), Number(m[3])];
  return r >= 245 && g >= 245 && b >= 245;
}
function isLightGray(rgb) {
  const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(rgb || '');
  if (!m) return false;
  const [r, g, b] = [Number(m[1]), Number(m[2]), Number(m[3])];
  // 浅灰：三通道接近、且明显不是白（留出灰阶）
  return Math.abs(r - g) <= 6 && Math.abs(g - b) <= 6 && r >= 200 && r <= 248;
}
function radiusPx(v) {
  const n = Number.parseFloat(String(v || '0'));
  return Number.isFinite(n) ? n : 0;
}

test('web view-segment：胶囊分段控件、即时切换、画布占满内容区、脏草稿守门', { skip, timeout: 300_000 }, async () => {
  const { chromium } = await import('playwright-core');
  const home = await mkdtemp(join(tmpdir(), 'nx-sk-88-viewseg-'));
  const port = await freePortInRange(7900, 7999);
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
  let step = '启动';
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

    // —— 造数据：一条两个字段的条目 + 一条用来试脏草稿守门 ——
    const created = await api('/api/entries', 'POST', { title: '分段条目' });
    const b1 = await api(`/api/entries/${created.id}/blocks`, 'POST', { name: '标题', type: 'text' });
    const b2 = await api(`/api/entries/${created.id}/blocks`, 'POST', { name: '正文', type: 'textarea' });
    const other = await api('/api/entries', 'POST', { title: '另一条' });
    const keys = [String(b1.added.key), String(b2.added.key)];
    assert.ok(keys.every(Boolean), '两个块的 key 都要拿到');

    browser = await chromium.launch({ executablePath: CHROME, headless: true });
    const page = await browser.newPage({ viewport: { width: 1440, height: 950 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

    await page.goto(`${base}/#/entries?entry=${created.id}`, { waitUntil: 'networkidle' });
    await page.locator('.template-wrap').waitFor({ timeout: 20_000 });
    await page.waitForFunction(() => document.querySelector('.entry-title-input')?.value === '分段条目', null, { timeout: 15_000 });

    // ——— 1. 胶囊形态：三个段、选中白底、未选中灰浅底、圆角 ———
    step = '胶囊形态';
    const segCount = await page.locator('.view-seg-item').count();
    assert.equal(segCount, 3, '分段控件应有三段（卡片 / 文档 / 画布）');
    const labels = (await page.locator('.view-seg-item').allInnerTexts()).map((t) => t.trim());
    assert.deepEqual(labels, ['卡片', '文档', '画布'], '三段的文案与顺序');
    // 无障碍：三段是可聚焦的按钮，带 aria-pressed
    const a11y = await page.evaluate(() => Array.from(document.querySelectorAll('.view-seg-item')).map((el) => ({
      tag: el.tagName,
      pressed: el.getAttribute('aria-pressed'),
      tabIndex: el.tabIndex,
      role: el.getAttribute('role'),
    })));
    for (const a of a11y) {
      assert.equal(a.tag, 'BUTTON', '分段应是真正的按钮（可 Tab 聚焦）');
      assert.ok(a.tabIndex >= 0, '分段按钮应可聚焦');
      assert.ok(a.pressed === 'true' || a.pressed === 'false', '分段按钮应带 aria-pressed');
    }
    const group = await page.evaluate(() => {
      const seg = document.querySelector('.view-seg');
      const items = Array.from(document.querySelectorAll('.view-seg-item'));
      const cs = (el) => {
        const s = getComputedStyle(el);
        return { bg: s.backgroundColor, radius: s.borderRadius, color: s.color, display: s.display };
      };
      const rects = items.map((i) => i.getBoundingClientRect());
      return {
        group: cs(seg),
        on: cs(items.find((i) => i.classList.contains('is-on'))),
        off: cs(items.find((i) => !i.classList.contains('is-on'))),
        groupRole: seg.getAttribute('role'),
        groupLabel: seg.getAttribute('aria-label'),
        // 三段并排（同一行、从左到右）= 一个视觉整体，不是三个散按钮
        sameRow: rects.every((r) => Math.abs(r.top - rects[0].top) <= 2),
        leftToRight: rects.every((r, i) => i === 0 || r.left > rects[i - 1].left),
      };
    });
    assert.ok(isWhite(group.on.bg), `选中段应是白底，实得 ${group.on.bg}`);
    assert.ok(isLightGray(group.off.bg), `未选中段应是灰浅底，实得 ${group.off.bg}`);
    assert.ok(radiusPx(group.on.radius) >= 8, `选中段应有圆角，实得 ${group.on.radius}`);
    assert.ok(radiusPx(group.off.radius) >= 8, `未选中段应有圆角，实得 ${group.off.radius}`);
    assert.ok(radiusPx(group.group.radius) >= 8, `整条应是胶囊圆角，实得 ${group.group.radius}`);
    assert.ok(['flex', 'inline-flex'].includes(group.group.display), `三段应在一个 flex 整体里，实得 ${group.group.display}`);
    assert.equal(group.sameRow, true, '三段应在同一行（一个视觉整体）');
    assert.equal(group.leftToRight, true, '三段应从左到右排开');

    // ——— 2. 即时切换：把 PATCH 卡住，画面仍要立刻换 ———
    step = '即时切换';
    let release = () => {};
    const held = new Promise((r) => { release = r; });
    let heldCount = 0;
    await page.route('**/api/entries/*', async (route) => {
      if (route.request().method() === 'PATCH') {
        heldCount += 1;
        await held;
      }
      await route.continue();
    });
    // 页面内的探针：点击时刻 → DOM 真的换掉的那一刻。
    await page.evaluate(() => {
      window.__p = { clickAt: 0, domAt: 0, want: '.board-doc' };
      document.addEventListener('click', () => {
        if (!window.__p.clickAt) window.__p.clickAt = performance.now();
      }, true);
      const obs = new MutationObserver(() => {
        if (window.__p.domAt) return;
        if (!document.querySelector(window.__p.want)) return;
        window.__p.domAt = performance.now();
      });
      obs.observe(document.body, { childList: true, subtree: true, attributes: true });
    });
    await page.evaluate(() => { window.__p.clickAt = 0; window.__p.domAt = 0; window.__p.want = '.board-doc'; });
    await page.locator('.view-seg-item:has-text("文档")').first().click();
    await page.waitForFunction(() => !!document.querySelector('.board-doc'), null, { timeout: 3_000 });
    const domSwitchMs = await page.evaluate(() => Number((window.__p.domAt - window.__p.clickAt).toFixed(1)));
    assert.equal(heldCount, 1, '这次切视图的 PATCH 应当被卡住（服务端还没回话）');
    assert.ok(domSwitchMs >= 0 && domSwitchMs < 3_000, `画面应在服务端回话前就换掉，实得 ${domSwitchMs}ms`);
    assert.ok(await page.locator('.view-seg-item.is-on:has-text("文档")').count(), '选中段应立刻落到「文档」');
    release();
    await page.waitForTimeout(400);
    assert.equal((await api(`/api/entries/${created.id}`)).viewMode, 'doc', '服务端最终应记下 doc');

    // ——— 3. 切回卡片 ———
    step = '切回卡片';
    await page.locator('.view-seg-item:has-text("卡片")').first().click();
    await page.waitForFunction(() => !document.querySelector('.board-doc'), null, { timeout: 5_000 });
    await page.waitForTimeout(300);
    assert.equal((await api(`/api/entries/${created.id}`)).viewMode, 'card', '切回卡片后服务端应是 card');

    // ——— 4. 画布占满内容区 + 画布态仍能切走 ———
    step = '画布占满';
    await page.locator('.view-seg-item:has-text("画布")').first().click();
    await page.locator('[data-testid="canvas-stage"]').waitFor({ timeout: 10_000 });
    await page.waitForTimeout(400);
    const sizes = await page.evaluate(() => {
      const cv = document.querySelector('.canvas-view').getBoundingClientRect();
      const body = document.querySelector('main.body').getBoundingClientRect();
      return {
        canvas: { w: Math.round(cv.width), h: Math.round(cv.height) },
        content: { w: Math.round(body.width), h: Math.round(body.height) },
        rail: !!document.querySelector('.entry-rail'),
        segInToolbar: !!document.querySelector('.canvas-toolbar .view-seg'),
      };
    });
    assert.equal(sizes.rail, false, '画布态下右栏不该占画布面积（整个收起）');
    assert.ok(Math.abs(sizes.canvas.w - sizes.content.w) <= 2,
      `画布宽应等于内容区宽：画布 ${sizes.canvas.w} vs 内容区 ${sizes.content.w}`);
    assert.ok(Math.abs(sizes.canvas.h - sizes.content.h) <= 2,
      `画布高应等于内容区高：画布 ${sizes.canvas.h} vs 内容区 ${sizes.content.h}`);
    assert.equal(sizes.segInToolbar, true, '画布态下工具条里应有分段控件（能切走）');

    // ——— 5. 画布态仍可切走 ———
    step = '画布态切走';
    await page.locator('.canvas-toolbar .view-seg-item:has-text("卡片")').first().click();
    await page.waitForFunction(() => !document.querySelector('[data-testid="canvas-stage"]'), null, { timeout: 5_000 });
    await page.waitForTimeout(300);
    assert.equal((await api(`/api/entries/${created.id}`)).viewMode, 'card', '画布态切走后服务端应是 card');

    // ——— 6. 布局与链接不丢：切走再切回 ———
    step = '布局还原';
    await api(`/api/entries/${created.id}`, 'PATCH', {
      canvas: { positions: { [keys[0]]: { x: 12, y: 34 } }, links: [{ from: keys[0], to: keys[1] }] },
    });
    await page.reload({ waitUntil: 'networkidle' });
    await page.locator('.template-wrap').waitFor({ timeout: 20_000 });
    await page.locator('.view-seg-item:has-text("画布")').first().click();
    await page.locator('[data-testid="canvas-stage"]').waitFor({ timeout: 10_000 });
    const links1 = await page.evaluate(() => JSON.parse(
      document.querySelector('[data-testid="canvas-stage"]')?.getAttribute('data-canvas-links') || '[]',
    ));
    assert.equal(links1.length, 1, '画布上应有那条块间链接');
    assert.equal(links1[0].from, keys[0]);
    // 切到卡片再切回画布：链接与坐标都得还在
    await page.locator('.view-seg-item:has-text("卡片")').first().click();
    await page.waitForFunction(() => !document.querySelector('[data-testid="canvas-stage"]'), null, { timeout: 5_000 });
    await page.locator('.view-seg-item:has-text("画布")').first().click();
    await page.locator('[data-testid="canvas-stage"]').waitFor({ timeout: 10_000 });
    const links2 = await page.evaluate(() => JSON.parse(
      document.querySelector('[data-testid="canvas-stage"]')?.getAttribute('data-canvas-links') || '[]',
    ));
    assert.equal(links2.length, 1, '切走再切回后链接应还原');
    assert.equal(links2[0].from, keys[0]);
    assert.equal(links2[0].to, keys[1]);
    const stored = (await api(`/api/entries/${created.id}`)).canvas;
    assert.equal(stored.links.length, 1, '服务端也应留着这条链接');
    await page.locator('.canvas-toolbar .view-seg-item:has-text("卡片")').first().click();
    await page.waitForFunction(() => !document.querySelector('[data-testid="canvas-stage"]'), null, { timeout: 5_000 });

    // ——— 7. 脏草稿守门三态：切条目仍弹确认，取消后留在原条目 ———
    step = '脏草稿守门';
    const input = page.locator(`[data-block="${keys[0]}"] textarea, [data-block="${keys[0]}"] input[type="text"]`).first();
    await input.fill('还没保存的内容');
    const dirtyBar = page.locator('.entry-dirty-bar');
    await dirtyBar.waitFor({ timeout: 5_000 });
    assert.match(await dirtyBar.innerText(), /1 处改动未保存/);
    await page.locator(`.ant-tree-title:has-text("${other.title}")`).first().click();
    const dialog = page.locator('.dialog');
    await dialog.waitFor({ timeout: 5_000 });
    assert.match(await dialog.innerText(), /未保存/, '有未保存改动时切条目应弹确认');
    await page.getByRole('button', { name: '取消' }).first().click();
    await dialog.waitFor({ state: 'detached', timeout: 5_000 });
    assert.equal(await page.locator('.entry-title-input').inputValue(), '分段条目', '取消后应留在原条目');
    assert.ok(await dirtyBar.count(), '取消后未保存改动应还在（没被悄悄丢掉）');

    assert.deepEqual(errors, [], `浏览器报错：${errors.join(' | ')}`);
  } catch (e) {
    throw new Error(`[${step}] ${e?.message || e}\n服务端日志:\n${log.join('')}`);
  } finally {
    if (browser) await browser.close();
    child.kill();
    await new Promise((r) => setTimeout(r, 300));
  }
});
