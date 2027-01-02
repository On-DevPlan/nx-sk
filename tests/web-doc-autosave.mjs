// 文档模式默认自动保存 + 对齐 + 乐观加块（任务 #217 的三条 owner 反馈）。
//
// 钉住：
//   ① 默认直接落盘：文档模式打字全程不出现「N 处改动未保存」条；停手后值自动进服务端、
//      刷新还在；设置项 autoSaveFields=false 也不影响文档模式（恒自动保存）。
//   ② 只有保存失败 / 断网才提示「未保存」：PATCH 500 → 「未保存 · 保存失败」+ 重试；
//      断网 → 「未保存 · 失去连接」，恢复联网自动重试落库。
//   ③ 对齐：末尾「+ 添加块」的 + 与块沟槽的 + 同 x；「添加块」文字 / 标题 / 块正文同一条左基线。
//   ④ 乐观加块：Enter 后新块立刻出现并聚焦（不等 POST 往返），紧接着打的字落进新块不丢。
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

async function withPanel(prefix, fn) {
  const { chromium } = await import('playwright-core');
  const home = await mkdtemp(join(tmpdir(), prefix));
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const { child, log } = startServer(port, home);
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
  try {
    await waitUp(base);
    browser = await chromium.launch({ executablePath: chromePath(), headless: true });
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => {
      // 故意注入的 500 / 断网会让浏览器打一条资源加载日志，不算页面错误。
      if (m.type() === 'error' && !/Failed to load resource/i.test(m.text())) errors.push(m.text());
    });
    await fn({ page, api, base, errors });
    assert.deepEqual(errors, [], `浏览器报错：${errors.join(' | ')}`);
  } catch (e) {
    if (!log.length) throw e;
    throw new Error(`${e?.message || e}\n服务端日志:\n${log.join('')}`);
  } finally {
    if (browser) await browser.close().catch(() => {});
    child.kill();
  }
}

test('web 文档模式 #217：默认自动保存不常驻「未保存」、失败/断网才提示；对齐；乐观加块不丢字', { skip, timeout: 240_000 }, async () => {
  await withPanel('nx-sk-doc-217-', async ({ page, api, base }) => {
    // 即使把设置里的 autoSaveFields 关掉，文档模式也恒自动保存
    await api('/api/settings', 'PATCH', { set: { autoSaveFields: false } });
    const created = await api('/api/entries', 'POST', { title: '文档自动保存', 'view-mode': 'doc' });
    const id = created.id;
    const add = (body) => api(`/api/entries/${id}/blocks`, 'POST', body).then((r) => r.added.key);
    const k1 = await add({ name: '文本', type: 'text', 'doc-style': 'p', value: '第一段' });
    const k2 = await add({ name: '文本', type: 'text', 'doc-style': 'p', value: '第二段' });

    await page.goto(`${base}/#/entries?entry=${encodeURIComponent(id)}`, { waitUntil: 'networkidle' });
    await page.locator('.board-doc.doc-board').waitFor({ timeout: 15_000 });

    // ① 默认直接落盘：打字过程 + 停手后都不出现「未保存」条；值自己进服务端；刷新还在
    const input1 = page.locator(`.doc-blk[data-block="${k1}"] .doc-line-input`);
    await input1.click();
    await page.keyboard.type(' 自动保存');
    let sawBar = false;
    for (let i = 0; i < 18; i += 1) {
      if (await page.locator('.entry-dirty-bar').count()) sawBar = true;
      await page.waitForTimeout(100);
    }
    assert.equal(sawBar, false, '自动保存模式下不该常驻「未保存」提示条');
    await waitUntil(async () => (await api(`/api/entries/${id}`)).values[k1] === '第一段 自动保存', 10_000, '停手后自动落库');
    assert.equal(await page.locator('.entry-dirty-bar').count(), 0, '落库后仍无提示条');
    await page.reload({ waitUntil: 'networkidle' });
    await page.locator('.board-doc.doc-board').waitFor({ timeout: 15_000 });
    assert.equal(await page.locator(`.doc-blk[data-block="${k1}"] .doc-line-input`).inputValue(), '第一段 自动保存', '刷新后值还在');

    // ② 对齐：末尾 + 与块沟槽 + 同 x；「添加块」文字与块正文同 x；标题与块正文同一条左基线
    const geo = await page.evaluate(() => {
      const box = (el) => { const b = el.getBoundingClientRect(); return { x: b.x, w: b.width }; };
      const plus = document.querySelector('.board-doc .doc-gutter .doc-plus');
      const addPlus = document.querySelector('.board-doc .doc-add-plus');
      const addLabel = document.querySelector('.board-doc .doc-add-label');
      const body = document.querySelector('.board-doc .doc-block-body');
      const line = document.querySelector('.board-doc .doc-line-input');
      const title = document.querySelector('.entry-doc .entry-title-input');
      return {
        gutterPlus: box(plus), addPlus: box(addPlus), addLabel: box(addLabel),
        body: box(body), line: box(line), title: box(title),
        linePad: parseFloat(getComputedStyle(line).paddingLeft || '0'),
      };
    });
    assert.ok(Math.abs((geo.gutterPlus.x + geo.gutterPlus.w / 2) - (geo.addPlus.x + geo.addPlus.w / 2)) <= 1,
      `末尾 + 应与沟槽 + 对齐：${geo.gutterPlus.x}+${geo.gutterPlus.w} vs ${geo.addPlus.x}+${geo.addPlus.w}`);
    assert.ok(Math.abs(geo.addLabel.x - geo.body.x) <= 1, `「添加块」文字应与正文列对齐：${geo.addLabel.x} vs ${geo.body.x}`);
    assert.ok(Math.abs(geo.title.x - (geo.body.x + geo.linePad)) <= 1,
      `标题应与正文左基线一致：${geo.title.x} vs ${geo.body.x + geo.linePad}`);

    // ③ 乐观加块：POST 被拖慢 600ms 时 Enter 仍立刻出新块并聚焦；紧接着打的字落进新块、不丢
    let releasePost = null;
    const postResponse = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().includes(`/api/entries/${id}/blocks`), { timeout: 10_000 });
    await page.route(`**/api/entries/${id}/blocks`, async (route) => {
      if (route.request().method() === 'POST') {
        await new Promise((r) => { releasePost = r; });
      }
      await route.continue().catch(() => {});
    });
    const k2Input = page.locator(`.doc-blk[data-block="${k2}"] .doc-line-input`);
    await k2Input.click();
    await k2Input.press('End');
    await page.keyboard.press('Enter');
    // 不等响应：300ms 内新块已在 DOM 里且拿下焦点。
    // 任务 #218 起文档视图不再渲染内置「原始资料」，可见块 = k1 / k2 / 新块 共 3 块。
    await page.waitForFunction(() => document.querySelectorAll('.board-doc .doc-blk').length === 3, null, { timeout: 300 });
    await page.keyboard.type('后半句XYZ', { delay: 10 });
    const valuesNow = await page.locator('.board-doc .doc-line-input').evaluateAll((els) => els.map((e) => e.value));
    assert.ok(valuesNow.includes('后半句XYZ'), `Enter 后立刻打的字应进新块：${JSON.stringify(valuesNow)}`);
    releasePost?.();
    await postResponse;
    await page.unroute(`**/api/entries/${id}/blocks`);
    await waitUntil(async () => Object.values((await api(`/api/entries/${id}`)).values).includes('后半句XYZ'), 10_000, '新块内容自动落库');
    const ids = (await api(`/api/entries/${id}`)).entryFields.map((f) => f.key);
    assert.ok(ids.every((k) => /^f_[0-9a-f]{16}$/.test(k)), '乐观块与落库块共用同一个系统哈希 key');

    // ④ 保存失败：PATCH 500 → 「未保存 · 保存失败」+ 重试；重试成功后条消失、值落库
    let failPatch = true;
    await page.route(`**/api/entries/${id}`, async (route) => {
      if (route.request().method() === 'PATCH' && failPatch) {
        await route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ ok: false, error: '模拟保存失败' }) });
      } else {
        await route.continue();
      }
    });
    const k1Input = page.locator(`.doc-blk[data-block="${k1}"] .doc-line-input`);
    await k1Input.click();
    await page.keyboard.type(' 失败');
    const errBar = page.locator('.entry-save-error');
    await errBar.waitFor({ timeout: 6_000 });
    const errText = await errBar.innerText();
    assert.match(errText, /未保存/, '失败态应显示未保存');
    assert.match(errText, /保存失败/, '失败态应显示保存失败');
    failPatch = false;
    await errBar.getByRole('button', { name: '重试' }).click();
    await errBar.waitFor({ state: 'detached', timeout: 6_000 });
    await waitUntil(async () => (await api(`/api/entries/${id}`)).values[k1] === '第一段 自动保存 失败', 6_000, '重试后落库');
    await page.unroute(`**/api/entries/${id}`);

    // ⑤ 断网：立刻提示「未保存 · 失去连接」；恢复联网自动重试落库
    await page.context().setOffline(true);
    await k1Input.click();
    await page.keyboard.type(' 断网');
    await errBar.waitFor({ timeout: 6_000 });
    assert.match(await errBar.innerText(), /失去连接/, '断网提示应写失去连接');
    await page.context().setOffline(false);
    await errBar.waitFor({ state: 'detached', timeout: 10_000 });
    await waitUntil(async () => (await api(`/api/entries/${id}`)).values[k1] === '第一段 自动保存 失败 断网', 8_000, '恢复联网自动重试落库');
  });
});
