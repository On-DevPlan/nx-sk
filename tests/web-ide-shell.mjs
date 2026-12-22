// 任务 #94：条目页的 IDE 三栏（左目录 / 中正文 / 右大纲）+「更多」菜单里的操作搜索。
//
// 钉住三件事：
//   · 右栏大纲按结构树列字段，点一行滚到对应块并聚焦；
//   · 大纲的筛选（搜索 / 只看空）与折叠是纯视图状态，折叠落 localStorage；
//   · 「更多」菜单顶部有搜索框，按名字筛动作（Notion 的 Search actions），
//     筛选只影响显示，动作仍按原 key 触发。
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

test('web IDE 外壳：右栏大纲跳转 / 筛选 / 折叠，「更多」菜单可搜动作', { skip, timeout: 240_000 }, async () => {
  const { chromium } = await import('playwright-core');
  const home = await mkdtemp(join(tmpdir(), 'nx-sk-ide-'));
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
    const api = (p, method = 'GET', body) => fetch(`${base}${p}`, {
      method, headers: body ? { 'content-type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined,
    }).then(async (r) => { const j = await r.json(); if (!j.ok) throw new Error(`${method} ${p}: ${j.error}`); return j.data; });

    const entry = await api('/api/entries', 'POST', { title: 'IDE 外壳用例', desc: '三栏布局' });
    // v16：字段 key 由系统生成；测试按名称（= 旧 key 字符串）定位 DOM。
    for (const [name, value] of [['姓名', '张三'], ['备注', '一段备注']]) {
      await api(`/api/entries/${entry.id}/blocks`, 'POST', { name, type: 'text', value });
    }
    await api(`/api/entries/${entry.id}/blocks`, 'POST', { name: '空字段', type: 'text' });
    await api(`/api/entries/${entry.id}/blocks`, 'POST', { key: 'grp', kind: 'container', layout: 'stack', title: '教育经历' });
    const school = await api(`/api/entries/${entry.id}/blocks`, 'POST', { name: '学校', type: 'text', value: '某某大学' });
    await api(`/api/entries/${entry.id}/blocks/move`, 'POST', { key: school.added.key, to: 'grp' });
    // 一条空引用文档（旧名 debug，验证 #124 别名仍可用）：服务端判它没填，大纲也得这么判。
    await api(`/api/entries/${entry.id}/blocks`, 'POST', { name: '引用', type: 'debug' });
    await api(`/api/entries/${entry.id}`, 'PATCH', { set: { 引用: { v: 1, refs: [] } } });

    browser = await chromium.launch({ executablePath: CHROME, headless: true });
    const page = await browser.newPage({ viewport: { width: 1440, height: 950 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

    await page.goto(`${base}/#/entries?entry=${entry.id}`, { waitUntil: 'networkidle' });
    await page.locator('.board-tree').waitFor({ timeout: 15_000 });
    const rail = page.locator('.entry-rail');
    await rail.waitFor({ timeout: 10_000 });

    // ⓪ #122：条目 id（e_…）不在页面里展示——正文条目区与右栏属性都不出现
    // （任务 #151 起干净状态不再渲染条目头 .colhead 空白顶栏，改查整张条目卡片。）
    assert.equal((await page.locator('.entry-card').innerText()).includes(entry.id), false, '正文条目区不该显示条目 id');
    assert.equal((await rail.innerText()).includes(entry.id), false, '右栏属性不该显示条目 id');
    assert.equal(await page.locator('.rail-id').count(), 0, '右栏不该有 id 属性行');

    // ① 大纲按结构树列出字段与分组（分组是容器行）
    const labels = await page.locator('.rail-outline-row .rail-outline-label').allInnerTexts();
    for (const want of ['姓名', '备注', '空字段', '教育经历', '学校']) {
      assert.ok(labels.includes(want), `大纲缺少「${want}」：${labels.join(' / ')}`);
    }
    assert.equal(await page.locator('.rail-outline-row.is-container').count(), 1, '分组应标成容器行');

    // ①b 空引用文档与完整度同口径（大纲不许把它当已填）
    const beforeEmpty = await page.locator('.rail-outline-row', { hasText: '引用' }).first().getAttribute('class');
    assert.ok(beforeEmpty.includes('is-empty'), `{refs: []} 应在大纲里算空：${beforeEmpty}`);

    // ② 点大纲 = 滚到对应块并聚焦
    await page.locator('.rail-outline-row', { hasText: '学校' }).first().click();
    await page.waitForFunction(
      () => Boolean(document.activeElement?.closest?.('[data-name="学校"]')),
      null,
      { timeout: 10_000 },
    );
    assert.equal(
      await page.evaluate(() => Boolean(document.activeElement?.closest?.('[data-name="学校"]'))),
      true,
      '点大纲没有把焦点放到对应块',
    );

    // ③ 筛选：搜索只剩命中项；「只看空」只剩没填的字段
    await page.locator('input[aria-label="筛选字段"]').fill('学校');
    await page.waitForTimeout(150);
    assert.deepEqual(await page.locator('.rail-outline-row .rail-outline-label').allInnerTexts(), ['教育经历', '学校'],
      '搜索应保留命中字段与它的祖先容器');
    await page.locator('input[aria-label="筛选字段"]').fill('');
    await page.locator('.rail-filter-toggle').click();
    await page.waitForTimeout(150);
    // 「引用」是 {refs: []} —— 与服务端完整度同口径算空，所以它也在结果里。
    assert.deepEqual(await page.locator('.rail-outline-row .rail-outline-label').allInnerTexts(), ['空字段', '引用'],
      '「只看空」应只剩没填的字段（含空引用文档）');
    await page.locator('.rail-filter-toggle').click();

    // ③b 折叠分组：子块正文不渲染，大纲里标 folded；点它先展开再跳（不是死控件）
    await api(`/api/entries/${entry.id}/blocks/grp`, 'PATCH', { collapsed: true });
    await page.reload({ waitUntil: 'networkidle' });
    await page.locator('.board-tree').waitFor({ timeout: 15_000 });
    assert.equal(await page.locator('[data-name="学校"]').count(), 0, '折叠后子块不该渲染');
    const foldedRow = page.locator('.rail-outline-row', { hasText: '学校' }).first();
    assert.ok((await foldedRow.getAttribute('class')).includes('is-folded'), '折叠容器里的行应标 folded');
    await foldedRow.click();
    await page.waitForFunction(
      () => Boolean(document.activeElement?.closest?.('[data-name="学校"]')),
      null,
      { timeout: 10_000 },
    );
    assert.equal((await api(`/api/entries/${entry.id}`)).structure.find((n) => n.key === 'grp').props.collapsed, false,
      '点折叠分组里的行应先展开容器');

    // ④ 折叠落 localStorage；刷新后保持折叠
    await page.getByRole('button', { name: '收起右侧大纲' }).click();
    await page.locator('.entry-rail').waitFor({ state: 'detached', timeout: 5_000 });
    assert.equal(await page.evaluate(() => localStorage.getItem('nx-sk-rail-collapsed')), '1');
    await page.reload({ waitUntil: 'networkidle' });
    await page.locator('.board-tree').waitFor({ timeout: 15_000 });
    assert.equal(await page.locator('.entry-rail').count(), 0, '折叠状态没有持久化');
    await page.getByRole('button', { name: '显示右侧大纲' }).click();
    await page.locator('.entry-rail').waitFor({ timeout: 5_000 });

    // ⑤ 「更多」菜单顶部有搜索框；筛完只剩命中的动作，点击仍触发原动作
    await page.getByRole('button', { name: '更多条目操作', exact: true }).click();
    const menu = page.locator('.more-menu');
    await menu.waitFor({ timeout: 5_000 });
    const search = menu.getByPlaceholder('搜索操作…');
    await search.waitFor({ timeout: 5_000 });
    // 打开即聚焦：不点输入框、直接打字也要能筛（浮层在 portal 里，autoFocus 靠不住）
    await page.keyboard.type('历史');
    await page.waitForTimeout(150);
    assert.equal(await search.inputValue(), '历史', '打开菜单后直接打字没有落进搜索框');
    await search.fill('历史');
    await page.waitForTimeout(150);
    const items = await page.locator('.more-menu .ant-dropdown-menu-item').allInnerTexts();
    assert.equal(items.length, 1, `搜索「历史」应只剩一条动作：${items.join(' / ')}`);
    assert.ok(items[0].includes('变化历史'), `筛出来的不是「变化历史」：${items[0]}`);
    await page.locator('.more-menu .ant-dropdown-menu-item').first().click();
    await page.locator('.dialog').waitFor({ timeout: 10_000 });
    assert.ok((await page.locator('.dialog').innerText()).includes('历史'), '搜索后点击没有打开「变化历史」');
    // 搜索模式是受控浮层：点完动作必须真的收起来。
    // antd 关浮层的方式是给外层 `.ant-dropdown` 加 hidden（内层节点的 display 仍是 block），
    // 所以判据是「节点消失 / 外层隐藏 / 尺寸归零」，不能只看内层 display。
    const menuHidden = () => page.waitForFunction(
      () => {
        const el = document.querySelector('.more-menu');
        if (!el) return true;
        const box = el.getBoundingClientRect();
        const drop = el.closest('.ant-dropdown');
        return box.width === 0 || box.height === 0
          || getComputedStyle(el).display === 'none'
          || (drop ? getComputedStyle(drop).display === 'none' : false);
      },
      null,
      { timeout: 5_000 },
    );
    await menuHidden().catch(() => { throw new Error('点完动作后菜单没有关闭'); });
    await page.keyboard.press('Escape');

    // Esc 也要能关掉搜索菜单（输入框里按 Esc 不能漏给外面的面板）
    await page.getByRole('button', { name: '更多条目操作', exact: true }).click();
    await page.locator('.more-menu').waitFor({ state: 'visible', timeout: 5_000 });
    await page.keyboard.press('Escape');
    await menuHidden().catch(() => { throw new Error('Esc 没有关掉搜索菜单'); });

    // ⑤b 窄屏（< 1100px）：右栏与它的切换按钮一起隐藏，不留死控件
    // 断可见性而不是节点数：CSS 隐藏只让 display:none，节点仍在 DOM 里。
    await page.setViewportSize({ width: 1099, height: 900 });
    await page.waitForTimeout(200);
    assert.equal(await page.locator('.entry-rail').isVisible().catch(() => false), false, '1099px 不该显示右栏');
    assert.equal(await page.getByRole('button', { name: '收起右侧大纲' }).isVisible().catch(() => false), false,
      '窄屏不该留右栏切换按钮');
    await page.setViewportSize({ width: 1101, height: 900 });
    await page.waitForTimeout(200);
    assert.equal(await page.locator('.entry-rail').isVisible().catch(() => false), true, '1101px 应恢复右栏');
    await page.setViewportSize({ width: 1440, height: 950 });

    // ⑥ #113：条目导航只走左侧目录树——视图内不再有第二份「条目列表」。
    await page.getByRole('button', { name: '收起为 icon 轨' }).click();
    assert.equal(await page.locator('.entry-list-col').count(), 0, '视图内不该再渲染条目列表列');
    assert.equal(await page.locator('.list-filter').count(), 0, '视图内不该再有列表筛选条');
    // 轨态的侧栏仍在（图标轨），可点目录图标重新展开条目树。
    assert.equal(await page.locator('.sb-rail').count(), 1, '侧栏快捷轨应还在');

    assert.deepEqual(errors, [], `浏览器报错：${errors.join(' | ')}`);
  } catch (e) {
    throw new Error(`${e?.message || e}\n服务端日志:\n${log.join('')}`);
  } finally {
    if (browser) await browser.close();
    child.kill();
  }
});

// 任务 #126：右栏（大纲）底边要对齐底部，完整条目不留空的底部提示条。
//   · 旧样式 `max-height: calc(100vh - 140px)` 按 140px 顶栏余量估，而 sticky 的 top:0
//     相对的是 main.body（上面的面包屑只有 ~37px），页面一滚右栏底边就悬在视口上方一大截；
//   · 完整条目（没有 missing / skipped）也渲染空的 `.entry-hints.pad`，白占 20px。
test('web 条目页：右栏吸顶贴底对齐，完整条目不留空提示条（任务 #126）', { skip, timeout: 240_000 }, async () => {
  const { chromium } = await import('playwright-core');
  const home = await mkdtemp(join(tmpdir(), 'nx-sk-rail-'));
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
    const api = (p, method = 'GET', body) => fetch(`${base}${p}`, {
      method, headers: body ? { 'content-type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined,
    }).then(async (r) => { const j = await r.json(); if (!j.ok) throw new Error(`${method} ${p}: ${j.error}`); return j.data; });

    // 一条够高的完整条目（全部已填）：短视口下页面可滚动，右栏会吸顶。
    const long = await api('/api/entries', 'POST', { title: '贴底对齐用例', 'view-mode': 'card' });
    for (let i = 1; i <= 12; i += 1) {
      await api(`/api/entries/${long.id}/blocks`, 'POST', { name: `字段 ${i}`, type: 'text', value: `值 ${i}` });
    }
    // 内置「原始资料」袋不计完整度，空着会一直报「已标不填」；放一条进去才是真完整。
    await api(`/api/entries/${long.id}`, 'PATCH', { set: { 原始资料: [{ kind: 'text', text: '一条原始资料' }] } });
    // 一条有没填字段的条目：底部提示条照常出现（不能把有内容的也一起藏掉）。
    const partial = await api('/api/entries', 'POST', { title: '未填提示用例', 'view-mode': 'card' });
    await api(`/api/entries/${partial.id}/blocks`, 'POST', { name: '已填', type: 'text', value: '有值' });
    await api(`/api/entries/${partial.id}/blocks`, 'POST', { name: '没填', type: 'text' });

    browser = await chromium.launch({ executablePath: CHROME, headless: true });
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    await page.goto(`${base}/#/entries?entry=${long.id}`, { waitUntil: 'networkidle' });
    await page.locator('.board-tree').waitFor({ timeout: 15_000 });
    await page.locator('.entry-rail').waitFor({ timeout: 10_000 });
    await page.waitForTimeout(300);

    assert.equal(await page.locator('.entry-hints').count(), 0, '完整条目不该渲染空的底部提示条');

    const geom = () => page.evaluate(() => {
      const rect = (sel) => {
        const el = document.querySelector(sel);
        if (!el) return null;
        const b = el.getBoundingClientRect();
        return { top: b.top, bottom: b.bottom };
      };
      const scroller = document.querySelector('main.body');
      const sb = scroller.getBoundingClientRect();
      const cols = document.querySelector('.cols');
      return {
        scrollTop: scroller.scrollTop,
        scrollable: scroller.scrollHeight - scroller.clientHeight,
        scroller: { top: sb.top, bottom: sb.bottom },
        padBottom: Number.parseFloat(getComputedStyle(cols).paddingBottom) || 0,
        rail: rect('.entry-rail'),
        col: rect('.cols > .col'),
      };
    });

    const top = await geom();
    assert.ok(top.scrollable > 100, `用例内容不够高，页面没法滚动（可滚 ${top.scrollable}px）`);
    // 未滚动：右栏底边落在视口底部内边距之上（不许超出视口，也不许悬空）。
    assert.ok(top.rail.bottom <= top.scroller.bottom - top.padBottom + 2,
      `未滚动时右栏底边超出视口：rail=${top.rail.bottom} scroller=${top.scroller.bottom} pad=${top.padBottom}`);
    assert.ok(Math.abs(top.rail.bottom - (top.scroller.bottom - top.padBottom)) <= 2,
      `未滚动时右栏底边没贴住底部：rail=${top.rail.bottom} 期望≈${top.scroller.bottom - top.padBottom}`);

    // 滚到底：右栏吸顶，底边与正文列底边对齐（旧样式这里会短 60~100px）。
    await page.evaluate(() => { const m = document.querySelector('main.body'); m.scrollTop = m.scrollHeight; });
    await page.waitForTimeout(250);
    const bottom = await geom();
    assert.ok(bottom.scrollTop > 100, `页面没有真的滚起来（scrollTop=${bottom.scrollTop}）`);
    assert.ok(Math.abs(bottom.rail.bottom - bottom.col.bottom) <= 2,
      `滚到底时右栏底边没和正文对齐：rail=${bottom.rail.bottom} col=${bottom.col.bottom}`);
    assert.ok(bottom.rail.bottom <= bottom.scroller.bottom - bottom.padBottom + 2,
      `滚到底时右栏底边超出滚动区：rail=${bottom.rail.bottom} scroller=${bottom.scroller.bottom}`);

    // 有没填字段的条目：提示条仍在。
    await page.goto(`${base}/#/entries?entry=${partial.id}`, { waitUntil: 'networkidle' });
    await page.locator('.board-tree').waitFor({ timeout: 15_000 });
    await page.locator('.entry-hints').waitFor({ timeout: 5_000 });
    assert.ok((await page.locator('.entry-hints').innerText()).includes('没填'), '有未填字段时底部提示条应照常显示');
  } catch (e) {
    throw new Error(`${e?.message || e}\n服务端日志:\n${log.join('')}`);
  } finally {
    if (browser) await browser.close();
    child.kill();
  }
});
