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

test('卡片视图：嵌套有序列表渲染成真嵌套；容器内多行粘贴留在容器且默认名唯一', { skip, timeout: 180_000 }, async () => {
  const { chromium } = await import('playwright-core');
  const home = await mkdtemp(join(tmpdir(), 'nx-sk-doc-nest-'));
  const port = 8200 + Math.floor(Math.random() * 19);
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

    const entry = await api('/api/entries', 'POST', { title: '嵌套与粘贴', 'view-mode': 'doc' });
    await api(`/api/entries/${entry.id}/blocks`, 'POST', { key: 'sec', kind: 'container', layout: 'stack', title: '粘贴目标容器' });
    const add = (body) => api(`/api/entries/${entry.id}/blocks`, 'POST', body).then((r) => r.added.key);
    // 空块放进容器：多行粘贴的目标（第一行被它吸收，其余行要留在同一个容器里）
    const p0 = await add({ name: '粘在此处', type: 'text', 'doc-style': 'p' });
    await api(`/api/entries/${entry.id}/blocks/move`, 'POST', { key: p0, to: 'sec' });
    // 有序列表：顶层 甲 / 乙 / 丙，缩进一级 子一 / 子二
    await add({ name: '有序 甲', type: 'text', 'doc-style': 'ol', value: '甲' });
    await add({ name: '有序 乙', type: 'text', 'doc-style': 'ol', value: '乙' });
    await add({ name: '有序 子一', type: 'text', 'doc-style': 'ol', value: '子一', 'doc-indent': 1 });
    await add({ name: '有序 子二', type: 'text', 'doc-style': 'ol', value: '子二', 'doc-indent': 1 });
    await add({ name: '有序 丙', type: 'text', 'doc-style': 'ol', value: '丙' });

    browser = await chromium.launch({ executablePath: CHROME, headless: true });
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

    await page.goto(`${base}/#/entries?entry=${entry.id}`, { waitUntil: 'networkidle' });
    await page.locator('.board-doc').waitFor({ timeout: 15_000 });
    await page.locator(`.doc-blk[data-block="${p0}"] .doc-line-input`).click();
    await page.locator(`.doc-blk[data-block="${p0}"] .doc-line-input`).evaluate((el) => {
      const dt = new DataTransfer();
      dt.setData('text/plain', '第一行\n第二行\n第三行');
      el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    });
    const parentsOf = async () => {
      const e = await api(`/api/entries/${entry.id}`);
      return Object.fromEntries(Object.entries(e.values).map(([k, v]) => [String(v), e.structure.find((n) => n.key === k)?.parent ?? null]));
    };
    // 第一行被当前块吸收，另两行新建；三行都必须在容器里（旧实现第 3 行会掉到根上）
    for (let i = 0; i < 100; i += 1) {
      const m = await parentsOf();
      if (m['第一行'] !== undefined && m['第三行'] !== undefined) break;
      await page.waitForTimeout(150);
    }
    const parents = await parentsOf();
    assert.equal(parents['第一行'], 'sec', '第一行留在容器');
    assert.equal(parents['第二行'], 'sec', '第二行留在容器');
    assert.equal(parents['第三行'], 'sec', '第三行也要留在容器（循环快照拿不到锚点时由服务端按 before 继承）');
    const pastedEntry = await api(`/api/entries/${entry.id}`);
    const labels = pastedEntry.entryFields
      .filter((f) => ['第一行', '第二行', '第三行'].includes(String(pastedEntry.values[f.key])))
      .map((f) => f.label);
    assert.equal(new Set(labels).size, labels.length, `粘贴出来的默认名不应重复（得到 ${labels.join(' / ')}）`);

    // 卡片视图：合并 md 里的嵌套有序列表要渲染成 <ol> 套 <ol>，不能是一张平表
    await api(`/api/entries/${entry.id}`, 'PATCH', { 'view-mode': 'card' });
    await page.reload({ waitUntil: 'networkidle' });
    await page.locator('.board-tree').waitFor({ timeout: 15_000 });
    await page.waitForFunction(() => !!document.querySelector('.doc-merged ol'), null, { timeout: 10_000 });
    const ol = await page.evaluate(() => {
      // 卡片里可能有多个合并块（容器那段是 p）：取含 ol 的那一个。
      const root = [...document.querySelectorAll('.doc-merged')].find((m) => m.querySelector('ol'));
      const top = root?.querySelector('ol');
      const nested = root?.querySelector('ol ol');
      return {
        top: top ? top.children.length : 0, nested: !!nested,
        nestedItems: nested ? nested.children.length : 0,
        text: root?.querySelector('.doc-merged-body')?.textContent || '',
      };
    });
    assert.ok(ol.nested, `嵌套有序列表应渲染成 <ol> 套 <ol>（实际：${JSON.stringify(ol)}）`);
    assert.equal(ol.top, 3, '顶层 3 项（序号按层各自计）');
    assert.equal(ol.nestedItems, 2, '子层 2 项');
    assert.deepEqual(errors, [], `浏览器报错：${errors.join(' | ')}`);
  } catch (e) {
    throw new Error(`${e?.message || e}\n服务端日志:\n${log.join('')}`);
  } finally {
    if (browser) await browser.close();
    child.kill();
  }
});
