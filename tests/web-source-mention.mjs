// 任务 #200：source 任务输入框的 @ 提及（当前条目里的 file 字段）。
//
// 钉六件事：
//   1. 输入 @ 弹出当前条目的 file 字段清单（字段名 + 短介绍：字段 key + 附件名），不含 source 自己；
//   2. 输入关键字过滤，Enter / 点击选中 → 正文里出现一颗提及胶囊（嵌在 contenteditable 里）；
//   3. 发送后任务原文里是可解析的 `@[标签](nx-sk://field/<entryId>/<key>)` token；
//   4. 领取任务时（task list）转成纯文本并携带 file 字段的短介绍（标签、key、附件名）；
//   5. 面板任务面板显示 / 复制 / 执行也走同一份纯文本展开；
//   6. Peek 左栏共用同一台输入组件，@ 菜单同样可用。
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

test('source @ 提及：file 字段菜单 → 胶囊 → 落盘 token → 领取时转纯文本带短介绍', { skip, timeout: 300_000 }, async () => {
  const { chromium } = await import('playwright-core');
  const home = await mkdtemp(join(tmpdir(), 'nx-sk-src-mention-'));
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
    const created = await api('/api/entries', 'POST', { title: '提及用例', desc: 'source @ file' });
    const id = created.id;
    const fResume = await api(`/api/entries/${id}/fields`, 'POST', { name: '简历', type: 'file' });
    const fCert = await api(`/api/entries/${id}/fields`, 'POST', { name: '证书', type: 'file' });
    const resumeKey = String(fResume.addedField?.key || '');
    const certKey = String(fCert.addedField?.key || '');
    assert.ok(resumeKey && certKey && resumeKey !== certKey);

    const up1 = await api('/api/files', 'POST', {
      content: Buffer.from('resume one').toString('base64'), name: '张三-简历.pdf',
    });
    const up2 = await api('/api/files', 'POST', {
      content: Buffer.from('resume two').toString('base64'), name: '张三-简历-旧.pdf',
    });
    await api(`/api/entries/${id}`, 'PATCH', { set: { 简历: [up1.id, up2.id] } });

    browser = await chromium.launch({ executablePath: chromePath(), headless: true });
    const page = await browser.newPage({ viewport: { width: 1440, height: 950 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto(`${base}/#/entries?entry=${encodeURIComponent(id)}`, { waitUntil: 'networkidle' });
    const composer = page.locator('.source-field .src-composer').first();
    await composer.waitFor({ timeout: 15_000 });
    const input = composer.locator('.src-composer-input');
    await input.waitFor({ timeout: 10_000 });

    // ① 输入 @：弹出当前条目的 file 字段清单（简历 / 证书），带短介绍（key + 附件名）。
    await input.click();
    await page.keyboard.type('把');
    await page.keyboard.type('@');
    const menu = page.locator('.src-mention-menu');
    await menu.waitFor({ state: 'visible', timeout: 5_000 });
    const items = menu.locator('.src-mention-item');
    await page.waitForFunction(() => document.querySelectorAll('.src-mention-menu .src-mention-item').length === 2, null, { timeout: 5_000 });
    assert.equal(await items.count(), 2, '只列当前条目的 file 字段（source / text 字段不掺进来）');
    const menuTexts = await items.allInnerTexts();
    assert.ok(menuTexts.some((t) => /@简历/.test(t) && /张三-简历\.pdf/.test(t) && new RegExp(resumeKey).test(t)), `简历项应带字段名 + 短介绍：${menuTexts.join(' | ')}`);
    assert.ok(menuTexts.some((t) => /@证书/.test(t) && /暂无附件/.test(t)), `证书项应显示暂无附件：${menuTexts.join(' | ')}`);
    // 菜单不被卡片 overflow 裁掉：portal 到 body 且落在视口内
    const menuGeo = await menu.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return {
        parentIsBody: el.parentElement === document.body,
        inViewport: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight,
      };
    });
    assert.deepEqual(menuGeo, { parentIsBody: true, inViewport: true });

    // ② 输入关键字过滤（简 → 只剩 简历），Enter 选中 → 正文里出现提及胶囊。
    await page.keyboard.type('简');
    await page.waitForFunction(() => {
      const list = [...document.querySelectorAll('.src-mention-menu .src-mention-item')];
      return list.length === 1 && /@简历/.test(list[0].textContent || '');
    }, null, { timeout: 5_000 });
    await page.keyboard.press('Enter');
    const mentionChip = input.locator('.src-chip-wrap.mention .src-chip.mention');
    await mentionChip.waitFor({ timeout: 5_000 });
    assert.match(await mentionChip.innerText(), /@简历/);
    await page.locator('.src-mention-menu').waitFor({ state: 'detached', timeout: 5_000 });
    assert.equal(await input.locator('[data-src-mention]').count(), 1, '提及胶囊应嵌在正文 contenteditable 里');

    // ②b 提及胶囊悬浮预览：显示 @标签 + 短介绍（附件名）。
    await mentionChip.hover();
    const pop = page.locator('.src-chip-pop');
    await pop.waitFor({ state: 'visible', timeout: 5_000 });
    const popText = await pop.innerText();
    assert.match(popText, /@简历/);
    assert.match(popText, /张三-简历\.pdf/);
    await page.mouse.move(5, 5);

    // ③ 继续打字 + 第二个提及（点击选中 证书）。
    await page.keyboard.type(' 和 ');
    await page.keyboard.type('@');
    await menu.waitFor({ state: 'visible', timeout: 5_000 });
    await menu.locator('.src-mention-item').filter({ hasText: '@证书' }).click();
    await input.locator('[data-src-mention]').nth(1).waitFor({ timeout: 5_000 });
    await page.keyboard.type(' 一起整理');
    const domMentions = await input.locator('[data-src-mention]').evaluateAll((els) => els.map((el) => el.getAttribute('data-src-mention')));
    assert.equal(domMentions.length, 2);
    assert.equal(domMentions[0], `@[简历](nx-sk://field/${id}/${resumeKey})`);
    assert.equal(domMentions[1], `@[证书](nx-sk://field/${id}/${certKey})`);

    // ④ 发送：任务原文落盘为 token（不是纯文本短介绍，也不是胶囊文件名）；改名成待领取任务。
    await input.press('Enter');
    await page.waitForFunction(() => /已入袋/.test(document.querySelector('.src-composer-ack')?.textContent || ''), null, { timeout: 10_000 });
    await page.waitForTimeout(300);
    const src = await readSource(id);
    const task = src.items.find((x) => x.kind === 'task');
    assert.ok(task, '应入袋一条任务');
    assert.ok(task.text.includes(`@[简历](nx-sk://field/${id}/${resumeKey})`), `任务原文应保留可解析 token：${task.text}`);
    assert.ok(task.text.includes(`@[证书](nx-sk://field/${id}/${certKey})`), `任务原文应保留第二个 token：${task.text}`);
    assert.ok(task.text.includes('一起整理'));
    assert.ok(!/@简历（file 字段/.test(task.text), '落盘原文不提前展开成纯文本');
    assert.ok(!String(task.name).includes('nx-sk://'), '任务标题不露 locator');
    assert.match(String(task.name), /@简历/);

    // ⑤ 领取任务（task list）：转成纯文本，携带 file 字段短介绍（key + 附件名 / 暂无附件）。
    const listed = await api(`/api/tasks?entry=${encodeURIComponent(id)}`);
    assert.equal(listed.count, 1);
    const view = listed.tasks[0];
    for (const s of [view.command, view.text]) {
      assert.ok(!s.includes('nx-sk://field/'), `领取输出不应露 locator：${s}`);
      assert.ok(!s.includes('@['), `领取输出不应露 token 标记：${s}`);
      assert.match(s, new RegExp(`@简历（file 字段 ${resumeKey}，附件：张三-简历\\.pdf、张三-简历-旧\\.pdf）`));
      assert.match(s, new RegExp(`@证书（file 字段 ${certKey}，暂无附件）`));
    }
    const prompted = await api(`/api/tasks?entry=${encodeURIComponent(id)}&prompt=true`);
    assert.match(String(prompted.prompt || ''), /@简历（file 字段/, '--prompt 输出也应展开提及');

    // ⑥ 面板任务面板显示 / 复制也是纯文本（不是 locator token）。
    await composer.locator('.source-strip').click();
    await page.locator('.source-drawer .source-item').filter({ hasText: '一起整理' }).first().waitFor({ timeout: 10_000 });
    await page.locator('.source-drawer .source-item').filter({ hasText: '一起整理' }).first().click();
    await page.locator('.cmd-panel-md').waitFor({ timeout: 10_000 });
    const panelText = await page.locator('.cmd-panel-md').innerText();
    assert.ok(!panelText.includes('nx-sk://field/'), `任务面板不应露 locator：${panelText}`);
    assert.match(panelText, /@简历（file 字段/);
    assert.match(panelText, /张三-简历\.pdf/);
    assert.match(panelText, /@证书（file 字段/);

    // ⑦ Peek 左栏共用同一台输入组件：@ 菜单同样能打开（这里只看清单，Esc 收起不发送）。
    const paneInput = page.locator('.source-drawer .source-paste .src-composer-input');
    await paneInput.waitFor({ timeout: 5_000 });
    await paneInput.click();
    await page.keyboard.type('@');
    await menu.waitFor({ state: 'visible', timeout: 5_000 });
    assert.equal(await menu.locator('.src-mention-item').count(), 2, 'Peek 左栏 @ 也列出同一批 file 字段');
    await page.keyboard.press('Escape');
    await menu.waitFor({ state: 'detached', timeout: 5_000 });
    await page.keyboard.press('Escape');
    await page.locator('.source-drawer').waitFor({ state: 'detached', timeout: 5_000 });

    assert.deepEqual(errors, [], `浏览器报错：${errors.join(' | ')}`);
  } catch (e) {
    throw new Error(`${e?.message || e}\n服务端日志:\n${log.join('')}`);
  } finally {
    if (browser) await browser.close();
    child.kill();
  }
});
