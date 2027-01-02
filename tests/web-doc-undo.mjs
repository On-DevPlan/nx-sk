// 文档视图的「删除 → 撤回」在**乱序**下也要回到原位（任务 #216 第三轮复审 P2-2 的面板级复核）。
//
// 纯函数单测（tests/unit/structure-tree.test.mjs）钉的是 removeBlock / restoreBlock 的锚点语义；
// 这里走真实面板：同一容器里删两块、按「先删的先撤」的顺序点撤回，断言结构顺序与值都原样回来。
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

test('web 文档 v3：容器内连删两块后乱序撤回，顺序与值都回到原位', { skip, timeout: 240_000 }, async () => {
  const { chromium } = await import('playwright-core');
  const home = await mkdtemp(join(tmpdir(), 'nx-sk-doc-undo-'));
  const port = 8240 + Math.floor(Math.random() * 19);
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

    const entry = await api('/api/entries', 'POST', { title: '容器乱序撤回', 'view-mode': 'doc' });
    const add = (body) => api(`/api/entries/${entry.id}/blocks`, 'POST', body).then((r) => r.added.key);
    await api(`/api/entries/${entry.id}/blocks`, 'POST', { key: 'sec', kind: 'container', layout: 'stack', title: '同一容器' });
    const kA = await add({ name: '甲', type: 'text', 'doc-style': 'p', value: '甲句', parent: 'sec' });
    const kB = await add({ name: '乙', type: 'text', 'doc-style': 'p', value: '乙句', parent: 'sec' });
    const kC = await add({ name: '丙', type: 'text', 'doc-style': 'p', value: '丙句', parent: 'sec' });

    // 容器里的顺序（只取这三块）
    const order = async () => {
      const e = await api(`/api/entries/${entry.id}`);
      return e.structure.filter((n) => n.kind === 'field' && [kA, kB, kC].includes(n.key))
        .sort((a, b) => a.sort - b.sort).map((n) => n.key);
    };
    assert.deepEqual(await order(), [kA, kB, kC], '初始顺序：甲 / 乙 / 丙');

    browser = await chromium.launch({ executablePath: CHROME, headless: true });
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto(`${base}/#/entries?entry=${entry.id}`, { waitUntil: 'networkidle' });
    await page.locator('.board-doc.doc-board').waitFor({ timeout: 15_000 });

    // 用块菜单「从本条目移除」删（这条路径给带「撤回」的 toast）；先删乙、再删丙
    const removeByMenu = async (key) => {
      await page.locator(`.doc-blk[data-block="${key}"]`).hover();
      await page.locator(`.doc-blk[data-block="${key}"] .doc-menu-btn`).click();
      await page.getByRole('menuitem', { name: '从本条目移除' }).click();
      await page.getByRole('button', { name: '移除', exact: true }).click();
      for (let i = 0; i < 100; i += 1) {
        if (!(await order()).includes(key)) return;
        await page.waitForTimeout(100);
      }
      throw new Error(`删除 ${key} 后结构里还有它`);
    };
    await removeByMenu(kB);
    await removeByMenu(kC);
    assert.deepEqual(await order(), [kA], '删完两块只剩甲');

    // 乱序撤回：**先**点乙那条 toast 的撤回（它不是最后一条），再点丙的
    const undoOf = (label) => page.locator('.toasts .toast.undoable').filter({ hasText: label }).locator('.toast-undo');
    await undoOf('已移除「乙」').waitFor({ timeout: 10_000 });
    await undoOf('已移除「乙」').click();
    for (let i = 0; i < 100; i += 1) {
      if ((await order()).length === 2) break;
      await page.waitForTimeout(100);
    }
    await undoOf('已移除「丙」').waitFor({ timeout: 10_000 });
    await undoOf('已移除「丙」').click();
    for (let i = 0; i < 100; i += 1) {
      if ((await order()).length === 3) break;
      await page.waitForTimeout(100);
    }

    assert.deepEqual(await order(), [kA, kB, kC], '乱序撤回后仍是 甲 / 乙 / 丙（旧实现会变成 甲 / 丙 / 乙）');
    const back = await api(`/api/entries/${entry.id}`);
    assert.equal(back.values[kB], '乙句', '乙的值原样回来');
    assert.equal(back.values[kC], '丙句', '丙的值原样回来');
    // 两块都还在容器里
    for (const k of [kA, kB, kC]) {
      assert.equal(back.structure.find((n) => n.key === k)?.parent, 'sec', `${k} 仍在容器里`);
    }
    await page.waitForFunction((keys) => keys.every((k) => !!document.querySelector(`.doc-blk[data-block="${k}"]`)), [kA, kB, kC], { timeout: 10_000 });
    assert.deepEqual(errors, [], `浏览器报错：${errors.join(' | ')}`);
  } catch (e) {
    throw new Error(`${e?.message || e}\n服务端日志:\n${log.join('')}`);
  } finally {
    if (browser) await browser.close();
    child.kill();
  }
});
