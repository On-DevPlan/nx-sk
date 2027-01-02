// 文档模式（任务 #216 · Notion 式块编辑器 DocBoard）。
//
// 钉住的产品约束：
//   ① 一个句子就是一个块，**块内严禁换行符**（Enter / Shift+Enter 在光标处拆块；多行粘贴自动拆块）；
//   ② 文档视图专有块（docStyle）：标题 / 列表 / 待办 / 引用 / 提示 / 分割线 / 代码 / 链接 / 图片 / 附件；
//   ③ 重字段（md / textarea / 代码块）= 一个按钮 → 点开 Peek 编辑；
//   ④ 文档 → 卡片（块视图）的优化模式：连续文档块自动合并成**只读 md 块**，遇到特殊字段切开，
//      两边通用的普通字段（quick / md / …）仍可编辑；合并块给「去文档视图编辑」出口；
//   ⑤ 斜杠菜单分组 + 过滤 + 键盘；空列表回车退出；块首 Backspace 合并/删除。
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
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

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

async function waitUntil(fn, timeout = 10_000, label = '条件') {
  const end = Date.now() + timeout;
  let last;
  while (Date.now() < end) {
    try { if (await fn()) return; } catch (e) { last = e; }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw last || new Error(`等待超时：${label}`);
}

const noPlaywright = !(await havePlaywright());
const noChrome = !chromePath();
const skip = noPlaywright ? 'playwright-core 未安装（pnpm i 后再跑）' : (noChrome ? '本机没有 Chrome（用 NX_SK_CHROME 指定）' : false);

/** 起一个临时 HOME 的服务 + 浏览器页，跑完清理。 */
async function withPanel(prefix, fn) {
  const { chromium } = await import('playwright-core');
  const home = await mkdtemp(join(tmpdir(), prefix));
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const { child, log } = startServer(port, home);
  let browser;
  const api = (path, method = 'GET', body) => fetch(`${base}${path}`, {
    method,
    headers: body ? { 'content-type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  }).then(async (r) => {
    const j = await r.json();
    if (!j.ok) throw new Error(`${method} ${path}: ${j.error}`);
    return j.data;
  });
  try {
    await waitUp(base);
    browser = await chromium.launch({ executablePath: chromePath(), headless: true });
    const page = await browser.newPage({ viewport: { width: 1440, height: 950 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await fn({ page, api, base, errors });
    assert.deepEqual(errors, [], `浏览器报错：${errors.join(' | ')}`);
  } catch (e) {
    if (!log.length) throw e;
    throw new Error(`${e?.message || e}\n服务端日志:\n${log.join('')}`);
  } finally {
    if (browser) await browser.close().catch(() => {});
    child.kill();
  }
}

test('web 文档模式 v3：连续文档块在卡片视图收拢成只读 md（遇 quick 切开），重字段 = 按钮 + Peek 深链', { skip, timeout: 240_000 }, async () => {
  await withPanel('nx-sk-doc-a-', async ({ page, api, base }) => {
    const created = await api('/api/entries', 'POST', { title: '文档合并用例', 'view-mode': 'doc' });
    const id = created.id;
    const add = (body) => api(`/api/entries/${id}/blocks`, 'POST', body).then((r) => r.added.key);
    const kA = await add({ name: '文本', type: 'text', 'doc-style': 'p', value: '文本行 a' });
    const kB = await add({ name: '文本', type: 'text', 'doc-style': 'p', value: '文本行 b' });
    const kQ = await add({ name: 'quickask', type: 'quick' });
    const kT = await add({ name: '文本', type: 'text', 'doc-style': 'p', value: '文本行' });
    const file = await api('/api/files', 'POST', { content: PNG, name: '截图.png' });
    const kI = await add({ name: '图片', type: 'file', 'doc-style': 'image' });
    await api(`/api/entries/${id}`, 'PATCH', { set: { [kI]: [file.id] } });
    const kM = await add({ name: '图文', type: 'md' });
    await api(`/api/entries/${id}`, 'PATCH', { set: { [kM]: '## 标题\n\n正文一段' } });

    await page.goto(`${base}/#/entries?entry=${id}`, { waitUntil: 'networkidle' });
    await page.locator('.board-doc.doc-board').waitFor({ timeout: 15_000 });

    // ① 文档视图：6 个块（另有内置原始资料袋）；文字块无换行；图片内联；quick 是 chip；md 是按钮
    const doc = await page.evaluate(() => {
      const blocks = [...document.querySelectorAll('.board-doc .doc-blk')];
      return blocks.map((b) => ({
        key: b.getAttribute('data-block'),
        name: b.getAttribute('data-name'),
        style: b.getAttribute('data-doc-style'),
        text: b.querySelector('textarea')?.value ?? null,
        quick: !!b.querySelector('.quick-chip'),
        img: b.querySelector('.doc-image img')?.getAttribute('src') || null,
        peekBtn: b.querySelector('.doc-peek-btn .doc-peek-title')?.textContent ?? null,
      }));
    });
    const vis = doc.filter((b) => b.name !== '原始资料');
    assert.equal(vis.length, 6, `应有 6 个文档块，实际 ${vis.length}`);
    assert.ok(vis.filter((b) => b.text !== null).every((b) => !String(b.text).includes('\n')), '文字块里不应有换行符');
    assert.equal(vis.find((b) => b.key === kQ).quick, true, 'quick 应渲染成按钮 chip');
    const img = vis.find((b) => b.key === kI);
    assert.ok(img.img, '图片块应渲染内联 img');
    await page.waitForFunction(() => {
      const el = document.querySelector('.board-doc .doc-image img');
      return el && el.complete && el.naturalWidth > 0;
    }, null, { timeout: 10_000 });
    assert.equal(vis.find((b) => b.key === kM).peekBtn, '图文', 'md 字段在文档视图里应是一个按钮');
    // 文档主层没有字段名常驻
    assert.equal(await page.locator('.board-doc .blk-label').count(), 0, '文档视图不该常驻字段名');
    const cardBorder = await page.evaluate(() => {
      const el = document.querySelector('.card.entry-doc');
      return el ? getComputedStyle(el).borderTopWidth : null;
    });
    assert.equal(cardBorder, '0px', '文档模式外层卡片不该有边框');

    // ② md 按钮 → Peek 里是完整编辑面
    await page.locator('.board-doc .doc-peek-btn').filter({ hasText: '图文' }).click();
    await page.locator('.doc-md-peek .md-live .cm-content').waitFor({ timeout: 15_000 });
    await page.keyboard.press('Escape');
    await page.locator('.doc-md-peek').waitFor({ state: 'detached', timeout: 5_000 });

    // ②b md 的 Peek 支持深链：刷新 / 直接打开 `?peek=<字段 key>` 直达编辑面
    await page.goto(`${base}/#/entries?entry=${id}&peek=${kM}`, { waitUntil: 'networkidle' });
    await page.locator('.doc-md-peek .md-live .cm-content').waitFor({ timeout: 15_000 });
    await page.keyboard.press('Escape');
    await page.locator('.doc-md-peek').waitFor({ state: 'detached', timeout: 5_000 });
    assert.equal(page.url().includes(`peek=${kM}`), false, '关闭 Peek 后地址栏应清掉 peek 参数');

    // ③ 切到卡片（块视图）：连续文档块合并成只读 md，遇 quick / md 切开
    //    → 本例：2 段只读 md（前两行 / 文本行+图片）+ quickask 字段块 + md 字段块（仍可编辑）
    await page.locator('.view-seg-item').filter({ hasText: '卡片' }).first().click();
    await page.waitForFunction(() => !document.querySelector('.board-doc') && !!document.querySelector('.board-tree'), null, { timeout: 10_000 });
    await waitUntil(async () => (await page.locator('.doc-merged').count()) === 2, 10_000, '出现 2 个只读合并块');
    const card = await page.evaluate(() => ({
      merged: [...document.querySelectorAll('.doc-merged')].map((m) => ({
        keys: (m.getAttribute('data-merged-keys') || '').split(' '),
        text: m.querySelector('.doc-merged-body')?.textContent || '',
        editable: m.querySelectorAll('input:not([type=hidden]), textarea, [contenteditable="true"]').length,
        editBtn: !!m.querySelector('.doc-merged-edit'),
        imgs: [...m.querySelectorAll('img')].map((i) => ({ src: i.getAttribute('src'), nw: i.naturalWidth })),
      })),
      tags: [...document.querySelectorAll('.doc-merged-tag')].map((t) => t.textContent),
      quickChips: document.querySelectorAll('.board-tree .quick-chip').length,
      mdEditors: document.querySelectorAll('.board-tree .md-live .cm-content').length,
    }));
    assert.deepEqual(card.merged[0].keys, [kA, kB], '前两个文本行合并成一段 md');
    assert.ok(card.merged[0].text.includes('文本行 a') && card.merged[0].text.includes('文本行 b'));
    assert.deepEqual(card.merged[1].keys, [kT, kI], '文本行 + 图片合并成一段 md');
    assert.ok(card.merged[1].imgs.length === 1, '图片并入 md 后渲染成 img');
    await waitUntil(async () => (await page.locator('.doc-merged img').first().evaluate((i) => i.naturalWidth > 0)), 10_000, '合并块图片加载');
    assert.equal(card.merged.length, 2, 'owner 例子：5 个文档块在 special(quick) 处切开 → 2 段只读合并 md（后一段含图片）；md 字段单独成可编辑块');
    assert.equal(card.quickChips, 1, 'quickask 原样映射成卡片块（两边可编辑）');
    assert.equal(card.mdEditors, 1, 'md 字段在卡片视图里仍可编辑');
    assert.ok(card.merged.every((m) => m.editable === 0), '合并块只读：内部没有可编辑控件');
    assert.ok(card.merged.every((m) => m.editBtn), '合并块都应给「去文档视图编辑」出口');
    assert.ok(card.tags.every((t) => t === '只读'), '合并块应标注只读');

    // ④ 「去文档视图编辑」切回文档视图
    await page.locator('.doc-merged-edit').first().click();
    await page.locator('.board-doc.doc-board').waitFor({ timeout: 10_000 });
    await waitUntil(async () => (await api(`/api/entries/${id}`)).viewMode === 'doc', 5_000, 'viewMode 切回 doc');
  });
});

test('web 文档模式 v3：一句一块 / Enter 拆块 / Backspace 合并删除 / 斜杠菜单 / 待办勾选与取消 / 代码按钮 / 多行粘贴 / 沟槽 +', { skip, timeout: 240_000 }, async () => {
  await withPanel('nx-sk-doc-b-', async ({ page, api, base }) => {
    const created = await api('/api/entries', 'POST', { title: '文档交互用例', 'view-mode': 'doc' });
    const id = created.id;
    const add = (body) => api(`/api/entries/${id}/blocks`, 'POST', body).then((r) => r.added.key);
    const k1 = await add({ name: '文本', type: 'text', 'doc-style': 'p', value: '前半句' });
    const k2 = await add({ name: '文本', type: 'text', 'doc-style': 'p', value: '后半句' });
    const fieldKeys = async () => (await api(`/api/entries/${id}`)).entryFields.map((f) => f.key);
    const baseKeys = await fieldKeys();

    await page.goto(`${base}/#/entries?entry=${id}`, { waitUntil: 'networkidle' });
    await page.locator('.board-doc.doc-board').waitFor({ timeout: 15_000 });

    // ① Enter（行尾）= 在同一层下方续一块；左半句随即落盘（不点保存也不丢/不重复）
    const input1 = page.locator(`.doc-blk[data-block="${k1}"] .doc-line-input`);
    await input1.click();
    await input1.press('End');
    await page.keyboard.type(' 续写');
    await page.keyboard.press('Enter');
    await waitUntil(async () => (await fieldKeys()).length === 4, 10_000, 'Enter 后多一块（含 source）');
    await waitUntil(async () => (await api(`/api/entries/${id}`)).values[k1] === '前半句 续写', 10_000, '左半句落盘');
    const fk = await fieldKeys();
    assert.equal(fk.length, 4, '应多出一个新块');
    const newKey = fk.find((k) => !baseKeys.includes(k));
    // 新块是空 p 块，焦点已经在它里面
    const focused = await page.evaluate(() => ({
      tag: document.activeElement?.tagName || '',
      key: document.activeElement?.closest?.('.doc-blk')?.getAttribute('data-block') || '',
      style: document.activeElement?.closest?.('.doc-blk')?.getAttribute('data-doc-style') || '',
    }));
    assert.equal(focused.tag, 'TEXTAREA', '续块后焦点应在文字块里');
    assert.equal(focused.style, 'p');
    assert.ok(newKey);

    // ② 光标在中间按 Enter = 拆成两块（左 / 右），不产生块内换行
    const input2 = page.locator(`.doc-blk[data-block="${k2}"] .doc-line-input`);
    await input2.click();
    await input2.fill('甲乙丙丁');
    await input2.evaluate((el) => el.setSelectionRange(2, 2));
    await input2.press('Enter');
    await waitUntil(async () => (await fieldKeys()).length === 5, 10_000, '中间拆块多一行');
    await waitUntil(async () => (await api(`/api/entries/${id}`)).values[k2] === '甲乙', 10_000, '左半句落盘');
    const inputValues = () => page.locator('.board-doc .doc-line-input').evaluateAll((els) => els.map((e) => e.value));
    await waitUntil(async () => {
      const vals = await inputValues();
      return vals.includes('甲乙') && vals.includes('丙丁');
    }, 10_000, '光标处拆块出现 甲乙 / 丙丁 两块');

    // ③ 非空块块首 Backspace = 并进上一块（值随 remove 一起落盘）
    const keyC = Object.entries((await api(`/api/entries/${id}`)).values).find(([, v]) => v === '丙丁')?.[0];
    assert.ok(keyC, '拆出的右半块应已落盘为独立字段');
    const blockOfC = page.locator(`.board-doc .doc-blk[data-block="${keyC}"] .doc-line-input`);
    await blockOfC.waitFor({ timeout: 10_000 });
    await blockOfC.click();
    await blockOfC.press('Home');
    await blockOfC.press('Backspace');
    await waitUntil(async () => (await fieldKeys()).length === 4, 10_000, '并块后少一行');
    await waitUntil(async () => (await api(`/api/entries/${id}`)).values[k2] === '甲乙丙丁', 10_000, '合并后的值落盘');

    // ④ Shift+Enter 同样是拆块（不产生块内换行）——真按一次，不只靠注释
    const k2Input = page.locator(`.doc-blk[data-block="${k2}"] .doc-line-input`);
    await k2Input.click();
    await k2Input.press('End');
    await page.keyboard.press('Shift+Enter');
    await waitUntil(async () => (await fieldKeys()).length === 5, 10_000, 'Shift+Enter 拆出新块');
    const valBefore = await page.locator('.board-doc .doc-line-input').evaluateAll((els) => els.map((e) => e.value));
    assert.ok(valBefore.every((v) => !String(v).includes('\n')), 'Shift+Enter 也不应产生块内换行');
    // 拆出的空块：等焦点真的落进去（拆块后的聚焦走 rAF）再按 Backspace，否则按键还在旧块里
    await page.waitForFunction((key) => {
      const el = document.activeElement;
      const blk = el && el.closest ? el.closest('.doc-blk') : null;
      return !!blk && blk.getAttribute('data-block') !== key && el.value === '';
    }, k2, { timeout: 10_000 });
    await page.keyboard.press('Backspace');
    await waitUntil(async () => (await fieldKeys()).length === 4, 10_000, '空块 Backspace 删除');

    // ⑤ 斜杠菜单：空块 `/` 打开分组菜单，过滤后选「标题 1」→ 当前块变 h1（不是新增块）
    await page.locator('.doc-add-tail').click();
    await waitUntil(async () => (await fieldKeys()).length === 5, 10_000, '末尾加块');
    await page.waitForTimeout(300);
    const lastInput = page.locator('.board-doc .doc-blk .doc-line-input').last();
    await lastInput.click();
    await page.keyboard.press('/');
    await page.locator('.ant-dropdown:not(.ant-dropdown-hidden) .doc-slash-filter').waitFor({ timeout: 5_000 });
    const menuText = await page.locator('.ant-dropdown:not(.ant-dropdown-hidden)').first().innerText();
    assert.ok(menuText.includes('基础块') && menuText.includes('标题 1') && menuText.includes('待办'), '斜杠菜单应分组并列出基础块');
    await page.locator('.ant-dropdown:not(.ant-dropdown-hidden) .doc-slash-filter').fill('标题 1');
    await page.waitForTimeout(150);
    const filtered = await page.locator('.ant-dropdown:not(.ant-dropdown-hidden)').first().innerText();
    assert.ok(filtered.includes('标题 1') && !filtered.includes('分割线'), '过滤应去掉不匹配项');
    await page.locator('.ant-dropdown:not(.ant-dropdown-hidden) .doc-menu-item').filter({ hasText: '标题 1' }).click();
    await page.waitForFunction(() => document.querySelectorAll('.board-doc .doc-blk[data-doc-style="h1"]').length === 1, null, { timeout: 10_000 });
    assert.equal((await fieldKeys()).length, 5, '转换样式不应新增块');
    await page.locator('.doc-blk[data-doc-style="h1"] .doc-line-input').click();
    await page.keyboard.type('大标题');
    await page.waitForTimeout(150);

    // ⑤b 非空文字块也能「转换」（Turn into）：只换样式、保留内容；非空时菜单不列字段类型
    await page.locator('.doc-blk[data-doc-style="h1"] .doc-convert').click();
    await page.locator('.ant-dropdown:not(.ant-dropdown-hidden) .doc-slash-filter').waitFor({ timeout: 5_000 });
    const turnText = await page.locator('.ant-dropdown:not(.ant-dropdown-hidden)').first().innerText();
    assert.ok(turnText.includes('引用') && turnText.includes('无序列表'), '非空块转换菜单应列出文字类样式');
    assert.equal(turnText.includes('日期'), false, '非空块的转换菜单不应列字段类型（只有空块能换值形状）');
    await page.locator('.ant-dropdown:not(.ant-dropdown-hidden) .doc-menu-item').filter({ hasText: '引用' }).click();
    await page.waitForFunction(() => document.querySelectorAll('.board-doc .doc-blk[data-doc-style="quote"]').length === 1, null, { timeout: 10_000 });
    assert.equal(await page.locator('.doc-blk[data-doc-style="quote"] .doc-line-input').inputValue(), '大标题', '转换样式应保留内容');
    await page.locator('.doc-blk[data-doc-style="quote"] .doc-convert').click();
    await page.locator('.ant-dropdown:not(.ant-dropdown-hidden) .doc-slash-filter').waitFor({ timeout: 5_000 });
    await page.locator('.ant-dropdown:not(.ant-dropdown-hidden) .doc-slash-filter').fill('标题 1');
    await page.waitForTimeout(150);
    await page.locator('.ant-dropdown:not(.ant-dropdown-hidden) .doc-menu-item').filter({ hasText: '标题 1' }).click();
    await page.waitForFunction(() => document.querySelectorAll('.board-doc .doc-blk[data-doc-style="h1"]').length === 1, null, { timeout: 10_000 });
    assert.equal(await page.locator('.doc-blk[data-doc-style="h1"] .doc-line-input').inputValue(), '大标题');

    // ⑥ 空列表 / 空标题里按 Enter = 退出成普通段落（不无限续空块）
    await page.locator('.doc-add-tail').click();
    await waitUntil(async () => (await fieldKeys()).length === 6, 10_000, '末尾再添一块');
    await page.waitForTimeout(300);
    const tailInput = page.locator('.board-doc .doc-blk .doc-line-input').last();
    await tailInput.click();
    await page.keyboard.press('/');
    await page.locator('.ant-dropdown:not(.ant-dropdown-hidden) .doc-slash-filter').waitFor({ timeout: 5_000 });
    await page.locator('.ant-dropdown:not(.ant-dropdown-hidden) .doc-slash-filter').fill('无序列表');
    await page.waitForTimeout(150);
    await page.locator('.ant-dropdown:not(.ant-dropdown-hidden) .doc-menu-item').filter({ hasText: '无序列表' }).click();
    await page.waitForFunction(() => document.querySelectorAll('.board-doc .doc-blk[data-doc-style="ul"]').length === 1, null, { timeout: 10_000 });
    await page.locator('.doc-blk[data-doc-style="ul"] .doc-line-input').click();
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelectorAll('.board-doc .doc-blk[data-doc-style="ul"]').length === 0, null, { timeout: 10_000 });
    assert.equal((await fieldKeys()).length, 6, '空列表回车应回退成段落，不新增空块');

    // ⑦ 待办块：斜杠选「待办」→ 输入文字 → 勾选（docChecked 落库）
    await page.locator('.board-doc .doc-blk .doc-line-input').last().click();
    await page.keyboard.press('/');
    await page.locator('.ant-dropdown:not(.ant-dropdown-hidden) .doc-slash-filter').waitFor({ timeout: 5_000 });
    await page.locator('.ant-dropdown:not(.ant-dropdown-hidden) .doc-slash-filter').fill('待办');
    await page.waitForTimeout(150);
    await page.locator('.ant-dropdown:not(.ant-dropdown-hidden) .doc-menu-item').filter({ hasText: '待办' }).first().click();
    await page.locator('.doc-blk[data-doc-style="todo"]').waitFor({ timeout: 10_000 });
    await page.locator('.doc-blk[data-doc-style="todo"] .doc-line-input').click();
    await page.keyboard.type('买菜');
    await page.locator('.doc-blk[data-doc-style="todo"] .doc-check').click();
    await waitUntil(async () => {
      const e = await api(`/api/entries/${id}`);
      const def = e.entryFields.find((f) => f.docStyle === 'todo');
      return def?.docChecked === true;
    }, 10_000, '待办勾选落盘');

    // ⑧ 代码块：斜杠选「代码」→ 文档里只是按钮 → Peek 里多行编辑 → 关闭后按钮报行数
    await page.locator('.doc-add-tail').click();
    await waitUntil(async () => (await fieldKeys()).length === 7, 10_000, '末尾再加一块');
    await page.waitForTimeout(300);
    await page.locator('.board-doc .doc-blk .doc-line-input').last().click();
    await page.keyboard.press('/');
    await page.locator('.ant-dropdown:not(.ant-dropdown-hidden) .doc-slash-filter').waitFor({ timeout: 5_000 });
    await page.locator('.ant-dropdown:not(.ant-dropdown-hidden) .doc-slash-filter').fill('代码');
    await page.waitForTimeout(150);
    await page.locator('.ant-dropdown:not(.ant-dropdown-hidden) .doc-menu-item').filter({ hasText: '代码' }).click();
    const codeBtn = page.locator('.board-doc .doc-peek-btn--code');
    await codeBtn.waitFor({ timeout: 10_000 });
    await codeBtn.click();
    await page.locator('.doc-code-peek textarea').waitFor({ timeout: 5_000 });
    await page.locator('.doc-code-peek textarea').fill('const a = 1;\nconst a2 = 2;');
    await page.keyboard.press('Escape');
    await page.locator('.doc-code-peek').waitFor({ state: 'detached', timeout: 5_000 });
    await waitUntil(async () => (await codeBtn.locator('.doc-peek-meta').innerText()) === '2 行', 5_000, '代码按钮显示行数');

    // ⑨ 多行粘贴：按行首 markdown 前缀拆成不同样式的块（标题 / 无序列表）
    await page.locator('.doc-add-tail').click();
    await waitUntil(async () => (await fieldKeys()).length === 8, 10_000, '粘贴前加空块');
    await page.waitForTimeout(300);
    const pasteInput = page.locator('.board-doc .doc-blk .doc-line-input').last();
    await pasteInput.click();
    await pasteInput.evaluate((el) => {
      const dt = new DataTransfer();
      dt.setData('text/plain', '# 粘贴标题\n- 粘贴项一\n- 粘贴项二');
      el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    });
    await waitUntil(async () => (await fieldKeys()).length === 10, 10_000, '多行粘贴拆成 3 块');
    await waitUntil(async () => {
      const e = await api(`/api/entries/${id}`);
      const h1s = e.entryFields.filter((f) => f.docStyle === 'h1');
      const uls = e.entryFields.filter((f) => f.docStyle === 'ul');
      return h1s.some((f) => e.values[f.key] === '粘贴标题')
        && uls.length === 2 && uls.some((f) => e.values[f.key] === '粘贴项一') && uls.some((f) => e.values[f.key] === '粘贴项二');
    }, 10_000, '粘贴标题成 h1、列表项成 ul 块');

    // ⑩ 任务 #217：文档模式默认自动保存——不必点「保存」，停手后值自己落库；
    //    而且全程不该出现「N 处改动未保存」条。文字块里没有换行符，代码块保留多行。
    await waitUntil(async () => {
      const e = await api(`/api/entries/${id}`);
      const todoDef2 = e.entryFields.find((f) => f.docStyle === 'todo');
      return !!todoDef2 && todoDef2.docChecked === true && e.values[todoDef2.key] === '买菜'
        && Object.values(e.values).some((v) => typeof v === 'string' && v.includes('const a = 1'))
        && e.entryFields.some((f) => f.docStyle === 'h1' && e.values[f.key] === '大标题');
    }, 10_000, '文档模式默认自动保存落库');
    assert.equal(await page.locator('.entry-dirty-bar').count(), 0, '自动保存模式下不显示「未保存」提示条');
    const saved = await api(`/api/entries/${id}`);
    for (const f of saved.entryFields) {
      if (f.docStyle && !['code', 'image', 'attachment'].includes(f.docStyle)) {
        assert.equal(String(saved.values[f.key] ?? '').includes('\n'), false, `文档块 ${f.label} 的值不应含换行符`);
      }
    }
    const codeVal = Object.values(saved.values).find((v) => typeof v === 'string' && v.includes('const a = 1'));
    assert.ok(codeVal && codeVal.includes('\n'), '代码块多行内容应落盘');
    const todoDef = saved.entryFields.find((f) => f.docStyle === 'todo');
    assert.equal(saved.values[todoDef.key], '买菜');
    assert.equal(todoDef.docChecked, true, '待办勾选态落库');
    assert.ok(saved.entryFields.some((f) => f.docStyle === 'h1') && saved.values[saved.entryFields.find((f) => f.docStyle === 'h1').key] === '大标题');

    // ⑪ 卡片视图：h1 + todo + 代码块 合并成 md（标题 / 待办 / 围栏代码）
    await page.locator('.view-seg-item').filter({ hasText: '卡片' }).first().click();
    await page.waitForFunction(() => !document.querySelector('.board-doc') && !!document.querySelector('.board-tree'), null, { timeout: 10_000 });
    await waitUntil(async () => (await page.locator('.doc-merged').count()) >= 1, 10_000, '卡片出现只读合并块');
    const mergedText = await page.locator('.doc-merged-body').first().innerText();
    assert.match(mergedText, /大标题/);
    assert.match(mergedText, /买菜/);
    assert.match(mergedText, /const a = 1;/);
    assert.match(mergedText, /粘贴标题/);
    assert.match(mergedText, /粘贴项一/);
  });
});

test('web 文档模式 v3：沟槽 + 加块不改当前块 / 待办勾选与取消 / 图片与附件上传移除 / 拖拽换序', { skip, timeout: 240_000 }, async () => {
  await withPanel('nx-sk-doc-c-', async ({ page, api, base }) => {
    const created = await api('/api/entries', 'POST', { title: '文档沟槽用例', 'view-mode': 'doc' });
    const id = created.id;
    const add = (body) => api(`/api/entries/${id}/blocks`, 'POST', body).then((r) => r.added.key);
    const k1 = await add({ name: '文本', type: 'text', 'doc-style': 'p', value: '甲块' });
    const k2 = await add({ name: '文本 2', type: 'text', 'doc-style': 'p', value: '乙块' });
    const kTodo = await add({ name: '待办', type: 'text', 'doc-style': 'todo', value: '买菜' });
    const kImg = await add({ name: '图片', type: 'file', 'doc-style': 'image' });
    const kAtt = await add({ name: '附件', type: 'file', 'doc-style': 'attachment' });

    const fieldRows = async () => (await api(`/api/entries/${id}`)).structure
      .filter((n) => n.kind === 'field').sort((a, b) => a.sort - b.sort).map((n) => n.key);

    await page.goto(`${base}/#/entries?entry=${id}`, { waitUntil: 'networkidle' });
    await page.locator('.board-doc.doc-board').waitFor({ timeout: 15_000 });

    // ① 沟槽「+」：在**当前块下方**加一个新块，且不改当前块内容（回归：曾误把当前块改样式）
    const beforeRows = await fieldRows();
    await page.locator(`.doc-blk[data-block="${k1}"]`).hover();
    await page.locator(`.doc-blk[data-block="${k1}"] .doc-plus`).click();
    await page.locator('.ant-dropdown:not(.ant-dropdown-hidden) .doc-slash-filter').waitFor({ timeout: 5_000 });
    await page.locator('.ant-dropdown:not(.ant-dropdown-hidden) .doc-menu-item').filter({ hasText: '文本' }).first().click();
    await waitUntil(async () => (await fieldRows()).length === beforeRows.length + 1, 10_000, '沟槽 + 新增一块');
    const afterPlus = await api(`/api/entries/${id}`);
    assert.equal(afterPlus.values[k1], '甲块', '沟槽 + 不应改动当前块的内容');
    const rowsNow = await fieldRows();
    const newKey = rowsNow.find((k) => !beforeRows.includes(k));
    assert.ok(newKey, '应有一个新块 key');
    assert.equal(rowsNow.indexOf(newKey), rowsNow.indexOf(k1) + 1, '新块插在当前块之后');
    assert.equal(String(afterPlus.values[newKey] ?? ''), '', '新块应为空');
    assert.equal(afterPlus.entryFields.find((f) => f.key === newKey)?.docStyle, 'p', '新块默认是段落');
    const labels = afterPlus.entryFields.map((f) => String(f.label || ''));
    assert.equal(new Set(labels).size, labels.length, `文档块默认名应唯一，实际 ${JSON.stringify(labels)}`);

    // ② 待办：勾选 → 取消 → 再勾选，docChecked 跟着变（不是只在本地状态里翻）
    const todoCheck = page.locator(`.doc-blk[data-block="${kTodo}"] .doc-check`);
    await todoCheck.click();
    await waitUntil(async () => (await api(`/api/entries/${id}`)).entryFields.find((f) => f.key === kTodo)?.docChecked === true,
      10_000, '待办勾选落盘');
    await todoCheck.click();
    await waitUntil(async () => (await api(`/api/entries/${id}`)).entryFields.find((f) => f.key === kTodo)?.docChecked !== true,
      10_000, '待办取消勾选落盘');
    await todoCheck.click();
    await waitUntil(async () => (await api(`/api/entries/${id}`)).entryFields.find((f) => f.key === kTodo)?.docChecked === true,
      10_000, '待办重新勾选落盘');

    // ③ 图片块：UI 上传 → 保存 → 内联渲染；附件块：上传 → 胶囊 → 移除后值清空
    await page.locator(`.doc-blk[data-block="${kImg}"] .doc-media-input`).setInputFiles({
      name: '第二张.png', mimeType: 'image/png', buffer: Buffer.from(PNG.split(',')[1], 'base64'),
    });
    await page.waitForFunction((k) => !!document.querySelector(`.doc-blk[data-block="${k}"] .doc-image img`), kImg, { timeout: 10_000 });
    await page.locator(`.doc-blk[data-block="${kAtt}"] .doc-media-input`).setInputFiles({
      name: '说明.txt', mimeType: 'text/plain', buffer: Buffer.from('hello attachment'),
    });
    const attChip = page.locator(`.doc-blk[data-block="${kAtt}"] .doc-attachment-chip`);
    await attChip.waitFor({ timeout: 10_000 });
    assert.ok((await attChip.innerText()).includes('说明.txt'), '附件块应显示文件名');
    await waitUntil(async () => {
      const e = await api(`/api/entries/${id}`);
      return Array.isArray(e.values[kImg]) && e.values[kImg].length === 1
        && Array.isArray(e.values[kAtt]) && e.values[kAtt].length === 1;
    }, 10_000, '图片 / 附件上传值自动落盘');
    await page.waitForFunction((k) => {
      const img = document.querySelector(`.doc-blk[data-block="${k}"] .doc-image img`);
      return img && img.complete && img.naturalWidth > 0;
    }, kImg, { timeout: 10_000 });
    await page.locator(`.doc-blk[data-block="${kAtt}"] .doc-attachment-chip .doc-media-remove`).click();
    await waitUntil(async () => {
      const v = (await api(`/api/entries/${id}`)).values[kAtt];
      return !v || (Array.isArray(v) && v.length === 0);
    }, 10_000, '移除附件后值自动清空');

    // ④ 拖拽换序：把第二块拖到第一块上缘 → 服务端结构顺序真的交换（且仍留在正文）
    const orderBefore = (await fieldRows()).filter((k) => k === k1 || k === k2);
    assert.deepEqual(orderBefore, [k1, k2]);
    const src = page.locator(`.doc-blk[data-block="${k2}"] .doc-grip`);
    const dst = page.locator(`.doc-blk[data-block="${k1}"]`);
    const srcBox = await src.boundingBox();
    const dstBox = await dst.boundingBox();
    await page.mouse.move(srcBox.x + srcBox.width / 2, srcBox.y + srcBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(srcBox.x + srcBox.width / 2, srcBox.y + srcBox.height / 2 + 8, { steps: 4 });
    await page.mouse.move(dstBox.x + dstBox.width / 2, dstBox.y + 3, { steps: 12 });
    await page.waitForTimeout(200);
    await page.mouse.up();
    await waitUntil(async () => {
      const rows = (await fieldRows()).filter((k) => k === k1 || k === k2);
      return rows[0] === k2 && rows[1] === k1;
    }, 10_000, '拖拽换序落盘');
    const dragged = await api(`/api/entries/${id}`);
    for (const k of [k1, k2]) {
      assert.equal(dragged.structure.find((n) => n.key === k)?.parent ?? null, null, '拖拽后仍留在正文（不该被摘进容器）');
    }
  });
});

test('web 文档模式 v3：Markdown 输入快捷语法（# / - / [] / > / ---）就地转块样式，正文中间不误触发', { skip, timeout: 240_000 }, async () => {
  await withPanel('nx-sk-doc-d-', async ({ page, api, base }) => {
    const created = await api('/api/entries', 'POST', { title: '快捷语法用例', 'view-mode': 'doc' });
    const id = created.id;
    const k = await api(`/api/entries/${id}/blocks`, 'POST', { name: '文本', type: 'text', 'doc-style': 'p' }).then((r) => r.added.key);
    const styleOf = async () => (await api(`/api/entries/${id}`)).entryFields.find((f) => f.key === k)?.docStyle;
    const line = () => page.locator(`.doc-blk[data-block="${k}"] .doc-line-input`);
    // 转样式 = 服务端写结构 + 面板重读；每次都等「服务端已认、DOM 已换样式」再打下一个前缀。
    const toText = async () => {
      // 分割线 / 代码块没有单行输入框：有才清空，没有就直接走「转换」。
      if (await line().count()) await line().fill('');
      await page.locator(`.doc-blk[data-block="${k}"] .doc-convert`).click();
      await page.locator('.ant-dropdown:not(.ant-dropdown-hidden) .doc-slash-filter').waitFor({ timeout: 5_000 });
      await page.locator('.ant-dropdown:not(.ant-dropdown-hidden) .doc-slash-filter').fill('文本');
      await page.waitForTimeout(150);
      await page.locator('.ant-dropdown:not(.ant-dropdown-hidden) .doc-menu-item').filter({ hasText: '文本' }).first().click();
      await waitUntil(async () => (await styleOf()) === 'p', 10_000, '转换回段落');
    };
    const shortcut = async (prefix, style) => {
      await waitUntil(async () => !!(await page.$(`.doc-blk[data-block="${k}"] .doc-line-input`)), 5_000, '输入框就绪');
      await line().click();
      await page.keyboard.type(prefix);
      await waitUntil(async () => (await styleOf()) === style, 10_000, `${prefix} 应把段落转成 ${style}`);
      await page.waitForFunction(([key, want]) => document.querySelector(`.doc-blk[data-block="${key}"]`)?.getAttribute('data-doc-style') === want,
        [k, style], { timeout: 5_000 });
    };

    await page.goto(`${base}/#/entries?entry=${id}`, { waitUntil: 'networkidle' });
    await page.locator('.board-doc.doc-board').waitFor({ timeout: 15_000 });
    const blocksBase = await page.locator('.board-doc .doc-blk').count();

    // ① `# ` / `## ` / `### ` → 标题 1/2/3；转样式不新增块
    await shortcut('# ', 'h1');
    assert.equal(await page.locator('.board-doc .doc-blk').count(), blocksBase, '转样式不应新增块');
    await toText();
    await shortcut('## ', 'h2');
    await toText();
    await shortcut('### ', 'h3');

    // ② `- ` → 无序列表；`1. ` → 有序列表
    await toText();
    await shortcut('- ', 'ul');
    await toText();
    await shortcut('1. ', 'ol');

    // ③ `[] ` → 待办；`> ` → 引用；`---` → 分割线
    await toText();
    await shortcut('[] ', 'todo');
    await toText();
    await shortcut('> ', 'quote');
    await toText();
    await shortcut('---', 'divider');

    // ④ 正文中间的前缀（`a- `）不触发：仍是段落
    await toText();
    await line().fill('a- ');
    await page.waitForTimeout(700);
    assert.equal(await styleOf(), 'p', '正文中间（a- ）不应触发快捷语法');
    // 空块里只有 `-`（还没打空格）也不触发
    await line().fill('-');
    await page.waitForTimeout(500);
    assert.equal(await styleOf(), 'p', '只打了个 - 不该立刻转列表');
  });
});

test('web 文档模式 v3：Alt+上下键整块移动 / 文字块里粘贴图片自动上传并插入图片块', { skip, timeout: 240_000 }, async () => {
  await withPanel('nx-sk-doc-e-', async ({ page, api, base }) => {
    const created = await api('/api/entries', 'POST', { title: '移动与粘贴用例', 'view-mode': 'doc' });
    const id = created.id;
    const add = (body) => api(`/api/entries/${id}/blocks`, 'POST', body).then((r) => r.added.key);
    const k1 = await add({ name: '文本', type: 'text', 'doc-style': 'p', value: '第一块' });
    const k2 = await add({ name: '文本 2', type: 'text', 'doc-style': 'p', value: '第二块' });
    const rows = async () => (await api(`/api/entries/${id}`)).structure
      .filter((n) => n.kind === 'field').sort((a, b) => a.sort - b.sort).map((n) => n.key);

    await page.goto(`${base}/#/entries?entry=${id}`, { waitUntil: 'networkidle' });
    await page.locator('.board-doc.doc-board').waitFor({ timeout: 15_000 });
    assert.deepEqual((await rows()).filter((k) => k === k1 || k === k2), [k1, k2]);

    // ① Alt+上：第二块上移一块（只换序，值跟着块走）
    await page.locator(`.doc-blk[data-block="${k2}"] .doc-line-input`).click();
    await page.keyboard.press('Alt+ArrowUp');
    await waitUntil(async () => {
      const order = (await rows()).filter((k) => k === k1 || k === k2);
      return order[0] === k2 && order[1] === k1;
    }, 10_000, 'Alt+上 上移一块');
    const afterUp = await api(`/api/entries/${id}`);
    assert.equal(afterUp.values[k2], '第二块', '移动块不应改值');
    assert.equal(afterUp.structure.find((n) => n.key === k2)?.parent ?? null, null, '移动后仍留在正文');

    // ② Alt+下：再移回去
    await page.locator(`.doc-blk[data-block="${k2}"] .doc-line-input`).click();
    await page.keyboard.press('Alt+ArrowDown');
    await waitUntil(async () => {
      const order = (await rows()).filter((k) => k === k1 || k === k2);
      return order[0] === k1 && order[1] === k2;
    }, 10_000, 'Alt+下 下移一块');

    // ③ 第一块再上移：已经是第一个，应无操作也不报错
    await page.locator(`.doc-blk[data-block="${k1}"] .doc-line-input`).click();
    await page.keyboard.press('Alt+ArrowUp');
    await page.waitForTimeout(700);
    assert.deepEqual((await rows()).filter((k) => k === k1 || k === k2), [k1, k2], '第一块再上移应无操作');

    // ④ 文字块里粘贴图片：自动上传附件库，并在本块下方插入图片块
    const filesBefore = (await api('/api/files')).files.length;
    await page.locator(`.doc-blk[data-block="${k1}"] .doc-line-input`).click();
    await page.evaluate((key) => {
      const bin = atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==');
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
      const file = new File([bytes], '粘贴截图.png', { type: 'image/png' });
      const dt = new DataTransfer();
      dt.items.add(file);
      const el = document.querySelector(`.doc-blk[data-block="${key}"] .doc-line-input`);
      el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    }, k1);
    await waitUntil(async () => {
      const e = await api(`/api/entries/${id}`);
      const img = e.entryFields.find((f) => f.docStyle === 'image');
      return !!img && Array.isArray(e.values[img.key]) && e.values[img.key].length === 1;
    }, 20_000, '粘贴图片自动建图片块并落盘');
    const pasted = await api(`/api/entries/${id}`);
    const imgDef = pasted.entryFields.find((f) => f.docStyle === 'image');
    const fileId = pasted.values[imgDef.key][0];
    const filesAfter = (await api('/api/files')).files;
    assert.equal(filesAfter.length, filesBefore + 1, '粘贴的图片应进入附件库');
    assert.ok(filesAfter.some((f) => f.id === fileId && f.name === '粘贴截图.png'), '附件库应记录文件名');
    await page.waitForFunction((key) => {
      const img = document.querySelector(`.doc-blk[data-block="${key}"] .doc-image img`);
      return img && img.complete && img.naturalWidth > 0;
    }, imgDef.key, { timeout: 10_000 });
    const order = await rows();
    assert.equal(order.indexOf(imgDef.key), order.indexOf(k1) + 1, '图片块应插在粘贴它的块下方');
  });
});

test('web 文档模式 v3：列表缩进（Tab / Shift+Tab）落盘并在卡片视图合并成嵌套 md', { skip, timeout: 240_000 }, async () => {
  await withPanel('nx-sk-doc-f-', async ({ page, api, base }) => {
    const created = await api('/api/entries', 'POST', { title: '缩进用例', 'view-mode': 'doc' });
    const id = created.id;
    const add = (body) => api(`/api/entries/${id}/blocks`, 'POST', body).then((r) => r.added.key);
    const k1 = await add({ name: '无序列表', type: 'text', 'doc-style': 'ul', value: '一级' });
    const k2 = await add({ name: '无序列表 2', type: 'text', 'doc-style': 'ul', value: '二级' });
    const k3 = await add({ name: '无序列表 3', type: 'text', 'doc-style': 'ul', value: '三级' });
    const kp = await add({ name: '文本', type: 'text', 'doc-style': 'p', value: '普通段落' });

    const indentOf = async (key) => {
      const f = (await api(`/api/entries/${id}`)).entryFields.find((x) => x.key === key);
      return Number(f?.docIndent) || 0;
    };
    const domIndent = async (key) => page.locator(`.doc-blk[data-block="${key}"] .doc-text-block`).getAttribute('data-doc-indent');

    await page.goto(`${base}/#/entries?entry=${id}`, { waitUntil: 'networkidle' });
    await page.locator('.board-doc.doc-board').waitFor({ timeout: 15_000 });

    // ⓪ 顶格项的 docIndent 不落 spec（k1 始终 0 级）
    assert.equal(await indentOf(k1), 0, '顶格列表不写 docIndent');

    // ① 第二项 Tab → 缩进 1 级（落盘 + DOM 上也有 data-doc-indent）
    await page.locator(`.doc-blk[data-block="${k2}"] .doc-line-input`).click();
    await page.keyboard.press('Tab');
    await waitUntil(async () => (await indentOf(k2)) === 1, 10_000, 'Tab 把列表缩进 1 级');
    await waitUntil(async () => (await domIndent(k2)) === '1', 5_000, 'DOM 显示缩进层级');
    // 值不受缩进影响
    assert.equal((await api(`/api/entries/${id}`)).values[k2], '二级', '缩进不应改值');

    // ② 第三项 Tab 两次 → 缩进 2 级；再 Tab 一次到上限 3，继续 Tab 不再增加
    await page.locator(`.doc-blk[data-block="${k3}"] .doc-line-input`).click();
    await page.keyboard.press('Tab');
    await waitUntil(async () => (await indentOf(k3)) === 1, 10_000, '第三次 Tab → 1 级');
    await page.keyboard.press('Tab');
    await waitUntil(async () => (await indentOf(k3)) === 2, 10_000, '再 Tab → 2 级');
    await page.keyboard.press('Tab');
    await waitUntil(async () => (await indentOf(k3)) === 3, 10_000, '再 Tab → 3 级（上限）');
    await page.keyboard.press('Tab');
    await page.waitForTimeout(700);
    assert.equal(await indentOf(k3), 3, '超过上限（3）不再增加');

    // ③ Shift+Tab 退回顶格（0 级时 docIndent 不落 spec）
    await page.locator(`.doc-blk[data-block="${k3}"] .doc-line-input`).click();
    await page.keyboard.press('Shift+Tab');
    await waitUntil(async () => (await indentOf(k3)) === 2, 10_000, 'Shift+Tab 退一级');
    await page.locator(`.doc-blk[data-block="${k3}"] .doc-line-input`).click();
    await page.keyboard.press('Shift+Tab');
    await waitUntil(async () => (await indentOf(k3)) === 1, 10_000, '再退一级');
    await page.locator(`.doc-blk[data-block="${k3}"] .doc-line-input`).click();
    await page.keyboard.press('Shift+Tab');
    await waitUntil(async () => (await indentOf(k3)) === 0, 10_000, '退到顶格');
    const back0 = (await api(`/api/entries/${id}`)).entryFields.find((x) => x.key === k3);
    assert.equal(back0.docIndent, undefined, '顶格时 spec 不落 docIndent');
    await page.locator(`.doc-blk[data-block="${k3}"] .doc-line-input`).click();
    await page.keyboard.press('Tab');
    await waitUntil(async () => (await indentOf(k3)) === 1, 10_000, '回到 1 级');

    // ④ 段落块上 Tab 不缩进（走浏览器默认焦点导航，docIndent 始终不出现）
    await page.locator(`.doc-blk[data-block="${kp}"] .doc-line-input`).click();
    await page.keyboard.press('Tab');
    await page.waitForTimeout(700);
    assert.equal(await indentOf(kp), 0, '段落不受 Tab 缩进影响');

    // ⑤ 卡片视图：连续列表合并成嵌套 md（缩进两项）
    await page.locator('.view-seg-item').filter({ hasText: '卡片' }).first().click();
    await page.waitForFunction(() => !document.querySelector('.board-doc') && !!document.querySelector('.board-tree'), null, { timeout: 10_000 });
    await waitUntil(async () => (await page.locator('.doc-merged').count()) >= 1, 10_000, '卡片出现只读合并块');
    const merged = await page.evaluate(() => {
      const body = document.querySelector('.doc-merged-body');
      const nested = body?.querySelectorAll('ul ul').length || 0;
      return { text: body?.textContent || '', nested };
    });
    assert.match(merged.text, /一级/);
    assert.match(merged.text, /二级/);
    assert.ok(merged.nested >= 1, `卡片合并块的列表应是嵌套结构（ul ul），实际 ${merged.nested}`);
  });
});

test('web 文档模式 v3：删除块后可用「撤回」恢复（block-remove 是归档，值/位置原样回来）', { skip, timeout: 240_000 }, async () => {
  await withPanel('nx-sk-doc-g-', async ({ page, api, base }) => {
    const created = await api('/api/entries', 'POST', { title: '撤回用例', 'view-mode': 'doc' });
    const id = created.id;
    const add = (body) => api(`/api/entries/${id}/blocks`, 'POST', body).then((r) => r.added.key);
    const k1 = await add({ name: '文本', type: 'text', 'doc-style': 'p', value: '甲句' });
    const k2 = await add({ name: '文本 2', type: 'text', 'doc-style': 'p', value: '乙句' });
    // 分割线块插在两段之间：它是「没有值的独立块」，删除走纯归档（有撤回），
    // 也正好验证撤回是回到原位置而不是追加到末尾。
    const kd = await add({ name: '分割线', type: 'text', 'doc-style': 'divider', before: '文本 2' });
    const keys = async () => (await api(`/api/entries/${id}`)).structure
      .filter((n) => n.kind === 'field').sort((a, b) => a.sort - b.sort).map((n) => n.key);

    await page.goto(`${base}/#/entries?entry=${id}`, { waitUntil: 'networkidle' });
    await page.locator('.board-doc.doc-board').waitFor({ timeout: 15_000 });
    assert.deepEqual((await keys()).filter((k) => [k1, k2, kd].includes(k)), [k1, kd, k2], '初始顺序：甲 / 分割线 / 乙');

    // ① 选中分割线按 Backspace：纯删除（block-remove = 归档，行与值都留着）
    await page.locator(`.doc-blk[data-block="${kd}"]`).focus();
    await page.keyboard.press('Backspace');
    await waitUntil(async () => !(await keys()).includes(kd), 10_000, '删除分割线块');
    const gone = await api(`/api/entries/${id}`);
    assert.equal(gone.entryFields.some((f) => f.key === kd), false, '删除后字段不再出现在 entryFields');
    assert.ok((gone.detachedFields || []).some((f) => f.key === kd), '删除是归档：块进入已脱离字段，撤回才能原样回来');

    // ② toast 上的「撤回」把块原样找回，并回到原来的位置（不是追加到末尾）
    const undoBtn = page.locator('.toasts .toast.undoable .toast-undo').last();
    await undoBtn.waitFor({ timeout: 10_000 });
    assert.ok((await page.locator('.toasts').innerText()).includes('已删除'), '删除后应给一条带撤回的提示');
    await undoBtn.click();
    await waitUntil(async () => (await keys()).includes(kd), 10_000, '撤回后字段行回到结构');
    const back = await api(`/api/entries/${id}`);
    assert.equal(back.entryFields.find((f) => f.key === kd)?.docStyle, 'divider', '撤回后文档块样式也回来');
    const order = (await keys()).filter((k) => [k1, k2, kd].includes(k));
    assert.deepEqual(order, [k1, kd, k2], '撤回回到原位置，而不是被追加到末尾');
    await page.waitForFunction((key) => !!document.querySelector(`.doc-blk[data-block="${key}"]`), kd, { timeout: 10_000 });

    // ③ 带值的文字块走块菜单「从本条目移除」：同样可撤回，值原样回来
    await page.locator(`.doc-blk[data-block="${k2}"]`).hover();
    await page.locator(`.doc-blk[data-block="${k2}"] .doc-menu-btn`).click();
    await page.getByRole('menuitem', { name: '从本条目移除' }).click();
    await page.getByRole('button', { name: '移除', exact: true }).click();
    await waitUntil(async () => !(await keys()).includes(k2), 10_000, '菜单移除文字块');
    const removed = await api(`/api/entries/${id}`);
    assert.ok((removed.detachedFields || []).some((f) => f.key === k2), '移除也是归档');
    // 上一步的撤回 toast 可能还挂着：认最新一条。
    await waitUntil(async () => (await page.locator('.toasts').innerText()).includes('已移除'), 10_000, '移除后出现提示');
    await page.locator('.toasts .toast.undoable .toast-undo').last().click();
    await waitUntil(async () => (await keys()).includes(k2), 10_000, '撤回菜单移除');
    const restored = await api(`/api/entries/${id}`);
    assert.equal(restored.values[k2], '乙句', '撤回后值原样回来');
    await waitUntil(async () => (await page.locator(`.doc-blk[data-block="${k2}"] .doc-line-input`).inputValue()) === '乙句',
      10_000, '撤回后画面显示原值');
  });
});
