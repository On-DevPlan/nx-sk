// 文档模式（任务 #86 / schema v14/v15）：一个条目 = 一篇文档。
//
// 钉的是「文档不是表单」这条产品约束：
//   · 字段名 / key / 提示不出现，块之间没有常驻边框；
//   · 左侧把手 hover 才浮出，Enter / 底部「添加块」能续块；
//   · 空块斜杠就地转换；切回卡片模式后结构与值都不丢。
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

test('web 文档模式：无字段名/无边框 / Enter 续块且值不丢 / 斜杠转换 / 切回卡片', { skip, timeout: 240_000 }, async () => {
  const { chromium } = await import('playwright-core');
  const home = await mkdtemp(join(tmpdir(), 'nx-sk-doc-web-'));
  // 端口段 7800–7819：与 web-tree(7860–7889) / web-sop(7900–7969) / web-grill(7970–7999) 不重叠
  const port = 7800 + Math.floor(Math.random() * 20);
  const base = `http://127.0.0.1:${port}`;
  const { child, log } = startServer(port, home);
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

  try {
    await waitUp(base);
    // v15 没有模板：先建一个「源条目」提供结构，再克隆成 doc 条目
    const source = await api('/api/entries', 'POST', {
      title: '文档源', set: { intro: '这是一条项目的记录：我们如何把领券中心从需求拆到上线。', note: '2025.05 - 2025.07' },
    });
    await api(`/api/entries/${source.id}/blocks`, 'POST', {
      key: 'body', type: 'md', label: '正文', parent: undefined,
    });
    await api(`/api/entries/${source.id}`, 'PATCH', { set: { body: '## 背景\n\n活动流量在晚高峰集中。' } });
    const created = await api('/api/entries', 'POST', {
      from: source.id, title: '文档模式用例', 'view-mode': 'doc',
    });
    assert.equal(created.viewMode, 'doc', '创建时应接受 view-mode=doc');

    browser = await chromium.launch({ executablePath: chromePath(), headless: true });
    page = await browser.newPage({ viewport: { width: 1440, height: 950 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

    await page.goto(`${base}/#/entries?entry=${created.id}`, { waitUntil: 'networkidle' });
    await page.locator('.board-doc').waitFor({ timeout: 15_000 });

    const info = await page.evaluate(() => {
      const blk = document.querySelector('.board-doc .blk');
      const label = blk?.querySelector('.blk-label');
      const head = blk?.querySelector('.blk-head');
      return {
        blocks: document.querySelectorAll('.board-doc .blk').length,
        labelDisplay: label ? getComputedStyle(label).display : 'none',
        shadow: blk ? getComputedStyle(blk).boxShadow : '',
        headOpacity: head ? getComputedStyle(head).opacity : '',
        addTail: !!document.querySelector('.doc-add-tail'),
        entryDoc: !!document.querySelector('.entry-doc'),
        galleryDisplay: document.querySelector('.md-gallery')
          ? getComputedStyle(document.querySelector('.md-gallery')).display : 'none',
      };
    });
    assert.ok(info.blocks > 0, '文档模式没有渲染出块');
    assert.equal(info.labelDisplay, 'none', '文档模式不该显示字段名');
    assert.equal(info.shadow, 'none', '文档模式的块不该有常驻边框/阴影');
    assert.equal(info.headOpacity, '0', '把手应默认隐藏，hover 才出现');
    assert.equal(info.addTail, true, '底部应有「添加块」');
    assert.equal(info.entryDoc, true, '条目头应进入文档化排版');
    assert.equal(info.galleryDisplay, 'none', 'doc 模式不应显示 md 图片库');
    const cardBorder = await page.evaluate(() => {
      const el = document.querySelector('.card.entry-doc');
      return el ? getComputedStyle(el).borderTopWidth : null;
    });
    assert.equal(cardBorder, '0px', 'doc 模式外层卡片仍有边框');

    // Enter = 在下方续一个文本块；未保存输入不能被旧值冲掉
    const beforeEnter = info.blocks;
    const field = page.locator('.board-doc .blk textarea, .board-doc .blk input[type="text"]').first();
    await field.waitFor({ timeout: 10_000 });
    await field.click();
    await field.fill('SURVIVE-1');
    await field.press('Enter');
    await page.waitForTimeout(900);
    assert.equal(await page.locator('.board-doc .blk').count(), beforeEnter + 1, 'Enter 没有续出新块');
    const focused = await page.evaluate(() => ({
      tag: document.activeElement?.tagName || '',
      inBlock: !!(document.activeElement && document.activeElement.closest('.board-doc [data-block]')),
    }));
    assert.equal(focused.tag, 'TEXTAREA', '续块后应为 doc textarea');
    const afterEnter = await api(`/api/entries/${created.id}`);
    const newBlk = afterEnter.structure.find((n) => String(n.key).startsWith('blk_'));
    assert.equal(newBlk?.type, 'text', '默认续块应是 text 块，不是 md');
    // text 块是自动增高 textarea：Shift+Enter 必须能软换行（用户反馈「无法换行」）
    await page.keyboard.type('第一行');
    await page.keyboard.press('Shift+Enter');
    await page.keyboard.type('第二行');
    const multiline = await page.evaluate(() => (document.activeElement && document.activeElement.value) || '');
    assert.ok(multiline.includes('\n'), 'text 块 Shift+Enter 没有换行');
    await page.evaluate(() => {
      const el = document.activeElement;
      if (el && 'value' in el) {
        el.value = '';
        el.dispatchEvent(new Event('input', { bubbles: true }));
      }
    });
    assert.equal(await page.locator('.board-doc .blk textarea, .board-doc .blk input[type="text"]').first().inputValue(),
      'SURVIVE-1', 'Enter 续块后未保存的输入被服务器旧值冲掉了');

    // 斜杠：空块内 / = 就地转换当前块（不是再加一块）
    const newest = page.locator('.board-doc .blk textarea, .board-doc .blk input[type="text"]').last();
    const slashKey = await newest.evaluate((el) => el.closest('[data-block]')?.getAttribute('data-block'));
    const beforeSlash = await page.locator('.board-doc .blk').count();
    await newest.click();
    await page.keyboard.press('/');
    const slashMenu = page.locator('.ant-dropdown').first();
    await slashMenu.waitFor({ timeout: 5_000 });
    assert.ok(await slashMenu.innerText().then((t) => t.includes('文本')), '斜杠菜单里应有文本块选项');
    const slashFilter = page.locator('.doc-slash-filter');
    await slashFilter.fill('文');
    await page.waitForTimeout(150);
    const filteredText = await slashMenu.innerText();
    assert.ok(filteredText.includes('文'), '斜杠过滤后应保留文本类选项');
    assert.equal(filteredText.includes('数字'), false, '斜杠过滤应去掉不匹配类型');
    const tableItem = slashMenu.locator('.ant-dropdown-menu-item').filter({ hasText: '表格' }).first();
    if (await tableItem.count()) await tableItem.click();
    else await slashMenu.locator('.ant-dropdown-menu-item').first().click();
    await page.waitForTimeout(900);
    assert.equal(await page.locator('.board-doc .blk').count(), beforeSlash, '斜杠应转换当前空块，而不是新增一块');
    assert.ok((await api(`/api/entries/${created.id}`)).structure.some((n) => n.key === slashKey), '转换后块 key 不能丢');

    // 续一块：结构里多一行，页面多一块
    const before = await page.locator('.board-doc .blk').count();
    await page.locator('.doc-add-tail').click();
    await page.waitForTimeout(900);
    assert.equal(await page.locator('.board-doc .blk').count(), before + 1, '「添加块」没有新增块');
    const entry = await api(`/api/entries/${created.id}`);
    assert.ok(entry.structure.some((n) => String(n.key).startsWith('blk_')), '新块没有落进结构树');
    // 空块转类型：只换 type，不动 key / 位置 / 值
    const block = entry.structure.find((n) => String(n.key).startsWith('blk_'));
    await api(`/api/entries/${created.id}/blocks/${block.key}`, 'PATCH', { type: 'text' });
    const converted = await api(`/api/entries/${created.id}`);
    assert.equal(converted.structure.find((n) => n.key === block.key)?.type, 'text', '块类型没有转换');

    // 空块 Backspace 删除：新加的块为空且光标在开头，按一次应删掉
    const beforeBk = await page.locator('.board-doc .blk').count();
    await page.locator('.doc-add-tail').click();
    await page.waitForTimeout(700);
    assert.equal(await page.locator('.board-doc .blk').count(), beforeBk + 1, '添加块没有新增');
    const emptyField = page.locator('.board-doc .blk textarea, .board-doc .blk input[type="text"]').last();
    await emptyField.click();
    await emptyField.press('Backspace');
    await page.waitForTimeout(700);
    assert.equal(await page.locator('.board-doc .blk').count(), beforeBk, '空块 Backspace 没有删除');
    const focusedAfterBk = await page.evaluate(() => ({
      tag: document.activeElement?.tagName || '',
      inBlock: !!(document.activeElement && document.activeElement.closest('.board-doc [data-block]')),
    }));
    assert.ok(focusedAfterBk.inBlock, 'Backspace 删除后焦点应回到相邻块，不能掉到 body');

    // 窄屏：文档栏不产生横向滚动
    await page.setViewportSize({ width: 390, height: 800 });
    await page.waitForTimeout(300);
    const narrow = await page.evaluate(() => ({
      scrollW: document.documentElement.scrollWidth,
      innerW: window.innerWidth,
      boardW: document.querySelector('.board-doc')?.getBoundingClientRect().width ?? 0,
    }));
    assert.ok(narrow.scrollW <= narrow.innerW + 1, `窄屏出现横向滚动：${narrow.scrollW} > ${narrow.innerW}`);
    assert.ok(narrow.boardW <= narrow.innerW, `文档栏比视口宽：${narrow.boardW} > ${narrow.innerW}`);
    await page.setViewportSize({ width: 1440, height: 950 });

    // 切回卡片：同一份结构仍在
    await page.getByRole('button', { name: '更多条目操作' }).click();
    await page.getByRole('menuitem', { name: '切换为卡片视图' }).click();
    await page.waitForTimeout(900);
    assert.equal(await page.locator('.board-doc').count(), 0, '切回卡片后仍是文档模式');
    assert.ok(await page.locator('.board-bar').count() > 0, '卡片模式没有出现正文工具条');
    const after = await api(`/api/entries/${created.id}`);
    assert.equal(after.viewMode, 'card', 'viewMode 没有落库');

    assert.deepEqual(errors, [], `浏览器报错：${errors.join(' | ')}`);
  } catch (e) {
    if (!log.length) throw e;
    throw new Error(`${e?.message || e}\n服务端日志:\n${log.join('')}`);
  } finally {
    if (browser) await browser.close();
    child.kill();
  }
});