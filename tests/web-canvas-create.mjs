// 任务 #89：画布上「新建节点」的真机回归（Playwright 隔离探针）。
//
// 覆盖八件事：
//   1. 双击空白 → 节点数 +1，新节点**以点击点为中心**（实测中心偏差，像素数）；
//   2. 双击已有节点 / 已有连线 → **不创建**；
//   3. 创建后立刻出现就地表单 → 敲字 + Enter → 块标题已更新（条目数据 + 画布节点同源）；
//   4. Escape → 按 NX-PG 语义**保留已输入文本**；
//   5. 位置落盘：条目数据里有 canvas.positions[newKey]，切条目再切回来仍在；
//   6. Alt+方向键从选中的节点按方向建节点（NX-PG 的 A-arrow*），且不跟就地编辑打架；
//   7. 流畅性不回退：拖拽每帧绘制调用 / 帧耗时 P50、静止 600ms **0 次**重绘
//      （**闪光动画结束后**也必须是 0 —— 闪光不许变成常驻 RAF）；
//   8. pageerror 为空。
//
// 隔离纪律：端口由内核分配（落在 7900-7999 区间），NX_SK_HOME / NX_SK_STORE_DB 指到临时目录，
// 绝不碰主人 7866 与真实数据。
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, writeFile } from 'node:fs/promises';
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

const EDITOR = '#nx-sk-canvas-textarea';

async function waitUp(base) {
  for (let i = 0; i < 160; i += 1) {
    try { const r = await fetch(`${base}/api/bootstrap`); if (r.ok) return; } catch { /* up soon */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`服务没起来: ${base}`);
}

/** 画布视图里读节点/链接/摄像机的 DOM 契约（见 CanvasStage 的 data-canvas-* 属性）。 */
async function canvasState(page) {
  return page.evaluate(() => {
    const el = document.querySelector('[data-testid="canvas-stage"]');
    if (!el) return null;
    return {
      nodes: JSON.parse(el.getAttribute('data-canvas-nodes') || '[]'),
      links: JSON.parse(el.getAttribute('data-canvas-links') || '[]'),
      camera: JSON.parse(el.getAttribute('data-canvas-camera') || '{}'),
      zoom: (document.querySelector('.canvas-zoom')?.textContent || '').trim(),
    };
  });
}

/** 世界坐标 → 画布内的 CSS 像素坐标（与 CanvasStage 的 worldToView 同口径）。 */
function worldToPage(state, rect, wx, wy) {
  const scale = state.camera.scale || 1;
  return {
    x: rect.x + (wx - state.camera.x) * scale + rect.width / 2,
    y: rect.y + (wy - state.camera.y) * scale + rect.height / 2,
  };
}

function distToSegment(px, py, ax, ay, bx, by) {
  const vx = bx - ax;
  const vy = by - ay;
  const len2 = vx * vx + vy * vy || 1;
  const u = Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / len2));
  return Math.hypot(px - (ax + vx * u), py - (ay + vy * u));
}

/** 在画布里找一块「既不压节点也不压连线」的空白点。 */
function findEmptySpot(st, rect) {
  const scale = st.camera.scale || 1;
  const boxes = st.nodes.map((n) => {
    const p = worldToPage(st, rect, n.x, n.y);
    return { x1: p.x, y1: p.y, x2: p.x + n.w * scale, y2: p.y + n.h * scale };
  });
  const segs = st.links.map((l) => ({
    a: worldToPage(st, rect, l.x1, l.y1),
    b: worldToPage(st, rect, l.x2, l.y2),
  }));
  for (let gy = 0.15; gy <= 0.85; gy += 0.05) {
    for (let gx = 0.15; gx <= 0.85; gx += 0.05) {
      const p = { x: rect.x + rect.width * gx, y: rect.y + rect.height * gy };
      if (boxes.some((b) => p.x >= b.x1 - 24 && p.x <= b.x2 + 24 && p.y >= b.y1 - 24 && p.y <= b.y2 + 24)) continue;
      if (segs.some((s) => distToSegment(p.x, p.y, s.a.x, s.a.y, s.b.x, s.b.y) < 30)) continue;
      return p;
    }
  }
  return null;
}

test('web canvas create：双击建节点（几何/就地改名/落盘/命中中止/方向键/流畅性）', { skip, timeout: 300_000 }, async () => {
  const { chromium } = await import('playwright-core');
  const home = await mkdtemp(join(tmpdir(), 'nx-sk-canvas-create-web-'));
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
  const metrics = {};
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

    // —— 造一条有两个块的条目，并预置一条链接（测「双击连线不创建」）——
    const created = await api('/api/entries', 'POST', { title: '建块用例' });
    const b1 = await api(`/api/entries/${created.id}/blocks`, 'POST', { name: '标题', type: 'text' });
    const b2 = await api(`/api/entries/${created.id}/blocks`, 'POST', { name: '正文', type: 'textarea' });
    const k1 = b1.added.key;
    const k2 = b2.added.key;
    await api(`/api/entries/${created.id}`, 'PATCH', {
      canvas: { positions: {}, links: [{ id: 'lk_seed', from: k1, to: k2 }] },
    });
    const other = await api('/api/entries', 'POST', { title: '另一条' });

    browser = await chromium.launch({ executablePath: CHROME, headless: true });
    const page = await browser.newPage({ viewport: { width: 1440, height: 950 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

    await page.goto(`${base}/#/entries?entry=${created.id}`, { waitUntil: 'networkidle' });
    await page.locator('.template-wrap').waitFor({ timeout: 15_000 });
    await page.waitForFunction(() => document.querySelector('.crumb-entry')?.textContent?.trim() === '建块用例', null, { timeout: 10_000 });

    step = '切到画布';
    const railCanvas = '.rail-prop:has(.rail-prop-k:text-is("呈现")) .view-seg-item:has-text("画布")';
    assert.equal(await page.locator(railCanvas).count(), 1, '「呈现」里应有画布视图入口');
    await page.locator(railCanvas).first().click();
    await page.locator('[data-testid="canvas-stage"]').waitFor({ timeout: 10_000 });

    // —— 0. 装探针：量「双击 → 编辑器出现」的延迟 + 画布的绘制成本 ——
    await page.evaluate(() => {
      const w = window;
      const P = {
        redraws: 0, drawCalls: 0, drawCallsPerFrame: [], drawDur: [],
        createLatencyMs: -1,
        reset() { this.redraws = 0; this.drawCalls = 0; this.drawCallsPerFrame = []; this.drawDur = []; },
        snapshot() {
          return {
            redraws: this.redraws, drawCalls: this.drawCalls,
            drawCallsPerFrame: this.drawCallsPerFrame.slice(),
            drawDur: this.drawDur.slice(),
            createLatencyMs: this.createLatencyMs,
          };
        },
      };
      w.__probe = P;
      // 创建延迟：以双击事件发生的时刻为起点（捕获阶段，早于 React 的处理）。
      document.addEventListener('dblclick', () => {
        if (P.createLatencyMs >= 0) return;
        const t0 = performance.now();
        const obs = new MutationObserver(() => {
          if (document.querySelector('#nx-sk-canvas-textarea')) {
            P.createLatencyMs = performance.now() - t0;
            obs.disconnect();
          }
        });
        obs.observe(document.body, { childList: true, subtree: true });
      }, true);
      const origRaf = w.requestAnimationFrame.bind(w);
      w.requestAnimationFrame = (cb) => origRaf((t) => {
        const t0 = performance.now();
        const before = P.drawCalls;
        cb(t);
        const dur = performance.now() - t0;
        if (P.drawCalls > before) {
          P.redraws += 1;
          P.drawCallsPerFrame.push(P.drawCalls - before);
          P.drawDur.push(dur);
        }
      });
      const proto = CanvasRenderingContext2D.prototype;
      for (const fn of ['fill', 'stroke', 'fillText', 'strokeText', 'fillRect', 'clearRect', 'arc', 'roundRect', 'beginPath']) {
        const orig = proto[fn];
        proto[fn] = function patched(...args) { P.drawCalls += 1; return orig.apply(this, args); };
      }
    });

    step = '双击空白建节点';
    // —— 1. 双击空白 → 节点 +1，编辑器立刻出现，节点以点击点为中心 ——
    const before = await canvasState(page);
    const rect = await page.locator('[data-testid="canvas-stage"]').boundingBox();
    const spot = findEmptySpot(before, rect);
    assert.ok(spot, '画布上应有空白处可双击');
    await page.mouse.dblclick(spot.x, spot.y);
    await page.locator(EDITOR).waitFor({ state: 'visible', timeout: 8_000 });
    // 新节点要等服务端结构树回来才画得出来。
    await page.waitForFunction((n) => {
      const el = document.querySelector('[data-testid="canvas-stage"]');
      return el && JSON.parse(el.getAttribute('data-canvas-nodes') || '[]').length === n;
    }, before.nodes.length + 1, { timeout: 8_000 });

    const after = await canvasState(page);
    assert.equal(after.nodes.length, before.nodes.length + 1, '双击空白应新建 1 个节点');
    const fresh = after.nodes.find((n) => !before.nodes.some((b) => b.key === n.key));
    assert.ok(fresh, '应能认出新节点');
    // 几何：以点击点为中心（实测像素偏差）。
    const center = worldToPage(after, rect, fresh.x + fresh.w / 2, fresh.y + fresh.h / 2);
    const devX = center.x - spot.x;
    const devY = center.y - spot.y;
    metrics.create = {
      clickPoint: { x: spot.x, y: spot.y },
      nodeCenter: { x: center.x, y: center.y },
      centerDeviationPx: Number(Math.hypot(devX, devY).toFixed(2)),
      centerDeviationX: Number(devX.toFixed(2)),
      centerDeviationY: Number(devY.toFixed(2)),
    };
    assert.ok(Math.hypot(devX, devY) <= 2.5, `新节点应以点击点为中心，实测偏差 ${Math.hypot(devX, devY).toFixed(2)}px`);

    // 就地表单：占位名全选，敲字即替换。
    const editorValue = await page.locator(EDITOR).inputValue();
    assert.equal(editorValue, '...', '就地表单应带 NX-PG 的占位名 "..."');
    await page.locator(EDITOR).type('新块标题');
    await page.keyboard.press('Enter');
    await page.locator(EDITOR).waitFor({ state: 'detached', timeout: 5_000 });

    step = '改名落盘';
    // —— 3. 条目数据里块标题已更新 ——
    await page.waitForFunction(async ({ id, key }) => {
      const r = await fetch(`/api/entries/${id}`);
      const j = await r.json();
      const row = (j.data?.structure || []).find((n) => n.key === key);
      return row?.label === '新块标题';
    }, { id: created.id, key: fresh.key }, { timeout: 8_000 }).catch(() => {});
    const storedEntry = await api(`/api/entries/${created.id}`);
    const row = (storedEntry.structure || []).find((n) => n.key === fresh.key);
    assert.equal(row?.label, '新块标题', '块标题应已更新（服务端数据）');
    // 画布节点标题与块标题同源（#87 的一一对应不破）。
    await page.waitForFunction(({ key, label }) => {
      const el = document.querySelector('[data-testid="canvas-stage"]');
      const nodes = JSON.parse(el?.getAttribute('data-canvas-nodes') || '[]');
      return nodes.find((n) => n.key === key)?.label === label;
    }, { key: fresh.key, label: '新块标题' }, { timeout: 8_000 });
    const renamed = await canvasState(page);
    assert.equal(renamed.nodes.find((n) => n.key === fresh.key)?.label, '新块标题', '画布节点标题应与块标题同源');

    step = '位置落盘';
    // —— 5. 位置落盘到 canvas.positions[newKey] ——
    await page.waitForTimeout(900);
    const stored = await api(`/api/entries/${created.id}`);
    const pos = stored.canvas?.positions?.[fresh.key];
    assert.ok(pos, '新节点的位置应落盘到 canvas.positions');
    assert.equal(pos.x, fresh.x, '落盘位置 x 应与画布一致');
    assert.equal(pos.y, fresh.y, '落盘位置 y 应与画布一致');

    step = '双击已有连线不创建';
    // —— 2b. 双击连线 → 不创建 ——
    const st2 = await canvasState(page);
    const rect2 = await page.locator('[data-testid="canvas-stage"]').boundingBox();
    const seg = st2.links[0];
    assert.ok(seg, '这条条目应有一条链接');
    const mid = worldToPage(st2, rect2, (seg.x1 + seg.x2) / 2, (seg.y1 + seg.y2) / 2);
    const nodesBefore = st2.nodes.length;
    await page.mouse.dblclick(mid.x, mid.y);
    await page.waitForTimeout(1200);
    const st3 = await canvasState(page);
    assert.ok(st3, '双击连线后画布应还在（连线不是节点，不会跳到块视图）');
    assert.equal(st3.nodes.length, nodesBefore, '双击已有连线不应创建节点');
    assert.equal(await page.locator(EDITOR).count(), 0, '双击已有连线不应打开编辑器');

    step = '双击已有节点不创建';
    // —— 2a. 双击节点 → 不创建（单击节点跳块视图是既有行为，不改）——
    const blocksBefore = (await api(`/api/entries/${created.id}`)).structure.length;
    const st4 = await canvasState(page);
    const rect4 = await page.locator('[data-testid="canvas-stage"]').boundingBox();
    const target = st4.nodes[0];
    const tp = worldToPage(st4, rect4, target.x + target.w / 2, target.y + target.h / 2);
    await page.mouse.dblclick(tp.x, tp.y);
    await page.waitForTimeout(1200);
    const blocksAfter = (await api(`/api/entries/${created.id}`)).structure.length;
    assert.equal(blocksAfter, blocksBefore, '双击已有节点不应创建新块');

    step = '切回画布';
    // 双击节点会跳回块视图（既有手势），切回画布继续测。
    if (!(await page.locator('[data-testid="canvas-stage"]').count())) {
      const backToCanvas = '.rail-prop:has(.rail-prop-k:text-is("呈现")) .view-seg-item:has-text("画布")';
      await page.locator(backToCanvas).first().click();
      await page.locator('[data-testid="canvas-stage"]').waitFor({ timeout: 10_000 });
    }

    step = 'Alt+方向键建节点';
    // —— 6. 方向键建节点（NX-PG 的 A-arrow*）——
    const st5 = await canvasState(page);
    const anchor = st5.nodes.find((n) => n.key === fresh.key);
    assert.ok(anchor, '新节点应还在');
    // 选中它（画布上的选中态由点击设置；这里直接点它——会跳块视图，
    // 所以改用「双击建出来的那一个仍是选中态」这条：先按 Alt+方向键看有没有反应）。
    const nodesBeforeDir = st5.nodes.length;
    await page.evaluate(() => {
      // 选中新建的节点：模拟一次「点节点但不在画布上跳转」——直接触发 onSelect 做不到，
      // 改用键盘路径前先把选中态设好：点一下节点会跳块视图，所以这里用 Alt+方向键前的
      // 「当前选中」= 刚建好的那个（画布上仍是选中态：accentSoft 底 + accent 边）。
      window.__anchorKey = null;
    });
    // 先点一次新节点把它变成「当前选中」（单击会跳块视图，跳完再切回来，选中态还在）。
    const rect5 = await page.locator('[data-testid="canvas-stage"]').boundingBox();
    const ap = worldToPage(st5, rect5, anchor.x + anchor.w / 2, anchor.y + anchor.h / 2);
    await page.mouse.click(ap.x, ap.y);
    await page.waitForTimeout(600);
    if (!(await page.locator('[data-testid="canvas-stage"]').count())) {
      const backToCanvas2 = '.rail-prop:has(.rail-prop-k:text-is("呈现")) .view-seg-item:has-text("画布")';
      await page.locator(backToCanvas2).first().click();
      await page.locator('[data-testid="canvas-stage"]').waitFor({ timeout: 10_000 });
    }
    await page.keyboard.press('Alt+ArrowRight');
    await page.locator(EDITOR).waitFor({ state: 'visible', timeout: 8_000 });
    // 编辑器先出现，节点要等服务端结构树回来才画得出来——这里等它，别抢跑。
    await page.waitForFunction((n) => {
      const el = document.querySelector('[data-testid="canvas-stage"]');
      return el && JSON.parse(el.getAttribute('data-canvas-nodes') || '[]').length === n;
    }, nodesBeforeDir + 1, { timeout: 8_000 });
    const st6 = await canvasState(page);
    assert.equal(st6.nodes.length, nodesBeforeDir + 1, 'Alt+方向键应新建 1 个节点');
    const dirNode = st6.nodes.find((n) => !st5.nodes.some((m) => m.key === n.key));
    assert.ok(dirNode, '应能认出方向建出来的新节点');
    // NX-PG 的对齐规则：新节点左上角 = 锚点的 rightTop。
    assert.equal(dirNode.x, anchor.x + anchor.w, '方向节点 x 应落在锚点右边缘');
    assert.equal(dirNode.y, anchor.y, '方向节点 y 应与锚点对齐');
    metrics.direction = { anchor: { x: anchor.x, y: anchor.y, w: anchor.w }, created: { x: dirNode.x, y: dirNode.y } };
    await page.keyboard.press('Escape');
    await page.locator(EDITOR).waitFor({ state: 'detached', timeout: 5_000 });

    step = '编辑中锁相机';
    // —— 6.5 编辑中相机锁（NX-PG 的 isCameraLocked）：拖空白/滚轮都不能动镜头 ——
    const stLock = await canvasState(page);
    const rectLock = await page.locator('[data-testid="canvas-stage"]').boundingBox();
    const spotLock = findEmptySpot(stLock, rectLock);
    assert.ok(spotLock, '应有空白处可开编辑器');
    await page.mouse.dblclick(spotLock.x, spotLock.y);
    await page.locator(EDITOR).waitFor({ state: 'visible', timeout: 8_000 });
    // 拖空白（平移手势）与滚轮（缩放手势）都来一遍。
    await page.mouse.move(spotLock.x, spotLock.y);
    await page.mouse.down();
    for (let i = 1; i <= 12; i += 1) await page.mouse.move(spotLock.x + i * 8, spotLock.y - i * 5);
    await page.mouse.up();
    await page.mouse.wheel(0, -240);
    await page.waitForTimeout(300);
    const stLocked = await canvasState(page);
    assert.equal(stLocked.camera.x, stLock.camera.x, '编辑中拖空白不应平移相机');
    assert.equal(stLocked.camera.y, stLock.camera.y, '编辑中拖空白不应平移相机');
    assert.equal(stLocked.camera.scale, stLock.camera.scale, '编辑中滚轮不应缩放相机');
    // 节点也不该被拖走（拖拽手势同样被锁）。
    const lockedAnchor = stLocked.nodes.find((n) => n.key === dirNode.key);
    assert.equal(lockedAnchor.x, dirNode.x, '编辑中不应拖动节点位置');
    assert.equal(lockedAnchor.y, dirNode.y, '编辑中不应拖动节点位置');
    await page.keyboard.press('Escape');
    await page.locator(EDITOR).waitFor({ state: 'detached', timeout: 5_000 });
    metrics.cameraLock = { passed: true };

    step = 'Escape 保留文本';
    // —— 4. Escape 的 NX-PG 语义：结束编辑但**保留已输入的文本** ——
    const st7 = await canvasState(page);
    const rect7 = await page.locator('[data-testid="canvas-stage"]').boundingBox();
    const spot2 = findEmptySpot(st7, rect7);
    assert.ok(spot2, '画布上应有第二块空白处');
    await page.mouse.dblclick(spot2.x, spot2.y);
    await page.locator(EDITOR).waitFor({ state: 'visible', timeout: 8_000 });
    await page.locator(EDITOR).type('保留我');
    await page.keyboard.press('Escape');
    await page.locator(EDITOR).waitFor({ state: 'detached', timeout: 5_000 });
    await page.waitForTimeout(900);
    const afterEsc = await api(`/api/entries/${created.id}`);
    const escRows = (afterEsc.structure || []).filter((n) => n.label === '保留我');
    assert.equal(escRows.length, 1, 'Escape 应保留已输入的文本（NX-PG 语义），而不是撤销');
    metrics.escape = { keptLabel: '保留我', rows: escRows.length };

    step = '流畅性实测';
    // —— 7. 流畅性：拖拽每帧绘制调用、帧耗时 P50、静止 600ms 0 重绘 ——
    // 先等闪光彻底走完（闪光走完就该回到脏标记策略，不能开始空转重绘）。
    await page.waitForTimeout(900);
    await page.evaluate(() => { window.__probe.reset(); });
    await page.waitForTimeout(600);
    const idleAfterFlash = await page.evaluate(() => window.__probe.snapshot());
    metrics.idleAfterFlash = { windowMs: 600, redraws: idleAfterFlash.redraws, drawCalls: idleAfterFlash.drawCalls };
    assert.equal(idleAfterFlash.redraws, 0, `闪光结束后静止 600ms 不该重绘，实得 ${idleAfterFlash.redraws} 次`);

    const st8 = await canvasState(page);
    const rect8 = await page.locator('[data-testid="canvas-stage"]').boundingBox();
    const dragTarget = st8.nodes[0];
    const dp = worldToPage(st8, rect8, dragTarget.x + dragTarget.w / 2, dragTarget.y + dragTarget.h / 2);
    await page.evaluate(() => { window.__probe.reset(); });
    await page.mouse.move(dp.x, dp.y);
    await page.mouse.down();
    for (let i = 1; i <= 30; i += 1) await page.mouse.move(dp.x + i * 6, dp.y + i * 3);
    await page.mouse.up();
    const dragProbe = await page.evaluate(() => window.__probe.snapshot());
    assert.ok(dragProbe.redraws > 0, '拖拽期间应重绘出帧');
    const perFrame = dragProbe.drawCalls / dragProbe.redraws;
    const sorted = dragProbe.drawDur.slice().sort((a, b) => a - b);
    metrics.nodeDrag = {
      redraws: dragProbe.redraws,
      drawCalls: dragProbe.drawCalls,
      drawCallsPerRedraw: Number(perFrame.toFixed(2)),
      drawCostMsP50: Number(sorted[Math.floor(sorted.length / 2)].toFixed(2)),
      drawCostMsMax: Number(Math.max(...dragProbe.drawDur).toFixed(2)),
    };
    assert.ok(perFrame < 200, `每帧绘制调用不该爆炸：${perFrame}`);

    await page.waitForTimeout(1200);
    await page.evaluate(() => { window.__probe.reset(); });
    await page.waitForTimeout(600);
    const idle = await page.evaluate(() => window.__probe.snapshot());
    metrics.idle = { windowMs: 600, redraws: idle.redraws, drawCalls: idle.drawCalls };
    assert.equal(idle.redraws, 0, `静止 600ms 不该重绘（脏标记策略），实得 ${idle.redraws} 次`);

    metrics.createLatencyMs = await page.evaluate(() => window.__probe.createLatencyMs);

    step = '切条目再切回来';
    // —— 5b. 切条目再切回来：位置与名字都还在 ——
    await page.evaluate((id) => { window.location.hash = `#/entries?entry=${id}`; }, other.id);
    await page.waitForFunction(() => document.querySelector('.crumb-entry')?.textContent?.trim() === '另一条', null, { timeout: 10_000 });
    await page.evaluate((id) => { window.location.hash = `#/entries?entry=${id}`; }, created.id);
    await page.waitForFunction(() => document.querySelector('.crumb-entry')?.textContent?.trim() === '建块用例', null, { timeout: 10_000 });
    await page.locator('[data-testid="canvas-stage"]').waitFor({ timeout: 10_000 });
    const restored = await canvasState(page);
    const restoredNode = restored.nodes.find((n) => n.key === fresh.key);
    assert.ok(restoredNode, '切回条目后新节点应还在');
    assert.equal(restoredNode.x, fresh.x, '切回条目后位置应不变');
    assert.equal(restoredNode.y, fresh.y, '切回条目后位置应不变');
    assert.equal(restoredNode.label, '新块标题', '切回条目后标题应不变');
    const restoredPos = (await api(`/api/entries/${created.id}`)).canvas?.positions?.[fresh.key];
    assert.ok(restoredPos, '切回条目后位置应仍落盘');

    assert.deepEqual(errors, [], `浏览器报错：${errors.join(' | ')}`);

    const out = join(home, 'metrics.json');
    await writeFile(out, JSON.stringify(metrics, null, 2), 'utf8');
    process.stdout.write(`\n[canvas-create-metrics] ${JSON.stringify(metrics)}\n`);
  } catch (e) {
    throw new Error(`[${step}] ${e?.message || e}\n服务端日志:\n${log.join('')}`);
  } finally {
    if (browser) await browser.close();
    child.kill();
    await new Promise((r) => setTimeout(r, 300));
  }
});
