// 文档视图是线性阅读：分组（容器）只在卡片视图显示；doc 把子块提到正文，不出现 group 面板/标题。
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

test('doc 视图不渲染 group/容器，只保留子字段；card 视图仍显示分组', { skip, timeout: 180_000 }, async () => {
  const { chromium } = await import('playwright-core');
  const home = await mkdtemp(join(tmpdir(), 'nx-sk-doc-group-'));
  const port = 8180 + Math.floor(Math.random() * 19);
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

    const entry = await api('/api/entries', 'POST', { title: '分组文档', 'view-mode': 'doc' });
    await api(`/api/entries/${entry.id}/blocks`, 'POST', { key: 'sec', kind: 'container', layout: 'stack', title: '这一组只在卡片视图出现' });
    // v16：字段 key 由系统生成；测试按名称（a/b）认块。
    for (const name of ['a', 'b']) {
      const res = await api(`/api/entries/${entry.id}/blocks`, 'POST', { name, type: 'text' });
      await api(`/api/entries/${entry.id}/blocks/move`, 'POST', { key: res.added.key, to: 'sec' });
    }
    await api(`/api/entries/${entry.id}`, 'PATCH', { set: { a: 'alpha', b: 'beta' } });

    browser = await chromium.launch({ executablePath: CHROME, headless: true });
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

    await page.goto(`${base}/#/entries?entry=${entry.id}`, { waitUntil: 'networkidle' });
    await page.locator('.board-doc').waitFor({ timeout: 15_000 });
    assert.equal(await page.locator('.board-doc .panel').count(), 0, 'doc 不应渲染 group 容器');
    assert.equal(await page.locator('.board-doc [data-name="a"]').count(), 1);
    assert.equal(await page.locator('.board-doc [data-name="b"]').count(), 1);
    assert.equal((await page.locator('.board-doc').innerText()).includes('这一组只在卡片视图出现'), false, 'doc 不应出现分组标题');

    await api(`/api/entries/${entry.id}`, 'PATCH', { 'view-mode': 'card' });
    await page.reload({ waitUntil: 'networkidle' });
    await page.locator('.board-tree').waitFor({ timeout: 15_000 });
    assert.ok(await page.locator('.board-tree .panel').count() >= 1, 'card 应保留分组容器');
    assert.ok((await page.locator('.board-tree').innerText()).includes('这一组只在卡片视图出现'), 'card 应显示分组标题');
    assert.deepEqual(errors, [], `浏览器报错：${errors.join(' | ')}`);
  } catch (e) {
    throw new Error(`${e?.message || e}\n服务端日志:\n${log.join('')}`);
  } finally {
    if (browser) await browser.close();
    child.kill();
  }
});
