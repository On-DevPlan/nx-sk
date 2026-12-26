// 任务 #63：点击侧栏父目录行自动展开/折叠。
//
// 现场行为（改前）：点行只选中并打开条目，展开只能点左边的小三角或右键菜单——
// 用户反馈「点击父目录的时候自动展开」。改后：点有子条目的目录行 = 选中打开 + 展开/折叠
// 与 caret 同一套 toggle；搜索过滤时跳过（此时 expandedKeys 由搜索接管）。
//
// 钉四件事：
//   1. 点父目录行：子条目从可见变隐藏（折叠），且条目同时被打开（URL 带 entry=父 id）；
//   2. 再点同一行：子条目重新出现（展开），toggle 不粘连；
//   3. caret（展开箭头）仍是单次 toggle——点行收起后点 caret 应展开一次（若行点击
//      与 caret 各触发一遍就会互相抵消，这条守不回归）；
//   4. 叶子行点击不碰展开态：叶子行的可见性不因自己被点而变化。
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
const CHROME = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe'].find((p) => existsSync(p));
const skip = !CHROME ? '本机没有 Chrome（用 NX_SK_CHROME 指定）' : false;

function startServer(port, home) {
  const env = { ...process.env, NX_SK_HOME: home, NX_SK_STORE_DB: join(home, 'nxsk.db') };
  delete env.NX_SK_PASSPHRASE;
  const child = spawn(process.execPath, [BIN, 'serve', '--port', String(port), '--no-open'], { env, cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
  const log = [];
  child.stdout.on('data', (c) => log.push(String(c)));
  child.stderr.on('data', (c) => log.push(String(c)));
  return { child, log };
}

async function waitUp(base, tries = 200) {
  for (let i = 0; i < tries; i += 1) {
    try { const r = await fetch(`${base}/api/bootstrap`); if (r.ok) return; } catch { /* 还没起来 */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`服务没起来: ${base}`);
}

test('侧栏点父目录行自动展开/折叠：行点击 toggle、caret 单次 toggle、叶子行不碰展开态', { skip, timeout: 240_000 }, async () => {
  const { chromium } = await import('playwright-core');
  const home = await mkdtemp(join(tmpdir(), 'nx-sk-sbexpand-'));
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const { child, log } = startServer(port, home);
  let browser;
  try {
    await waitUp(base);
    const mk = async (title, parent) => {
      const res = await fetch(`${base}/api/entries`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ title, desc: `${title} 的说明`, ...(parent ? { parent } : {}) }),
      }).then((r) => r.json());
      assert.equal(res.ok, true, JSON.stringify(res));
      return res.data;
    };
    const parent = await mk('父目录甲', null);
    const kid = await mk('子条目乙', parent.id);
    const leaf = await mk('叶子丙', null);

    browser = await chromium.launch({ executablePath: CHROME, headless: true });
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto(`${base}/#/entries?entry=${encodeURIComponent(leaf.id)}`, { waitUntil: 'networkidle' });

    const row = (id) => page.locator(`.sb-tree .sb-row[data-entry-id="${id}"]`);
    const kidVisible = () => page.locator(`.sb-tree .sb-row[data-entry-id="${kid.id}"]`).count();
    // caret 是行 treenode 里第一列的 switcher
    const caretOf = (id) => page.locator(`.sb-tree .ant-tree-treenode:has(.sb-row[data-entry-id="${id}"]) .ant-tree-switcher`).first();

    // 首载默认展开所有有子条目的节点（既有口径）：子条目一开始可见。
    assert.equal(await kidVisible(), 1, '首载默认展开，子条目应可见');

    // ① 点父目录行：折叠（子条目消失）+ 条目同时被打开（URL 跳到父 id）。
    await row(parent.id).click();
    await page.waitForFunction(
      () => document.querySelectorAll('.sb-tree .sb-row[data-entry-id]').length > 0
        && document.querySelector('.sb-row[data-entry-id]') !== null,
      null,
      { timeout: 10_000 },
    );
    await page.waitForFunction((id) => !document.querySelector(`.sb-row[data-entry-id="${id}"]`), kid.id, { timeout: 10_000 });
    assert.equal(await kidVisible(), 0, '点父目录行应把该目录折叠（子条目从树里消失）');
    assert.match(page.url(), new RegExp(`entry=${parent.id}`), '点父目录行仍应打开该条目');

    // ② 再点同一行：重新展开（toggle 不粘连）。
    await row(parent.id).click();
    await page.waitForFunction((id) => document.querySelector(`.sb-row[data-entry-id="${id}"]`) !== null, kid.id, { timeout: 10_000 });
    assert.equal(await kidVisible(), 1, '再点父目录行应重新展开');

    // ③ caret 单次 toggle：点行收起后，点 caret 应展开（行点击与 caret 各触发一遍会互相抵消）。
    // caret 点击前留一拍：无间隙的连续合成点击会被 rc-tree 的重渲染吞掉（真人手速不会这么快）。
    await row(parent.id).click();
    await page.waitForFunction((id) => !document.querySelector(`.sb-row[data-entry-id="${id}"]`), kid.id, { timeout: 10_000 });
    await page.waitForTimeout(300);
    await caretOf(parent.id).click();
    await page.waitForFunction((id) => document.querySelector(`.sb-row[data-entry-id="${id}"]`) !== null, kid.id, { timeout: 10_000 });
    assert.equal(await kidVisible(), 1, 'caret 仍应是单次 toggle（点行收起后点 caret 展开）');

    // ④ 叶子行点击不碰展开态：点叶子丙只是打开条目，父目录的展开不受影响。
    await row(leaf.id).click();
    await page.waitForFunction((id) => !document.querySelector(`.sb-row[data-entry-id="${id}"]`) === false, kid.id, { timeout: 10_000 });
    await page.waitForTimeout(150);
    assert.equal(await kidVisible(), 1, '点叶子行不该影响任何目录的展开态');
    assert.match(page.url(), new RegExp(`entry=${leaf.id}`), '点叶子行打开该条目');

    assert.deepEqual(errors, [], `浏览器报错：${errors.join(' | ')}`);
  } catch (e) {
    throw new Error(`${e?.message || e}\n服务端日志:\n${log.join('')}`);
  } finally {
    if (browser) await browser.close();
    child.kill();
  }
});
