// 任务 #90：画布手势的真机回归（Playwright 隔离探针）。
//
// 覆盖六件事（对应任务的验收清单）：
//   1. 空白处右键拖 → 画切线；拖动过程中被穿过的节点**标红预警**（data-canvas-cut）；
//      松手 → 被穿过的节点与连线**真的没了**（画布 + 服务端都验）；
//   2. 右键**不拖**（位移 < 5px）→ 出右键菜单；条目可用；Esc 关掉；
//   3. 空白处左键拖 → 画选择矩形；松手 → 框里的节点进入选中态；
//      **空格 + 左键拖** → 摄像机平移（data-canvas-camera 的 x/y 变化）；
//   4. 选中节点后按 Delete → 节点被删；**焦点在输入框里**时按 Delete → **不删**；
//   5. 按住 Shift 拖节点 → 单轴位移（两根轴的实际数字都记下来）；
//   6. 流畅性不回退：静止 1000ms = 0 次重绘；拖拽帧成本 P50；
//      节点 40 → 120 不涨帧成本（视锥裁剪还在）。
//
// 隔离纪律：端口由内核分配（不碰主人 7866），NX_SK_HOME / NX_SK_STORE_DB 指到临时目录。
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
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

/** 画布视图里读节点/链接/摄像机/选中/切线的 DOM 契约。 */
async function canvasState(page) {
  return page.evaluate(() => {
    const el = document.querySelector('[data-testid="canvas-stage"]');
    if (!el) return null;
    const read = (name, fallback) => {
      try { return JSON.parse(el.getAttribute(name) || fallback); } catch { return fallback; }
    };
    return {
      nodes: read('data-canvas-nodes', '[]'),
      links: read('data-canvas-links', '[]'),
      camera: read('data-canvas-camera', '{}'),
      selection: read('data-canvas-selection', '{"nodes":[],"links":[]}'),
      cut: read('data-canvas-cut', '{"active":false}'),
      rect: read('data-canvas-select-rect', 'null'),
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

test('web canvas gestures：切线删除、右键菜单、框选、平移、Delete、单轴锁、流畅性', { skip, timeout: 600_000 }, async () => {
  const { chromium } = await import('playwright-core');
  const home = await mkdtemp(join(tmpdir(), 'nx-sk-canvas-gestures-'));
  const evidenceDir = join(ROOT, '.tool/90/after');
  await mkdir(evidenceDir, { recursive: true });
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

    // —— 造一条有三个块的条目，并摆成一行（方便切线只穿过中间那个）——
    const created = await api('/api/entries', 'POST', { title: '手势用例' });
    await api(`/api/entries/${created.id}`, 'PATCH', { canvas: { positions: {}, links: [] } });
    const b1 = await api(`/api/entries/${created.id}/blocks`, 'POST', { name: '左块', type: 'text' });
    const b2 = await api(`/api/entries/${created.id}/blocks`, 'POST', { name: '中块', type: 'text' });
    const b3 = await api(`/api/entries/${created.id}/blocks`, 'POST', { name: '右块', type: 'text' });
    const k1 = b1.added.key;
    const k2 = b2.added.key;
    const k3 = b3.added.key;
    // 三个块排成一行：左(80,200) 中(380,200) 右(680,200)，节点 200x52。
    // 连线从左块中心到右块中心（y=226，水平）；切线垂直穿过中块并从 y=226 穿过这条连线，
    // 起点在连线拾取带之外（y=120），这样右键按下不会被 pickLink 判成「点连线」。
    const pos = { [k1]: { x: 80, y: 200 }, [k2]: { x: 380, y: 200 }, [k3]: { x: 680, y: 200 } };
    // 一条从左块拉到右块的连线：切线会同时穿过它（连线被切掉）。
    await api(`/api/entries/${created.id}`, 'PATCH', {
      canvas: { positions: pos, links: [{ id: 'lk_1', from: k1, to: k3 }] },
    });

    browser = await chromium.launch({ executablePath: CHROME, headless: true });
    const page = await browser.newPage({ viewport: { width: 1440, height: 950 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

    await page.goto(`${base}/#/entries?entry=${created.id}`, { waitUntil: 'networkidle' });
    await page.locator('.template-wrap').waitFor({ timeout: 15_000 });
    await page.waitForFunction(() => document.querySelector('.crumb-entry')?.textContent?.trim() === '手势用例', null, { timeout: 10_000 });

    step = '切到画布';
    const railCanvas = '.rail-prop:has(.rail-prop-k:text-is("呈现")) .view-seg-item:has-text("画布")';
    const toCanvas = async () => {
      if (await page.locator('[data-testid="canvas-stage"]').count()) return;
      await page.locator(railCanvas).first().waitFor({ state: 'visible', timeout: 15_000 });
      await page.locator(railCanvas).first().click();
      await page.locator('[data-testid="canvas-stage"]').waitFor({ timeout: 10_000 });
      await page.waitForTimeout(200);
    };
    await toCanvas();
    assert.equal(await page.locator(railCanvas).count(), 0, '画布态下右栏收起（呈现入口在工具条）');

    // 画布位置与节点状态要**一起**读：链接清单的增删会改画布高度，
    // 分开读会让「世界 → 页面」映射错位。
    const snapshot = async () => {
      const r = await page.locator('[data-testid="canvas-stage"]').boundingBox();
      return { st: await canvasState(page), rect: r };
    };

    let { st } = await snapshot();
    const rect = await page.locator('[data-testid="canvas-stage"]').boundingBox();
    // 每条条目自带一个内置 source 字段（原始资料），这里只算自己加的三个块。
    const sourceKey = st.nodes.find((n) => n.label === '原始资料')?.key || '';
    const ownNodes = () => st.nodes.filter((n) => n.key !== sourceKey);
    assert.equal(ownNodes().length, 3, '画布上应有三个自建节点（外加内置 source 字段）');
    const mid = st.nodes.find((n) => n.key === k2);
    assert.ok(mid, '应能找到中间那个节点');

    // ——— 1. 空白处右键拖 → 切线 → 被穿过的节点与连线被删 ———
    step = '右键拖动切线';
    const cutStart = worldToPage(st, rect, mid.x + mid.w / 2, mid.y - 80);
    const cutEnd = worldToPage(st, rect, mid.x + mid.w / 2, mid.y + mid.h + 40);
    await page.mouse.move(cutStart.x, cutStart.y);
    await page.mouse.down({ button: 'right' });
    await page.mouse.move((cutStart.x + cutEnd.x) / 2, cutStart.y, { steps: 6 });
    await page.screenshot({ path: join(evidenceDir, 'rec-cut-1-drag.png') });
    await page.mouse.move(cutEnd.x, cutEnd.y, { steps: 6 });
    await page.screenshot({ path: join(evidenceDir, 'rec-cut-2-warning.png') });
    const duringCut = await page.evaluate(() => { const el = document.querySelector('[data-testid="canvas-stage"]'); return { cut: JSON.parse(el?.getAttribute('data-canvas-cut') || '{"active":false}') }; });
    assert.equal(duringCut.cut.active, true, '右键拖动时应画出切线');
    assert.ok(duringCut.cut.nodes.includes(k2), `切线应预警被穿过的节点（实得 ${JSON.stringify(duringCut.cut.nodes)}）`);
    assert.ok(duringCut.cut.links.includes('lk_1'), '切线应预警被穿过的连线（实得 ' + JSON.stringify(duringCut.cut) + '）');
    metrics.cut = { nodes: duringCut.cut.nodes, links: duringCut.cut.links };
    await page.screenshot({ path: join(evidenceDir, 'shot-cut-line.png') });
    await page.mouse.up({ button: 'right' });
    await page.screenshot({ path: join(evidenceDir, 'rec-cut-3-after.png') });
    // 松手 → 节点与连线都被切掉。
    await page.waitForFunction((k) => {
      const el = document.querySelector('[data-testid="canvas-stage"]');
      const nodes = JSON.parse(el?.getAttribute('data-canvas-nodes') || '[]');
      return nodes.length === 3 && !nodes.some((n) => n.key === k);
    }, k2, { timeout: 8_000 });
    const afterCut = await canvasState(page);
    assert.equal(afterCut.nodes.length, 3, '被切过的节点应从画布上消失');
    assert.ok(!afterCut.nodes.some((n) => n.key === k2), '中间那个节点应被切掉');
    assert.ok(afterCut.nodes.some((n) => n.key === k1), '左块不该被切掉');
    assert.ok(afterCut.nodes.some((n) => n.key === k3), '右块不该被切掉');
    assert.equal(afterCut.links.length, 0, '被切穿的连线也应被删掉');
    await page.waitForTimeout(900);
    const afterCutServer = await api(`/api/entries/${created.id}`);
    assert.ok(!(afterCutServer.structure || []).some((n) => n.key === k2), '服务端结构里也不该再有被切的块');
    assert.equal((afterCutServer.canvas?.links || []).length, 0, '服务端条目数据里的连线也应被删');

    // ——— 2. 右键不拖 → 右键菜单 ———
    step = '右键菜单';
    st = await canvasState(page);
    const node1 = st.nodes.find((n) => n.key === k1);
    const p1 = worldToPage(st, rect, node1.x + node1.w / 2, node1.y + node1.h / 2);
    await page.mouse.click(p1.x, p1.y, { button: 'right' });
    await page.locator('[data-testid="canvas-menu"]').waitFor({ state: 'visible', timeout: 5_000 });
    const menuItems = await page.locator('[data-testid="canvas-menu"] .canvas-menu-item').allTextContents();
    assert.ok(menuItems.some((t) => t.includes('重命名')), `菜单应有「重命名」（实得 ${JSON.stringify(menuItems)}）`);
    assert.ok(menuItems.some((t) => t.includes('删除块')), '菜单应有「删除块」');
    assert.ok(menuItems.some((t) => t.includes('打开块视图')), '菜单应有「打开块视图」');
    metrics.menu = { items: menuItems };
    await page.screenshot({ path: join(evidenceDir, 'shot-context-menu.png') });
    // Esc 关掉。
    await page.keyboard.press('Escape');
    await page.locator('[data-testid="canvas-menu"]').waitFor({ state: 'detached', timeout: 5_000 });

    // 菜单里的「重命名」能真的用（复用 #89 的就地改名编辑器）。
    await page.mouse.click(p1.x, p1.y, { button: 'right' });
    await page.locator('[data-testid="canvas-menu"]').waitFor({ state: 'visible', timeout: 5_000 });
    await page.locator('[data-testid="canvas-menu"] .canvas-menu-item:has-text("重命名")').click();
    await page.locator(EDITOR).waitFor({ state: 'visible', timeout: 5_000 });
    await page.keyboard.press('Escape');
    await page.locator(EDITOR).waitFor({ state: 'detached', timeout: 5_000 });

    // ——— 3. 空白处左键拖 → 选择矩形 → 框里的节点被选中 ———
    step = '框选';
    st = await canvasState(page);
    const left = st.nodes.find((n) => n.key === k1);
    const right = st.nodes.find((n) => n.key === k3);
    const rectStart = worldToPage(st, rect, left.x - 40, left.y - 40);
    const rectEnd = worldToPage(st, rect, right.x + right.w + 40, right.y + right.h + 40);
    await page.mouse.move(rectStart.x, rectStart.y);
    await page.mouse.down();
    await page.mouse.move(rectEnd.x, rectEnd.y, { steps: 8 });
    await page.screenshot({ path: join(evidenceDir, 'rec-rect-1-drag.png') });
    const duringRect = await canvasState(page);
    assert.ok(duringRect.rect && duringRect.rect.w > 0, '拖动时应画出选择矩形');
    await page.screenshot({ path: join(evidenceDir, 'shot-rect-select.png') });
    await page.mouse.up();
    await page.waitForFunction(() => {
      const el = document.querySelector('[data-testid="canvas-stage"]');
      const sel = JSON.parse(el?.getAttribute('data-canvas-selection') || '{}');
      return (sel.nodes || []).length >= 2;
    }, null, { timeout: 5_000 });
    const afterRect = await canvasState(page);
    assert.ok(afterRect.selection.nodes.includes(k1), '框里的左块应被选中');
    assert.ok(afterRect.selection.nodes.includes(k3), '框里的右块应被选中');
    metrics.rectSelect = { selected: afterRect.selection.nodes };

    // ——— 4. 空格 + 左键拖 → 摄像机平移 ———
    step = '空格平移';
    const camBefore = (await canvasState(page)).camera;
    await page.keyboard.down('Space');
    await page.mouse.move(rectStart.x, rectStart.y);
    await page.mouse.down();
    for (let i = 1; i <= 12; i += 1) await page.mouse.move(rectStart.x + i * 7, rectStart.y + i * 3);
    await page.mouse.up();
    await page.keyboard.up('Space');
    const camAfter = (await canvasState(page)).camera;
    assert.notEqual(`${camAfter.x},${camAfter.y}`, `${camBefore.x},${camBefore.y}`, '空格 + 左键拖应平移摄像机');
    metrics.pan = { from: { x: camBefore.x, y: camBefore.y }, to: { x: camAfter.x, y: camAfter.y } };

    // ——— 5. Delete：选中后删掉；焦点在输入框里则不删 ———
    step = 'Delete 删除';
    st = await canvasState(page);
    const right2 = st.nodes.find((n) => n.key === k3);
    const p3 = worldToPage(st, rect, right2.x + right2.w / 2, right2.y + right2.h / 2);
    // 先测「焦点在可编辑元素里不删」：右键菜单 → 重命名 → 就地编辑器（textarea）→ 按 Delete。
    await page.mouse.click(p3.x, p3.y, { button: 'right' });
    await page.locator('[data-testid="canvas-menu"]').waitFor({ state: 'visible', timeout: 5_000 });
    await page.locator('[data-testid="canvas-menu"] .canvas-menu-item:has-text("重命名")').click();
    await page.locator(EDITOR).waitFor({ state: 'visible', timeout: 5_000 });
    await page.keyboard.press('Delete');
    await page.waitForTimeout(500);
    const afterEditorDelete = await canvasState(page);
    assert.ok(afterEditorDelete.nodes.some((n) => n.key === k3), '焦点在输入框里时按 Delete 不该删节点');
    metrics.deleteGuard = { guarded: true };
    await page.keyboard.press('Escape');
    await page.locator(EDITOR).waitFor({ state: 'detached', timeout: 5_000 });

    // 再测正常路径：选中节点按 Delete → 删掉（服务端也验）。
    st = await canvasState(page);
    const r3 = st.nodes.find((n) => n.key === k3);
    const pd = worldToPage(st, rect, r3.x + r3.w / 2, r3.y + r3.h / 2);
    await page.mouse.click(pd.x, pd.y);
    await page.keyboard.press('Delete');
    await page.waitForFunction((k) => {
      const el = document.querySelector('[data-testid="canvas-stage"]');
      const nodes = JSON.parse(el?.getAttribute('data-canvas-nodes') || '[]');
      return !nodes.some((n) => n.key === k);
    }, k3, { timeout: 8_000 });
    await page.waitForTimeout(900);
    const afterDeleteServer = await api(`/api/entries/${created.id}`);
    assert.ok(!(afterDeleteServer.structure || []).some((n) => n.key === k3), '服务端结构里也不该再有被删的块');
    metrics.delete = { deletedKey: k3 };

    // 被删的块是**归档**不是抹掉：可以用 restore 找回（值保留）。
    const restored = await api(`/api/entries/${created.id}/blocks/${encodeURIComponent(k3)}/restore`, 'POST', {});
    assert.ok(restored, '被删的块应能 restore 找回（归档语义）');
    await page.waitForTimeout(600);
    const afterRestore = await api(`/api/entries/${created.id}`);
    assert.ok((afterRestore.structure || []).some((n) => n.key === k3), 'restore 之后块应回到结构里');
    metrics.restore = { key: k3, ok: true };

    // ——— 6. Shift 拖动 = 单轴位移 ———
    step = 'Shift 单轴锁';
    st = await canvasState(page);
    const target = st.nodes.find((n) => n.key === k1);
    const before = { x: target.x, y: target.y };
    const pt = worldToPage(st, rect, target.x + target.w / 2, target.y + target.h / 2);
    await page.keyboard.down('Shift');
    await page.mouse.move(pt.x, pt.y);
    await page.mouse.down();
    await page.mouse.move(pt.x + 120, pt.y + 40);
    await page.mouse.up();
    await page.keyboard.up('Shift');
    await page.waitForTimeout(300);
    st = await canvasState(page);
    const after = st.nodes.find((n) => n.key === k1);
    const dx = after.x - before.x;
    const dy = after.y - before.y;
    metrics.axisLock = { before, after, dx, dy };
    assert.equal(dy, 0, `Shift 拖动应只走一根轴（y 位移应为 0，实得 ${dy}）`);
    assert.ok(Math.abs(dx) > 100, `x 位移应保留（实得 ${dx}）`);

    // ——— 7. 流畅性：静止 0 重绘 + 帧成本 P50 + 节点 40→120 不涨 ———
    step = '流畅性实测';
    // 装探针要在 reload 之后（刷新会把挂上去的 patch 清掉）。
    const installProbe = () => page.evaluate(() => {
      const w = window;
      const P = {
        redraws: 0, drawCalls: 0, drawDur: [],
        reset() { this.redraws = 0; this.drawCalls = 0; this.drawDur = []; },
        snapshot() {
          return {
            redraws: this.redraws, drawCalls: this.drawCalls, drawDur: this.drawDur.slice(),
          };
        },
      };
      w.__probe = P;
      const origRaf = w.requestAnimationFrame.bind(w);
      w.requestAnimationFrame = (cb) => origRaf((t) => {
        const t0 = performance.now();
        const beforeCalls = P.drawCalls;
        cb(t);
        const dur = performance.now() - t0;
        if (P.drawCalls > beforeCalls) {
          P.redraws += 1;
          P.drawDur.push(dur);
        }
      });
      const proto = CanvasRenderingContext2D.prototype;
      for (const fn of ['fill', 'stroke', 'fillText', 'strokeText', 'fillRect', 'clearRect', 'arc', 'roundRect', 'beginPath']) {
        const orig = proto[fn];
        proto[fn] = function patched(...args) { P.drawCalls += 1; return orig.apply(this, args); };
      }
    });

    const dragMeasure = async () => {
      const s = await canvasState(page);
      const r = await page.locator('[data-testid="canvas-stage"]').boundingBox();
      // 找一个当前在视野里的节点来拖。
      const visible = s.nodes.find((n) => {
        const p = worldToPage(s, r, n.x + n.w / 2, n.y + n.h / 2);
        return p.x > r.x + 20 && p.x < r.x + r.width - 20 && p.y > r.y + 20 && p.y < r.y + r.height - 20;
      });
      assert.ok(visible, '视野里应有可拖的节点');
      const p = worldToPage(s, r, visible.x + visible.w / 2, visible.y + visible.h / 2);
      await page.evaluate(() => { window.__probe.reset(); });
      await page.mouse.move(p.x, p.y);
      await page.mouse.down();
      for (let i = 1; i <= 20; i += 1) await page.mouse.move(p.x + i * 5, p.y + i * 3);
      await page.mouse.up();
      return page.evaluate(() => window.__probe.snapshot());
    };

    const p50 = (arr) => {
      const s = [...arr].sort((a, b) => a - b);
      return s.length ? Number(s[Math.floor(s.length / 2)].toFixed(2)) : 0;
    };

    // 先补到 40 个节点。
    let cur = await canvasState(page);
    for (let i = cur.nodes.length; i < 40; i += 1) {
      await api(`/api/entries/${created.id}/blocks`, 'POST', { name: `补块${i}`, type: 'text' });
    }
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForFunction(() => document.querySelector('.crumb-entry')?.textContent?.trim() === '手势用例', null, { timeout: 10_000 });
    await toCanvas();
    await installProbe();
    const drag40 = await dragMeasure();
    metrics.drag40 = {
      redraws: drag40.redraws,
      drawCallsPerFrame: Number((drag40.drawCalls / Math.max(1, drag40.redraws)).toFixed(2)),
      drawCostMsP50: p50(drag40.drawDur),
      drawCostMsMax: Number(Math.max(0, ...drag40.drawDur).toFixed(2)),
    };

    // 补到 120 个节点。
    cur = await canvasState(page);
    for (let i = cur.nodes.length; i < 120; i += 1) {
      await api(`/api/entries/${created.id}/blocks`, 'POST', { name: `补块${i}`, type: 'text' });
    }
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForFunction(() => document.querySelector('.crumb-entry')?.textContent?.trim() === '手势用例', null, { timeout: 10_000 });
    await toCanvas();
    await installProbe();
    const drag120 = await dragMeasure();
    metrics.drag120 = {
      nodes: (await canvasState(page)).nodes.length,
      redraws: drag120.redraws,
      drawCallsPerFrame: Number((drag120.drawCalls / Math.max(1, drag120.redraws)).toFixed(2)),
      drawCostMsP50: p50(drag120.drawDur),
      drawCostMsMax: Number(Math.max(0, ...drag120.drawDur).toFixed(2)),
    };
    assert.ok(
      metrics.drag120.drawCostMsP50 <= metrics.drag40.drawCostMsP50 + 0.15,
      `节点从 40 涨到 120 不该抬高帧成本（P50 ${metrics.drag40.drawCostMsP50} → ${metrics.drag120.drawCostMsP50}）`,
    );
    assert.ok(metrics.drag120.drawCallsPerFrame <= metrics.drag40.drawCallsPerFrame * 1.5,
      `节点从 40 涨到 120 不该抬高每帧绘制调用（${metrics.drag40.drawCallsPerFrame} → ${metrics.drag120.drawCallsPerFrame}）`);

    // 静止 1000ms = 0 次重绘（脏标记策略；新手势不许把静止画布点着）。
    await page.waitForTimeout(1500);
    await page.evaluate(() => { window.__probe.reset(); });
    await page.waitForTimeout(1000);
    const idle = await page.evaluate(() => window.__probe.snapshot());
    metrics.idle = { windowMs: 1000, redraws: idle.redraws, drawCalls: idle.drawCalls };
    assert.equal(idle.redraws, 0, `静止 1000ms 不该重绘，实得 ${idle.redraws} 次`);

    assert.deepEqual(errors, [], `浏览器报错：${errors.join(' | ')}`);

    const out = join(evidenceDir, 'metrics.json');
    await writeFile(out, JSON.stringify(metrics, null, 2), 'utf8');
    process.stdout.write(`\n[canvas-gestures-metrics] ${JSON.stringify(metrics)}\n`);
  } catch (e) {
    throw new Error(`[${step}] ${e?.message || e}\n服务端日志:\n${log.join('')}`);
  } finally {
    if (browser) await browser.close();
    child.kill();
    await new Promise((r) => setTimeout(r, 300));
  }
});
