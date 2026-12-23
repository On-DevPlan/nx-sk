// 任务 #89：一个条目用上全部 FIELD_TYPE，完成一轮 API + 面板 CRUD；顺带钉住
// v15 的「新建即空标题草稿」、card/doc 切换、去饱和蓝、doc 不渲染 undefined。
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
const CHROME = ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe']
  .find((p) => existsSync(p));
const skip = !CHROME ? '本机没有 Chrome（用 NX_SK_CHROME 指定）' : false;

async function waitUp(base) {
  for (let i = 0; i < 160; i += 1) {
    try { const r = await fetch(`${base}/api/bootstrap`); if (r.ok) return; } catch { /* up soon */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`服务没起来: ${base}`);
}

test('web 全字段：一条条目用上所有 FIELD_TYPE，create/read/update/delete + 模式切换', { skip, timeout: 240_000 }, async () => {
  const { chromium } = await import('playwright-core');
  const home = await mkdtemp(join(tmpdir(), 'nx-sk-all-fields-'));
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const env = { ...process.env, NX_SK_HOME: home, NX_SK_STORE_DB: join(home, 'nxsk.db') };
  delete env.NX_SK_PASSPHRASE;
  const child = spawn(process.execPath, [BIN, 'serve', '--port', String(port), '--no-open'], { env, cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
  const log = [];
  child.stdout.on('data', (c) => log.push(String(c)));
  child.stderr.on('data', (c) => log.push(String(c)));
  let browser;
  let page;

  const api = (path, method = 'GET', body) => fetch(`${base}${path}`, {
    method,
    headers: body ? { 'content-type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  }).then(async (r) => {
    const j = await r.json();
    if (!j.ok) throw new Error(`${method} ${path}: ${j.error}`);
    return j.data;
  });


  const mark = (name) => process.stdout.write(`  · ${name}
`);
  try {
    await waitUp(base);
    const created = await api('/api/entries', 'POST', { title: '全字段用例', 'view-mode': 'doc' });
    const id = created.id;
    // #90：reference 引用点击 = 在 UI 里打开目标（不再只是复制定位符）
    const target = await api('/api/entries', 'POST', { title: '被引用目标', 'view-mode': 'doc' });

    // v16：块的 key 由系统生成（哈希），测试给每块一个**名称**（= 旧的 key 字符串），
    // 之后一律用名称定位 DOM（data-name）与取值（结构里按名称查 key）。
    const blocks = [
      { name: 'text', type: 'text' },
      { name: 'textarea', type: 'textarea' },
      { name: 'number', type: 'number' },
      { name: 'month', type: 'month' },
      { name: 'date', type: 'date' },
      { name: 'bool', type: 'bool' },
      { name: 'tags', type: 'tags' },
      { name: 'select', type: 'select', options: ['A', 'B'] },
      { name: 'md', type: 'md' },
      { name: 'secret', type: 'secret' },
      { name: 'file', type: 'file' },
      {
        name: 'entrylist', type: 'entrylist',
        fields: [{ key: 'name', label: '名称' }, { key: 'value', label: '值', sensitive: true }],
        maxRows: 5,
      },
      {
        name: 'table', type: 'table',
        columns: [{ key: 'a', label: 'A', type: 'text' }, { key: 'n', label: 'N', type: 'number' }],
      },
      { name: 'shortcut', type: 'shortcut' },
      { name: 'reference', type: 'reference' },
      { name: 'grill', type: 'grill' },
    ];
    for (const b of blocks) await api(`/api/entries/${id}/blocks`, 'POST', b);
    // 名称 → 系统哈希 key：写值/断言都用它。
    const keyOf = async (eid, label) => {
      const e = await api(`/api/entries/${eid}`);
      return e.structure.find((n) => n.label === label)?.key;
    };
    const K = {};
    for (const b of blocks) K[b.name] = await keyOf(id, b.name);
    // 内置「原始资料」袋：名称固定，key 是固定哈希常量。
    K.source = await keyOf(id, '原始资料');

    const values = {
      text: 'hello', textarea: 'line1\nline2', number: 42, month: '2026-01', date: '2026-01-01',
      bool: true, tags: ['a', 'b'], select: 'A', md: '# hi', secret: 'sk-1234567890', file: [],
      entrylist: [{ name: 'n1', value: 'v1' }],
      table: { columns: [{ key: 'a', label: 'A', type: 'text' }, { key: 'n', label: 'N', type: 'number' }], rows: [{ a: 'x', n: 2 }] },
      shortcut: [{ name: '常用', shortcuts: [{ keys: 'Ctrl+K', desc: '命令' }] }],
      reference: { v: 1, refs: [`nx-sk://entry/${target.id}`, `nx-sk://field/${id}/${K.text}`] },
      grill: { questions: [{ id: 'q1', text: 'Q?' }] },
      原始资料: [{ kind: 'text', text: '原始一段' }],
    };
    // PATCH 的 set 用名称定位（服务端按名称解析到哈希 key）。
    await api(`/api/entries/${id}`, 'PATCH', { set: values });
    const read = await api(`/api/entries/${id}`);
    assert.equal(read.values[K.text], 'hello');
    assert.equal(read.values[K.number], 42);
    assert.equal(read.values[K.secret], 'sk-1234567890', 'secret 读侧应解出原文');
    assert.equal(read.values[K.select], 'A');
    assert.equal(read.values[K.entrylist][0].name, 'n1');
    assert.equal(read.values[K.table].rows[0].n, 2);
    assert.ok(read.values[K.source].length >= 1, 'source 值应写入');
    assert.equal(read.structure.filter((n) => n.kind === 'field').length >= blocks.length, true);

    // 更新所有标量 + 清单行
    await api(`/api/entries/${id}`, 'PATCH', {
      set: {
        text: 'hello2', number: 43, bool: false, tags: ['c'],
        entrylist: [{ name: 'n2', value: 'v2' }], md: '## hi2',
      },
    });
    const updated = await api(`/api/entries/${id}`);
    assert.equal(updated.values[K.text], 'hello2');
    assert.equal(updated.values[K.number], 43);
    assert.equal(updated.values[K.bool], false);
    assert.deepEqual(updated.values[K.tags], ['c']);
    assert.equal(updated.values[K.entrylist][0].value, 'v2');

    // 面板：doc 模式不出现 undefined；切 card 再切回
    browser = await chromium.launch({ executablePath: CHROME, headless: true });
    page = await browser.newPage({ viewport: { width: 1440, height: 950 } });
    // 条件等待：替代「固定睡 900ms 再断言」，慢 CI 下不抖。
    const waitUntil = async (fn, timeout = 10_000) => {
      const end = Date.now() + timeout;
      let last;
      while (Date.now() < end) {
        try { if (await fn()) return; } catch (e) { last = e; }
        await new Promise((r) => setTimeout(r, 100));
      }
      throw last || new Error('等待条件超时');
    };
    const waitEntry = (eid) => page.waitForFunction(
      (x) => location.hash.includes(`entry=${x}`), eid, { timeout: 15_000 },
    );
    const waitDirty = () => page.locator('.colhead').getByRole('button', { name: '保存', exact: true }).waitFor({ timeout: 5_000 });
    const errors = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(`${m.text()} @ ${m.location().url}`); });
    await page.goto(`${base}/#/entries?entry=${id}`, { waitUntil: 'networkidle' });
    await page.locator('.board-doc').waitFor({ timeout: 15_000 });
    const boardText = await page.locator('.board-doc').innerText();
    assert.equal(/undefined/.test(boardText), false, `doc 正文出现 undefined: ${boardText.slice(0, 300)}`);

    // 面板里改一个字段并保存（UI 侧 update），保存链路与 CLI/API 同源
    await page.locator('[data-name="text"] textarea').fill('ui-hello');
    await page.getByRole('button', { name: '保存', exact: true }).click();
    await waitUntil(async () => (await api(`/api/entries/${id}`)).values[K.text] === 'ui-hello');
    assert.equal((await api(`/api/entries/${id}`)).values[K.text], 'ui-hello', 'UI 改字段没落库');
    const accent = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--accent').trim());
    assert.notEqual(accent.toLowerCase(), '#2563eb', '强调色不应还是高饱和亮蓝');

    // #90：doc 模式下引用 / 确认单 chip 也遵守无边框（与字段文档一致）
    const borderOf = (sel) => page.locator(sel).first().evaluate((el) => getComputedStyle(el).borderTopColor);
    assert.match(await borderOf('[data-name="reference"] .dbg-chip'), /rgba\(0, 0, 0, 0\)|transparent/, 'reference doc chip 不该有外框');
    assert.match(await borderOf('[data-name="grill"] .grill-chip'), /rgba\(0, 0, 0, 0\)|transparent/, 'grill doc chip 不该有外框');
    // inline 控件不被拉成一整行；grill 的 chip 标题不得是系统哈希 key
    const dateWidth = await page.locator('[data-name="date"] input').evaluate((el) => el.getBoundingClientRect().width);
    assert.ok(dateWidth < 300, `doc 日期输入仍被拉满：${dateWidth}px`);
    const grillTitle = await page.locator('[data-name="grill"] .grill-chip-title').innerText();
    assert.equal(/^f_[0-9a-f]{16}$/.test(grillTitle.trim()), false, `grill 在 doc 下露出了字段哈希 key：${grillTitle}`);

    // #90：点 reference 格子的定位符 = 直接在面板里打开被引用条目（不是只复制）
    const chip = page.locator('[data-name="reference"] .dbg-chip').first();
    await chip.waitFor({ timeout: 15_000 });
    assert.equal(await chip.getAttribute('data-locator'), `nx-sk://entry/${target.id}`);
    await chip.click();
    await waitEntry(target.id);
    await page.waitForFunction((t) => document.querySelector('.entry-title-input')?.value === t, '被引用目标', { timeout: 15_000 });
    assert.ok(page.url().includes(`entry=${target.id}`), `点定位符没有打开目标条目：${page.url()}`);
    assert.equal(await page.locator('.entry-title-input').inputValue(), '被引用目标', '打开的不是被引用条目');
    // 回到全字段条目：字段定位符应打开条目并聚焦对应块
    await page.goto(`${base}/#/entries?entry=${id}`, { waitUntil: 'networkidle' });
    await page.locator('.board-doc').waitFor({ timeout: 15_000 });
    await page.locator(`[data-locator="nx-sk://field/${id}/${K.text}"]`).click();
    await waitUntil(() => page.evaluate(() => Boolean(document.activeElement?.closest?.('[data-name="text"]'))));
    assert.ok(page.url().includes(`entry=${id}`), `字段定位符打开错了条目：${page.url()}`);
    assert.equal(
      await page.evaluate(() => Boolean(document.activeElement?.closest?.('[data-name="text"]'))),
      true,
      '字段定位符没有把焦点放到对应块',
    );
    // 悬浮寄存框里的 locator 文本本身也可点开（hover 偶发受重渲染影响，允许重试）
    const refChip = page.locator('[data-name="reference"] .dbg-chip').first();
    const dockLoc = page.locator('.dbg-dock-loc');
    await waitUntil(async () => {
      if (await dockLoc.isVisible().catch(() => false)) return true;
      await refChip.hover();
      await page.waitForTimeout(200);
      return dockLoc.isVisible().catch(() => false);
    }, 10_000);
    await waitUntil(async () => (await dockLoc.innerText()).trim() === `nx-sk://entry/${target.id}`);
    assert.equal((await dockLoc.innerText()).trim(), `nx-sk://entry/${target.id}`);
    await dockLoc.click();
    await waitEntry(target.id);
    assert.ok(page.url().includes(`entry=${target.id}`), '寄存框 locator 没有打开目标条目');
    // 回到全字段条目继续后面的断言
    await page.goto(`${base}/#/entries?entry=${id}`, { waitUntil: 'networkidle' });
    await page.locator('.board-doc').waitFor({ timeout: 15_000 });

    mark('附件深链');
    // 附件定位符：深链到附件中心并定位到这一条（不再只是落到列表第一页）
    const attachment = await api('/api/files', 'POST', {
      content: `data:text/plain;base64,${Buffer.from('hello ref').toString('base64')}`,
      name: '参考附件.txt',
    });
    // 直接深链打开也要保留 ?file=（App 归一化不能吞掉工具页查询参数）
    await page.goto(`${base}/#/files?file=${attachment.id}`, { waitUntil: 'networkidle' });
    await page.locator(`.file-card[data-file-id="${attachment.id}"]`).waitFor({ timeout: 15_000 });
    assert.ok(page.url().includes(`file=${attachment.id}`), `深链刷新后 ?file= 被吞了：${page.url()}`);
    // 已在附件页再点侧栏「附件」：应清掉 ?file，回到完整列表
    await page.locator('.sb-tool').filter({ hasText: '附件' }).first().click();
    await waitUntil(() => !page.url().includes('file='));
    assert.equal(page.url().includes('file='), false, '当前附件 tab 没有清掉 ?file 深链');
    await api(`/api/entries/${id}`, 'PATCH', {
      set: { reference: { v: 1, refs: [
        `nx-sk://entry/${target.id}`, `nx-sk://field/${id}/${K.text}`, `nx-sk://file/${attachment.id}`,
      ] } },
    });
    await page.goto(`${base}/#/entries?entry=${id}`, { waitUntil: 'networkidle' });
    await page.locator('.board-doc').waitFor({ timeout: 15_000 });
    await page.locator(`[data-locator="nx-sk://file/${attachment.id}"]`).click();
    await waitUntil(() => page.url().includes(`file=${attachment.id}`));
    assert.ok(page.url().includes(`file=${attachment.id}`), `附件定位符没进深链：${page.url()}`);
    const focusedCard = page.locator(`.file-card[data-file-id="${attachment.id}"]`);
    await focusedCard.waitFor({ timeout: 15_000 });
    assert.equal(await focusedCard.count(), 1, '附件中心没定位到目标附件');
    assert.ok((await focusedCard.innerText()).includes('参考附件.txt'), '定位到的附件不对');

    mark('草稿守卫');
    // 未保存草稿守卫：点跨条目定位符先提示，保存后才跳转
    await page.goto(`${base}/#/entries?entry=${id}`, { waitUntil: 'networkidle' });
    await page.locator('.board-doc').waitFor({ timeout: 15_000 });
    await page.locator('[data-name="text"] textarea').fill('dirty-guard');
    await waitDirty();
    await page.locator(`[data-locator="nx-sk://entry/${target.id}"]`).click();
    await page.locator('.dialog').waitFor({ timeout: 10_000 });
    assert.ok((await page.locator('.dialog').innerText()).includes('未保存'), '跨条目跳转没有提示未保存');
    await page.locator('.dialog').getByRole('button', { name: '取消', exact: true }).click();
    await page.locator('.dialog').waitFor({ state: 'detached', timeout: 5_000 });
    assert.ok(page.url().includes(`entry=${id}`), '取消后不应跳转');
    assert.equal(await page.locator('[data-name="text"] textarea').inputValue(), 'dirty-guard');
    await page.locator(`[data-locator="nx-sk://entry/${target.id}"]`).click();
    await page.locator('.dialog').waitFor({ timeout: 10_000 });
    await page.locator('.dialog').getByRole('button', { name: '保存并打开', exact: true }).click();
    await waitEntry(target.id);
    await waitUntil(async () => (await api(`/api/entries/${id}`)).values[K.text] === 'dirty-guard');
    assert.ok(page.url().includes(`entry=${target.id}`), '保存后没有打开目标条目');
    assert.equal((await api(`/api/entries/${id}`)).values[K.text], 'dirty-guard', '守卫没有先保存草稿');

    mark('失效竞态');
    // 失效引用：解析后不导航（点击时重新 resolve，不会先跳到不存在的条目）
    await page.goto(`${base}/#/entries?entry=${id}`, { waitUntil: 'networkidle' });
    await page.locator('.board-doc').waitFor({ timeout: 15_000 });
    await api(`/api/entries/${id}`, 'PATCH', {
      set: { reference: { v: 1, refs: [
        `nx-sk://entry/${target.id}`, `nx-sk://field/${id}/${K.text}`, `nx-sk://entry/e_missing_dead`,
      ] } },
    });
    await page.reload({ waitUntil: 'networkidle' });
    // 解析未完成就点击：旧实现会读缓存 undefined 直接导航；新实现 await 解析后复制。
    await page.route('**/api/resources/resolve-batch', async (route) => {
      await new Promise((r) => setTimeout(r, 1200));
      // reload 可能让排队中的请求先被取消：此时 continue 会抛 already handled，
      // 属于本用例要制造的竞态，不是产品错误。
      try {
        await route.continue();
      } catch (e) {
        if (!/already handled/i.test(String(e?.message || e))) throw e;
      }
    });
    await page.reload({ waitUntil: 'domcontentloaded' });
    const deadChip = page.locator('[data-locator="nx-sk://entry/e_missing_dead"]');
    await deadChip.waitFor({ state: 'attached', timeout: 10_000 });
    await deadChip.click();
    await page.waitForTimeout(300);
    assert.ok(page.url().includes(`entry=${id}`), '解析未完成时点击不应导航（缓存 undefined 竞态）');
    // 等本次点击触发的延迟 resolve 结束（同时也让首屏 refreshAll 结束），再撤路由。
    await page.waitForTimeout(1200);
    assert.ok((await deadChip.getAttribute('class') || '').includes('dead'), '失效引用没有标灰');
    await page.unroute('**/api/resources/resolve-batch');
    await deadChip.click();
    await page.waitForTimeout(700);
    assert.ok(page.url().includes(`entry=${id}`), '失效引用不应导航到不存在的条目');
    // × 是兄弟按钮：键盘 Enter 只删除引用，不应冒泡去打开
    await page.locator('[data-locator="nx-sk://entry/e_missing_dead"] .dbg-chip-x').focus();
    await page.keyboard.press('Enter');
    await waitUntil(async () => (await page.locator('[data-locator="nx-sk://entry/e_missing_dead"]').count()) === 0);
    assert.equal(await page.locator('[data-locator="nx-sk://entry/e_missing_dead"]').count(), 0, '键盘没有删除引用');
    assert.ok(page.url().includes(`entry=${id}`), '按 × 的 Enter 不应打开引用');
    await page.getByRole('button', { name: '放弃改动' }).click();
    await page.getByRole('button', { name: '放弃改动' }).waitFor({ state: 'detached', timeout: 5_000 });

    mark('网络失败');
    // 网络失败 ≠ 引用失效：不标 dead，点击不导航，dock 明确说解析失败
    await page.route('**/api/resources/resolve-batch', (route) => route.abort());
    await page.reload({ waitUntil: 'domcontentloaded' });
    const liveChip = page.locator(`[data-locator="nx-sk://entry/${target.id}"]`);
    await liveChip.waitFor({ state: 'attached', timeout: 10_000 });
    await liveChip.hover();
    await waitUntil(async () => (await liveChip.getAttribute('class') || '').includes('error'), 5_000);
    const liveClass = (await liveChip.getAttribute('class') || '');
    assert.ok(liveClass.includes('error'), `网络失败没有标成 error：${liveClass}`);
    assert.equal(liveClass.includes('dead'), false, '网络失败不应把引用判成失效');
    assert.ok((await page.locator('.dbg-dock').innerText()).includes('解析失败'), 'dock 没说明解析失败');
    await liveChip.click();
    await page.waitForTimeout(500);
    assert.ok(page.url().includes(`entry=${id}`), '解析失败时点击不应导航');
    await page.unroute('**/api/resources/resolve-batch');
    await page.reload({ waitUntil: 'networkidle' });
    await page.locator('.board-doc').waitFor({ timeout: 15_000 });

    mark('保存失败');
    // 保存失败（PATCH 500）：守卫不得跳转，草稿留在原页
    await page.route(`**/api/entries/${id}`, (route) => (
      route.request().method() === 'PATCH'
        ? route.fulfill({
          status: 500,
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ ok: false, error: '模拟保存失败' }),
        })
        : route.continue()
    ));
    await page.locator('[data-name="text"] textarea').fill('save-fail');
    await waitDirty();
    await page.locator(`[data-locator="nx-sk://entry/${target.id}"]`).click();
    await page.locator('.dialog').waitFor({ timeout: 10_000 });
    await page.locator('.dialog').getByRole('button', { name: '保存并打开', exact: true }).click();
    await page.locator('.dialog').waitFor({ state: 'detached', timeout: 10_000 });
    assert.ok(page.url().includes(`entry=${id}`), '保存失败后不应跳转');
    assert.equal(await page.locator('[data-name="text"] textarea').inputValue(), 'save-fail', '保存失败后草稿不应丢');
    await page.unroute(`**/api/entries/${id}`);
    await page.getByRole('button', { name: '放弃改动' }).click();
    await page.locator('.colhead').getByRole('button', { name: '保存', exact: true }).waitFor({ state: 'detached', timeout: 5_000 });
    await waitUntil(async () => (await page.locator('[data-name="text"] textarea').inputValue()) === 'dirty-guard');
    assert.equal(await page.locator('[data-name="text"] textarea').inputValue(), 'dirty-guard', '放弃改动没有把草稿还原成服务端值');

    mark('空标题');
    // 空标题目标：chip 主体不能是空白（退回「（无标题）」）
    const untitled = await api('/api/entries', 'POST', { title: '', draft: true, 'view-mode': 'doc' });
    await api(`/api/entries/${id}`, 'PATCH', { set: { reference: { v: 1, refs: [
      `nx-sk://entry/${target.id}`, `nx-sk://field/${id}/${K.text}`, `nx-sk://entry/${untitled.id}`,
    ] } } });
    await page.reload({ waitUntil: 'networkidle' });
    const untitledChip = page.locator(`[data-locator="nx-sk://entry/${untitled.id}"]`);
    await untitledChip.waitFor({ timeout: 10_000 });
    await waitUntil(async () => (await untitledChip.innerText()).includes('（无标题）'));
    assert.ok((await untitledChip.innerText()).includes('（无标题）'), '空标题引用渲染成了空白 chip');

    // 侧栏换条目也走同一守卫（不是只保护 reference 入口）
    mark('侧栏守卫');
    await page.locator('[data-name="text"] textarea').fill('sidebar-dirty');
    await waitDirty();
    await page.locator(`.sb-row[data-entry-id="${target.id}"]`).click();
    await page.locator('.dialog').waitFor({ timeout: 10_000 });
    assert.ok((await page.locator('.dialog').innerText()).includes('未保存'), '侧栏换条目没有提示未保存');
    await page.locator('.dialog').getByRole('button', { name: '取消', exact: true }).click();
    await page.locator('.dialog').waitFor({ state: 'detached', timeout: 5_000 });
    assert.ok(page.url().includes(`entry=${id}`), '侧栏取消后不应跳转');
    await page.getByRole('button', { name: '放弃改动' }).click();
    await page.getByRole('button', { name: '放弃改动' }).waitFor({ state: 'detached', timeout: 5_000 });

    // 工具页 tab / 新建条目同样走守卫
    mark('工具页守卫');
    await page.locator('[data-name="text"] textarea').fill('tool-tab-dirty');
    await waitDirty();
    await page.locator('.sb-tool').filter({ hasText: '附件' }).first().click();
    await page.locator('.dialog').waitFor({ timeout: 10_000 });
    await page.locator('.dialog').getByRole('button', { name: '取消', exact: true }).click();
    await page.locator('.dialog').waitFor({ state: 'detached', timeout: 5_000 });
    assert.ok(page.url().includes(`entry=${id}`), '工具页 tab 取消后不应跳转');
    await page.getByRole('button', { name: '放弃改动' }).click();
    await page.getByRole('button', { name: '放弃改动' }).waitFor({ state: 'detached', timeout: 5_000 });

    mark('新建守卫');
    const beforeNew = (await api('/api/entries')).entries.length;
    await page.locator('[data-name="text"] textarea').fill('new-guard-dirty');
    await waitDirty();
    await page.locator('.sb-new-btn').first().click();
    await page.locator('.dialog').waitFor({ timeout: 10_000 });
    await page.locator('.dialog').getByRole('button', { name: '取消', exact: true }).click();
    await page.locator('.dialog').waitFor({ state: 'detached', timeout: 5_000 });
    assert.equal((await api('/api/entries')).entries.length, beforeNew, '取消新建后不应产生孤儿草稿');
    assert.ok(page.url().includes(`entry=${id}`), '取消新建后应留在原条目');
    await page.getByRole('button', { name: '放弃改动' }).click();
    await page.getByRole('button', { name: '放弃改动' }).waitFor({ state: 'detached', timeout: 5_000 });

    mark('复制守卫');
    const beforeClone = (await api('/api/entries')).entries.length;
    await page.locator('[data-name="text"] textarea').fill('clone-guard-dirty');
    await waitDirty();
    await page.getByRole('button', { name: '更多条目操作' }).click();
    await page.getByRole('menuitem', { name: '复制为新条目（只抄结构）' }).click();
    await page.locator('.dialog').waitFor({ timeout: 10_000 });
    await page.locator('.dialog').getByRole('button', { name: '取消', exact: true }).click();
    await page.locator('.dialog').waitFor({ state: 'detached', timeout: 5_000 });
    assert.equal((await api('/api/entries')).entries.length, beforeClone, '取消复制后不应产生副本');
    assert.ok(page.url().includes(`entry=${id}`), '取消复制后应留在原条目');
    await page.getByRole('button', { name: '放弃改动' }).click();
    await page.getByRole('button', { name: '放弃改动' }).waitFor({ state: 'detached', timeout: 5_000 });

    mark('模式切换');
    await page.getByRole('button', { name: '更多条目操作' }).click();
    await page.getByRole('menuitem', { name: '切换为卡片视图' }).click();
    await page.locator('.board-doc').waitFor({ state: 'detached', timeout: 15_000 });
    assert.equal(await page.locator('.board-doc').count(), 0, '没有切到卡片模式');
    await page.getByRole('button', { name: '更多条目操作' }).click();
    await page.getByRole('menuitem', { name: '切换为文档视图' }).click();
    await page.locator('.board-doc').waitFor({ timeout: 15_000 });
    assert.ok(await page.locator('.board-doc').count() > 0, '没有切回文档模式');

    mark('新建草稿');
    // 新建 = 空标题草稿，标题可实时输入并保存
    const draft = await api('/api/entries', 'POST', { title: '', draft: true, 'view-mode': 'doc' });
    assert.equal(draft.title, '');
    await page.goto(`${base}/#/entries?entry=${draft.id}`, { waitUntil: 'networkidle' });
    await page.locator('.entry-title-input').waitFor({ timeout: 15_000 });
    // hash-only 导航不会重载文档：等条目页真的换成 draft，再读标题（旧条目可能还挂在 DOM 上）
    await page.waitForFunction(
      (eid) => location.hash.includes(`entry=${eid}`)
        && document.querySelector('.entry-title-input')?.value === '',
      draft.id,
      { timeout: 15_000 },
    );
    assert.equal(await page.locator('.entry-title-input').inputValue(), '', '新建草稿标题应为空');
    assert.equal(/undefined/.test(await page.locator('.board-doc').innerText()), false, '空草稿 doc 正文出现 undefined');
    await page.locator('.entry-title-input').fill('实时标题');
    await page.locator('.entry-title-input').press('Tab');
    await waitUntil(async () => (await api(`/api/entries/${draft.id}`)).title === '实时标题');
    assert.equal((await api(`/api/entries/${draft.id}`)).title, '实时标题');

    mark('一键新建');
    // 设置默认布局 → 面板「新建条目」一键生成空标题草稿，且采用设置的默认模式
    await api('/api/settings', 'PATCH', { set: { defaultViewMode: 'doc' } });
    const settingsNow = await api('/api/settings');
    assert.equal(settingsNow.settings.defaultViewMode, 'doc', '设置没有持久化 defaultViewMode');
    await page.goto(`${base}/#/entries`, { waitUntil: 'networkidle' });
    await page.reload({ waitUntil: 'networkidle' });
    await page.locator('.sb-new-btn').first().click();
    await waitUntil(() => page.evaluate(() => Boolean(location.hash.match(/entry=([^&]+)/))));
    const oneClickId = await page.evaluate(() => (location.hash.match(/entry=([^&]+)/) || [])[1]);
    assert.ok(oneClickId, '一键新建没有跳到条目页');
    const oneClick = await api(`/api/entries/${oneClickId}`);
    assert.equal(oneClick.title, '', '一键新建应是空标题草稿');
    assert.equal(oneClick.viewMode, 'doc', '一键新建应采用设置里的默认布局');

    mark('空值模式');
    // 空值场景：#90 截图里扩展字段曾整行渲染 null / undefined。
    // 新建一条只有结构、没有任何值的条目，doc 正文不得出现这两个字面量。
    const empty = await api('/api/entries', 'POST', { title: '空值全字段', 'view-mode': 'doc' });
    for (const b of blocks) await api(`/api/entries/${empty.id}/blocks`, 'POST', b);
    await page.goto(`${base}/#/entries?entry=${empty.id}`, { waitUntil: 'networkidle' });
    await page.locator('.board-doc').waitFor({ timeout: 15_000 });
    const emptyText = await page.locator('.board-doc').innerText();
    assert.equal(/\bundefined\b/.test(emptyText), false, `空值 doc 出现 undefined：${emptyText.slice(0, 500)}`);
    assert.equal(/\bnull\b/.test(emptyText), false, `空值 doc 出现 null：${emptyText.slice(0, 500)}`);
    // card 模式同样不得把空值渲染成 undefined / null
    await api(`/api/entries/${empty.id}`, 'PATCH', { 'view-mode': 'card' });
    await page.reload({ waitUntil: 'networkidle' });
    await page.locator('.board-tree').waitFor({ timeout: 15_000 });
    const emptyCardText = await page.locator('.board-tree').innerText();
    assert.equal(/\bundefined\b/.test(emptyCardText), false, `空值 card 出现 undefined：${emptyCardText.slice(0, 500)}`);
    assert.equal(/\bnull\b/.test(emptyCardText), false, `空值 card 出现 null：${emptyCardText.slice(0, 500)}`);

    mark('UI 加字段');
    // 真实 UI 路径：条目内「＋ 添加字段」建扩展字段 → 改值 → 保存
    // v16：弹窗只填「名称 / 类型 / 分组 / 初值」；key 由服务端生成。
    // 任务 #156：类型不再是原生 select，而是带 filter 的列表（按 aria-label 定位，不数下标）。
    await page.getByRole('button', { name: /添加字段/ }).first().click();
    const dlg = page.locator('.dialog');
    await dlg.getByLabel('名称', { exact: true }).fill('UI 扩展');
    // filter 打两个字 → 只剩匹配项 → 点它（这也是用户抱怨「没filter」的那条路径）
    const typeList = dlg.getByRole('listbox', { name: '筛选字段类型列表' });
    await dlg.getByRole('textbox', { name: '筛选字段类型', exact: true }).fill('数字');
    const typeRow = typeList.locator('.fpick-row').filter({ hasText: '数字' }).first();
    await typeRow.waitFor({ timeout: 5_000 });
    await typeRow.click();
    assert.equal(await typeList.locator('.fpick-row').count(), 1, '类型 filter 应只剩匹配项');
    await dlg.getByLabel('初值', { exact: true }).fill('7');
    await dlg.getByRole('button', { name: '添加', exact: true }).click();
    await page.locator('[data-name="UI 扩展"]').waitFor({ timeout: 15_000 });
    const uiKey = (await api(`/api/entries/${empty.id}`)).structure.find((n) => n.label === 'UI 扩展')?.key;
    await waitUntil(async () => (await api(`/api/entries/${empty.id}`)).values[uiKey] === 7);
    const added = await api(`/api/entries/${empty.id}`);
    assert.equal(added.values[uiKey], 7, 'UI 添加扩展字段/初值没落库');
    await page.locator('[data-name="UI 扩展"] input').first().fill('9');
    await page.getByRole('button', { name: '保存', exact: true }).click();
    await waitUntil(async () => (await api(`/api/entries/${empty.id}`)).values[uiKey] === 9);
    assert.equal((await api(`/api/entries/${empty.id}`)).values[uiKey], 9, 'UI 改扩展字段没落库');

    mark('删除块');
    // 删除所有块：结构行应消失（字段归档）。v16：按名称取每块的哈希 key 再删。
    const live = await api(`/api/entries/${id}`);
    for (const b of blocks) {
      const k = live.structure.find((n) => n.label === b.name)?.key;
      if (k) await api(`/api/entries/${id}/blocks/${k}`, 'DELETE');
    }
    const afterDelete = await api(`/api/entries/${id}`);
    for (const b of ['text', 'number', 'entrylist', 'table', 'secret']) {
      assert.equal(afterDelete.structure.some((n) => n.label === b), false, `${b} 删除后仍在结构里`);
    }
    // 本用例故意注入了 aborted resolve 与 PATCH 500 两条失败路径，浏览器会把它们记成
    // 资源加载错误；除此之外不允许有任何页面/控制台错误。
    const unexpectedErrors = errors.filter((e) => !/ERR_FAILED|status of 500/.test(e));
    assert.deepEqual(unexpectedErrors, [], `浏览器报错：${unexpectedErrors.join(' | ')}`);
  } catch (e) {
    throw new Error(`${e?.message || e}\n服务端日志:\n${log.join('')}`);
  } finally {
    if (browser) await browser.close();
    child.kill();
  }
});