// 任务 #156：用户原话「没filter」——「添加字段」弹窗的类型原先是一枚原生 `<select>`，
// 20 多种类型挤在一条系统下拉里，没有 filter、也没有图标。
//
// 这份回归钉住四件事（都是用户能看见、也是他自己会去点的那几条路）：
//   ① 类型是一个**带 filter 的列表**：顶部有输入框，打字只剩匹配项；
//   ② 列表**最后一行是「添加」这个动作**（不是又一个选项）；
//   ③ 每一行都有一颗 SVG 字形（不是清一色文字）；
//   ④ 分组同样带 filter，且分组选择真的落库（字段挂进那个容器）。
//
// 另外钉住文档模式那条**同类**路径：空块的「转换类型」原先也没有 filter，
// 现在与「+ 加块」共用同一个带 filter 的弹层。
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
  if (fromEnv && existsSync(fromEnv)) return fromEnv;
  const cands = process.platform === 'win32'
    ? ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe']
    : ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'];
  return cands.find((p) => existsSync(p)) || null;
}

async function havePlaywright() {
  try { await import('playwright-core'); return true; } catch { return false; }
}

async function waitUp(base, tries = 200) {
  for (let i = 0; i < tries; i += 1) {
    try { const r = await fetch(`${base}/api/bootstrap`); if (r.ok) return; } catch { /* 还没起来 */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`服务没起来: ${base}`);
}

const noPlaywright = !(await havePlaywright());
const skip = noPlaywright ? 'playwright-core 未安装' : (chromePath() ? false : '本机没有 Chrome');

test('添加字段：类型与分组都是带 filter 的列表，最后一行是「添加」，行内带 SVG 字形', { skip, timeout: 240_000 }, async () => {
  const { chromium } = await import('playwright-core');
  const home = await mkdtemp(join(tmpdir(), 'nx-sk-picker-'));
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
    const created = await api('/api/entries', 'POST', { title: '选类型用例', 'view-mode': 'card' });
    // 组够多才出分组 filter（filterMin=6）——组少时 filter 是噪音，这条口径也一并钉住。
    for (let i = 0; i < 8; i += 1) {
      await api(`/api/entries/${created.id}/blocks`, 'POST', {
        key: `grp_t${i}`, kind: 'container', layout: 'stack', title: `目标组${i + 1}`, name: `目标组${i + 1}`,
      });
    }

    browser = await chromium.launch({ executablePath: chromePath(), headless: true });
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto(`${base}/#/entries?entry=${created.id}`, { waitUntil: 'networkidle' });

    await page.getByRole('button', { name: /添加字段/ }).first().click();
    const dlg = page.locator('.dialog');
    await dlg.waitFor({ timeout: 10_000 });

    // ① 类型：带 filter 的列表（不是原生 select）
    assert.equal(await dlg.locator('.add-field-block--type select').count(), 0, '类型不该再用原生 select');
    const typeFilter = dlg.getByRole('textbox', { name: '筛选字段类型', exact: true });
    await typeFilter.waitFor({ timeout: 5_000 });
    const typeList = dlg.getByRole('listbox', { name: '筛选字段类型列表' });
    const allRows = await typeList.locator('.fpick-row').count();
    assert.ok(allRows > 10, `类型应是一长串可筛列表，实际 ${allRows} 项`);

    // ③ 每一行都有 SVG 字形
    const glyphs = await typeList.locator('.fpick-row .fpick-row-icon svg').count();
    assert.equal(glyphs, allRows, '每个类型行都该有一颗 SVG 字形');

    // ② 用户评审 N36：类型列表里只剩真正的类型，不再粘一条「＋ 添加『未命名』」动作行；
    //    提交只在弹窗底部的主按钮「添加」上。
    assert.equal(await typeList.locator('.fpick-row').count(), allRows, '列表里的每一行都应是类型选项');
    assert.equal(await dlg.locator('.add-field-block--type .fpick-action').count(), 0, '类型块里不该再有 fpick-action 动作行');
    assert.equal(await dlg.locator('.add-field-block--type .fpick').getByText(/添加「?未命名」?/).count(), 0,
      '类型列表底部不该再出现「添加『未命名』」');
    assert.ok(await dlg.getByRole('button', { name: '添加', exact: true }).isVisible(), '提交动作应走弹窗底部主按钮');

    // ① filter 真的筛：打两个字只剩匹配项，且英文 id 也能搜到
    await typeFilter.fill('表格');
    await page.waitForTimeout(150);
    const filtered = await typeList.locator('.fpick-row').allInnerTexts();
    assert.equal(filtered.length, 1, `filter「表格」应只剩 1 项，实际 ${JSON.stringify(filtered)}`);
    assert.match(filtered[0], /表格/);
    await typeFilter.fill('entrylist');
    await page.waitForTimeout(150);
    assert.match((await typeList.locator('.fpick-row').allInnerTexts()).join(' '), /结构清单/, '英文类型 id 也该能搜到');

    // 键盘：↑/↓ 在筛选结果里移动，Enter 选中（不用鼠标也能走完）
    await typeFilter.fill('');
    await page.waitForTimeout(150);
    await typeFilter.press('ArrowDown');
    await typeFilter.press('ArrowDown');
    await typeFilter.press('Enter');
    await page.waitForTimeout(150);
    assert.match(await dlg.locator('.add-field-block--type .fkey').innerText(), /数字/, '↑↓ + Enter 应选中第三项（数字）');

    // ④ 分组也是带 filter 的列表，选中的分组真的落库
    const groupBlock = dlg.locator('.add-field-block--group');
    const groupFilter = groupBlock.getByRole('textbox', { name: '筛选分组', exact: true });
    await groupFilter.waitFor({ timeout: 5_000 });
    await groupFilter.fill('目标组3');
    await page.waitForTimeout(150);
    assert.deepEqual(await groupBlock.locator('.fpick-row').allInnerTexts(), ['目标组3'], '分组 filter 应只剩匹配项');
    await groupBlock.locator('.fpick-row').first().click();

    await dlg.getByRole('textbox', { name: '名称', exact: true }).fill('筛出来的字段');
    await dlg.getByRole('button', { name: '添加', exact: true }).click();
    await page.locator('[data-name="筛出来的字段"]').waitFor({ timeout: 15_000 });
    const one = await api(`/api/entries/${created.id}`);
    const node = one.structure.find((n) => n.label === '筛出来的字段');
    assert.ok(node, '字段没建出来');
    assert.equal(node.type, 'number', '选中的类型没落库');
    assert.equal(node.parent, 'grp_t2', '选中的分组没落库（应挂进「目标组3」）');

    // 文档模式：空块的「转换类型」与「+ 加块」共用同一个带 filter 的弹层。
    // 先单独建一个**空 text 块**再切文档视图——只有空块才出「转换」，而且这次走
    // 斜杠指令打开（与转换键同一份 `typeMenuPopup`）：悬停浮出的按钮会与侧栏浮层
    // 抢指针，斜杠是从输入框里发起的，稳定得多。
    const blank = await api(`/api/entries/${created.id}/blocks`, 'POST', { name: '空块', type: 'text' });
    const blankKey = blank.added.key;
    await api(`/api/entries/${created.id}`, 'PATCH', { 'view-mode': 'doc' });
    await page.reload({ waitUntil: 'networkidle' });
    const emptyBlock = page.locator(`.board-doc .blk[data-block="${blankKey}"]`);
    await emptyBlock.waitFor({ timeout: 10_000 });
    await emptyBlock.locator('.doc-text-line').first().click();
    await page.keyboard.press('/');
    const slashFilter = page.locator('.doc-slash-filter');
    await slashFilter.waitFor({ timeout: 5_000 });
    // 转换菜单只收「可转」类型（能力表 convertible），表格不在其中——用日期验 filter。
    await slashFilter.fill('日期');
    await page.waitForTimeout(150);
    const items = await page.locator('.ant-dropdown').first().innerText();
    assert.match(items, /日期/, '转换菜单的 filter 应保留匹配项');
    assert.equal(items.includes('数字'), false, '转换菜单的 filter 应去掉不匹配类型');
    await page.keyboard.press('Escape');

    assert.deepEqual(errors, [], `浏览器报错：${errors.join(' | ')}`);
  } catch (e) {
    throw new Error(`${e?.message || e}\n服务端日志:\n${log.join('')}`);
  } finally {
    if (browser) await browser.close();
    child.kill();
  }
});
