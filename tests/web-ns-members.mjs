// 任务 #99 真机探针：命名空间「多空间成员」语义在**真浏览器**里成立。
//
// 钉住主人提的四条 + 任务书要求的断言 a–g：
//   (a) 选择器里**没有**「全部空间」伪空间，默认行的计数 = 全部条目数；
//   (b) 同一条条目同时出现在默认空间与自定义空间里（多成员真的成立）；
//   (c) 从「管理命名空间」弹窗把条目加进空间 → 该空间计数 +1，且条目**仍在**默认空间；
//   (d) 从弹窗把条目移出空间 → 计数 −1，条目仍在默认空间；
//   (e) 删掉自定义空间 → 它的条目一条都不少（零条目损失）；
//   (f) 聚焦默认空间 = 看全部条目；
//   (g) 浏览器 console/pageerror 全空。
//
// 端口只用 7900-7999（绝不碰 7866 与别人的实例）；库与家目录都是临时目录，不碰用户数据。
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const BIN = join(ROOT, 'bin', 'nx-sk.mjs');
const CHROME = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe']
  .find((p) => existsSync(p));
const skip = !CHROME ? '本机没有 Chrome（用 NX_SK_CHROME 指定）' : false;

/** 端口只在 7900-7999 里挑（任务书要求；7866 是主人自己的实例，绝不碰）。 */
async function freePortInRange(from, to) {
  for (let p = from; p <= to; p += 1) {
    const ok = await new Promise((resolve) => {
      const srv = createServer();
      srv.once('error', () => resolve(false));
      srv.listen(p, '127.0.0.1', () => srv.close(() => resolve(true)));
    });
    if (ok) return p;
  }
  throw new Error(`${from}-${to} 段没有空闲端口`);
}

async function waitUp(base) {
  for (let i = 0; i < 160; i += 1) {
    try { const r = await fetch(`${base}/api/bootstrap`); if (r.ok) return; } catch { /* up soon */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`服务没起来: ${base}`);
}

function startServe(port, env) {
  const child = spawn(process.execPath, [BIN, 'serve', '--port', String(port), '--no-open'], { env, cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
  const log = [];
  child.stdout.on('data', (c) => log.push(String(c)));
  child.stderr.on('data', (c) => log.push(String(c)));
  return { child, log };
}

async function stopServe(child) {
  if (!child || child.exitCode !== null) return;
  await new Promise((resolve) => {
    child.once('exit', resolve);
    child.kill();
    setTimeout(resolve, 3000);
  });
}

test('命名空间多成员：默认空间=全集、无「全部空间」伪空间、加/减成员、删空间不删条目', { skip, timeout: 240_000 }, async () => {
  const { chromium } = await import('playwright-core');
  const home = await mkdtemp(join(tmpdir(), 'nx-sk-ns-members-'));
  const dbPath = join(home, 'nxsk.db');
  const env = { ...process.env, NX_SK_HOME: home, NX_SK_STORE_DB: dbPath };
  delete env.NX_SK_PASSPHRASE;
  const shotDir = process.env.NX_SK_PROBE_SHOTS ? join(process.env.NX_SK_PROBE_SHOTS) : null;
  if (shotDir) await mkdir(shotDir, { recursive: true });
  const port = await freePortInRange(7900, 7999);
  const base = `http://127.0.0.1:${port}`;
  const serve = startServe(port, env);
  let browser;
  try {
    await waitUp(base);
    const api = (path, method = 'GET', body) => fetch(`${base}${path}`, {
      method, headers: body ? { 'content-type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    }).then(async (r) => { const j = await r.json(); if (!j.ok) throw new Error(`${method} ${path}: ${j.error}`); return j.data; });

    const a = await api('/api/entries', 'POST', { title: '甲条目' });
    const b = await api('/api/entries', 'POST', { title: '乙条目' });

    browser = await chromium.launch({ executablePath: CHROME, headless: true });
    const context = await browser.newContext({ viewport: { width: 1440, height: 950 } });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

    const shot = async (name) => { if (shotDir) await page.screenshot({ path: join(shotDir, name), fullPage: false }); };
    const rowCount = (nsId) => page.locator(`.ns-manage-block[data-ns-block="${nsId}"] .ns-manage-count`).innerText();
    const treeIds = () => page.evaluate(() => [...document.querySelectorAll('.sb-tree .sb-row[data-entry-id]')].map((r) => r.dataset.entryId));
    const openPicker = async () => { await page.locator('[data-testid="ns-picker-btn"]').click(); await page.locator('.ns-picker-pop').waitFor({ timeout: 5_000 }); };
    const openManage = async () => {
      await openPicker();
      await page.locator('.ns-picker-foot button', { hasText: '管理命名空间' }).click();
      await page.locator('.ns-manage').waitFor({ timeout: 5_000 });
    };

    /** 展开某个空间的成员面板（已展开就别再点，免得点反了把它收起来）。 */
    const openMembers = async (nsId) => {
      const panel = page.locator(`[data-testid="ns-manage-members"][data-ns-id="${nsId}"]`);
      if (await panel.count()) return;
      await page.locator(`.ns-manage-block[data-ns-block="${nsId}"] [data-testid="ns-manage-members-toggle"]`).click();
      await panel.waitFor({ timeout: 5_000 });
    };
    /** 把一条条目加进某个空间（走管理弹窗的成员面板）。 */
    const addMember = async (nsId, entryId) => {
      await openMembers(nsId);
      const openBtn = page.locator('[data-testid="ns-manage-add-open"]');
      if (await openBtn.count()) {
        await openBtn.click();
        await page.locator(`[data-testid="ns-manage-add-item"][data-entry-id="${entryId}"] input`).waitFor({ timeout: 5_000 });
      }
      await page.locator(`[data-testid="ns-manage-add-item"][data-entry-id="${entryId}"] input`).check();
      await page.locator('[data-testid="ns-manage-add-confirm"]').click();
    };

    await page.goto(`${base}/#/entries`, { waitUntil: 'networkidle' });
    await page.locator('.sb-tree').waitFor({ timeout: 15_000 });

    // —— 新建命名空间（走 #96 的新建表单，确认没被改坏）——
    await openManage();
    await page.locator('.ns-manage .dialog-foot button', { hasText: '新建命名空间' }).click();
    await page.locator('#ns-form-name').waitFor({ timeout: 5_000 });
    await page.locator('#ns-form-name').fill('资料');
    await shot('01-ns-form.png');
    await page.locator('.ns-form .dialog-foot button', { hasText: '新建空间' }).click();
    await page.locator('#ns-form-name').waitFor({ state: 'detached', timeout: 10_000 });
    const nsList = await api('/api/namespaces');
    const custom = nsList.namespaces.find((n) => n.name === '资料');
    assert.ok(custom, '新建命名空间应成功');

    // —— (a) 选择器里没有「全部空间」伪空间；默认行计数 = 全部条目数 ——
    await openPicker();
    const bodyText = await page.locator('body').innerText();
    assert.equal(bodyText.includes('全部空间'), false, '页面里不该再出现「全部空间」伪空间');
    assert.equal(await page.locator('.ns-picker-item[data-ns-id="ns_default"]').count(), 1, '默认空间仍是一个正经空间');
    const defCount = (await page.locator('.ns-picker-item[data-ns-id="ns_default"] [data-testid="ns-picker-count"]').innerText()).trim();
    assert.equal(defCount, '2', '默认空间计数 = 全部条目数（隐式全集）');
    await shot('02-picker.png');
    await page.keyboard.press('Escape');
    await page.locator('.ns-picker-pop').waitFor({ state: 'detached', timeout: 5_000 });

    // —— (f) 聚焦默认空间 = 看全部条目 ——
    await openPicker();
    await page.locator('.ns-picker-item[data-ns-id="ns_default"]').click();
    await page.waitForFunction(() => document.querySelectorAll('.sb-tree .sb-row[data-entry-id]').length === 2, null, { timeout: 10_000 });
    assert.deepEqual((await treeIds()).sort(), [a.id, b.id].sort(), '聚焦默认空间 = 全部条目');

    // —— (c) 从管理弹窗把条目加进空间 ——
    await openManage();
    await openMembers(custom.id);
    await page.locator('[data-testid="ns-manage-add-open"]').click();
    await page.locator(`[data-testid="ns-manage-add-item"][data-entry-id="${a.id}"] input`).waitFor({ timeout: 5_000 });
    await page.locator(`[data-testid="ns-manage-add-item"][data-entry-id="${a.id}"] input`).check();
    await shot('03-manage-add.png');
    await page.locator('[data-testid="ns-manage-add-confirm"]').click();
    await page.waitForFunction(
      (id) => {
        const el = document.querySelector(`.ns-manage-block[data-ns-block="${id}"] .ns-manage-count`);
        return !!el && el.textContent.includes('1 项');
      },
      custom.id,
      { timeout: 10_000 },
    );
    assert.match(await rowCount(custom.id), /1 项/, '加一个成员 → 该空间计数 +1');
    assert.equal(await page.locator(`[data-testid="ns-manage-member"][data-entry-id="${a.id}"]`).count(), 1, '条目在成员清单里');
    await page.locator('.ns-manage .dialog-title button', { hasText: '关闭' }).click();
    await page.locator('.ns-manage').waitFor({ state: 'detached', timeout: 5_000 });

    // —— (b) 同一条条目同时在默认空间与自定义空间里 ——
    await openPicker();
    await page.locator(`.ns-picker-item[data-ns-id="${custom.id}"]`).click();
    await page.waitForFunction(() => document.querySelectorAll('.sb-tree .sb-row[data-entry-id]').length === 1, null, { timeout: 10_000 });
    assert.deepEqual(await treeIds(), [a.id], '自定义空间只列自己的成员');
    await openPicker();
    await page.locator('.ns-picker-item[data-ns-id="ns_default"]').click();
    await page.waitForFunction(() => document.querySelectorAll('.sb-tree .sb-row[data-entry-id]').length === 2, null, { timeout: 10_000 });
    assert.ok((await treeIds()).includes(a.id), '同一条条目仍在默认空间里（多成员真的成立）');
    await shot('04-both-spaces.png');

    // —— (d) 从弹窗把条目移出空间：计数 −1，条目仍在默认空间 ——
    await openManage();
    await openMembers(custom.id);
    await page.locator(`[data-testid="ns-manage-member"][data-entry-id="${a.id}"] [data-testid="ns-manage-member-remove"]`).click();
    await page.waitForFunction(
      (id) => {
        const el = document.querySelector(`.ns-manage-block[data-ns-block="${id}"] .ns-manage-count`);
        return !!el && el.textContent.includes('0 项');
      },
      custom.id,
      { timeout: 10_000 },
    );
    assert.match(await rowCount(custom.id), /0 项/, '移出一个成员 → 该空间计数 −1');
    await page.locator('.ns-manage .dialog-title button', { hasText: '关闭' }).click();
    await page.locator('.ns-manage').waitFor({ state: 'detached', timeout: 5_000 });
    await openPicker();
    await page.locator('.ns-picker-item[data-ns-id="ns_default"]').click();
    await page.waitForFunction(() => document.querySelectorAll('.sb-tree .sb-row[data-entry-id]').length === 2, null, { timeout: 10_000 });
    assert.ok((await treeIds()).includes(a.id), '移出自定义空间后条目仍在默认空间');

    // —— (e) 删掉自定义空间：条目一条都不少 ——
    await openManage();
    await addMember(custom.id, a.id);
    await page.waitForFunction(
      (id) => {
        const el = document.querySelector(`.ns-manage-block[data-ns-block="${id}"] .ns-manage-count`);
        return !!el && el.textContent.includes('1 项');
      },
      custom.id,
      { timeout: 10_000 },
    );
    // 行内的「删除」按钮（成员面板里也有个 is-danger 的「移出」，别认错）。
    await page.locator(`.ns-manage-block[data-ns-block="${custom.id}"] .ns-manage-acts .ns-manage-act.is-danger`).click();
    await page.locator('.mask .dialog .dialog-foot button', { hasText: '删除' }).click();
    // 删完空间，管理弹窗自己就关了（删完不该再让人对着旧列表操作）。
    await page.locator('.ns-manage').waitFor({ state: 'detached', timeout: 10_000 });
    await openPicker();
    assert.equal(await page.locator(`.ns-picker-item[data-ns-id="${custom.id}"]`).count(), 0, '自定义空间已从选择器里消失');
    await page.locator('.ns-picker-item[data-ns-id="ns_default"]').click();
    await page.waitForFunction(() => document.querySelectorAll('.sb-tree .sb-row[data-entry-id]').length === 2, null, { timeout: 10_000 });
    assert.deepEqual((await treeIds()).sort(), [a.id, b.id].sort(), '删空间后条目一条都不少（零条目损失）');
    await shot('05-after-delete-space.png');

    // —— (g) 浏览器无报错 ——
    assert.deepEqual(errors, [], `浏览器报错：${errors.join(' | ')}`);
  } catch (e) {
    throw new Error(`${e?.message || e}\n服务端日志:\n${serve.log.join('')}`);
  } finally {
    if (browser) await browser.close();
    await stopServe(serve.child);
  }
});
