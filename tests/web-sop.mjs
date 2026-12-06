// 浏览器 SOP：**一条新条目在 Web 上的完整生命周期**。
//
//   新建条目模板（带模板）→ 新建条目 → 条目内加扩展字段 → 填值 → 保存 →
//   组内拖块换序 → 条目模板属性编辑器里组内字段换序 → 删条目 → 删条目模板
//
// 全程真起服务、真开 Chrome、真点按钮；数据住在一次性 NX_SK_HOME 里，
// 绝不碰用户的真实库。跑法：
//
//   pnpm run test:web                       （本机没有 Chrome / playwright-core 时 skip）
//   NX_SK_CHROME=/path/to/chrome pnpm run test:web
//
// 为什么要有这条：拖拽与「保存」这类交互在服务端断言不到（点没点上只有浏览器知道），
// 只用单测 / 冒烟覆盖不到；这条是它们唯一的回归网。
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import { readZip } from '../src/core/zip.ts';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const BIN = join(ROOT, 'bin', 'nx-sk.mjs');

/** 本机 Chrome 的默认位置（可用 NX_SK_CHROME 覆盖）。 */
function chromePath() {
  const fromEnv = process.env.NX_SK_CHROME;
  if (fromEnv) return existsSync(fromEnv) ? fromEnv : null;
  const cands = process.platform === 'win32'
    ? ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe']
    : ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'];
  return cands.find((p) => existsSync(p)) || null;
}

async function havePlaywright() {
  try {
    await import('playwright-core');
    return true;
  } catch {
    return false;
  }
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

// 40s 上限：`node --test` 会并行跑两个 web 用例，各自起一个 serve；
// 刚 build 完（dist 冷、文件缓存冷）时首启可能十几秒，80 次 ×250ms 会误报「服务没起来」。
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

test('web SOP：条目模板 / 条目 / 字段 / 保存 / 拖拽 / 删除', { skip, timeout: 240_000 }, async () => {
  const { chromium } = await import('playwright-core');
  const home = await mkdtemp(join(tmpdir(), 'nx-sk-web-'));
  // 端口段与 web-grill 的 7970–7999 不重叠（两个文件由 `node --test` 并行跑）。
  const port = 7900 + Math.floor(Math.random() * 70);
  const base = `http://127.0.0.1:${port}`;
  const { child, log } = startServer(port, home);
  let browser;
  let page;
  let sopEntryId = '';
  const dag = [];
  const shot = async (name) => { if (page) await page.screenshot({ path: join(ROOT, '.tmp', `web-sop-${name}.png`), fullPage: false }).catch(() => {}); };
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

  try {
    await waitUp(base);
    browser = await chromium.launch({ executablePath: chromePath(), headless: true });
    page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

    await step('新建条目模板（用项目模板起步）', async () => {
      const tpl = await fetch(`${base}/api/templates/presets`).then((r) => r.json());
      const list = tpl.data?.presets || tpl.presets || [];
      const projects = list.find((x) => x.id === 'projects') || list[0];
      assert.ok(projects, '没有可用模板');
      await page.goto(`${base}/#/templates`, { waitUntil: 'networkidle' });
      await page.getByRole('button', { name: '新建条目模板' }).click();
      const mask = page.locator('.mask');
      await mask.locator('input').nth(0).fill('sop');
      await mask.locator('input').nth(1).fill('SOP 用例');
      await mask.locator('select').selectOption(projects.id);
      await mask.getByRole('button', { name: '创建' }).click();
      await page.locator('.tree-row', { hasText: 'SOP 用例' }).first().waitFor({ timeout: 15_000 });
      const r = await fetch(`${base}/api/templates/sop`);
      assert.equal(r.ok, true, '条目模板没建出来');
    });

    await step('从侧栏新建条目（创建时选模板）', async () => {
      // 任务 #49：根目录「新建条目」必须走统一弹窗，在创建时选择条目模板；
      // 不再默认空白后让用户去条目里自己补字段。
      await page.locator('.sb-new-btn').click();
      const mask = page.locator('.mask');
      await mask.locator('select').first().selectOption('sop');
      await mask.locator('input').fill('生命周期条目');
      await mask.getByRole('button', { name: '创建条目' }).click();
      await mask.waitFor({ state: 'detached', timeout: 15_000 });
      await page.locator('.entry-title-input').waitFor({ timeout: 15_000 });
      assert.match(page.url(), /entry=/, '没跳到条目页');
      assert.equal(await page.locator('.entry-title-input').inputValue(), '生命周期条目');
      const id = await page.evaluate(() => (location.hash.match(/entry=([^&]+)/) || [])[1]);
      sopEntryId = id;
      const boot = await fetch(`${base}/api/bootstrap`).then((r) => r.json());
      const node = boot.data.tree.find((n) => n.id === id);
      assert.equal(node?.template, 'sop', '创建时选的模板没生效');
    });

    await step('在条目下新建子条目默认空白', async () => {
      const pid = sopEntryId;
      await page.getByRole('button', { name: '在「生命周期条目」下新建子条目' }).click();
      const mask = page.locator('.mask');
      assert.equal(await mask.locator('select').first().inputValue(), '__blank__', '子条目默认继承了父条目的模板');
      await mask.locator('input').fill('生命周期子条目');
      await mask.getByRole('button', { name: '创建条目' }).click();
      await mask.waitFor({ state: 'detached', timeout: 15_000 });
      const cid = await page.evaluate(() => (location.hash.match(/entry=([^&]+)/) || [])[1]);
      const boot = await fetch(`${base}/api/bootstrap`).then((r) => r.json());
      const child = boot.data.tree.find((n) => n.id === cid);
      assert.equal(child?.template, '__blank__', '子条目不是空白模板');
      assert.equal(child?.parent, pid, '子条目的父级不对');
      // 回到父条目，后面继续测编辑链路
      await page.goto(`${base}/#/sop?entry=${pid}`, { waitUntil: 'networkidle' });
      await page.locator('.entry-title-input').waitFor({ timeout: 15_000 });
    });

    await step('条目模板页的新建入口也走统一弹窗', async () => {
      await page.goto(`${base}/#/sop`, { waitUntil: 'networkidle' });
      await page.getByRole('button', { name: '收起侧栏' }).click();
      await page.getByRole('button', { name: '新建条目', exact: true }).first().click();
      const mask = page.locator('.mask');
      assert.equal(await mask.locator('select').first().inputValue(), 'sop', '模板页新建没有默认当前模板');
      await mask.getByRole('button', { name: '取消' }).click();
      await page.getByRole('button', { name: '展开侧栏' }).click();
      await page.goto(`${base}/#/sop?entry=${sopEntryId}`, { waitUntil: 'networkidle' });
    });

    await step('条目内加扩展字段', async () => {
      await page.getByRole('button', { name: /添加字段/ }).click();
      const mask = page.locator('.mask');
      await mask.locator('input').nth(0).fill('budget');
      await mask.locator('input').nth(1).fill('预算');
      await mask.locator('select').nth(1).selectOption({ index: 0 });
      await mask.getByRole('button', { name: '添加', exact: true }).click();
      await page.locator('.blk[data-block="budget"]').waitFor({ timeout: 15_000 });
    });

    await step('填值并保存（保存按钮真的落库）', async () => {
      const budget = page.locator('.blk[data-block="budget"] input');
      await budget.fill('1234');
      await page.locator('.entry-title-input').fill('生命周期条目（改）');
      const save = page.getByRole('button', { name: '保存', exact: true });
      await save.waitFor({ timeout: 8000 });
      await save.click();
      await page.waitForTimeout(1500);
      assert.equal(await save.count(), 0, '点了保存还有「未保存改动」');
      const id = await page.evaluate(() => (location.hash.match(/entry=([^&]+)/) || [])[1]);
      assert.ok(id, '地址里没有 entry id');
      const one = await fetch(`${base}/api/entries/${id}`).then((r) => r.json());
      assert.equal(one.ok, true, '读条目失败');
      assert.equal(String(one.data.values.budget), '1234', '字段值没落库');
      assert.equal(one.data.title, '生命周期条目（改）', '条目名没落库');
    });

    await step('编辑条目标签（Web 弹窗直接 PATCH）', async () => {
      await page.getByRole('button', { name: '编辑条目标签', exact: true }).click();
      const mask = page.locator('.mask');
      const input = mask.locator('input').first();
      await input.fill('sop, E2E, 临时');
      await mask.getByRole('button', { name: '保存标签' }).click();
      await mask.waitFor({ state: 'detached', timeout: 10_000 });
      const id = await page.evaluate(() => (location.hash.match(/entry=([^&]+)/) || [])[1]);
      const one = await fetch(`${base}/api/entries/${id}`).then((r) => r.json());
      assert.deepEqual(one.data.tags, ['sop', 'E2E', '临时'], '条目标签没保存');
    });

    await step('导出树：勾文件夹覆盖子条目，快速导出整棵子树', async () => {
      const parentTitle = '生命周期条目（改）';
      const childTitle = '生命周期子条目';
      const boot = await fetch(`${base}/api/bootstrap`).then((r) => r.json());
      const parent = boot.data.tree.find((n) => n.title === parentTitle);
      const child = boot.data.tree.find((n) => n.title === childTitle);
      assert.ok(parent && child, '父/子条目不见了');
      await page.goto(`${base}/#/export`, { waitUntil: 'networkidle' });
      const row = page.locator('.tp-tree-row').filter({ hasText: parentTitle }).first();
      await row.locator('input[type="checkbox"]').check();
      assert.match(await page.locator('.tp-headacts .hint').innerText(), /含子条目 2 条/, '勾文件夹没有覆盖子条目');
      const downloadPromise = page.waitForEvent('download');
      await row.locator('.tp-tree-quick').click();
      const download = await downloadPromise;
      const path = await download.path();
      assert.ok(path, '下载没有落盘');
      const outer = readZip(Buffer.from(await readFile(path)));
      const bundle = JSON.parse(outer.find((f) => f.name === 'bundle.json').data.toString('utf8'));
      assert.equal(bundle.counts.entries, 2, '快速导出没带子条目');
      const childNode = bundle.tree.find((n) => n.id === child.id);
      assert.ok(childNode, '包里的 tree 缺子条目');
      assert.equal(childNode.parent, parent.id, '包里的 tree 丢了父子边');
      // 回到条目页，后面的「存为模板 / 拖块 / 删除」都从这里继续
      await page.goto(`${base}/#/sop?entry=${parent.id}`, { waitUntil: 'networkidle' });
      await page.locator('.entry-title-input').waitFor({ timeout: 15_000 });
    });

    await step('条目快速保存为模板（只抄结构，不抄值）', async () => {
      // 低频动作已收进顶栏「更多」，先展开菜单再点。
      await page.getByRole('button', { name: '更多条目操作', exact: true }).click();
      await page.getByRole('menuitem', { name: /存为模板/ }).click();
      const mask = page.locator('.mask');
      await mask.locator('input').nth(0).fill('sop-copy');
      await mask.locator('input').nth(1).fill('生命周期模板');
      await mask.getByRole('button', { name: '保存为模板' }).click();
      await mask.waitFor({ state: 'detached', timeout: 15_000 });
      const saved = await fetch(`${base}/api/templates/sop-copy`).then((r) => r.json());
      assert.equal(saved.ok, true, '条目另存模板没建出来');
      assert.equal(saved.data.entries, 0, '模板不该带条目');
      assert.ok(saved.data.fieldList.some((f) => f.key === 'budget'), '条目里的扩展字段没抄进模板');
      const source = await fetch(`${base}/api/entries/${await page.evaluate(() => (location.hash.match(/entry=([^&]+)/) || [])[1])}`).then((r) => r.json());
      assert.equal(source.ok, true, '另存模板不应影响原条目');
    });

    await step('块内容不被裁（附图 2 回归）', async () => {
      await page.waitForTimeout(900);
      const clipped = await page.evaluate(() => [...document.querySelectorAll('.blk-body')]
        .filter((b) => b.scrollHeight > b.clientHeight + 2)
        .map((b) => `${b.closest('.blk')?.getAttribute('data-block')}=${b.scrollHeight}>${b.clientHeight}`));
      assert.deepEqual(clipped, [], `这些块的内容被网格高度裁掉了: ${clipped.join(' ')}`);
    });

    await step('正文板按结构树渲染：块壳 + 容器（折叠 / 展开）', async () => {
      await page.waitForTimeout(400);
      assert.ok(await page.locator('.board-tree').count(), '没有结构树正文');
      const entryId = await page.evaluate(() => (location.hash.match(/entry=([^&]+)/) || [])[1]);
      const ent = await fetch(`${base}/api/entries/${entryId}`).then((r) => r.json());
      const leaves = ent.data.structure.filter((n) => n.kind === 'field').length;
      const blocks = await page.locator('.board-tree .blk').count();
      assert.equal(blocks, leaves, `DOM 里的字段块数（${blocks}）应等于结构树里的字段数（${leaves}）`);
      const panel = page.locator('.board-tree .panel').first();
      assert.ok(await panel.count(), '没有容器壳');
      const toggle = panel.locator('.panel-toggle').first();
      await toggle.click();
      await page.waitForTimeout(300);
      assert.ok(await panel.evaluate((p) => p.classList.contains('collapsed')), '折叠没生效');
      await toggle.click();
      await page.waitForTimeout(300);
      assert.equal(await panel.evaluate((p) => p.classList.contains('collapsed')), false, '展开没生效');
    });

    await step('拖块头换序：结构树的 sort 变了，值不变', async () => {
      const entryId = await page.evaluate(() => (location.hash.match(/entry=([^&]+)/) || [])[1]);
      const get = async () => (await fetch(`${base}/api/entries/${entryId}`).then((r) => r.json())).data;
      const before = await get();
      const byParent = new Map();
      for (const n of before.structure.filter((x) => x.kind === 'field')) {
        byParent.set(n.parent, [...(byParent.get(n.parent) || []), n]);
      }
      const pair = [...byParent.values()].find((list) => list.length >= 2)?.slice(0, 2);
      assert.ok(pair, '没有同一个容器下的两个字段块，无法换序');
      const [a, b] = pair;
      const sel = (k) => `.board-tree [data-block="${String(k).replace(/"/g, '\\"')}"]`;
      await page.locator(`${sel(b.key)} > .blk-head`).dragTo(page.locator(`${sel(a.key)} > .blk-head`));
      await page.waitForTimeout(1400);
      const after = await get();
      const order = after.structure.filter((n) => n.parent === a.parent && n.kind === 'field').map((n) => n.key);
      assert.ok(order.indexOf(b.key) < order.indexOf(a.key), `结构树顺序没变: ${order.join(',')}`);
      assert.deepEqual(after.values[a.key], before.values[a.key], '拖块不该动值');
    });

    await step('#70 默认条目：侧栏右键设为默认 → 头部置顶条（含子条目）→ 取消置顶', async () => {
      const row = page.locator('.sb-row', { hasText: '生命周期条目（改）' }).first();
      await row.click({ button: 'right' });
      await page.getByRole('menuitem', { name: '设为默认条目（置顶）' }).click();
      await page.waitForTimeout(1200);
      const bar = page.locator('.pinbar');
      await bar.waitFor({ timeout: 8000 });
      const txt = await bar.innerText();
      assert.match(txt, /生命周期条目（改）/, '置顶条没带出默认条目');
      assert.match(txt, /生命周期子条目/, '子条目没跟着置顶');
      const st = await fetch(`${base}/api/status`).then((r) => r.json());
      assert.equal(st.data.defaultEntry?.title, '生命周期条目（改）', 'status 默认条目不对');
      assert.ok((st.data.entries || []).some((e) => e.title === '生命周期子条目'), 'status 范围里没有子条目');
      // 条目页「更多条目操作」里也接上了（文案：取消默认）
      await page.getByRole('button', { name: '更多条目操作' }).click();
      assert.ok(await page.getByRole('menuitem', { name: '取消默认条目（取消置顶）' }).count(), '条目页菜单没接上默认条目');
      await page.keyboard.press('Escape');
      // 取消置顶 → 置顶条消失、设置清空
      await bar.getByRole('button', { name: '取消置顶' }).click();
      await page.waitForTimeout(1200);
      assert.equal(await page.locator('.pinbar').count(), 0, '取消后置顶条还在');
      const st2 = await fetch(`${base}/api/status`).then((r) => r.json());
      assert.equal(String(st2.data.defaultEntry?.id || ''), '', '默认条目没清空');
    });

    await step('#67 菜单图标是描边（fill=none）+ 侧栏右键删除条目（确认后整条消失）', async () => {
      // 图标：条目页「更多条目操作」里的 svg 必须显式 fill=none（否则路径按默认黑色填成块）
      await page.getByRole('button', { name: '更多条目操作' }).click();
      const svgFill = await page.locator('.ant-dropdown-menu-item svg').first().getAttribute('fill');
      assert.equal(svgFill, 'none', '菜单图标没有 fill=none（会糊成黑块）');
      await page.keyboard.press('Escape');

      // 造一条一次性条目，从侧栏右键删掉
      const tmp = await fetch(`${base}/api/entries`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ template: 'sop', title: '待删条目' }),
      }).then((r) => r.json());
      const tmpId = tmp.data.id;
      await page.reload({ waitUntil: 'networkidle' });
      await page.locator('.sb-row', { hasText: '待删条目' }).first().click({ button: 'right' });
      await page.getByRole('menuitem', { name: '删除条目' }).click();
      await page.getByRole('button', { name: '删除', exact: true }).click();
      await page.waitForTimeout(1200);
      assert.equal(await page.locator('.sb-row', { hasText: '待删条目' }).count(), 0, '删除后侧栏还有这一行');
      const gone = await fetch(`${base}/api/entries/${tmpId}`);
      assert.equal(gone.status, 404, '条目没真删');
      // 回到主条目的条目页：后面的步骤按「当前选中条目」继续
      await page.goto(`${base}/#/sop?entry=${sopEntryId}`, { waitUntil: 'networkidle' });
      await page.locator('.entry-title-input').waitFor({ timeout: 15_000 });
    });

    await step('条目模板页只列条目模板（不展开条目），批量删除默认收起', async () => {
      await page.goto(`${base}/#/templates`, { waitUntil: 'networkidle' });
      assert.equal(await page.locator('.tree-ent').count(), 0, '条目模板页不该把条目列在模板下面');
      assert.equal(await page.locator('.tree-chev').count(), 0, '模板列表不该再有展开箭头');
      assert.equal(await page.locator('.tree-check').count(), 0, '默认页不该摆批量勾选框');
      await page.getByRole('button', { name: '更多条目模板操作' }).click();
      await page.getByRole('menuitem', { name: '批量删除…' }).click();
      await page.locator('.tree-batch').waitFor({ timeout: 10_000 });
      assert.ok(await page.locator('.tree-check').count() > 0, '批量模式没有出现勾选框');
      await page.getByRole('button', { name: '退出', exact: true }).click();
      assert.equal(await page.locator('.tree-batch').count(), 0, '退出后批量条还在');
    });

    await step('条目模板属性编辑器里组内字段换序', async () => {
      await page.goto(`${base}/#/templates`, { waitUntil: 'networkidle' });
      await page.locator('.tree-row', { hasText: 'SOP 用例' }).getByRole('button', { name: '更多操作：SOP 用例' }).click();
      await page.getByRole('menuitem', { name: '编辑字段与结构' }).click();
      await page.waitForSelector('.dict');
      const panel = page.locator('.dgrp').filter({ has: page.locator('.drow') }).first();
      const rows = panel.locator('.drow');
      const before = await rows.evaluateAll((els) => els.map((e) => e.querySelector('.d-key')?.textContent?.trim()));
      assert.ok(before.length >= 2, `这一组只有 ${before.length} 个字段，无法换序`);
      await rows.nth(1).locator('.tf-grip').dragTo(rows.nth(0));
      await page.waitForTimeout(1200);
      const after = await rows.evaluateAll((els) => els.map((e) => e.querySelector('.d-key')?.textContent?.trim()));
      assert.notDeepEqual(after, before, '字段拖不动（组内换序回归）');
      const full = await fetch(`${base}/api/templates/sop`).then((r) => r.json());
      const gid = await panel.locator('.dgrp-id').inputValue();
      // v13：归属与顺序在行上（parent/sort）；容器行也算一块，对比时按直接子代过滤。
      const kids = full.data.fieldList.filter((f) => f.parent === gid).map((f) => f.key);
      const domKeys = after.filter((k) => kids.includes(k));
      assert.deepEqual(kids, domKeys, '字段顺序没落库');
      // 顺带钉住：组字段自己不許出现在「未归入任何分组」那区里（它就是分组本身）；
      // 而「原始资料」袋（不占组）出现在那区是**对的**——平铺区就是它该在的地方。
      const groupKeys = full.data.fieldList.filter((f) => f.type === 'group').map((f) => f.key);
      const orphanKeys = await page.locator('.dgrp.orphans .drow .d-key')
        .evaluateAll((els) => els.map((e) => e.textContent?.trim() || ''));
      assert.ok(!orphanKeys.some((k) => groupKeys.includes(k)),
        `「未归入任何分组」里出现了组字段：${orphanKeys.join(',')}`);
    });

    // 放在删除之前：删完条目模板再读 /api/templates/sop 会自带一个 404，那是测试自己造的噪音
    await step('浏览器零报错', async () => {
      const real = errors.filter((x) => !/favicon|ERR_ABORTED|net::ERR_FAILED/.test(x));
      assert.deepEqual(real, [], `浏览器里报了错: ${real.slice(0, 3).join(' | ')}`);
    });

    await step('删除条目', async () => {
      await page.goto(`${base}/#/sop`, { waitUntil: 'networkidle' });
      await page.getByRole('button', { name: '更多条目操作', exact: true }).click();
      await page.getByRole('menuitem', { name: /删除条目/ }).click();
      const mask = page.locator('.mask');
      await mask.locator('button').last().click();
      await page.waitForTimeout(1200);
      const r = await fetch(`${base}/api/templates/sop`).then((x) => x.json());
      assert.equal(r.data.entries, 0, '条目没删掉');
    });

    await step('删除条目模板', async () => {
      await page.goto(`${base}/#/templates`, { waitUntil: 'networkidle' });
      await page.locator('.tree-row', { hasText: 'SOP 用例' }).getByRole('button', { name: '更多操作：SOP 用例' }).click();
      await page.getByRole('menuitem', { name: '删除条目模板' }).click();
      const mask = page.locator('.mask');
      await mask.locator('button').last().click();
      await page.waitForTimeout(1000);
      assert.equal((await fetch(`${base}/api/templates/sop`)).ok, false, '条目模板还在');
    });
  } finally {
    await browser?.close().catch(() => {});
    child.kill();
    await rm(home, { recursive: true, force: true }).catch(() => {});
    if (dag.length) process.stdout.write(`  sop: ${dag.join(' → ')}\n`);
    if (log.length && process.env.NX_SK_DEBUG) process.stdout.write(log.join(''));
  }
});
