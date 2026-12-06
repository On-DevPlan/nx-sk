// 结构树正文（任务 #77）：真 Chrome 里的拖拽 / 并排 / 比例拽线 / 键盘编排。
//
// 覆盖设计 §三/§四 的七条手感：换序、移入容器、并排、比例拽线、移出到根、容器嵌套、键盘换序。
// 服务端树操作已在 #76 单测里钉过；这里只证明**面板真的把手指动作翻成了那一次 move**。
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const BIN = join(ROOT, 'bin', 'nx-sk.mjs');

function chromePath() {
  const fromEnv = process.env.NX_SK_CHROME;
  if (fromEnv) return existsSync(fromEnv) ? fromEnv : null;
  const cands = process.platform === 'win32'
    ? ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe']
    : ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'];
  return cands.find((p) => existsSync(p)) || null;
}

async function havePlaywright() {
  try { await import('playwright-core'); return true; } catch { return false; }
}

function startServer(port, home) {
  const env = { ...process.env, NX_SK_HOME: home, NX_SK_STORE_DB: join(home, 'nxsk.db') };
  delete env.NX_SK_PASSPHRASE;
  const child = spawn(process.execPath, [BIN, 'serve', '--port', String(port), '--no-open'], { env, cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
  const log = [];
  child.stdout.on('data', (c) => log.push(String(c)));
  child.stderr.on('data', (c) => log.push(String(c)));
  return { child, log };
}

async function waitUp(base, tries = 160) {
  for (let i = 0; i < tries; i += 1) {
    try {
      const r = await fetch(`${base}/api/templates`);
      if (r.ok) return await r.json();
    } catch { /* 还没起来 */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`服务没起来: ${base}`);
}

const noPlaywright = !(await havePlaywright());
const noChrome = !chromePath();
const skip = noPlaywright ? 'playwright-core 未安装（pnpm i 后再跑）' : (noChrome ? '本机没有 Chrome（用 NX_SK_CHROME 指定）' : false);

test('web 结构树：换序 / 移入 / 并排 / 比例 / 移出 / 嵌套 / 键盘', { skip, timeout: 240_000 }, async () => {
  const { chromium } = await import('playwright-core');
  const home = await mkdtemp(join(tmpdir(), 'nx-sk-tree-web-'));
  // 端口段与 web-sop（7900–7969）/ web-grill（7970–7999）不重叠
  const port = 7860 + Math.floor(Math.random() * 30);
  const base = `http://127.0.0.1:${port}`;
  const { child, log } = startServer(port, home);
  let browser;
  let page;
  let entryId = '';
  const dag = [];
  const shot = async (name) => { if (page) await page.screenshot({ path: join(ROOT, '.tmp', `web-tree-${name}.png`), fullPage: false }).catch(() => {}); };
  const step = async (name, fn) => {
    try {
      await fn();
      dag.push(name);
      process.stdout.write(`  ok · ${name}\n`);
    } catch (e) {
      await shot(name.replace(/[^\w\u4e00-\u9fa5]+/g, '-'));
      throw new Error(`[${name}] ${e?.message || e}`);
    }
  };

  const api = (path, method = 'GET', body) => fetch(`${base}${path}`, {
    method,
    headers: body ? { 'content-type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  }).then(async (r) => {
    const j = await r.json();
    if (!j.ok) throw new Error(`${method} ${path}: ${j.error}`);
    return j.data;
  });
  const get = () => api(`/api/entries/${entryId}`);
  const keyOf = (n) => String(n?.key ?? '');
  const sel = (k) => `.board-tree [data-block="${String(k).replace(/"/g, '\\"')}"]`;
  const head = (k) => page.locator(`${sel(k)} > .blk-head, ${sel(k)} > .panel-head`).first();
  const wait = (ms = 1000) => page.waitForTimeout(ms);

  try {
    await waitUp(base);
    // 用例数据：一个容器（g1）里放三个字段；外加一个根上的「原始资料」袋。
    await api('/api/templates', 'POST', {
      id: 'wt', title: '树用例',
      groups: [{ id: 'g1', title: '一组' }],
      fields: [
        { key: 'a', label: '甲', type: 'text', group: 'g1' },
        { key: 'b', label: '乙', type: 'text', group: 'g1' },
        { key: 'c', label: '丙', type: 'text', group: 'g1' },
      ],
    });
    const created = await api('/api/entries', 'POST', { template: 'wt', title: '树条目', set: { a: 'A', b: 'B', c: 'C' } });
    entryId = created.id;

    browser = await chromium.launch({ executablePath: chromePath(), headless: true });
    page = await browser.newPage({ viewport: { width: 1440, height: 950 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto(`${base}/#/wt?entry=${entryId}`, { waitUntil: 'networkidle' });
    await page.locator('.board-tree').waitFor({ timeout: 15_000 });

    await step('初始：结构树渲染出容器与字段块', async () => {
      const ent = await get();
      assert.ok(ent.structure.some((n) => n.key === 'g1' && n.kind === 'container'));
      assert.equal(await page.locator('.board-tree .blk').count(), ent.structure.filter((n) => n.kind === 'field').length);
    });

    await step('peek 侧边栏：拖分栏线实时跟手（不等松手）', async () => {
      await page.locator('.source-strip').click();
      await page.locator('.nx-flexpeek').waitFor({ timeout: 15_000 });
      const before = await page.locator('.peek').boundingBox();
      assert.ok(before, 'peek 没渲染出来');
      const sp = await page.locator('.flexlayout__splitter').first().boundingBox();
      assert.ok(sp, '没有分栏线');
      const sx = sp.x + sp.width / 2;
      const sy = sp.y + sp.height / 2;
      await page.mouse.move(sx, sy);
      await page.mouse.down();
      await page.mouse.move(sx - 160, sy, { steps: 8 });
      // 关键：还没松手，peek 宽度就必须已经跟着走（默认只画 outline，松手才落位）
      const during = await page.locator('.peek').boundingBox();
      assert.ok(during && Math.abs(during.width - before.width) > 100,
        `拖拽中 peek 宽度没变：${before.width} → ${during?.width}（不跟手）`);
      await page.mouse.up();
      await page.waitForTimeout(250);
      await page.keyboard.press('Escape');
      await page.locator('.nx-flexpeek').waitFor({ state: 'detached', timeout: 5_000 });
    });

    await step('换序：把乙拖到甲的上缘 → 结构里乙在甲前', async () => {
      const box = await page.locator(`${sel('a')} > .blk-head`).boundingBox();
      await head('b').dragTo(page.locator(sel('a')), { targetPosition: { x: Math.max(8, (box?.width || 60) / 2), y: 6 } });
      await wait(1200);
      const ent = await get();
      const order = ent.structure.filter((n) => n.parent === 'g1').map(keyOf);
      assert.deepEqual(order.slice(0, 2), ['b', 'a'], `顺序没变: ${order.join(',')}`);
      assert.equal(ent.values.a, 'A', '拖块不该动值');
    });

    await step('并排：把丙拖到乙的右缘 → 服务端包一层并列容器', async () => {
      const target = page.locator(sel('b'));
      const box = await target.boundingBox();
      assert.ok(box && box.width >= 160, `块太窄（${box?.width}），左右侧带不成立`);
      await head('c').dragTo(target, { targetPosition: { x: box.width - 6, y: Math.round(box.height / 2) } });
      await wait(1400);
      const ent = await get();
      const c = ent.structure.find((n) => n.key === 'c');
      const b = ent.structure.find((n) => n.key === 'b');
      assert.equal(c.parent, b.parent, '并列后应同父');
      const row = ent.structure.find((n) => n.key === c.parent);
      assert.equal(row?.kind, 'container');
      assert.equal(row?.props?.layout, 'row', '并排的父容器应是并列容器');
      assert.equal(row?.props?.ratios?.length, 2, '两列各一个比例');
    });

    await step('比例拽线：拖分割线改两列比例（和不变、最小 12%）', async () => {
      const before = await get();
      const row = before.structure.find((n) => n.props?.layout === 'row');
      assert.ok(row, '没有并列容器');
      const r0 = [...row.props.ratios];
      const h = page.locator('.panel-row .ratio-handle').first();
      const box = await h.boundingBox();
      assert.ok(box, '没有分割线');
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width / 2 + 90, box.y + box.height / 2, { steps: 8 });
      await page.mouse.up();
      await wait(1400);
      const after = await get();
      const row2 = after.structure.find((n) => n.key === row.key);
      const r1 = [...row2.props.ratios];
      assert.notEqual(r1[0], r0[0], `比例没变：${r0.join('/')} → ${r1.join('/')}`);
      assert.ok(Math.abs(r1.reduce((a, b) => a + b, 0) - 1) < 1e-6, '比例和必须为 1');
      assert.ok(r1[0] >= 0.12 - 1e-9 && r1[1] >= 0.12 - 1e-9, '每列最小 12%');
    });

    await step('移出到根：把甲拖到正文空白 → parent=null', async () => {
      await head('a').dragTo(page.locator('.board-bar'), { targetPosition: { x: 10, y: 10 } });
      await wait(1200);
      const ent = await get();
      assert.equal(ent.structure.find((n) => n.key === 'a')?.parent, null, '没移出到根');
      assert.equal(ent.values.a, 'A');
    });

    await step('容器嵌套：新建小节，把一组拖进去', async () => {
      await api(`/api/entries/${entryId}/blocks`, 'POST', { key: 'box', kind: 'container', layout: 'stack', title: '盒子', label: '盒子' });
      await page.reload({ waitUntil: 'networkidle' });
      await page.locator('.board-tree').waitFor({ timeout: 15_000 });
      await head('g1').dragTo(page.locator(`${sel('box')} .panel-empty`));
      await wait(1200);
      const ent = await get();
      assert.equal(ent.structure.find((n) => n.key === 'g1')?.parent, 'box', '容器没嵌套进去');
    });

    await step('键盘换序：Alt+↑ 把最后一个根块挪到前一个兄弟之前', async () => {
      const before = (await get()).structure.filter((n) => n.parent === null).map(keyOf);
      assert.ok(before.length >= 2, `根上只有 ${before.length} 块，无法换序`);
      const last = before[before.length - 1];
      await head(last).focus();
      await page.keyboard.press('Alt+ArrowUp');
      await wait(1200);
      const after = (await get()).structure.filter((n) => n.parent === null).map(keyOf);
      assert.equal(after.indexOf(last), before.indexOf(last) - 1, `键盘换序没生效：${before.join(',')} → ${after.join(',')}`);
    });

    await step('四象限预设：row(0.5,0.5) + 两个 stack + 四块文本', async () => {
      await page.getByRole('button', { name: '插入容器' }).click();
      await page.getByRole('menuitem', { name: '插入四象限（2×2）' }).click();
      await wait(1600);
      const ent = await get();
      const row = ent.structure.find((n) => n.props?.layout === 'row' && n.parent === null);
      assert.ok(row, '没有插入并列容器');
      assert.deepEqual((row.props.ratios || []).map((x) => Math.round(x * 100)), [50, 50]);
      const cols = ent.structure.filter((n) => n.parent === row.key);
      assert.equal(cols.length, 2, '并列容器应有两列');
      assert.ok(cols.every((c) => c.kind === 'container' && c.props?.layout === 'stack'), '两列各是一个纵向小节');
      for (const c of cols) {
        assert.equal(ent.structure.filter((n) => n.parent === c.key && n.kind === 'field').length, 2, '每个象限两块文本');
      }
    });

    await step('浏览器零报错', async () => {
      assert.deepEqual(errors, []);
    });
    process.stdout.write(`  dag: ${dag.join(' → ')}\n`);
  } finally {
    if (browser) await browser.close().catch(() => {});
    child.kill('SIGTERM');
    if (process.env.NX_SK_WEB_VERBOSE) process.stdout.write(log.join(''));
  }
});
