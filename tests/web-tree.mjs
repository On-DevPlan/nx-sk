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
import { freePort } from './helpers.mjs';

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
      const r = await fetch(`${base}/api/bootstrap`);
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
  // 端口由内核分配：并行跑多个 web 套件时不会互相撞车，也不会撞上残留服务。
  const port = await freePort();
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
  // v16：字段 key 是系统哈希；DOM 上带 data-name（名称），测试按名称定位与取值。
  const sel = (name) => `.board-tree [data-name="${String(name).replace(/"/g, '\\"')}"]`;
  const head = (name) => page.locator(`${sel(name)} > .blk-head, ${sel(name)} > .panel-head, ${sel(name)} > .panel-rail`).first();
  const wait = (ms = 1000) => page.waitForTimeout(ms);
  // 名称 → 系统哈希 key（写值与结构断言都用它）。
  const K = {};
  const loadKeys = async () => {
    const e = await get();
    for (const n of e.structure) if (n.kind === 'field') K[n.label] = n.key;
    return e;
  };
  const keyByName = (e, name) => e.structure.find((n) => n.label === name)?.key;

  try {
    await waitUp(base);
    // 用例数据：一个容器（g1）里放三个字段；外加一个根上的「原始资料」袋。
    const created = await api('/api/entries', 'POST', {
      title: '树条目',
      set: { a: 'A', b: 'B', c: 'C' },
    });
    entryId = created.id;
    await api(`/api/entries/${entryId}/blocks`, 'POST', { key: 'g1', kind: 'container', layout: 'stack', title: '一组' });
    await loadKeys();
    for (const name of ['a', 'b', 'c']) await api(`/api/entries/${entryId}/blocks/move`, 'POST', { key: K[name], to: 'g1' });
    // 根上的一个字段（给「点虚线新建分组」用）：先加块、再给值。名称 = 职务名称。
    await api(`/api/entries/${entryId}/blocks`, 'POST', { name: '职务名称', type: 'text', value: '高级工程师' });
    await loadKeys();
    // 原始资料袋里放三条（任务 #93：箭头 ▸ 就地展开看的就是它们）：
    // 当前版本三条（一条文字、一条网址、一条「同名」的新版）+ 被取代的旧版两条（只该在资料袋里翻）。
    await api(`/api/entries/${entryId}`, 'PATCH', {
      set: {
        原始资料: [
          { kind: 'text', name: '1111', text: '第一条原文', addedAt: '2026-12-10T09:00:00.000Z' },
          { kind: 'url', name: '321323', url: 'https://example.com/a', addedAt: '2026-12-10T10:00:00.000Z' },
          { kind: 'text', name: '旧版', text: '被取代的旧原文', addedAt: '2026-12-09T09:00:00.000Z', superseded: true },
          { kind: 'text', name: '同名', text: '旧的一版', addedAt: '2026-12-08T09:00:00.000Z' },
          { kind: 'text', name: '同名', text: '新的一版', addedAt: '2026-12-11T09:00:00.000Z' },
        ],
      },
    });

    browser = await chromium.launch({ executablePath: chromePath(), headless: true });
    page = await browser.newPage({ viewport: { width: 1440, height: 950 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto(`${base}/#/entries?entry=${entryId}`, { waitUntil: 'networkidle' });
    await page.locator('.board-tree').waitFor({ timeout: 15_000 });

    await step('初始：结构树渲染出容器与字段块', async () => {
      const ent = await get();
      assert.ok(ent.structure.some((n) => n.key === 'g1' && n.kind === 'container'));
      assert.equal(await page.locator('.board-tree .blk').count(), ent.structure.filter((n) => n.kind === 'field').length);
      // 任务 #153：预设入口（四象限 / 纵向小节）已移除，卡片正文不再挂「插入容器」。
      assert.equal(await page.getByRole('button', { name: '插入容器' }).count(), 0, '不该再有「插入容器」预设入口');
    });

    await step('原始资料：箭头 = 就地展开/收起只读清单，整条 = 打开资料袋', async () => {
      const field = page.locator('.source-field');
      // 任务 #116：入口不再是一条独立折叠条，两个按钮都长在命令输入框的工具栏里。
      const caret = field.locator('.src-composer-caret');
      const strip = field.locator('.src-composer .source-strip');
      // 默认收起：没有就地清单，箭头 aria-expanded=false，资料袋也没开
      assert.equal(await field.locator('.source-inline').count(), 0, '默认不该展开');
      assert.equal(await caret.getAttribute('aria-expanded'), 'false');
      assert.equal(await page.locator('.nx-flexpeek').count(), 0, '默认不该开着资料袋');

      // 点箭头：就地展开（不是开资料袋），列出当前版本三条 + 一句「旧版留痕」
      await caret.click();
      await field.locator('.source-inline').waitFor({ timeout: 5_000 });
      assert.equal(await caret.getAttribute('aria-expanded'), 'true');
      assert.equal(await page.locator('.nx-flexpeek').count(), 0, '点箭头不该打开资料袋');
      const rows = field.locator('.source-inline-item');
      assert.equal(await rows.count(), 3, '就地清单只列当前版本');
      // 只断言「种类 + 名字」（时间按本机时区格式化，不钉死具体钟点）
      const texts = (await rows.allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim());
      assert.ok(texts[0].startsWith('文字 1111'), `第一条应是「文字 1111」：${texts[0]}`);
      assert.ok(texts[1].startsWith('网址 321323'), `第二条应是「网址 321323」：${texts[1]}`);
      assert.ok(texts[2].startsWith('文字 同名'), `第三条应是「文字 同名」（同名两条里的新版）：${texts[2]}`);
      assert.ok((await field.locator('.source-inline-note').innerText()).includes('2 条已被取代'), '旧版只留一句说明');

      // 再点一次：收起
      await caret.click();
      assert.equal(await field.locator('.source-inline').count(), 0, '再点箭头应收起');
      assert.equal(await caret.getAttribute('aria-expanded'), 'false');

      // 点清单里的第二条：资料袋打开并**选中它**（不是第一条），焦点落在它上面
      await caret.click();
      await rows.nth(1).click();
      await page.locator('.nx-flexpeek').waitFor({ timeout: 15_000 });
      const selected = page.locator('.peek .source-item.sel');
      assert.ok((await selected.innerText()).includes('321323'), `资料袋没选中点的那条：${await selected.innerText()}`);
      await page.waitForFunction(() => document.activeElement?.classList.contains('source-item'), null, { timeout: 5_000 });
      assert.equal(await page.evaluate(() => document.activeElement?.classList.contains('sel')), true, '打开时焦点没落在选中的那条上');

      // 袋**已经开着**时再点就地清单的另一条：切过去（不能因为没重挂载就哑掉）
      await rows.nth(2).click();
      await page.waitForFunction(() => document.activeElement?.classList.contains('sel')
        && /同名/.test(document.activeElement?.textContent || ''), null, { timeout: 5_000 });
      assert.ok((await selected.innerText()).includes('同名'), `袋开着时再点另一条没切过去：${await selected.innerText()}`);

      // 点整条（不是箭头）：只开资料袋，就地清单保持收起
      await caret.click();
      await strip.click();
      assert.equal(await field.locator('.source-inline').count(), 0, '点整条不该展开就地清单');
      await page.keyboard.press('Escape');
      await page.locator('.nx-flexpeek').waitFor({ state: 'detached', timeout: 5_000 });
      // 关掉后焦点回到工具栏里的资料袋按钮（可访问性：焦点归还）
      await page.waitForFunction(() => document.activeElement?.classList.contains('source-strip'), null, { timeout: 5_000 });
    });

    await step('原始资料：全是旧版的袋子，展开后不说「袋子是空的」', async () => {
      // 同一个条目换一份数据：两条都在、都被取代（工具栏写着 2 条，展开才说是旧版留痕）。
      await api(`/api/entries/${entryId}`, 'PATCH', {
        set: {
          原始资料: [
            { kind: 'text', name: '旧甲', text: '旧甲原文', addedAt: '2026-12-08T09:00:00.000Z', superseded: true },
            { kind: 'text', name: '旧乙', text: '旧乙原文', addedAt: '2026-12-09T09:00:00.000Z', superseded: true },
          ],
        },
      });
      await page.reload({ waitUntil: 'networkidle' });
      const field = page.locator('.source-field');
      await field.waitFor({ timeout: 15_000 });
      assert.ok((await field.locator('.src-composer .source-strip').innerText()).replace(/\s+/g, ' ').includes('2 条'), '工具栏应写着资料袋 2 条');
      await field.locator('.src-composer-caret').click();
      const note = field.locator('.source-inline-note');
      await note.waitFor({ timeout: 5_000 });
      assert.ok((await note.innerText()).includes('2 条都已被取代'), `全是旧版时的说明不对：${await note.innerText()}`);
      assert.equal(/袋子是空的/.test(await note.innerText()), false, '袋里有东西时不该说「袋子是空的」');
      // 还原成原来的三条数据，后面的用例还要用
      await api(`/api/entries/${entryId}`, 'PATCH', {
        set: {
          原始资料: [
            { kind: 'text', name: '1111', text: '第一条原文', addedAt: '2026-12-10T09:00:00.000Z' },
            { kind: 'url', name: '321323', url: 'https://example.com/a', addedAt: '2026-12-10T10:00:00.000Z' },
            { kind: 'text', name: '旧版', text: '被取代的旧原文', addedAt: '2026-12-09T09:00:00.000Z', superseded: true },
            { kind: 'text', name: '同名', text: '旧的一版', addedAt: '2026-12-08T09:00:00.000Z' },
            { kind: 'text', name: '同名', text: '新的一版', addedAt: '2026-12-11T09:00:00.000Z' },
          ],
        },
      });
      await page.reload({ waitUntil: 'networkidle' });
      await page.locator('.source-field').waitFor({ timeout: 15_000 });
    });

    await step('原始资料：通用字段控制 chip 悬浮在输入区右上角，不压边框 / 发送键', async () => {
      // 任务 #120：壳头 chip 原来用 top:50% 钉在块的中线，对这台有高度的输入框来说
      // 正好骑在圆角边框上并压住工具栏右端的发送键（用户反馈「错位」）。
      // 现在钉在输入区右上角内侧：右缘与发送键对齐、顶缘与输入区对齐，且完全在输入框内。
      const blk = page.locator('.board-tree .blk:has(.source-field)').first();
      await blk.hover();
      await wait(250);
      const g = await blk.evaluate((n) => {
        const box = (el) => {
          if (!el) return null;
          const b = el.getBoundingClientRect();
          return { x: b.x, y: b.y, right: b.right, bottom: b.bottom };
        };
        const head = n.querySelector(':scope > .blk-head--float');
        return {
          head: box(head),
          opacity: head ? getComputedStyle(head).opacity : null,
          composer: box(n.querySelector('.src-composer')),
          input: box(n.querySelector('.src-composer-input')),
          send: box(n.querySelector('.src-composer-send')),
        };
      });
      assert.ok(g.head, 'source 块应有悬浮的通用字段控制 chip');
      assert.equal(g.opacity, '1', 'hover 时 chip 应显现');
      assert.ok(g.head.x >= g.composer.x && g.head.right <= g.composer.right
        && g.head.y >= g.composer.y && g.head.bottom <= g.composer.bottom,
      `chip 应在输入框内侧（不骑在圆角边框上）：${JSON.stringify(g)}`);
      assert.ok(Math.abs(g.head.right - g.send.right) <= 1, `chip 右缘应与发送键对齐：${g.head.right} vs ${g.send.right}`);
      assert.ok(Math.abs(g.head.y - g.input.y) <= 1, `chip 顶缘应与输入区对齐：${g.head.y} vs ${g.input.y}`);
      assert.equal(g.head.x < g.send.right && g.head.right > g.send.x
        && g.head.y < g.send.bottom && g.head.bottom > g.send.y, false, 'chip 不能压住发送键');
      // 输入区右侧给 chip 留了空间，长文本不会钻到 chip 下面
      const padRight = await page.locator('.src-composer-input').evaluate((el) => getComputedStyle(el).paddingRight);
      assert.equal(padRight, '56px', `输入区右侧应留出 chip 的宽度：${padRight}`);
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
      const order = ent.structure.filter((n) => n.parent === 'g1').map((n) => n.label);
      assert.deepEqual(order.slice(0, 2), ['b', 'a'], `顺序没变: ${order.join(',')}`);
      assert.equal(ent.values[keyByName(ent, 'a')], 'A', '拖块不该动值');
    });

    await step('并排：把丙拖到乙的右缘 → 服务端包一层并列容器', async () => {
      const target = page.locator(sel('b'));
      const box = await target.boundingBox();
      assert.ok(box && box.width >= 160, `块太窄（${box?.width}），左右侧带不成立`);
      await head('c').dragTo(target, { targetPosition: { x: box.width - 6, y: Math.round(box.height / 2) } });
      await wait(1400);
      const ent = await get();
      const c = ent.structure.find((n) => n.label === 'c');
      const b = ent.structure.find((n) => n.label === 'b');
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
      // 任务 #153：正文工具条只在服务端告警时出现，不能再拿它当「空白处」。
      // 扫一个 elementFromPoint 落在根落点（into:root）上的点——左侧 18px 槽里有分组虚线与
      // 范围线按钮，硬编码坐标可能落进某个块，被更内层的落点接管。
      const spot = await page.evaluate(() => {
        const board = document.querySelector('.board');
        if (!board) return null;
        const r = board.getBoundingClientRect();
        for (let y = r.top + 2; y < r.bottom; y += 4) {
          for (let x = r.left + 2; x < r.right; x += 8) {
            const el = document.elementFromPoint(x, y);
            const hit = el && el.closest('[data-drop-target]');
            if (hit && hit.getAttribute('data-drop-target') === 'into:root') {
              return { x: x - r.left, y: y - r.top };
            }
          }
        }
        return null;
      });
      assert.ok(spot, '正文里找不到根落点（into:root）');
      await head('a').dragTo(page.locator('.board'), { targetPosition: spot });
      await wait(1200);
      const ent = await get();
      assert.equal(ent.structure.find((n) => n.label === 'a')?.parent, null, '没移出到根');
      assert.equal(ent.values[keyByName(ent, 'a')], 'A');
    });

    await step('分组是范围线：不画头、不接落点；悬浮才出分组信息', async () => {
      // group 不再是容器：没有标题行，悬浮在左侧竖线上才浮出信息（标题 / + 字段 / 菜单）。
      assert.equal(await page.locator(`${sel('一组')} > .panel-head`).count(), 0, 'group 不该再有标题行');
      assert.equal(await page.locator(`${sel('一组')} > .panel-rail`).count(), 1, 'group 应该是一条范围线');
      assert.equal(await page.locator(`${sel('一组')} .panel-empty`).count(), 0, 'group 里不该有落点条');
      const info = page.locator(`${sel('一组')} > .panel-rail > .panel-info`);
      assert.equal(await info.evaluate((el) => getComputedStyle(el).opacity), '0', '分组信息平时不该露出来');
      await page.locator(`${sel('一组')} > .panel-rail`).hover();
      await wait(300);
      assert.equal(await info.evaluate((el) => getComputedStyle(el).opacity), '1', '悬浮竖线应浮出分组信息');
      assert.ok((await info.innerText()).includes('一组'), '分组信息里应有标题');
    });

    await step('点根上字段左侧的虚线：新建空分组「未命名」，弹窗可搜可勾', async () => {
      // 根上的字段（原始资料）悬浮时左边出虚线，点它 = 在它前面新建一个空分组。
      const rootRail = page.locator('.board-tree > .blk > .blk-group-rail').first();
      await rootRail.click({ force: true });
      await page.locator('.dialog').waitFor({ timeout: 10_000 });
      const ent0 = await get();
      const made = ent0.structure.find((n) => n.kind === 'container' && n.parent === null && n.key !== 'g1');
      assert.ok(made, '应该新建了一个根上的分组');
      assert.equal(String(made.props?.title || ''), '未命名', '新分组标题应是「未命名」');
      assert.equal(ent0.structure.filter((n) => n.parent === made.key).length, 0, '新分组必须是空的（不把剩下字段包进去）');
      // 弹窗里能搜到字段并勾选，提交后字段移进这个分组（值不动）。
      const search = page.locator('.dialog input[aria-label="搜索字段"]');
      await search.fill('职务名称');
      await page.locator('.dialog .group-field-row', { hasText: '职务名称' }).locator('input[type="checkbox"]').check();
      await page.locator('.dialog .dialog-foot .btn:not(.ghost)').click();
      await page.locator('.dialog').waitFor({ state: 'detached', timeout: 10_000 });
      await wait(600);
      const ent = await get();
      const duty = ent.structure.find((n) => n.label === '职务名称');
      assert.equal(duty?.parent, made.key, '勾中的字段应移进新分组');
      assert.equal(ent.values[duty.key], '高级工程师', '移字段不动值');
      // 一个都不勾 = 空分组：再点一次末尾的虚线，这次什么都不选。
      await page.locator('.blk-group-rail--tail').click({ force: true });
      await page.locator('.dialog').waitFor({ timeout: 10_000 });
      await page.locator('.dialog .dialog-foot .btn:not(.ghost)').click();
      await page.locator('.dialog').waitFor({ state: 'detached', timeout: 10_000 });
      await wait(600);
      const ent2 = await get();
      const empties = ent2.structure.filter((n) => n.kind === 'container' && n.parent === null
        && n.key !== 'g1' && n.key !== made.key);
      assert.equal(empties.length, 1, '不勾选也应留下一个空分组');
      assert.equal(ent2.structure.filter((n) => n.parent === empties[0].key).length, 0, '空分组里不该有字段');
    });

    await step('键盘换序：Alt+↑ 把最后一个根块挪到前一个兄弟之前', async () => {
      // 用 key 判序（根上有两个同名「未命名」空分组，名称不唯一）；focus 用 DOM 上的 data-block=key。
      const before = (await get()).structure.filter((n) => n.parent === null).map((n) => n.key);
      assert.ok(before.length >= 2, `根上只有 ${before.length} 块，无法换序`);
      const last = before[before.length - 1];
      await page.locator(`.board-tree [data-block="${last}"] > .blk-head, .board-tree [data-block="${last}"] > .panel-rail`).first().focus();
      await page.keyboard.press('Alt+ArrowUp');
      await wait(1200);
      const after = (await get()).structure.filter((n) => n.parent === null).map((n) => n.key);
      assert.equal(after.indexOf(last), before.indexOf(last) - 1, `键盘换序没生效：${before.join(',')} → ${after.join(',')}`);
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
