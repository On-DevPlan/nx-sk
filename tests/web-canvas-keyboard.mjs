// 任务 #93：画布键盘对齐 NX-PG 的真机回归（Playwright 隔离探针）。
//
// 本轮修的四类差异，逐条断言（对照表见 .tool/93/四维度全量差异清单.md）：
//   S1. Ctrl+A → 全选（节点 + 连线都进 data-canvas-selection）；
//   S2. 方向键 = 选邻（条带优先 / 45° 扇形兜底 / 没邻居不动）；Shift+方向 = 加选；
//       Ctrl+方向按住 = 持续移动（松开落盘）；Ctrl+Alt+方向 = 跳 ±100；
//   S3. Shift+滚轮 = 横向平移（scale 不变）；Ctrl/Alt+滚轮 = 无操作；普通滚轮 = 缩放（不回退）；
//   S4. Ctrl+Enter = 进就地改名；编辑期间键盘守卫（Ctrl+A / Delete / 方向键不触发画布行为）。
//
// 隔离纪律：端口由内核分配（不碰主人 7866/5180），NX_SK_HOME / NX_SK_STORE_DB 指到临时目录。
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

/** 计量桶（与既有 web 测试同风格：测试内收集，末尾输出）。 */
const metricsAll = {};

async function waitUp(base) {
  for (let i = 0; i < 160; i += 1) {
    try { const r = await fetch(`${base}/api/bootstrap`); if (r.ok) return; } catch { /* up soon */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`服务没起来: ${base}`);
}

/** 画布视图里读节点/链接/摄像机/选中的 DOM 契约。 */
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

/** 往画布派一条带修饰键的 WheelEvent（Playwright 的 mouse.wheel 带不了修饰键）。 */
function dispatchWheel(page, init) {
  return page.evaluate((opts) => {
    const el = document.querySelector('[data-testid="canvas-stage"]');
    el.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, ...opts }));
  }, init);
}

test('web canvas keyboard：Ctrl+A 全选、方向键导航/移动、Shift+滚轮横移、Ctrl+Enter 进编辑、输入框守卫', { skip, timeout: 600_000 }, async () => {
  const { chromium } = await import('playwright-core');
  const home = await mkdtemp(join(tmpdir(), 'nx-sk-canvas-keyboard-'));
  const evidenceDir = join(ROOT, '.tool/93/after');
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

    // —— 造条目：网格摆在远处（内置 source 字段留在原点附近，永远进不了候选）——
    const created = await api('/api/entries', 'POST', { title: '键盘用例' });
    await api(`/api/entries/${created.id}`, 'PATCH', { canvas: { positions: {}, links: [] } });
    const bA = await api(`/api/entries/${created.id}/blocks`, 'POST', { name: '甲块', type: 'text' });
    const bB = await api(`/api/entries/${created.id}/blocks`, 'POST', { name: '乙块', type: 'text' });
    const bC = await api(`/api/entries/${created.id}/blocks`, 'POST', { name: '丙块', type: 'text' });
    const kA = bA.added.key;
    const kB = bB.added.key;
    const kC = bC.added.key;
    // 甲(2000,2000) 乙(2400,2000) 丙(2000,2200)，节点 200x52。
    // 相机摆到网格正中（x/y=画布中心的 世界坐标）：网格摆在远离原点的位置，
    // 让内置 source 字段（留在自动排版位）永远进不了导航候选。
    const pos = { [kA]: { x: 2000, y: 2000 }, [kB]: { x: 2400, y: 2000 }, [kC]: { x: 2000, y: 2200 } };
    await api(`/api/entries/${created.id}`, 'PATCH', {
      canvas: {
        positions: pos,
        links: [{ id: 'lk_1', from: kA, to: kB }],
        camera: { x: 2240, y: 2100, scale: 1 },
      },
    });

    browser = await chromium.launch({ executablePath: CHROME, headless: true });
    const page = await browser.newPage({ viewport: { width: 1440, height: 950 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

    await page.goto(`${base}/#/entries?entry=${created.id}`, { waitUntil: 'networkidle' });
    await page.locator('.template-wrap').waitFor({ timeout: 15_000 });
    await page.waitForFunction(() => document.querySelector('.crumb-entry')?.textContent?.trim() === '键盘用例', null, { timeout: 10_000 });

    step = '切到画布';
    const railCanvas = '.rail-prop:has(.rail-prop-k:text-is("呈现")) .view-seg-item:has-text("画布")';
    await page.locator(railCanvas).first().waitFor({ state: 'visible', timeout: 15_000 });
    await page.locator(railCanvas).first().click();
    await page.locator('[data-testid="canvas-stage"]').waitFor({ timeout: 10_000 });
    await page.waitForTimeout(200);

    // 相机摆在网格正中（伺服端 camera 会在加载时下发）。
    const rect = await page.locator('[data-testid="canvas-stage"]').boundingBox();
    let st = await canvasState(page);
    assert.ok(st.nodes.some((n) => n.key === kA), '画布上应有甲块');

    const nodeA = () => st.nodes.find((n) => n.key === kA);
    const centerOf = (key) => {
      const n = st.nodes.find((x) => x.key === key);
      // DOM 契约里节点是 {key,x,y,w,h,label}（w/h 不是 width/height）。
      return worldToPage(st, rect, n.x + n.w / 2, n.y + n.h / 2);
    };
    const clickNode = async (key) => {
      const c = centerOf(key);
      await page.mouse.click(c.x, c.y);
    };
    const refresh = async () => { st = await canvasState(page); };
    const shot = (name) => page.screenshot({ path: join(evidenceDir, name) });

    // ——— S1. Ctrl+A 全选 ———
    step = 'Ctrl+A 全选';
    await page.mouse.click(rect.x + 40, rect.y + 40); // 点空白清选择
    await refresh();
    assert.ok(!st.selection.nodes.length, '点空白后应无选中');
    await page.keyboard.press('Control+a');
    await refresh();
    assert.equal(st.selection.nodes.length, st.nodes.length, 'Ctrl+A 应选中画布上全部节点（含内置 source 字段）');
    assert.ok(st.selection.nodes.includes(kA) && st.selection.nodes.includes(kC), '全选应包含甲/丙块');
    assert.deepEqual(st.selection.links, ['lk_1'], 'Ctrl+A 应连连线一起选中');
    metricsAll.sel = { nodes: st.selection.nodes.length, links: st.selection.links.length };
    await shot('kb-1-select-all.png');

    // ——— S2a. 方向键导航（条带优先）———
    step = '方向键导航';
    await clickNode(kA);
    await refresh();
    assert.deepEqual(st.selection.nodes, [kA], '点击甲块应单选');
    await page.keyboard.press('ArrowRight');
    await refresh();
    assert.deepEqual(st.selection.nodes, [kB], '甲块按 → 应选中右边的乙块（条带）');
    await page.keyboard.press('ArrowDown');
    await refresh();
    assert.deepEqual(st.selection.nodes, [kB], '乙块按 ↓ 下方无邻居（丙块不构成条带也不进扇形），选中应不变');
    await page.keyboard.press('ArrowDown'); // 从乙块继续 ↓ 仍无邻居
    await refresh();
    assert.deepEqual(st.selection.nodes, [kB], '重复 ↓ 不应凭空选中');
    await shot('kb-2-arrow-right.png');
    // 回到甲块走 ↓：条带命中丙块。
    await clickNode(kA);
    await page.keyboard.press('ArrowDown');
    await refresh();
    assert.deepEqual(st.selection.nodes, [kC], '甲块按 ↓ 应选中正下方的丙块');

    // ——— S2b. Shift+方向 = 加选 ———
    step = 'Shift+方向加选';
    await clickNode(kA);
    await page.keyboard.press('Shift+ArrowRight');
    await refresh();
    assert.deepEqual(st.selection.nodes, [kA, kB], 'Shift+→ 应保留甲块并追加乙块');
    await shot('kb-3-shift-add.png');

    // ——— S2c. Ctrl+方向 = 持续移动（按住加速，松开落盘）———
    step = 'Ctrl+方向持续移动';
    await page.keyboard.press('Control+z'); // 干扰键：画布无撤销，不应有任何效果
    await refresh();
    assert.deepEqual(st.selection.nodes, [kA, kB], '未实现的 Ctrl+Z 不应改变选中（差异如实存在，但不得误伤）');
    const axBefore = nodeA().x;
    await page.keyboard.down('Control');
    await page.keyboard.down('ArrowRight');
    await page.waitForTimeout(350);
    await page.keyboard.up('ArrowRight');
    await page.keyboard.up('Control');
    // 松开后速度要衰减到 0 才 commit（NX-PG 的自然衰减；约 300ms），
    // data-canvas-nodes 只在 commit 时重写——等属性真的变，别猜睡眠时长。
    await page.waitForFunction(([x0, key]) => {
      const el = document.querySelector('[data-testid="canvas-stage"]');
      const n = JSON.parse(el.getAttribute('data-canvas-nodes') || '[]').find((m) => m.key === key);
      return n && n.x > x0 + 40;
    }, [axBefore, kA], { timeout: 6_000 });
    await refresh();
    const movedBy = nodeA().x - axBefore;
    assert.ok(movedBy > 40, `按住 Ctrl+→ 350ms 应把甲块明显右移（实移 ${movedBy}px）`);
    assert.deepEqual(st.selection.nodes, [kA, kB], '键盘移动不改选中');
    await shot('kb-4-ctrl-move.png');
    // 落盘：等防抖 PATCH 写回服务端。
    await page.waitForTimeout(900);
    const afterMove = await api(`/api/entries/${created.id}`);
    const savedA = afterMove.canvas?.positions?.[kA];
    assert.ok(savedA && Math.abs(savedA.x - nodeA().x) <= 1, `服务端应收到移动后的位置（服务端 ${savedA?.x} vs 画布 ${nodeA().x}）`);

    // ——— S2d. Ctrl+Alt+方向 = 跳 ±100 ———
    step = 'Ctrl+Alt+方向跳跃';
    await refresh();
    const bxBefore = st.nodes.find((n) => n.key === kB).y;
    await page.keyboard.press('Control+Alt+ArrowDown');
    await page.waitForTimeout(300);
    await refresh();
    const jumped = st.nodes.find((n) => n.key === kB).y - bxBefore;
    assert.equal(jumped, 100, `Ctrl+Alt+↓ 应恰好下移 100（实移 ${jumped}）`);
    await shot('kb-5-jump-100.png');

    // ——— S3. 滚轮档位：Shift=横移 / Ctrl、Alt=无操作 / 普通=缩放 ———
    step = '滚轮修饰键档位';
    await refresh();
    const camBefore = { ...st.camera };
    await dispatchWheel(page, { deltaY: 120, shiftKey: true });
    await page.waitForTimeout(60);
    await refresh();
    assert.ok(Math.abs(st.camera.x - camBefore.x - 120) < 1, `Shift+滚轮应横向平移 +120/scale（实移 ${st.camera.x - camBefore.x}）`);
    assert.equal(st.camera.scale, camBefore.scale, 'Shift+滚轮不应改变缩放');
    await shot('kb-6-shift-wheel.png');
    // 以横移后的相机为基准验「无操作」档位。
    const camAfterPan = { ...st.camera };
    await dispatchWheel(page, { deltaY: -120, ctrlKey: true });
    await page.waitForTimeout(60);
    await refresh();
    assert.deepEqual(st.camera, camAfterPan, 'Ctrl+滚轮应无操作（相机完全不动）');
    await dispatchWheel(page, { deltaY: -120, altKey: true });
    await page.waitForTimeout(60);
    await refresh();
    assert.deepEqual(st.camera, camAfterPan, 'Alt+滚轮应无操作');
    await dispatchWheel(page, { deltaY: -120 });
    await page.waitForTimeout(60);
    await refresh();
    assert.ok(st.camera.scale > camAfterPan.scale, '普通滚轮仍应放大（#91 不回退）');
    await shot('kb-7-plain-wheel.png');

    // ——— S4. Ctrl+Enter 进就地改名 + 编辑期键盘守卫 ———
    step = 'Ctrl+Enter 进编辑';
    await clickNode(kA);
    await page.keyboard.press('Control+Enter');
    await page.locator(EDITOR).waitFor({ state: 'visible', timeout: 5_000 });
    const editorValue = await page.locator(EDITOR).inputValue();
    assert.equal(editorValue, '甲块', 'Ctrl+Enter 应对选中节点开就地改名（预填当前标题）');
    await shot('kb-8-ctrl-enter-edit.png');
    // 编辑期间：Ctrl+A 不得全选画布（编辑器 textarea stopPropagation + 键盘钩子的可编辑守卫双保险）。
    await page.keyboard.press('Control+a');
    await refresh();
    assert.deepEqual(st.selection.nodes, [kA], '编辑期间 Ctrl+A 不得全选画布');
    assert.equal(await page.locator(EDITOR).count(), 1, '编辑期间 Ctrl+A 不得关掉编辑器（浏览器全选文本在 textarea 内）');
    await page.keyboard.press('Delete');
    await refresh();
    assert.ok(st.nodes.some((n) => n.key === kA), '编辑期间 Delete 不得删画布节点');
    assert.equal(await page.locator(EDITOR).count(), 1, '编辑期间 Delete 应只作用于文本框');
    // Escape 结束编辑（保留文本），焦点回画布。
    await page.keyboard.press('Escape');
    await page.locator(EDITOR).waitFor({ state: 'detached', timeout: 5_000 });
    // 空输入提交不写回：这里没改文本，标题不变。
    await refresh();
    assert.ok(st.nodes.some((n) => n.key === kA && n.label === '甲块'), '未改文本的编辑不应改标题');

    // ——— 输入框守卫：块视图那侧的输入框焦点不触发画布键 ———
    // 用就地改名编辑器本身就覆盖了「textarea 焦点」路径；这里再验一刀：
    // 编辑器开着时按方向键，画布选中不得变（方向键只是移动光标）。
    step = '输入框守卫（方向键）';
    await page.keyboard.press('Control+Enter');
    await page.locator(EDITOR).waitFor({ state: 'visible', timeout: 5_000 });
    await page.keyboard.press('ArrowRight');
    await refresh();
    assert.deepEqual(st.selection.nodes, [kA], '编辑期间方向键不得导航画布选中');
    await page.keyboard.press('Escape');
    await page.locator(EDITOR).waitFor({ state: 'detached', timeout: 5_000 });

    assert.deepEqual(errors, [], '页面 pageerror / console error 应为空');
  } catch (e) {
    await writeFile(join(ROOT, '.tool/93/after', 'keyboard-fail.txt'),
      `step=${step}\n${e.stack || e.message}\nserver log:\n${log.join('')}`).catch(() => {});
    throw e;
  } finally {
    if (browser) await browser.close().catch(() => {});
    child.kill();
  }
});

// 计量在文件头的 metricsAll 里收集，这里只输出。
test('web canvas keyboard：输出计量', () => {
  // eslint-disable-next-line no-console
  console.log(`[canvas-keyboard] ${JSON.stringify(metricsAll)}`);
});
