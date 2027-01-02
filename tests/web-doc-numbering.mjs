// 文档视图的 ol 序号标签 vs 卡片合并块里**浏览器渲染出的**序号（任务 #216 第三轮复审）。
//
// 为什么必须在这一层测：docBlocksToMarkdown 与 docOrderedNumbers 各自内部自洽，
// 纯函数对拍永远显示「一致」；分叉出现在「渲染后的 <ol> 起点」与「文档视图标的号」之间，
// 评审两次都是在真实渲染里抓到的（分割线、空 quick）。这条把那些场景钉成回归。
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
const CHROME = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe'].find((p) => existsSync(p));
const skip = !CHROME ? '本机没有 Chrome（用 NX_SK_CHROME 指定）' : false;

async function waitUp(base) {
  for (let i = 0; i < 160; i += 1) {
    try { const r = await fetch(`${base}/api/bootstrap`); if (r.ok) return; } catch { /* up soon */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`服务没起来: ${base}`);
}

test('web 文档 v3：有序列表序号在文档视图与卡片渲染之间一致（分割线 / 缩进子列表 / 非文档字段）', { skip, timeout: 240_000 }, async () => {
  const { chromium } = await import('playwright-core');
  const home = await mkdtemp(join(tmpdir(), 'nx-sk-doc-num-'));
  const port = 8260 + Math.floor(Math.random() * 19);
  const base = `http://127.0.0.1:${port}`;
  const env = { ...process.env, NX_SK_HOME: home, NX_SK_STORE_DB: join(home, 'nxsk.db') };
  delete env.NX_SK_PASSPHRASE;
  const child = spawn(process.execPath, [BIN, 'serve', '--port', String(port), '--no-open'], { env, cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
  const log = [];
  child.stdout.on('data', (x) => log.push(String(x)));
  child.stderr.on('data', (x) => log.push(String(x)));
  let browser;
  try {
    await waitUp(base);
    const api = (p, method = 'GET', body) => fetch(`${base}${p}`, {
      method, headers: body ? { 'content-type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined,
    }).then(async (r) => { const j = await r.json(); if (!j.ok) throw new Error(`${method} ${p}: ${j.error}`); return j.data; });

    const entry = await api('/api/entries', 'POST', { title: '序号一致性', 'view-mode': 'doc' });
    const add = (body) => api(`/api/entries/${entry.id}/blocks`, 'POST', body).then((r) => r.added.key);
    // 甲 / 分割线 / 乙：分割线两侧各自从 1 起
    const kA = await add({ name: '有序 甲', type: 'text', 'doc-style': 'ol', value: '甲' });
    await add({ name: '分割线', type: 'text', 'doc-style': 'divider' });
    const kB = await add({ name: '有序 乙', type: 'text', 'doc-style': 'ol', value: '乙' });
    // 乙 / 丙 / 子(ul 缩进 1) / 丁 / 戊：乙丙丁戊是**同一个** ol（缩进子列表不打断父级），
    // 所以分别是 1 / 2 / - / 3 / 4——只有分割线与 quick 才把它切成新的一段。
    const kC = await add({ name: '有序 丙', type: 'text', 'doc-style': 'ol', value: '丙' });
    await add({ name: '无序 子', type: 'text', 'doc-style': 'ul', value: '子', 'doc-indent': 1 });
    const kD = await add({ name: '有序 丁', type: 'text', 'doc-style': 'ol', value: '丁' });
    // 戊 / 空 quick / 己：非文档字段是硬边界（空值也算），己 = 1
    const kE = await add({ name: '有序 戊', type: 'text', 'doc-style': 'ol', value: '戊' });
    await add({ name: '空的快速响应', type: 'quick' });
    const kF = await add({ name: '有序 己', type: 'text', 'doc-style': 'ol', value: '己' });

    browser = await chromium.launch({ executablePath: CHROME, headless: true });
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

    // ① 文档视图：每个 ol 块的序号标签
    await page.goto(`${base}/#/entries?entry=${entry.id}`, { waitUntil: 'networkidle' });
    await page.locator('.board-doc.doc-board').waitFor({ timeout: 15_000 });
    const docNums = await page.evaluate(() => Object.fromEntries(
      [...document.querySelectorAll('.board-doc .doc-blk[data-doc-style="ol"]')]
        .map((b) => [b.getAttribute('data-block'), Number(b.getAttribute('data-doc-num'))]),
    ));
    // 甲 被分割线切开 → 1；乙丙丁戊同一段 → 1/2/3/4（缩进的 ul 子项不打断）；
    // quick 之后 己 重新起 → 1。
    assert.deepEqual(docNums, { [kA]: 1, [kB]: 1, [kC]: 2, [kD]: 3, [kE]: 4, [kF]: 1 },
      `文档视图序号：分割线断开、缩进子列表不断开、quick 断开（实际 ${JSON.stringify(docNums)}）`);

    // ② 卡片视图：读**浏览器渲染后**的 ol 起点与项序，换算每个块显示的号
    await api(`/api/entries/${entry.id}`, 'PATCH', { 'view-mode': 'card' });
    await page.reload({ waitUntil: 'networkidle' });
    await page.locator('.board-tree').waitFor({ timeout: 15_000 });
    await page.waitForFunction(() => !!document.querySelector('.doc-merged ol li'), null, { timeout: 10_000 });
    const cardNums = await page.evaluate(() => {
      const out = {};
      // 文本块的首字就是它的标号锚点（甲 / 乙 / 丙 / 丁 / 戊 / 己）
      const labelOf = (li) => (li.textContent || '').trim().slice(0, 1);
      for (const ol of document.querySelectorAll('.doc-merged ol')) {
        const start = Number(ol.getAttribute('start') || 1);
        [...ol.children].forEach((li, i) => {
          if (li.tagName !== 'LI') return;
          out[labelOf(li)] = start + i;
        });
      }
      return out;
    });
    const cardOf = { 甲: cardNums['甲'], 乙: cardNums['乙'], 丙: cardNums['丙'], 丁: cardNums['丁'], 戊: cardNums['戊'], 己: cardNums['己'] };
    const docOf = { 甲: docNums[kA], 乙: docNums[kB], 丙: docNums[kC], 丁: docNums[kD], 戊: docNums[kE], 己: docNums[kF] };
    assert.deepEqual(cardOf, docOf,
      `文档视图与卡片渲染的序号必须一致（文档 ${JSON.stringify(docOf)} / 卡片 ${JSON.stringify(cardOf)}）`);
    assert.deepEqual(cardOf, { 甲: 1, 乙: 1, 丙: 2, 丁: 3, 戊: 4, 己: 1 }, '两侧都应 1/1/2/3/4/1');
    // 顺带钉住：分割线把列表切开 → 卡片里出现两个 ol
    assert.equal(await page.locator('.board-tree .doc-merged ol').count() >= 2, true, '分割线与 quick 应把列表切成多段');
    assert.deepEqual(errors, [], `浏览器报错：${errors.join(' | ')}`);
  } catch (e) {
    throw new Error(`${e?.message || e}\n服务端日志:\n${log.join('')}`);
  } finally {
    if (browser) await browser.close();
    child.kill();
  }
});
