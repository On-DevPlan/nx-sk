// 任务 #87：画布视图的真机回归（Playwright 隔离探针）。
//
// 覆盖五件事：
//   1. 画布视图 ↔ 块视图即时切换（走「呈现」里的画布按钮，切换后立刻能画）；
//   2. 节点与块一一对应：画布上的节点 key 集合 == 块视图的 [data-block] key 集合；
//   3. 新增 / 删除链接，并验证链接落盘到条目数据、切条目再切回来仍然在；
//   4. 拖拽 / 缩放 / 平移的流畅性实测（真量出来的数字，不是编的）：
//      拖一个节点时统计「一帧里画了多少次」与「一帧的耗时」，
//      并统计整个拖拽过程的帧数与掉帧数；
//   5. pageerror 为空。
//
// 隔离纪律：端口由内核分配（落在 7900-7999 区间外也不碰 7866），
// NX_SK_HOME / NX_SK_STORE_DB 指到临时目录，绝不写用户真实数据。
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

test('web canvas：即时切换、节点与块一一对应、链接增删与持久化、拖拽缩放平移流畅性实测', { skip, timeout: 300_000 }, async () => {
  const { chromium } = await import('playwright-core');
  const home = await mkdtemp(join(tmpdir(), 'nx-sk-canvas-web-'));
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

    // —— 造一条有两个块的条目 ——
    const created = await api('/api/entries', 'POST', { title: '画布用例' });
    await api(`/api/entries/${created.id}/blocks`, 'POST', { name: '标题', type: 'text' });
    await api(`/api/entries/${created.id}/blocks`, 'POST', { name: '正文', type: 'textarea' });
    const other = await api('/api/entries', 'POST', { title: '另一条' });

    browser = await chromium.launch({ executablePath: CHROME, headless: true });
    const page = await browser.newPage({ viewport: { width: 1440, height: 950 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

    await page.goto(`${base}/#/entries?entry=${created.id}`, { waitUntil: 'networkidle' });
    await page.locator('.template-wrap').waitFor({ timeout: 15_000 });
    // 画布视图会替换掉正文面板，标题输入框不在场——用面包屑认条目。
    await page.waitForFunction(() => document.querySelector('.crumb-entry')?.textContent?.trim() === '画布用例', null, { timeout: 10_000 });

    step = '块清单';
    // —— 1. 先在块视图里记下块清单（画布视图会替换掉块视图，事后数不到）——
    const blocks = await page.evaluate(() => Array.from(document.querySelectorAll('[data-block]')).map((e) => ({
      key: e.getAttribute('data-block') || '',
      name: (e.getAttribute('data-name') || '').trim(),
      title: (e.querySelector('.blk-label, .panel-title')?.textContent || '').trim(),
    })));
    assert.ok(blocks.length >= 2, `这条条目至少要有两个块，实得 ${blocks.length}`);

    step = '切到画布';
    // —— 2. 块视图 → 画布视图：即时切换 ——
    // 任务 #88：呈现方式收成一个胶囊分段控件（卡片 / 文档 / 画布），右栏「呈现」属性行里。
    const railCanvas = '.rail-prop:has(.rail-prop-k:text-is("呈现")) .view-seg-item:has-text("画布")';
    assert.equal(await page.locator(railCanvas).count(), 1, '「呈现」里应有画布视图入口');
    await page.locator(railCanvas).first().click();
    await page.locator('[data-testid="canvas-stage"]').waitFor({ timeout: 10_000 });
    assert.equal((await api(`/api/entries/${created.id}`)).viewMode, 'canvas', '后端应记下 canvas 呈现');

    step = '节点对应';
    // —— 3. 节点与块一一对应 ——
    const st = await canvasState(page);
    assert.ok(st, '画布状态可读');
    const nodeKeys = st.nodes.map((n) => n.key).sort();
    assert.deepEqual(nodeKeys, blocks.map((b) => b.key).sort(), '画布节点 key 应与块视图 data-block 一一对应');
    assert.equal(st.nodes.length, blocks.length, '节点数应等于块数');
    // 标题同源：节点的 label 就是块的标题
    for (const n of st.nodes) {
      const b = blocks.find((x) => x.key === n.key);
      assert.ok(b, `节点 ${n.key} 应能对上块`);
      const titles = [b.name, b.title].filter(Boolean);
      assert.ok(titles.some((t) => t === n.label || t.includes(n.label)),
        `节点「${n.label}」的标题应同源于块（块标题：${JSON.stringify(titles)}）`);
    }

    step = '新增链接';
    // —— 3. 新增链接（连线模式：从节点 A 拖到节点 B）——
    const rect = await page.locator('[data-testid="canvas-stage"]').boundingBox();
    const [nodeA, nodeB] = st.nodes;
    const a = worldToPage(st, rect, nodeA.x + nodeA.w / 2, nodeA.y + nodeA.h / 2);
    const b = worldToPage(st, rect, nodeB.x + nodeB.w / 2, nodeB.y + nodeB.h / 2);
    await page.locator('.canvas-toolbar button:has-text("连线")').click();
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 8 });
    await page.mouse.move(b.x, b.y, { steps: 8 });
    await page.mouse.up();
    await page.waitForFunction(() => (document.querySelector('[data-testid="canvas-stage"]')?.getAttribute('data-canvas-links') || '[]') !== '[]', null, { timeout: 5_000 });
    const linked = await canvasState(page);
    assert.equal(linked.links.length, 1, '应建立 1 条链接');
    assert.equal(linked.links[0].from, nodeA.key);
    assert.equal(linked.links[0].to, nodeB.key);
    // 落盘：服务端条目数据里有这条链接
    await page.waitForTimeout(600);
    const stored = (await api(`/api/entries/${created.id}`)).canvas;
    assert.equal(stored.links.length, 1, '链接应落盘到条目数据');
    assert.equal(stored.links[0].from, nodeA.key);

    step = '切条目再切回';
    // —— 3b. 切到另一条条目再切回来：链接还在 ——
    await page.evaluate((id) => { window.location.hash = `#/entries?entry=${id}`; }, other.id);
    await page.waitForFunction(() => document.querySelector('.crumb-entry')?.textContent?.trim() === '另一条', null, { timeout: 10_000 });
    await page.evaluate((id) => { window.location.hash = `#/entries?entry=${id}`; }, created.id);
    // 画布视图会替换掉正文面板，标题输入框不在场——用面包屑认条目。
    await page.waitForFunction(() => document.querySelector('.crumb-entry')?.textContent?.trim() === '画布用例', null, { timeout: 10_000 });
    await page.locator('[data-testid="canvas-stage"]').waitFor({ timeout: 10_000 });
    const restored = await canvasState(page);
    assert.equal(restored.links.length, 1, '切回条目后链接应恢复');
    assert.equal(restored.links[0].from, nodeA.key);

    step = '流畅性实测';
    // —— 4. 流畅性实测 ——
    // 装一个探针：统计每帧的绘制调用次数与每帧耗时（真测量，不猜）。
    await page.evaluate(() => {
      // 探针：量三件事——重绘了几帧、每帧画了多少笔、每帧花了多少毫秒，
      // 以及「输入 → 出画」的延迟。所有数字都是浏览器里真跑出来的。
      const w = window;
      const P = {
        redraws: 0, drawCalls: 0, drawCallsPerFrame: [], drawDur: [], latency: [],
        inputAt: 0,
        reset() {
          this.redraws = 0; this.drawCalls = 0; this.drawCallsPerFrame = [];
          this.drawDur = []; this.latency = []; this.inputAt = 0;
        },
        snapshot() {
          return {
            redraws: this.redraws, drawCalls: this.drawCalls,
            drawCallsPerFrame: this.drawCallsPerFrame.slice(),
            drawDur: this.drawDur.slice(), latency: this.latency.slice(),
            zoom: (document.querySelector('.canvas-zoom')?.textContent || '').trim(),
          };
        },
      };
      w.__probe = P;
      // 帧成本：把 requestAnimationFrame 的回调包一层，量回调本身的耗时。
      const origRaf = w.requestAnimationFrame.bind(w);
      w.requestAnimationFrame = (cb) => origRaf((t) => {
        const t0 = performance.now();
        const before = P.drawCalls;
        cb(t);
        const dur = performance.now() - t0;
        // 这一帧里确实画了东西（不是空转）才算一次重绘。
        if (P.drawCalls > before) {
          P.redraws += 1;
          P.drawCallsPerFrame.push(P.drawCalls - before);
          P.drawDur.push(dur);
          if (P.inputAt > 0) {
            P.latency.push(t0 - P.inputAt);
            P.inputAt = 0;
          }
        }
      });
      // 绘制调用计数：统计 ctx 的常用绘制调用。
      const proto = CanvasRenderingContext2D.prototype;
      for (const fn of ['fill', 'stroke', 'fillText', 'strokeText', 'fillRect', 'clearRect', 'arc', 'roundRect', 'beginPath']) {
        const orig = proto[fn];
        proto[fn] = function patched(...args) { P.drawCalls += 1; return orig.apply(this, args); };
      }
      // 输入时刻：指针一动就记时间戳，下一帧出画时算延迟。
      document.addEventListener('pointermove', () => { P.inputAt = performance.now(); }, true);
      document.addEventListener('pointerdown', () => { P.inputAt = performance.now(); }, true);
      document.addEventListener('wheel', () => { P.inputAt = performance.now(); }, true);
    });

    step = '拖拽';
    // 4a. 拖一个节点：量「一帧的绘制成本」与「输入 → 出画」的延迟。
    const st2 = await canvasState(page);
    const rect2 = await page.locator('[data-testid="canvas-stage"]').boundingBox();
    const target = st2.nodes[0];
    const p0 = worldToPage(st2, rect2, target.x + target.w / 2, target.y + target.h / 2);
    await page.evaluate(() => { window.__probe.reset(); });
    await page.mouse.move(p0.x, p0.y);
    await page.mouse.down();
    const dragSteps = 30;
    for (let i = 1; i <= dragSteps; i += 1) {
      await page.mouse.move(p0.x + i * 6, p0.y + i * 3);
    }
    await page.mouse.up();
    const dragProbe = await page.evaluate(() => window.__probe.snapshot());
    assert.ok(dragProbe.redraws > 0, '拖拽期间应重绘出帧');
    // 节点多时（这里用两个块）一帧的绘制调用应是有限的小数字，不是随帧数线性膨胀。
    const perFrameCalls = dragProbe.drawCalls / dragProbe.redraws;
    assert.ok(perFrameCalls < 200, `每帧绘制调用不该爆炸：${perFrameCalls}`);
    metrics.nodeDrag = {
      redraws: dragProbe.redraws,
      drawCalls: dragProbe.drawCalls,
      drawCallsPerRedraw: Number(perFrameCalls.toFixed(2)),
      drawCostMsP50: Number(dragProbe.drawDur.sort((a, b) => a - b)[Math.floor(dragProbe.drawDur.length / 2)].toFixed(2)),
      drawCostMsMax: Number(Math.max(...dragProbe.drawDur).toFixed(2)),
      latencyMsP50: Number(dragProbe.latency.sort((a, b) => a - b)[Math.floor(dragProbe.latency.length / 2)].toFixed(2)),
      latencyMsMax: Number(Math.max(...dragProbe.latency).toFixed(2)),
    };

    step = '缩放';
    // 4b. 缩放：滚轮若干次，量重绘次数与每帧成本。
    await page.evaluate(() => { window.__probe.reset(); });
    for (let i = 0; i < 6; i += 1) {
      await page.mouse.wheel(0, -120);
      await page.waitForTimeout(30);
    }
    const zoomProbe = await page.evaluate(() => window.__probe.snapshot());
    assert.notEqual(zoomProbe.zoom, '100%', '滚轮应改变缩放');
    metrics.zoom = {
      redraws: zoomProbe.redraws,
      drawCalls: zoomProbe.drawCalls,
      zoom: zoomProbe.zoom,
      drawCostMsP50: Number((zoomProbe.drawDur.sort((a, b) => a - b)[Math.floor(zoomProbe.drawDur.length / 2)] || 0).toFixed(2)),
      drawCostMsMax: Number((Math.max(...zoomProbe.drawDur) || 0).toFixed(2)),
    };

    step = '平移';
    // 4c. 平移：空格 + 左键拖（任务 #90 起，空白左键拖改成框选，平移跟 NX-PG 一样走空格+左键 / 中键）。
    await page.evaluate(() => { window.__probe.reset(); });
    const before = (await canvasState(page)).camera;
    await page.keyboard.down('Space');
    await page.mouse.move(rect2.x + rect2.width - 60, rect2.y + rect2.height - 60);
    await page.mouse.down();
    for (let i = 1; i <= 20; i += 1) await page.mouse.move(rect2.x + rect2.width - 60 - i * 8, rect2.y + rect2.height - 60 - i * 4);
    await page.mouse.up();
    await page.keyboard.up('Space');
    const panProbe = await page.evaluate(() => window.__probe.snapshot());
    const after = (await canvasState(page)).camera;
    assert.notEqual(`${after.x},${after.y}`, `${before.x},${before.y}`, '拖空白处应平移摄像机');
    metrics.pan = {
      redraws: panProbe.redraws,
      drawCalls: panProbe.drawCalls,
      cameraFrom: { x: before.x, y: before.y },
      cameraTo: { x: after.x, y: after.y },
      drawCostMsP50: Number((panProbe.drawDur.sort((a, b) => a - b)[Math.floor(panProbe.drawDur.length / 2)] || 0).toFixed(2)),
      drawCostMsMax: Number((Math.max(...panProbe.drawDur) || 0).toFixed(2)),
    };

    // 静止时不该空转重绘：脏标记策略下，等待期间一次都不该重画。
    //
    // 先把「落盘那一跳」等过去：平移会节流写一次后端（320ms 防抖 + 往返），
    // 服务端回包会让父组件换一份 layout，画布因此重绘一次——那是**该**画的，
    // 不能算进「静止空转」里。所以先静置到落盘完成，再开窗测量。
    await page.waitForTimeout(1200);
    await page.evaluate(() => { window.__probe.reset(); });
    await page.waitForTimeout(600);
    const idle = await page.evaluate(() => window.__probe.snapshot());
    metrics.idle = { windowMs: 600, redraws: idle.redraws, drawCalls: idle.drawCalls };
    assert.equal(idle.redraws, 0, `静止 600ms 不该重绘（脏标记策略），实得 ${idle.redraws} 次`);

    step = '删除链接';
    // —— 5. 删除链接 ——
    await page.locator('.canvas-link-del').first().click();
    await page.waitForFunction(() => (document.querySelector('[data-testid="canvas-stage"]')?.getAttribute('data-canvas-links') || '[]') === '[]', null, { timeout: 5_000 });
    const afterDelete = await canvasState(page);
    assert.equal(afterDelete.links.length, 0, '链接应被删除');
    await page.waitForTimeout(600);
    const stored2 = (await api(`/api/entries/${created.id}`)).canvas;
    assert.equal(stored2.links.length, 0, '删除应落盘');

    step = '切回块视图';
    // —— 6. 画布 → 块视图：即时切回，且点节点能定位到块 ——
    // 任务 #88：画布态下右栏整个收起（画布占满内容区），切走的入口在画布工具条的分段控件里。
    const railBack = '.canvas-toolbar .view-seg-item:has-text("卡片")';
    assert.equal(await page.locator(railBack).count(), 1, '画布态下应有切回入口');
    await page.locator(railBack).first().click();
    await page.waitForFunction(() => !document.querySelector('[data-testid="canvas-stage"]'), null, { timeout: 5_000 });
    assert.equal((await api(`/api/entries/${created.id}`)).viewMode, 'card', '切回块视图后后端应是 card');

    assert.deepEqual(errors, [], `浏览器报错：${errors.join(' | ')}`);

    const out = join(home, 'metrics.json');
    await writeFile(out, JSON.stringify(metrics, null, 2), 'utf8');
    process.stdout.write(`\n[canvas-metrics] ${JSON.stringify(metrics)}\n`);
  } catch (e) {
    throw new Error(`[${step}] ${e?.message || e}\n服务端日志:\n${log.join('')}`);
  } finally {
    if (browser) await browser.close();
    child.kill();
    await new Promise((r) => setTimeout(r, 300));
  }
});
