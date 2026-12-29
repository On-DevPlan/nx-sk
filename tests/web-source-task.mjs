// 任务 #192：source 两种区块（任务 / 附件）+ 胶囊附件任务输入窗口 + 任务完成联动附件 + md 编辑 + 交给 DSH。
//
// 钉六件事：
//   1. 主页面卡片输入框：附件胶囊 + 悬浮预览 + 自适应高度上限；发送后任务携带附件入袋、回执带附件数；
//   2. 任务完成（领取并执行 / 人工标记）联动它携带的附件一起完成；任务退回待领取附件也退回；
//   3. 附件有自己的 ack（入袋回执时间）与状态（已收下 / 已完成），面板可人工标记；
//   4. Peek 左栏与主页面共用同一台任务输入窗口（没有文字 tab），也能直接「添加附件到袋」；
//   5. 任务正文 markdown 渲染 + 实时编辑（编辑任务保存后 md 渲染出标题 / 粗体）；
//   6. DSH 面板里主页面卡片工具栏有「交给 DSH」：任务入袋后连同字段业务场景发给宿主（mock ack）。
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';
import { mkdtemp, writeFile } from 'node:fs/promises';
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

test('source 任务：胶囊附件 / 联动完成 / md 编辑 / 共用输入组件 / 卡片交给 DSH', { skip, timeout: 300_000 }, async () => {
  const { chromium } = await import('playwright-core');
  const home = await mkdtemp(join(tmpdir(), 'nx-sk-src-task-'));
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
  const readSource = async (id) => {
    const got = await api(`/api/entries/${encodeURIComponent(id)}`);
    const def = (got.entryFields || []).find((f) => f.type === 'source');
    assert.ok(def, '条目应自带 source 字段');
    return { key: def.key, items: got.values[def.key] || [] };
  };

  try {
    await waitUp(base);
    const created = await api('/api/entries', 'POST', { title: '任务附件用例', desc: 'source #192' });
    const id = created.id;
    const sample = join(home, '结算单.txt');
    await writeFile(sample, '一张结算单\n');

    browser = await chromium.launch({ executablePath: chromePath(), headless: true });
    const page = await browser.newPage({ viewport: { width: 1440, height: 950 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto(`${base}/#/entries?entry=${encodeURIComponent(id)}`, { waitUntil: 'networkidle' });
    const composer = page.locator('.source-field .src-composer').first();
    await composer.waitFor({ timeout: 15_000 });
    const input = composer.locator('.src-composer-input');

    // ① 非 DSH 面板：卡片上没有死的「交给 DSH」按钮。
    assert.equal(await composer.locator('.src-composer-dsh').count(), 0, '普通网页端不显示交给 DSH');

    // ② 自适应高度有上限：塞很多行，高度被上限卡住（框内滚动），不是无限长高。
    const longText = Array.from({ length: 24 }, (_, i) => `第 ${i + 1} 行任务说明`).join('\n');
    await input.fill(longText);
    const sizes = await input.evaluate((el) => ({ h: el.getBoundingClientRect().height, sh: el.scrollHeight }));
    assert.ok(sizes.h <= 161, `输入框高度应被上限卡住（≤160），实际 ${sizes.h}`);
    assert.ok(sizes.sh > sizes.h, '超出上限时在框内滚动');
    await input.fill('');

    // ③ 附件胶囊内嵌在正文里（任务 #195）：在光标处插入胶囊，胶囊是正文的子节点，
    //    前面打的字留在前面、后面打的字接在后面；悬停弹出预览卡片（文件名 + 本地 · 大小）。
    await input.click();
    await page.keyboard.type('先看这个 ');
    await composer.locator('input[type=file]').setInputFiles(sample);
    const chip = composer.locator('.src-composer-input .src-chip').first();
    await chip.waitFor({ timeout: 10_000 });
    await page.waitForFunction(() => !document.querySelector('.src-composer .src-chip-state'), null, { timeout: 10_000 });
    assert.match(await chip.innerText(), /结算单\.txt/);
    assert.equal(await composer.locator('.src-composer-input .src-chip-wrap').count(), 1, '附件胶囊应嵌套在正文（contenteditable）里面');
    assert.equal(await composer.locator('.src-composer-chips').count(), 0, '不再有正文之外单独一排胶囊');
    await page.keyboard.type('核对日期');
    const inlineInfo = await input.evaluate((el) => {
      const wrap = el.querySelector('.src-chip-wrap');
      const box = el.getBoundingClientRect();
      const cb = wrap?.getBoundingClientRect();
      const kids = [...el.childNodes];
      const chipAt = kids.findIndex((n) => n.nodeType === 1 && n.getAttribute('data-src-chip'));
      const before = kids.slice(0, chipAt).map((n) => n.textContent).join('');
      const after = kids.slice(chipAt + 1).map((n) => n.textContent).join('');
      return {
        inside: !!wrap && el.contains(wrap),
        inBox: !!cb && cb.top >= box.top - 1 && cb.bottom <= box.bottom + 1 && cb.left >= box.left - 1 && cb.right <= box.right + 1,
        before,
        after,
        text: el.innerText,
      };
    });
    assert.equal(inlineInfo.inside, true, '胶囊应是正文的子节点');
    assert.equal(inlineInfo.inBox, true, `胶囊应落在正文框内：${JSON.stringify(inlineInfo)}`);
    assert.match(inlineInfo.before, /先看这个/, '胶囊前面的文字应留在前面');
    assert.match(inlineInfo.after, /核对日期/, '胶囊后面的文字应接在后面');
    assert.ok(
      inlineInfo.text.indexOf('先看这个') < inlineInfo.text.indexOf('结算单.txt')
      && inlineInfo.text.indexOf('结算单.txt') < inlineInfo.text.indexOf('核对日期'),
      `正文顺序应是 文字 → 胶囊 → 文字：${inlineInfo.text}`,
    );
    await chip.hover();
    // 任务 #194：预览 portal 到 body（fixed 定位），不能被卡片正文的 overflow 裁掉。
    const pop = page.locator('.src-chip-pop');
    await pop.waitFor({ state: 'visible', timeout: 5_000 });
    const popText = await pop.innerText();
    assert.match(popText, /结算单\.txt/, '悬浮预览应显示文件名');
    assert.match(popText, /本地 ·/, '悬浮预览应显示本地与大小');
    const popGeo = await pop.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return {
        parentIsBody: el.parentElement === document.body,
        inViewport: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight,
      };
    });
    assert.equal(popGeo.parentIsBody, true, '悬浮预览应 portal 到 body（不被 .blk-body 的 overflow 裁剪）');
    assert.equal(popGeo.inViewport, true, '悬浮预览应完整落在视口内');
    const chipBox0 = await chip.boundingBox();
    const popBox0 = await pop.boundingBox();
    assert.ok(
      popBox0.y + popBox0.height <= chipBox0.y + 1 || popBox0.y >= chipBox0.y + chipBox0.height - 1,
      `悬浮预览应贴在胶囊上方或下方，不压住胶囊：pop=${JSON.stringify(popBox0)} chip=${JSON.stringify(chipBox0)}`,
    );
    await page.mouse.move(5, 5);

    // ③b 图片胶囊：悬浮预览按参考图显示真实缩略图（不是小图标）。
    const png = join(home, '预览图.png');
    await writeFile(png, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'));
    await composer.locator('input[type=file]').setInputFiles(png);
    const imgChip = composer.locator('.src-chip').filter({ hasText: '预览图.png' });
    await imgChip.waitFor({ timeout: 10_000 });
    await page.waitForFunction(() => !document.querySelector('.src-composer .src-chip-state'), null, { timeout: 10_000 });
    await imgChip.hover();
    const imgPop = page.locator('.src-chip-pop');
    await imgPop.waitFor({ state: 'visible', timeout: 5_000 });
    const thumb = imgPop.locator('img.src-file-thumb');
    await thumb.waitFor({ timeout: 5_000 });
    await page.waitForFunction(
      () => {
        const img = document.querySelector('.src-chip-pop img.src-file-thumb');
        return !!img && img.complete && img.naturalWidth > 0;
      },
      null,
      { timeout: 5_000 },
    );
    const imgInfo = await imgPop.evaluate((el) => {
      const img = el.querySelector('img');
      const ir = img?.getBoundingClientRect();
      return {
        hasImg: !!img,
        loaded: !!img && img.complete && img.naturalWidth > 0,
        w: ir?.width || 0,
        h: ir?.height || 0,
      };
    });
    assert.equal(imgInfo.hasImg, true, '图片胶囊悬浮预览应渲染 img 缩略图');
    assert.equal(imgInfo.loaded, true, '图片胶囊悬浮预览的缩略图应真的加载出来');
    assert.ok(imgInfo.w > 0 && imgInfo.h > 0, '缩略图要有尺寸');
    const imgChipBox = await imgChip.boundingBox();
    const imgPopBox = await imgPop.boundingBox();
    assert.ok(
      imgPopBox.y + imgPopBox.height <= imgChipBox.y + 1 || imgPopBox.y >= imgChipBox.y + imgChipBox.height - 1,
      `缩略图加载后预览应重新摆位、不压住胶囊：pop=${JSON.stringify(imgPopBox)} chip=${JSON.stringify(imgChipBox)}`,
    );
    await imgChip.locator('.src-chip-x').click();
    await page.mouse.move(5, 5);

    // ③c 长文本粘贴（任务 #197）：超过 300 行的文本不塞进正文，直接存成 .txt 附件并以文件胶囊嵌进正文；
    //     300 行及以内仍按普通文本粘贴。
    const pastePlain = async (text) => {
      await input.evaluate((el, value) => {
        el.focus();
        const dt = new DataTransfer();
        dt.setData('text/plain', value);
        el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
      }, text);
    };
    await input.fill('');
    const lines300 = Array.from({ length: 300 }, (_, i) => `第 ${i + 1} 行`).join('\n');
    await pastePlain(lines300);
    await page.waitForFunction(() => (document.querySelector('.src-composer-input')?.innerText || '').includes('第 300 行'), null, { timeout: 5_000 });
    assert.equal(await composer.locator('.src-composer-input .src-chip-wrap').count(), 0, '300 行文本仍按正文粘贴，不转附件');
    await input.fill('');
    const lines301 = Array.from({ length: 301 }, (_, i) => `第 ${i + 1} 行`).join('\n');
    await pastePlain(lines301);
    const bigChip = composer.locator('.src-composer-input .src-chip').filter({ hasText: '粘贴文本-' });
    await bigChip.waitFor({ timeout: 10_000 });
    await page.waitForFunction(() => !document.querySelector('.src-composer .src-chip-state'), null, { timeout: 10_000 });
    const bigState = await input.evaluate((el) => ({
      chips: el.querySelectorAll('.src-chip-wrap').length,
      text: el.innerText,
    }));
    assert.equal(bigState.chips, 1, '超过 300 行的粘贴应变成一颗嵌在正文里的文件胶囊');
    assert.ok(bigState.text.length < 200, `长文本不应塞进正文：${bigState.text.length}`);
    assert.match(await bigChip.innerText(), /粘贴文本-.*\.txt/);
    await bigChip.hover();
    const bigPop = page.locator('.src-chip-pop');
    await bigPop.waitFor({ state: 'visible', timeout: 5_000 });
    assert.match(await bigPop.innerText(), /粘贴文本-.*\.txt/, '长文本胶囊悬浮预览显示 txt 文件名');
    assert.match(await bigPop.innerText(), /本地 ·/, '长文本胶囊悬浮预览显示本地与大小');
    await page.mouse.move(5, 5);
    const fileList = await api('/api/files');
    const pastedFile = (fileList.files || []).find((f) => /^粘贴文本-.*\.txt$/.test(f.name || ''));
    assert.ok(pastedFile, '长文本应真的存进附件库成为 .txt 文件');
    const pastedBody = await fetch(`${base}/api/files/${encodeURIComponent(pastedFile.id)}/content`).then((r) => r.text());
    assert.match(pastedBody, /第 1 行/, '附件本体保留粘贴进来全文');
    assert.match(pastedBody, /第 301 行/, '附件本体保留粘贴进来全文（末行）');
    await bigChip.locator('.src-chip-x').click();
    await page.waitForFunction(() => !document.querySelector('.src-composer-input .src-chip-wrap'), null, { timeout: 5_000 });

    // ④ 发送：正文里内嵌的附件胶囊随任务入袋（附件先成为附件条目，记 ack），回执带附件数；
    //    任务原文只取正文文字，胶囊不把文件名拼进正文。
    const cmd = `entry update ${id} --desc 带附件的任务`;
    await input.fill(cmd);
    await page.waitForFunction(() => !document.querySelector('.src-composer-input .src-chip-wrap'), null, { timeout: 5_000 });
    await input.click();
    await page.keyboard.press('End');
    await composer.locator('input[type=file]').setInputFiles(sample);
    await composer.locator('.src-composer-input .src-chip').first().waitFor({ timeout: 10_000 });
    await page.waitForFunction(() => !document.querySelector('.src-composer .src-chip-state'), null, { timeout: 10_000 });
    assert.equal(await composer.locator('.src-composer-input .src-chip-wrap').count(), 1, '发送前胶囊嵌在正文里');
    await input.press('Enter');
    await page.waitForFunction(() => /携带附件 1 个/.test(document.querySelector('.src-composer-ack')?.textContent || ''), null, { timeout: 10_000 });
    let src = await readSource(id);
    const task = src.items.find((x) => x.kind === 'task');
    const file = src.items.find((x) => x.kind === 'file');
    assert.ok(task && file, '应有任务与附件两种条目');
    assert.equal(task.text, `nx-sk ${cmd}`, '任务原文入袋（补 nx-sk 前缀；胶囊文件名不混进正文）');
    assert.equal(task.status, 'pending');
    assert.deepEqual(task.files, [file.id], '任务携带附件（files 指向附件条目）');
    assert.ok(file.ackAt, '附件入袋要记回执 ackAt');
    assert.equal(file.status, 'pending', '附件初始状态 = 已收下');
    assert.ok(file.fileId, '附件条目指向附件库里的原件');

    // ⑤ 任务完成联动附件：打开资料袋 → 选任务 → 领取并执行 → 任务 done 同时附件 done。
    await composer.locator('.source-strip').click();
    await page.locator('.source-drawer .source-item').filter({ hasText: '带附件的任务' }).first().waitFor({ timeout: 10_000 });
    await page.locator('.source-drawer .source-item').filter({ hasText: '带附件的任务' }).first().click();
    await page.locator('.source-drawer .cmd-panel').waitFor({ timeout: 10_000 });
    await page.locator('.source-drawer .cmd-panel-run').click();
    await page.waitForFunction(() => /已更新条目/.test(document.querySelector('.cmd-panel-result')?.textContent || ''), null, { timeout: 20_000 });
    src = await readSource(id);
    assert.equal(src.items.find((x) => x.kind === 'task').status, 'done');
    const doneFile = src.items.find((x) => x.kind === 'file');
    assert.equal(doneFile.status, 'done', '任务完成要联动附件完成');
    assert.ok(doneFile.doneAt, '附件完成要记时间');
    // 任务面板里携带附件胶囊显示「已完成」
    const linked = page.locator('.cmd-panel-files .src-chip');
    await linked.waitFor({ timeout: 5_000 });
    assert.match(await linked.innerText(), /已完成/);

    // ⑥ 附件视图：有自己的 ack 回执时间与状态，可人工改回待处理。
    await page.locator('.source-drawer .source-item').filter({ hasText: '结算单.txt' }).first().click();
    await page.locator('.source-file-view').waitFor({ timeout: 10_000 });
    const fileView = await page.locator('.source-file-view').innerText();
    assert.match(fileView, /已完成/);
    assert.match(fileView, /入袋回执/, '附件视图要显示入袋回执');
    assert.match(fileView, /携带|联动/, '应提示它被任务携带的联动关系');
    await page.getByRole('button', { name: '改回待处理' }).click();
    await page.waitForFunction(() => /已收下/.test(document.querySelector('.source-file-view')?.textContent || ''), null, { timeout: 10_000 });
    await page.waitForTimeout(300);
    src = await readSource(id);
    assert.equal(src.items.find((x) => x.kind === 'file').status, 'pending', '附件可人工改回待处理');

    // ⑦ 任务正文 md 渲染 + 实时编辑：改成标题 + 粗体，保存后 md 渲染出来。
    await page.locator('.source-drawer .source-item').filter({ hasText: '带附件的任务' }).first().click();
    await page.locator('.cmd-panel').waitFor({ timeout: 10_000 });
    await page.getByRole('button', { name: '编辑任务' }).click();
    const cm = page.locator('.cmd-panel-edit-md .cm-content');
    await cm.waitFor({ timeout: 5_000 });
    const md = `# 结算单整理\n**核对**金额与日期`;
    await cm.click();
    await page.keyboard.press('Control+A');
    await page.keyboard.insertText(md);
    await page.getByRole('button', { name: '保存修改', exact: true }).click();
    await page.locator('.cmd-panel-md h1').waitFor({ timeout: 10_000 });
    assert.match(await page.locator('.cmd-panel-md h1').innerText(), /结算单整理/, '任务正文按 markdown 渲染（标题）');
    assert.match(await page.locator('.cmd-panel-md strong').innerText(), /核对/, '任务正文按 markdown 渲染（粗体）');

    // ⑧ Peek 左栏与主页面共用同一台输入窗口（没有文字 tab），也能直接添加附件到袋。
    await page.locator('.source-drawer .source-paste .src-composer').waitFor({ timeout: 5_000 });
    assert.equal(await page.locator('.source-drawer').getByRole('tab', { name: '文字' }).count(), 0, 'Peek 不再有文字 tab');
    const paneInput = page.locator('.source-drawer .source-paste .src-composer-input');
    await paneInput.fill('entry update ' + id + ' --desc 来自 Peek 共用输入框');
    await paneInput.press('Enter');
    await page.waitForFunction(() => [...document.querySelectorAll('.source-drawer .source-item')].some((n) => /来自 Peek 共用输入框/.test(n.textContent || '')), null, { timeout: 10_000 });
    await page.locator('.source-drawer .source-attach-only').waitFor({ timeout: 5_000 });
    src = await readSource(id);
    assert.equal(src.items.filter((x) => x.kind === 'task').length, 2, 'Peek 共用输入框提交的任务应落盘');
    assert.equal(src.items.filter((x) => x.kind === 'file').length, 1);
    await page.keyboard.press('Escape');
    await page.locator('.source-drawer').waitFor({ state: 'detached', timeout: 5_000 });

    assert.deepEqual(errors, [], `浏览器报错：${errors.join(' | ')}`);

    // ⑨ DSH 面板里：主页面卡片工具栏有「交给 DSH」，点了把任务 + 业务场景发给宿主（mock ack）。
    //    宿主用一个同机 harness 页（另一端口）托管 iframe（?embed=dsh），按桥协议回 ack。
    const harnessPort = await freePort();
    let harness = null;
    const harnessHtml = `<!doctype html><html><body style="margin:0">
<iframe id="f" style="width:1400px;height:900px;border:0" src="${base}/?embed=dsh#/entries?entry=${encodeURIComponent(id)}"></iframe>
<script>
window.__dshPrompts = [];
window.addEventListener('message', function (e) {
  var d = e.data || {};
  if (d.source === 'nx-sk' && d.type === 'nx-sk:dsh:prompt') {
    window.__dshPrompts.push(d);
    e.source.postMessage({ source: 'dsh-nx-sk', type: 'nx-sk:dsh:ack', requestId: d.requestId, ok: true, sessionId: 's_mock', reused: false }, '*');
  }
});
</script></body></html>`;
    try {
      await new Promise((resolve) => {
        harness = http.createServer((_req, res) => {
          res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
          res.end(harnessHtml);
        });
        harness.listen(harnessPort, '127.0.0.1', resolve);
      });
      const page2 = await browser.newPage({ viewport: { width: 1440, height: 950 } });
      const errors2 = [];
      page2.on('pageerror', (e) => errors2.push(`pageerror: ${e.message}`));
      page2.on('console', (m) => { if (m.type() === 'error') errors2.push(m.text()); });
      await page2.goto(`http://127.0.0.1:${harnessPort}/`, { waitUntil: 'domcontentloaded' });
      const frame = page2.frameLocator('#f');
      const dshBtn = frame.locator('.source-field .src-composer-dsh');
      await dshBtn.waitFor({ timeout: 20_000 });
      // 任务 #199：按钮是纯图标（DeepSeek 鲸鱼 logo），不显示「交给 DSH」文字。
      assert.equal(((await dshBtn.textContent()) || '').trim(), '', '交给 DSH 按钮不应显示文字');
      assert.equal(await dshBtn.locator('svg').count(), 1, '交给 DSH 按钮应用 DeepSeek logo 当图标');
      assert.equal(await dshBtn.locator('svg').getAttribute('viewBox'), '0 0 23.16 17.04', '图标应是 DeepSeek 鲸鱼标');
      assert.equal(await dshBtn.getAttribute('aria-label'), '交给 DSH', '图标按钮保留 aria-label');
      const logoBox = await dshBtn.locator('svg').boundingBox();
      assert.ok(logoBox && logoBox.width > 8 && logoBox.height > 6, '鲸鱼图标应有可见尺寸');
      assert.ok(Math.abs(logoBox.width / logoBox.height - 23.16 / 17.04) < 0.1, '鲸鱼图标应保持原生比例');
      const dshInput = frame.locator('.src-composer-input');
      await dshInput.fill('把结算单整理进字段');
      await dshBtn.click();
      await page2.waitForFunction(() => (window.__dshPrompts || []).length === 1, null, { timeout: 20_000 });
      const prompt = await page2.evaluate(() => window.__dshPrompts[0]);
      assert.match(prompt.prompt, /nx-sk 字段业务场景「原始资料」/, 'DSH 提示词应带字段业务场景');
      assert.match(prompt.prompt, /把结算单整理进字段/, 'DSH 提示词应带本次任务');
      assert.ok(prompt.entryId, 'DSH 请求应带 entryId（同条目复用会话）');
      const src2 = await readSource(id);
      const dshTask = src2.items.find((x) => x.kind === 'task' && /把结算单整理进字段/.test(x.text || ''));
      assert.ok(dshTask, '交给 DSH 的任务应已入袋');
      await frame.locator('.src-composer-ack').filter({ hasText: '已交给 DSH' }).waitFor({ timeout: 10_000 });
      assert.deepEqual(errors2, [], `DSH 面板报错：${errors2.join(' | ')}`);
      await page2.close();
    } finally {
      if (harness) harness.close();
    }
  } catch (e) {
    throw new Error(`${e?.message || e}\n服务端日志:\n${log.join('')}`);
  } finally {
    if (browser) await browser.close();
    child.kill();
  }
});
