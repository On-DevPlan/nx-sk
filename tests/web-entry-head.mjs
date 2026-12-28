// 任务 #151：条目头空白顶栏收口——干净状态下不再常驻「只剩一颗 ⋮」的整行空白。
// 任务 #191：顶部再收成一行——独立「条目 · N 条」工具栏并入 48px sticky 条目头，
// 条目头不再重复 App 顶栏的路径面包屑，右侧动作收成图标；标题前不再叠「名称」标签。
//
// 用户口径（附图）：工具栏「条目」和条目名之间有一大块空白区域，问「这是干嘛的」。
// 它其实是条目卡片的 `.colhead.sticky-head`：本来用来吸顶显示「N 处改动未保存 / 保存 /
// 放弃改动」与「更多」菜单，但干净时只剩最右边一颗 ⋮，看起来就是一条死空白带。
// 现在：① 这一条只在有未保存改动时渲染（sticky 保存条，职责不变）；② 条目「更多」按钮
// 收进页面工具栏右上角（与右栏共用同一份 entryMenu.ts 动作清单），菜单内容不丢。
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

test('条目头收口：干净时没有空白顶栏，更多菜单在工具栏，脏时才出 sticky 保存条', { skip, timeout: 240_000 }, async () => {
  const { chromium } = await import('playwright-core');
  const home = await mkdtemp(join(tmpdir(), 'nx-sk-entry-head-'));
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
    const created = await api('/api/entries', 'POST', { title: '条目头空白用例' });
    const added = await api(`/api/entries/${created.id}/blocks`, 'POST', { name: '备注', type: 'text', value: '初值' });
    const key = added.added.key;

    browser = await chromium.launch({ executablePath: chromePath(), headless: true });
    const page = await browser.newPage({ viewport: { width: 1360, height: 900 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto(`${base}/#/entries?entry=${created.id}`, { waitUntil: 'networkidle' });
    await page.locator('.entry-title-input').waitFor({ timeout: 15_000 });

    // ① 干净状态：条目卡片里没有常驻的 sticky 顶栏，工具栏与条目标题之间不再有一整条空白带。
    assert.equal(await page.locator('.entry-card .sticky-head').count(), 0, '干净时不该渲染条目头空白顶栏');
    assert.equal(await page.locator('.entry-card .entry-dirty-bar').count(), 0, '干净时不该渲染保存条');
    // ① 任务 #191：条目头收成一行——原来的「条目 · N 条」工具栏整行并入 48px sticky 条目头，
    //    路径交给 App 顶栏面包屑（.crumbs），条目头不再重复画面包屑/条目名。
    assert.equal(await page.locator('.template-wrap > .toolbar').count(), 0, '独立工具栏应已并入 sticky 条目头');
    assert.equal(await page.locator('.entry-title-label').count(), 0, '标题前不再叠「名称」小标签');
    assert.equal(await page.locator('.entry-sticky-head .esh-crumb-anc').count(), 0, '条目头不再重复面包屑');
    const headText = (await page.locator('.entry-sticky-head').innerText()).replace(/\s+/g, ' ');
    assert.ok(headText.includes('条目') && headText.includes('1 条'), `条目头应带视图统计：${headText}`);
    const layout = await page.evaluate(() => {
      const scroller = document.querySelector('main.body');
      const head = document.querySelector('.template-wrap > .entry-sticky-head');
      const title = document.querySelector('.entry-card .entry-title');
      const crumbs = document.querySelector('.crumbs');
      if (!head || !title || !scroller) return null;
      const hr = head.getBoundingClientRect();
      const tt = title.getBoundingClientRect();
      const sr = scroller.getBoundingClientRect();
      return {
        headH: hr.height,
        gapScrollTop: hr.top - sr.top,
        gapHeadTitle: tt.top - hr.bottom,
        crumbsAbove: crumbs ? crumbs.getBoundingClientRect().bottom <= hr.top + 1 : false,
        hasDupToolbar: !!document.querySelector('.template-wrap > .toolbar'),
      };
    });
    assert.ok(layout, '应有条目头与条目标题');
    assert.ok(Math.abs(layout.headH - 48) <= 1, `sticky 条目头应为 48px，实际 ${layout.headH}px`);
    assert.ok(layout.gapScrollTop >= -1 && layout.gapScrollTop <= 4, `条目头应贴在滚动区顶部，实际 ${layout.gapScrollTop}px`);
    assert.ok(layout.gapHeadTitle >= 0 && layout.gapHeadTitle <= 8, `条目头与条目标题之间不该有空白带，实际 ${layout.gapHeadTitle}px`);
    assert.equal(layout.crumbsAbove, true, '路径应由 App 顶栏面包屑承担');
    assert.equal(layout.hasDupToolbar, false, '不该再有独立工具栏');

    // ② 条目「更多」按钮在 sticky 条目头里（N02：三个动作都搬进来了），菜单动作仍完整可用。
    const moreBtn = page.locator('.entry-sticky-head').getByRole('button', { name: '更多条目操作' });
    await moreBtn.waitFor({ timeout: 5_000 });
    await moreBtn.click();
    const menu = page.locator('.more-menu');
    await menu.waitFor({ timeout: 5_000 });
    const labels = (await page.locator('.more-menu .ant-dropdown-menu-item').allInnerTexts()).join(' / ');
    for (const need of ['复制条目定位', '变化历史', '切换为文档视图', '删除条目']) {
      assert.ok(labels.includes(need), `「更多」菜单丢了动作 ${need}：${labels}`);
    }
    await page.keyboard.press('Escape');
    await menu.waitFor({ state: 'detached', timeout: 5_000 }).catch(() => {});

    // ③ 有改动时才出现 sticky 保存条（仍在条目卡片顶部），放弃改动后随之收起。
    const input = page.locator(`[data-block="${key}"] textarea, [data-block="${key}"] input[type="text"]`).first();
    await input.fill('改成未保存的内容');
    const dirtyBar = page.locator('.entry-card .entry-dirty-bar');
    await dirtyBar.waitFor({ timeout: 5_000 });
    assert.match(await dirtyBar.innerText(), /1 处改动未保存/);
    assert.ok(await dirtyBar.getByRole('button', { name: '保存', exact: true }).isVisible(), '脏时保存条应有保存按钮');
    await dirtyBar.getByRole('button', { name: '放弃改动' }).click();
    await dirtyBar.waitFor({ state: 'detached', timeout: 5_000 });
    assert.equal(await page.getByText(/处改动未保存/).count(), 0, '放弃改动后不该再提示未保存');

    // ④ 保存按钮同样走 sticky 保存条，存完条消失、值落盘。
    await input.fill('保存下来的内容');
    await dirtyBar.waitFor({ timeout: 5_000 });
    await dirtyBar.getByRole('button', { name: '保存', exact: true }).click();
    await dirtyBar.waitFor({ state: 'detached', timeout: 10_000 });
    const saved = await api(`/api/entries/${created.id}`);
    assert.equal(saved.values[key], '保存下来的内容', '保存条没把值落盘');

    // ⑤ 文档模式同样没有空白顶栏，条目菜单仍在 sticky 条目头里可切回卡片。
    await page.locator('.entry-sticky-head').getByRole('button', { name: '更多条目操作' }).click();
    await page.getByRole('menuitem', { name: '切换为文档视图' }).click();
    await page.locator('.board-doc').waitFor({ timeout: 10_000 });
    assert.equal(await page.locator('.entry-doc .sticky-head').count(), 0, '文档模式干净时也不该有空白顶栏');
    await page.locator('.entry-sticky-head').getByRole('button', { name: '更多条目操作' }).click();
    await page.getByRole('menuitem', { name: '切换为卡片视图' }).click();
    await page.locator('.board-doc').waitFor({ state: 'detached', timeout: 10_000 });

    assert.deepEqual(errors, [], `浏览器报错：${errors.join(' | ')}`);
  } catch (e) {
    throw new Error(`${e?.message || e}\n服务端日志:\n${log.join('')}`);
  } finally {
    if (browser) await browser.close();
    child.kill();
  }
});
