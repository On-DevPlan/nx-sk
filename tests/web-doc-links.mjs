// 任务 #218：文档模式的页面链接 / [[双链]] 占位 / 空格提问 / <nx-sk> 系统上下文包裹。
//
// 钉住：
//   ① 文档视图不显示内置「原始资料」（source）块；
//   ② @ 语法：输入 @ 自动搜索页面（resource.search scope=reference），选中后生成页面链接块
//      —— 底层是 reference 字段（docStyle=ref，值 { v:1, refs }），文字里的 @query 被移除；
//   ③ [[标题]]：输入即生成临时子条目（parent = 当前条目）；非 DSH 面板不给 DSH 按钮；
//   ④ 空块行首敲一次空格 → 提问框；回车把问题写成 source 的任务（带第 N 行附近的位置）；
//   ⑤ DSH 面板（iframe ?embed=dsh）：提问同时交给 DSH，[[双链]] 右侧有让 DSH 补全的按钮；
//      提示词里 source 场景 / 双链系统上下文包在 <nx-sk>...</nx-sk> 里，用户要求在块外。
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import http from 'node:http';
import test from 'node:test';
import { freePort } from './helpers.mjs';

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
async function havePlaywright() { try { await import('playwright-core'); return true; } catch { return false; } }
const skip = !(await havePlaywright()) ? 'playwright-core 未安装' : (chromePath() ? false : '本机没有 Chrome（用 NX_SK_CHROME 指定）');

function startServer(port, home) {
  const env = { ...process.env, NX_SK_HOME: home, NX_SK_STORE_DB: join(home, 'nxsk.db') };
  delete env.NX_SK_PASSPHRASE;
  const child = spawn(process.execPath, [BIN, 'serve', '--port', String(port), '--no-open'], {
    env, cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'],
  });
  const log = [];
  child.stdout.on('data', (c) => log.push(String(c)));
  child.stderr.on('data', (c) => log.push(String(c)));
  return { child, log };
}
async function waitUp(base) {
  for (let i = 0; i < 160; i += 1) {
    try { if ((await fetch(`${base}/api/bootstrap`)).ok) return; } catch { /* wait */ }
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

test('web 文档模式 #218：@ 页面链接 / [[双链]] 临时子条目 / 空格提问 / <nx-sk> 包裹', { skip, timeout: 240_000 }, async () => {
  const { chromium } = await import('playwright-core');
  const home = await mkdtemp(join(tmpdir(), 'nx-sk-doc-218-'));
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const { child, log } = startServer(port, home);
  let browser;
  let harness = null;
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

    // 被测的另一个页面（@ 搜索会命中它）
    const target = await api('/api/entries', 'POST', { title: '目标页面', desc: '要链接过去的页面' });
    const created = await api('/api/entries', 'POST', { title: '文档链接用例', 'view-mode': 'doc' });
    const id = created.id;
    const add = (body) => api(`/api/entries/${id}/blocks`, 'POST', body).then((r) => r.added.key);
    const k1 = await add({ name: '文本', type: 'text', 'doc-style': 'p', value: '第一段' });
    const k2 = await add({ name: '文本', type: 'text', 'doc-style': 'p', value: '' });
    const readEntry = () => api(`/api/entries/${encodeURIComponent(id)}`);
    const readSource = async () => {
      const got = await readEntry();
      const def = (got.entryFields || []).find((f) => f.type === 'source');
      assert.ok(def, '条目应自带 source 字段');
      return { key: def.key, items: got.values?.[def.key] || [] };
    };

    const page = await browser.newPage({ viewport: { width: 1440, height: 950 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto(`${base}/#/entries?entry=${encodeURIComponent(id)}`, { waitUntil: 'networkidle' });
    await page.locator('.board-doc.doc-board').waitFor({ timeout: 15_000 });

    // ① 文档视图里内置「原始资料」不再显示成块
    await page.waitForFunction(() => document.querySelectorAll('.board-doc .doc-blk').length === 2, null, { timeout: 10_000 });
    assert.equal(await page.locator('.board-doc .doc-blk[data-name="原始资料"]').count(), 0, 'source 在文档视图里应不可见');
    assert.equal(await page.locator('.board-doc .source-strip').count(), 0, 'source 资料条不应出现在文档视图');

    // ② @ 语法：输入 @ 自动出现搜索结果；选中 → 生成页面链接块（reference 字段，docStyle=ref）
    const in1 = page.locator(`.doc-blk[data-block="${k1}"] .doc-line-input`);
    await in1.click();
    await in1.press('End');
    await page.keyboard.type(' @目标');
    await page.locator('.doc-mention-menu').waitFor({ timeout: 10_000 });
    const hit = page.locator('.doc-mention-item').filter({ hasText: '目标页面' }).first();
    await hit.waitFor({ timeout: 10_000 });
    await hit.click();
    await page.waitForFunction(() => !!document.querySelector('.doc-blk[data-doc-style="ref"]'), null, { timeout: 10_000 });
    await waitUntil(async () => {
      const got = await readEntry();
      const def = (got.entryFields || []).find((f) => f.type === 'reference' && f.docStyle === 'ref');
      if (!def) return false;
      const refs = got.values?.[def.key]?.refs || [];
      return refs.includes(`nx-sk://entry/${target.id}`);
    }, 10_000, '页面链接块应以 reference 字段落盘');
    const gotAfterMention = await readEntry();
    assert.equal(String(gotAfterMention.values[k1] ?? ''), '第一段 ', '@query 应从文字块里移除');
    const refDef = gotAfterMention.entryFields.find((f) => f.type === 'reference' && f.docStyle === 'ref');
    assert.equal(refDef.docStyle, 'ref');
    // chip 解析出被链接页面的实时标题
    await page.waitForFunction(() => {
      const el = document.querySelector('.doc-ref-chip .doc-ref-title');
      return el && el.textContent === '目标页面';
    }, null, { timeout: 10_000 });
    // 点 chip = 打开被链接页面
    await page.locator('.doc-ref-chip .doc-ref-open').first().click();
    await page.waitForFunction((tid) => location.hash.includes(`entry=${tid}`), target.id, { timeout: 10_000 });
    await page.waitForFunction(() => (document.querySelector('.entry-title-input')?.value || '') === '目标页面', null, { timeout: 10_000 });
    // 回到原页面继续
    await page.goto(`${base}/#/entries?entry=${encodeURIComponent(id)}`, { waitUntil: 'networkidle' });
    await page.locator('.board-doc.doc-board').waitFor({ timeout: 15_000 });

    // ③ [[标题]]：输入即生成临时子条目（parent = 当前条目）
    const in2 = page.locator(`.doc-blk[data-block="${k2}"] .doc-line-input`);
    await in2.click();
    await page.keyboard.type('去补 [[占位页]] 的内容');
    // 列表接口不带 parent（SerializedEntry 没有父级），按标题拿到 id 再读详情验收父子关系。
    let childId = '';
    await waitUntil(async () => {
      const d = await api('/api/entries');
      const hit = (d.entries || []).find((e) => e.title === '占位页');
      childId = String(hit?.id || '');
      return !!childId;
    }, 15_000, '[[占位页]] 应创建临时子条目');
    const child = await api(`/api/entries/${encodeURIComponent(childId)}`);
    assert.equal(child.parent, id, '临时子条目的父级应是当前条目');
    const wiki = page.locator('.doc-wikilink-row .doc-wikilink[data-wikilink-title="占位页"]');
    await wiki.waitFor({ timeout: 10_000 });
    await waitUntil(() => wiki.locator('.doc-wikilink-open').isEnabled(), 10_000, '双链 chip 应可点开临时子条目');
    assert.equal(await wiki.locator('.doc-wikilink-dsh').count(), 0, '非 DSH 面板不显示让 DSH 补全的按钮');
    assert.equal(await page.locator('.doc-blk[data-block="' + k2 + '"] .doc-line-input').inputValue(), '去补 [[占位页]] 的内容');

    // ④ 空块行首敲一次空格 → 提问框；问题落进 source（带「第 N 行附近」）
    // 先等正文的草稿落盘：提问任务里的「附近内容」读的是草稿值，刷新后草稿来自服务端。
    await waitUntil(async () => String((await readEntry()).values?.[k2] ?? '') === '去补 [[占位页]] 的内容', 10_000, '双链段落落盘');
    const k3 = await add({ name: '文本', type: 'text', 'doc-style': 'p', value: '' });
    await page.reload({ waitUntil: 'networkidle' });
    await page.locator('.board-doc.doc-board').waitFor({ timeout: 15_000 });
    const in3 = page.locator(`.doc-blk[data-block="${k3}"] .doc-line-input`);
    await in3.click();
    await page.keyboard.press('Space');
    const ask = page.locator('.doc-ask-box');
    await ask.waitFor({ timeout: 10_000 });
    assert.equal(await in3.inputValue(), '', '空格不应写进正文');
    await ask.locator('.doc-ask-input').fill('这一段接下来该怎么写');
    await page.keyboard.press('Enter');
    await page.locator('.doc-ask-box').waitFor({ state: 'detached', timeout: 10_000 });
    let askTask = null;
    await waitUntil(async () => {
      const src = await readSource();
      askTask = (src.items || []).find((x) => x.kind === 'task' && /文档提问：这一段接下来该怎么写/.test(String(x.text || '')));
      return !!askTask;
    }, 10_000, '提问应写进 source 任务');
    assert.match(String(askTask.text), /文档第 \d+ 行附近（共 \d+ 行）/);
    assert.match(String(askTask.text), /附近内容：/);
    assert.equal(askTask.status, 'pending');

    assert.deepEqual(errors, [], `浏览器报错：${errors.join(' | ')}`);
    await page.close();

    // ⑤ DSH 面板（iframe ?embed=dsh）：[[双链]] 右侧出现 DSH 按钮；提问直接交给 DSH；
    //    <nx-sk> 包系统上下文，用户要求在块外。
    const harnessPort = await freePort();
    const harnessHtml = `<!doctype html><html><body style="margin:0">
<iframe id="f" style="width:1440px;height:940px;border:0" src="${base}/?embed=dsh#/entries?entry=${encodeURIComponent(id)}"></iframe>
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
    await frame.locator('.board-doc.doc-board').waitFor({ timeout: 20_000 });

    // 双链 chip 右侧的 DSH 按钮 → 提示词：系统上下文在 <nx-sk> 内、用户要求在块外
    const dshWiki = frame.locator('.doc-wikilink-row .doc-wikilink[data-wikilink-title="占位页"] .doc-wikilink-dsh');
    await dshWiki.waitFor({ timeout: 15_000 });
    await dshWiki.click();
    await page2.waitForFunction(() => (window.__dshPrompts || []).length === 1, null, { timeout: 20_000 });
    const wikiPrompt = await page2.evaluate(() => window.__dshPrompts[0].prompt);
    const wikiClose = wikiPrompt.indexOf('</nx-sk>');
    assert.ok(wikiPrompt.startsWith('<nx-sk>') && wikiClose > 0, '系统上下文应包在 <nx-sk> 里');
    assert.match(wikiPrompt.slice(0, wikiClose), /\[\[占位页\]\]/);
    assert.match(wikiPrompt.slice(wikiClose), /用户要求（优先于系统上下文）/);
    assert.match(wikiPrompt.slice(wikiClose), /占位页/);

    // 空块行首空格 → 提问框（DSH 版）→ 回车：入 source 且直接交给 DSH
    const in3b = frame.locator(`.doc-blk[data-block="${k3}"] .doc-line-input`);
    await in3b.click();
    await page2.keyboard.press('Space');
    await frame.locator('.doc-ask-box').waitFor({ timeout: 10_000 });
    const ask2 = frame.locator('.doc-ask-box');
    assert.equal(await ask2.locator('[data-dsh-send="doc-ask"]').count(), 1, 'DSH 面板里提问框应显示交给 DSH 的发送钮');
    await ask2.locator('.doc-ask-input').fill('请补全这个章节');
    await ask2.locator('.doc-ask-input').press('Enter');
    await page2.waitForFunction(() => (window.__dshPrompts || []).length === 2, null, { timeout: 20_000 });
    const askPrompt = await page2.evaluate(() => window.__dshPrompts[1].prompt);
    const askClose = askPrompt.indexOf('</nx-sk>');
    assert.ok(askPrompt.startsWith('<nx-sk>') && askClose > 0, 'source 场景应包在 <nx-sk> 里');
    assert.match(askPrompt.slice(0, askClose), /只有两种区块——任务（task）与附件（file）/, '块内应是 source 业务场景');
    assert.match(askPrompt.slice(askClose), /文档提问：请补全这个章节/, '用户问题应在 <nx-sk> 块外');
    assert.match(askPrompt.slice(askClose), /文档第 \d+ 行附近/);
    await waitUntil(async () => {
      const src = await readSource();
      return (src.items || []).some((x) => /文档提问：请补全这个章节/.test(String(x.text || '')));
    }, 10_000, 'DSH 面板里的提问也应写进 source');
    assert.deepEqual(errors2, [], `DSH 面板报错：${errors2.join(' | ')}`);
    await page2.close();
  } catch (e) {
    if (e && typeof e === 'object') e.message = `${e.message}\n服务端日志:\n${log.join('')}`;
    throw e;
  } finally {
    if (harness) harness.close();
    if (browser) await browser.close().catch(() => {});
    child.kill();
  }
});
