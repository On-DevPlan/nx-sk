// 任务 #169：svg-hub / html-hub 演示库字段的真机回归。
// 覆盖：主页入口卡 → Peek 画廊（搜索/卡片/预览）→ 工作台（三槽位编辑、实时预览、保存进历史、
// 新增风格、切换风格、历史回滚）→ 关闭保存 → 服务端值一致 → 刷新回读；另一条走空态新建演示。
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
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

/** 等 iframe（contentFrame）里的某元素文本变成期望值（Playwright 的 Frame 没有 waitForFunction）。 */
async function waitFrameText(frame, sel, text, timeout = 10_000) {
  const t0 = Date.now();
  let last = '';
  while (Date.now() - t0 < timeout) {
    try { last = await frame.locator(sel).innerText({ timeout: 500 }); } catch { /* reloading */ }
    if (last === text) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`iframe 内 ${sel} 文本未变成「${text}」，最后是「${last}」`);
}

test('web hub：html-hub 画廊 ↔ 工作台（编辑/保存/风格/历史回滚）+ svg-hub 空态新建', { skip, timeout: 240_000 }, async () => {
  const { chromium } = await import('playwright-core');
  const home = await mkdtemp(join(tmpdir(), 'nx-sk-hub-web-'));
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
    const api = (path, method = 'GET', body) => fetch(`${base}${path}`, {
      method, headers: body ? { 'content-type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    }).then(async (r) => { const j = await r.json(); if (!j.ok) throw new Error(`${method} ${path}: ${j.error}`); return j.data; });

    // ── 用例 1：预置一个 html-hub 字段 + 一条演示 ──
    const created = await api('/api/entries', 'POST', { title: 'HTML 原型用例', desc: 'html-hub 浏览器回归' });
    await api(`/api/entries/${created.id}/blocks`, 'POST', { name: '原型库', type: 'html-hub' });
    await api('/api/html-hub/demos', 'POST', {
      entry: created.id, field: '原型库', demo: 'login-btn', label: '登录按钮', desc: '登录场景',
      style: 'minimal', tags: 'button,login',
      'code-html': '<button id="hi" type="button">登录</button>',
      'code-css': '#hi{padding:8px 14px}',
    });
    // v17：字段 JSON 只存卡片 / 风格元数据 + 演示级 long-data 链接，源码不在 entry 值里
    const entryBefore = await api(`/api/entries/${created.id}`);
    const hubKey = entryBefore.structure.find((n) => n.label === '原型库').key;
    assert.equal(JSON.stringify(entryBefore.values).includes('<button id="hi"'), false, '字段 JSON 不应含源码正文');
    const compactDemo = entryBefore.values[hubKey].demos[0];
    assert.match(compactDemo.data, /^long-data:ld_/, '一张入口卡片（演示）对应一条 long-data');
    assert.equal(compactDemo.styles[0].data, undefined, '风格不再持有 long-data 链接');
    assert.equal(compactDemo.styles[0].slots.html, '');

    browser = await chromium.launch({ executablePath: CHROME, headless: true });
    const context = await browser.newContext({ viewport: { width: 1440, height: 950 } });
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base });
    const page = await context.newPage();
    const errors = [];
    let cardLoads = 0;
    page.on('request', (req) => {
      const u = req.url();
      if (u.includes('/api/html-hub/demo?') && u.includes('all-styles=1')) cardLoads += 1;
    });
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => {
      // 画廊卡片预览故意 sandbox=""（不跑脚本）：文件链接页里带 <script> 时 Chrome 会报
      // 一条「Blocked script execution ... sandboxed」——这是预期行为，不算页面报错。
      if (m.type() === 'error' && !/Blocked script execution .*sandboxed/.test(m.text())) errors.push(m.text());
    });

    await page.goto(`${base}/#/entries?entry=${created.id}`, { waitUntil: 'networkidle' });
    await page.locator('.hub-chip').waitFor({ timeout: 15_000 });
    // 任务 #72：入口卡只留图标 + 标题 + 箭头（摘要 / 类型行小字已删）。
    assert.match(await page.locator('.hub-chip-text').innerText(), /原型库/);
    assert.doesNotMatch(await page.locator('.hub-chip-text').innerText(), /套风格/);

    // 打开 Peek（默认整页）：画廊视图
    await page.locator('.hub-chip').click();
    await page.locator('.hub-peek').waitFor({ timeout: 15_000 });
    await page.locator('.hub-gallery').waitFor({ timeout: 10_000 });
    assert.equal(await page.locator('.hub-card').count(), 1, '画廊应有一张演示卡片');
    assert.equal(await page.locator('.hub-card-title').innerText(), '登录按钮');
    assert.ok((await page.evaluate(() => location.hash)).includes(`peek=${encodeURIComponent(
      (await api(`/api/entries/${created.id}`)).structure.find((n) => n.label === '原型库').key,
    )}`), '打开后地址应带 peek 深链');
    // v17：打开画廊只读卡片元数据与链接，不批量取长内容；卡片显示「点击打开查看预览」占位
    await page.locator('.hub-card-preview-placeholder').waitFor({ timeout: 10_000 });
    assert.match(await page.locator('.hub-card-preview-placeholder').innerText(), /点击打开查看预览/);
    assert.equal(await page.locator('.hub-card-preview iframe').count(), 0, '未点击加载前卡片不渲染预览 iframe');
    assert.equal(cardLoads, 0, '画廊只读元数据，不提前取卡片内容');

    // 进入工作台：点卡片时才按需取整张卡片（该演示下全部风格的 slots + 编辑历史）
    await page.locator('.hub-card-title').click();
    await page.locator('.hub-editor').waitFor({ timeout: 10_000 });
    assert.equal(cardLoads, 1, '点开卡片应取一次整张卡片内容');
    assert.equal(await page.locator('.hub-slot-tab').count(), 3, 'HTML 原型应有三个槽位标签');
    assert.deepEqual(
      await page.locator('.hub-slot-tab').allInnerTexts().then((xs) => xs.map((x) => x.replace(/\d+$/, '').trim())),
      ['HTML', 'CSS', 'JS'],
    );
    const area = page.locator('.hub-code-area');
    assert.equal(await area.inputValue(), '<button id="hi" type="button">登录</button>');
    assert.equal(await page.locator('.hub-dirty').count(), 0, '刚打开不应标未保存');
    // 编辑区的预览 iframe 可跑脚本（sandbox=allow-scripts），并且已经渲染出按钮
    const previewFrame = page.locator('.hub-preview-col .hub-preview iframe');
    assert.equal(await previewFrame.getAttribute('sandbox'), 'allow-scripts');
    const rendered = await previewFrame.contentFrame().locator('#hi').innerText({ timeout: 10_000 });
    assert.equal(rendered, '登录');
    assert.match(await page.locator('.hub-history-toggle').innerText(), /编辑历史（0）/);

    // 编辑 → 未保存 → 保存（Ctrl+S）→ 历史 1 条；预览更新
    await area.fill('<button id="hi" type="button">登录中</button>');
    assert.equal(await page.locator('.hub-dirty').count(), 1, '编辑后应标未保存');
    await page.keyboard.press('Control+s');
    await page.waitForFunction(() => document.querySelector('.hub-history-toggle')?.textContent?.includes('（1）'), null, { timeout: 10_000 });
    assert.equal(await page.locator('.hub-dirty').count(), 0, '保存后不应再标未保存');
    await waitFrameText(previewFrame.contentFrame(), '#hi', '登录中');

    // 新增风格（复制当前风格源码）→ 编辑 → 保存 → 两套风格并存
    await page.getByRole('button', { name: '+ 风格' }).click();
    await page.locator('.hub-create-style input[placeholder^="新风格名"]').fill('dark');
    await page.locator('.hub-create-style input[placeholder^="风格描述"]').fill('深色版');
    await page.getByRole('button', { name: '添加风格' }).click();
    await page.waitForFunction(() => document.querySelectorAll('.hub-style-bar .hub-pill.on').length === 1 && document.querySelector('.hub-style-bar .hub-pill.on')?.textContent === 'dark', null, { timeout: 10_000 });
    assert.equal(await area.inputValue(), '<button id="hi" type="button">登录中</button>', '新风格应复制当前源码');
    await area.fill('<button id="hi" type="button">深色</button>');
    await page.locator('.hub-editor-actions button.btn:not(.ghost)').click();
    await page.waitForFunction(() => document.querySelector('.hub-history-toggle')?.textContent?.includes('（1）'), null, { timeout: 10_000 });

    // 切回 minimal → 历史回滚到最初版本
    await page.locator('.hub-style-bar .hub-pill', { hasText: 'minimal' }).click();
    await page.waitForFunction(() => document.querySelector('.hub-code-area')?.value.includes('登录中'), null, { timeout: 10_000 });
    assert.equal(cardLoads, 1, '同一张卡片内切风格不再请求卡片内容（点卡片时已整张取回）');
    await page.locator('.hub-history-toggle').click();
    await page.locator('.hub-history-item').first().waitFor({ timeout: 10_000 });
    assert.equal(await page.locator('.hub-history-item').count(), 1);
    await page.locator('.hub-history-item').first().getByRole('button', { name: '恢复' }).click();
    await page.locator('.dialog').waitFor({ timeout: 5_000 });
    await page.locator('.dialog-foot .btn').last().click(); // 确认恢复
    await page.waitForFunction(() => document.querySelector('.hub-code-area')?.value.includes('>登录<'), null, { timeout: 10_000 });
    assert.equal(await area.inputValue(), '<button id="hi" type="button">登录</button>', '恢复后应回到最初源码');
    await page.waitForFunction(() => document.querySelector('.hub-history-toggle')?.textContent?.includes('（2）'), null, { timeout: 10_000 });

    // 关闭 Peek → 保存条目 → 服务端值一致
    await page.keyboard.press('Escape');
    await page.locator('.hub-peek').waitFor({ state: 'detached', timeout: 10_000 });
    await page.getByRole('button', { name: '保存', exact: true }).click();
    let hubData = null;
    for (let i = 0; i < 60; i += 1) {
      try {
        hubData = await api(`/api/html-hub?entry=${encodeURIComponent(created.id)}&field=${encodeURIComponent('原型库')}`);
        if (hubData.demos.some((d) => d.styles.some((s) => s.name === 'dark'))) break;
      } catch { /* 保存中 */ }
      await new Promise((r) => setTimeout(r, 150));
    }
    assert.ok(hubData, '保存后应能读回演示库');
    assert.equal(hubData.total, 1);
    assert.deepEqual(hubData.demos[0].styles.map((s) => s.name).sort(), ['dark', 'minimal']);
    const minimal = hubData.demos[0].styles.find((s) => s.name === 'minimal');
    assert.equal(minimal.historyCount, 2, 'minimal 应有 2 条历史（put + 恢复前状态）');
    const doc = await api(`/api/html-hub/demo?entry=${encodeURIComponent(created.id)}&field=${encodeURIComponent('原型库')}&demo=login-btn&style=minimal`);
    assert.equal(doc.slots.html, '<button id="hi" type="button">登录</button>', '恢复后的源码应落盘');

    // 刷新后回读：入口卡仍只留标题（#72 删了计数小字；落盘已在上面 API 断言里验证）
    await page.reload({ waitUntil: 'networkidle' });
    await page.locator('.hub-chip').waitFor({ timeout: 15_000 });
    assert.match(await page.locator('.hub-chip-text').innerText(), /原型库/);

    // ── 用例 2：空态 svg-hub → 新建演示（起步源码）→ 保存 → 落盘 ──
    const created2 = await api('/api/entries', 'POST', { title: 'SVG 演示用例', desc: 'svg-hub 浏览器回归' });
    await api(`/api/entries/${created2.id}/blocks`, 'POST', { name: '演示库', type: 'svg-hub' });
    await page.goto(`${base}/#/entries?entry=${created2.id}`, { waitUntil: 'networkidle' });
    await page.locator('.hub-empty').waitFor({ timeout: 15_000 });
    await page.getByRole('button', { name: '打开演示库' }).click();
    await page.locator('.hub-peek').waitFor({ timeout: 15_000 });
    await page.locator('.hub-gallery .hub-empty').waitFor({ timeout: 10_000 });
    await page.getByRole('button', { name: '+ 新建演示' }).click();
    await page.locator('.hub-create input[placeholder^="演示名"]').fill('search');
    await page.locator('.hub-create input[placeholder^="展示名"]').fill('搜索');
    await page.locator('.hub-create input[placeholder^="标签"]').fill('icon,nav');
    await page.getByRole('button', { name: '创建并打开' }).click();
    await page.locator('.hub-editor').waitFor({ timeout: 10_000 });
    assert.deepEqual(
      await page.locator('.hub-slot-tab').allInnerTexts().then((xs) => xs.map((x) => x.replace(/\d+$/, '').trim())),
      ['SVG', 'CSS', 'JS'],
    );
    const svgArea = page.locator('.hub-code-area');
    await page.waitForFunction(() => (document.querySelector('.hub-code-area')?.value || '').includes('<svg'), null, { timeout: 10_000 });
    assert.ok((await svgArea.inputValue()).includes('<svg'), '新建演示应给一份起步 SVG');
    // 新建演示的起步源码已经写进字段草稿（onChange），直接关 Peek 保存条目即可落盘。
    assert.equal(await page.locator('.hub-dirty').count(), 0, '新建后槽位与字段草稿一致，不应标未保存');

    await page.keyboard.press('Escape');
    await page.locator('.hub-peek').waitFor({ state: 'detached', timeout: 10_000 });
    await page.getByRole('button', { name: '保存', exact: true }).click();
    let svgData = null;
    for (let i = 0; i < 60; i += 1) {
      try {
        svgData = await api(`/api/svg-hub?entry=${encodeURIComponent(created2.id)}&field=${encodeURIComponent('演示库')}`);
        if (svgData.total === 1) break;
      } catch { /* 保存中 */ }
      await new Promise((r) => setTimeout(r, 150));
    }
    assert.ok(svgData && svgData.total === 1, '保存后 svg-hub 应有 1 个演示');
    assert.equal(svgData.demos[0].name, 'search');
    assert.deepEqual(svgData.demos[0].tags, ['icon', 'nav']);
    const svgDoc = await api(`/api/svg-hub/demo?entry=${encodeURIComponent(created2.id)}&field=${encodeURIComponent('演示库')}&demo=search&style=minimal`);
    assert.ok((svgDoc.slots.svg || '').includes('<svg'), 'svg 槽位源码应落盘');

    // ── 用例 3：html-hub 文件链接模式（任务 #177）──
    // ~/nx-sk/html-hub/file-demo/ 放一份本地文件组（index.html + style.css + script.js + pic.svg），
    // 字段只存 link（slots 空）；面板画廊/工作台按原样流 URL 预览（相对资源跟着解析），且只读。
    const fileDir = join(home, 'html-hub', 'file-demo');
    await mkdir(fileDir, { recursive: true });
    await writeFile(join(fileDir, 'index.html'), '<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="style.css"></head><body><button id="hi" type="button">文件链接按钮</button><img id="pic" src="pic.svg" width="16" height="16"><script src="script.js"></script></body></html>', 'utf8');
    await writeFile(join(fileDir, 'style.css'), '#hi{color:rgb(1, 2, 3)}', 'utf8');
    await writeFile(join(fileDir, 'script.js'), "document.body.dataset.ran = 'yes';", 'utf8');
    await writeFile(join(fileDir, 'pic.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"><rect width="16" height="16" fill="rgb(1, 2, 3)"/></svg>', 'utf8');
    const created3 = await api('/api/entries', 'POST', { title: 'HTML 文件链接用例', desc: 'html-hub 文件链接模式回归' });
    await api(`/api/entries/${created3.id}/blocks`, 'POST', { name: '原型库', type: 'html-hub' });
    const linked = await api('/api/html-hub/demos', 'POST', {
      entry: created3.id, field: '原型库', demo: 'file-demo', label: '文件链接原型', style: 'minimal',
      file: join(fileDir, 'index.html'),
    });
    assert.equal(linked.status, 'ok');
    assert.deepEqual(linked.link, { html: 'file-demo/index.html', css: 'file-demo/style.css', js: 'file-demo/script.js' });
    // 落盘 JSON 只有 link，slots 为空
    const linkedEntry = await api(`/api/entries/${created3.id}`);
    const linkedKey = linkedEntry.structure.find((n) => n.label === '原型库').key;
    const linkedVal = linkedEntry.values[linkedKey];
    assert.equal(linkedVal.demos[0].styles[0].slots.html, '');
    assert.match(linkedVal.demos[0].data, /^long-data:ld_/);
    assert.equal(linkedVal.demos[0].styles[0].link.html, 'file-demo/index.html');
    // 原样流：css 能取到正确 MIME；越界路径被拒；缺失文件 404
    const rawCss = await fetch(`${base}/api/html-hub/files/file-demo/style.css`);
    assert.equal(rawCss.status, 200);
    assert.match(rawCss.headers.get('content-type') || '', /text\/css/);
    assert.ok((await rawCss.text()).includes('rgb(1, 2, 3)'));
    const rawTrav = await fetch(`${base}/api/html-hub/files/..%2F..%2Fsecret.txt`);
    assert.ok(rawTrav.status >= 400, `越界应被拒，实际 ${rawTrav.status}`);
    assert.equal((await fetch(`${base}/api/html-hub/files/file-demo/nope.css`)).status, 404);

    await page.goto(`${base}/#/entries?entry=${created3.id}`, { waitUntil: 'networkidle' });
    await page.locator('.hub-chip').waitFor({ timeout: 15_000 });
    assert.match(await page.locator('.hub-chip-text').innerText(), /原型库/);
    await page.locator('.hub-chip').click();
    await page.locator('.hub-gallery').waitFor({ timeout: 10_000 });
    assert.ok((await page.locator('.hub-card-meta').innerText()).includes('文件链接'));
    await page.locator('.hub-card-preview-placeholder').waitFor({ timeout: 10_000 });
    assert.equal(await page.locator('.hub-card-preview iframe').count(), 0, '文件链接风格也要点开才按需取详情');

    // 进入工作台：只读提示条 + 只读源码 + 保存禁用 + 预览原样流（会跑脚本、加载相对 css/图片）
    await page.locator('.hub-card-title').click();
    await page.locator('.hub-editor').waitFor({ timeout: 10_000 });
    const banner = await page.locator('.hub-link-banner').innerText();
    assert.ok(banner.includes('文件链接模式'));
    assert.ok(banner.includes('file-demo/index.html'));
    assert.ok(banner.includes('file-demo/style.css'));
    assert.ok(banner.includes('~/nx-sk/html-hub/'));
    await page.waitForFunction(() => (document.querySelector('.hub-code-area')?.value || '').includes('文件链接按钮'), null, { timeout: 10_000 });
    assert.equal(await page.locator('.hub-code-area').evaluate((el) => el.readOnly), true, '文件链接风格源码只读');
    const saveBtn = page.locator('.hub-editor-actions button.btn').first();
    assert.equal(await saveBtn.isDisabled(), true);
    assert.match(await saveBtn.innerText(), /文件链接/);
    const filePreviewFrameEl = page.locator('.hub-preview-col .hub-preview iframe');
    assert.equal(await filePreviewFrameEl.getAttribute('sandbox'), 'allow-scripts');
    assert.match(await filePreviewFrameEl.getAttribute('src') || '', /\/api\/html-hub\/files\/file-demo\/index\.html$/);
    const filePf = filePreviewFrameEl.contentFrame();
    await filePf.locator('#hi').waitFor({ timeout: 10_000 });
    assert.equal(await filePf.locator('#hi').innerText(), '文件链接按钮');
    assert.equal(await filePf.locator('#hi').evaluate((el) => getComputedStyle(el).color), 'rgb(1, 2, 3)', '相对 style.css 应生效');
    assert.equal(await filePf.locator('body').evaluate((el) => el.dataset.ran), 'yes', '相对 script.js 应执行');
    let picLoaded = false;
    for (let i = 0; i < 50; i += 1) {
      picLoaded = await filePf.locator('#pic').evaluate((img) => img.complete && img.naturalWidth > 0).catch(() => false);
      if (picLoaded) break;
      await new Promise((r) => setTimeout(r, 100));
    }
    assert.ok(picLoaded, '相对 pic.svg 应加载成功');

    assert.deepEqual(errors, [], `浏览器报错：${errors.join(' | ')}`);
  } catch (e) {
    throw new Error(`${e?.message || e}\n服务端日志:\n${log.join('')}`);
  } finally {
    if (browser) await browser.close();
    child.kill();
  }
});
