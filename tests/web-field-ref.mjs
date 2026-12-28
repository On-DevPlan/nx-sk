// 任务 #139 / #141：「定位复制 / 业务场景复制」真机回归（本文件盯定位复制不变）。
//
// 覆盖：
//   · 块头「⋯ → 定位复制」把所有字段共用的通用动作复制到剪贴板：
//     定位符 + 读条目命令 + 按类型选的读字段命令；
//   · 偏好 fieldCopyIncludeJson 默认关（不带原文 JSON），打开后附带当前值 JSON；
//   · source / dbdesign / shortcut 等 Peek 字段的边框也有「字段操作」⋯ 菜单里的「定位复制」
//     （任务 #191 起从排一排按钮收进统一菜单；用户原话：「定位卡手」——不用先关面板再找块头）。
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
const CHROME = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe']
  .find((p) => existsSync(p));
const skip = !CHROME ? '本机没有 Chrome（用 NX_SK_CHROME 指定）' : false;

async function waitUp(base) {
  for (let i = 0; i < 160; i += 1) {
    try { const r = await fetch(`${base}/api/bootstrap`); if (r.ok) return; } catch { /* up soon */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`服务没起来: ${base}`);
}

test('web 复制字段定位：块头通用动作 + 偏好附带 JSON + source / dbdesign 的 Peek 按钮', { skip, timeout: 240_000 }, async () => {
  const { chromium } = await import('playwright-core');
  const home = await mkdtemp(join(tmpdir(), 'nx-sk-fieldref-web-'));
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const env = { ...process.env, NX_SK_HOME: home, NX_SK_STORE_DB: join(home, 'nxsk.db') };
  delete env.NX_SK_PASSPHRASE;
  const child = spawn(process.execPath, [BIN, 'serve', '--port', String(port), '--no-open'], { env, cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
  const log = [];
  child.stdout.on('data', (c) => log.push(String(c)));
  child.stderr.on('data', (c) => log.push(String(c)));
  let browser;

  const api = (path, method = 'GET', body) => fetch(`${base}${path}`, {
    method,
    headers: body ? { 'content-type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  }).then(async (r) => { const j = await r.json(); if (!j.ok) throw new Error(`${method} ${path}: ${j.error}`); return j.data; });

  try {
    await waitUp(base);
    const created = await api('/api/entries', 'POST', { title: '字段定位用例', desc: '复制字段定位回归' });
    const note = await api(`/api/entries/${created.id}/blocks`, 'POST', { name: '备注', type: 'text', value: '一段备注' });
    const design = await api(`/api/entries/${created.id}/blocks`, 'POST', { name: '数据库设计', type: 'dbdesign' });
    // source 是每个条目自带的内置字段；它的 key 固定（v16 哈希常量）。
    const structure = (await api(`/api/entries/${created.id}`)).structure;
    const sourceNode = structure.find((n) => n.label === '原始资料');
    assert.ok(sourceNode, '条目应自带「原始资料」块');

    browser = await chromium.launch({ executablePath: CHROME, headless: true });
    const context = await browser.newContext({ viewport: { width: 1440, height: 950 } });
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

    const readClipboard = () => page.evaluate(() => navigator.clipboard.readText());
    const openFieldMenu = async (name) => {
      const blk = page.locator(`[data-name="${name}"]`).first();
      await blk.hover();
      await blk.locator('.blk-menu-btn').click();
      await page.getByRole('menuitem', { name: '定位复制（给 AI / 终端）' }).last().click();
      await page.waitForTimeout(120);
    };

    await page.goto(`${base}/#/entries?entry=${created.id}`, { waitUntil: 'networkidle' });
    await page.locator('[data-name="备注"]').waitFor({ timeout: 15_000 });

    // ① 默认：定位符 + 读条目 + 通用读字段；不带值的原文。
    await openFieldMenu('备注');
    const text = await readClipboard();
    assert.match(text, new RegExp(`nx-sk://field/${created.id}/${note.added.key}`), '缺字段定位符');
    assert.match(text, new RegExp(`nx-sk entry get ${created.id} --json`), '缺读条目命令');
    assert.match(text, /nx-sk resource resolve nx-sk:\/\/field\//, '缺通用读字段命令');
    assert.match(text, /nx-sk 字段「备注」/, '文本应说明这是字段定位');
    assert.equal(text.includes('当前值'), false, '默认不该附带值的原文 JSON');
    assert.equal(text.includes('undefined'), false, '文本里漏了空值');

    // ② dbdesign：同一个通用动作给出的读命令必须是 dbdesign get（用户说 source / dbdesign 卡手的那两个之一）。
    await openFieldMenu('数据库设计');
    const designText = await readClipboard();
    assert.match(designText, new RegExp(`nx-sk dbdesign get --entry ${created.id} --field ${design.added.key} --json`),
      'dbdesign 字段应给专用读命令');

    // ③ 打开偏好 → 再复制，附带当前值 JSON。
    await api('/api/settings', 'PATCH', { set: { fieldCopyIncludeJson: true } });
    await page.reload({ waitUntil: 'networkidle' });
    await page.locator('[data-name="备注"]').waitFor({ timeout: 15_000 });
    await openFieldMenu('备注');
    const withJson = await readClipboard();
    assert.match(withJson, /当前值（JSON）：/, '打开偏好后应附带当前值 JSON');
    assert.match(withJson, /一段备注/, '附带 JSON 里应是当前值');

    // ④ source：正文在 Peek 里，Peek 头部的「字段操作」菜单也要能复制（否则得先关面板再找块头）。
    // 任务 #191：Peek 边框的定位复制 / 业务场景复制收进统一的 ⋯「字段操作」菜单。
    // 任务 #178：空 source 也始终展开成输入框（带资料袋入口），不再先点「写入」。
    await page.locator('.src-composer').first().waitFor({ timeout: 10_000 });
    await page.getByRole('button', { name: /打开资料袋/ }).first().click();
    await page.locator('.source-drawer').waitFor({ timeout: 10_000 });
    await page.locator('.source-drawer .peek-head').getByRole('button', { name: '字段操作' }).click();
    await page.getByRole('menuitem', { name: '定位复制（给 AI / 终端）' }).last().click();
    await page.waitForTimeout(120);
    const sourceText = await readClipboard();
    assert.match(sourceText, new RegExp(`nx-sk source get ${created.id} --json`), 'source 应给专用读命令');
    assert.match(sourceText, new RegExp(`nx-sk://field/${created.id}/`), 'source 文本缺定位符');
    await page.keyboard.press('Escape');
    await page.locator('.source-drawer').waitFor({ state: 'detached', timeout: 5_000 });

    // ⑤ dbdesign：Peek 头部的「字段操作」菜单同样有一颗。空画布先载入示例（载入即打开画布）。
    await page.locator('.dbd-empty').waitFor({ timeout: 10_000 });
    await page.getByRole('button', { name: '载入 RBAC 示例' }).click();
    await page.locator('.dbd-peek').waitFor({ timeout: 15_000 });
    await page.locator('.dbd-peek .peek-head').getByRole('button', { name: '字段操作' }).click();
    await page.getByRole('menuitem', { name: '定位复制（给 AI / 终端）' }).last().click();
    await page.waitForTimeout(120);
    const designPeekText = await readClipboard();
    assert.match(designPeekText, new RegExp(`nx-sk dbdesign get --entry ${created.id} --field ${design.added.key} --json`),
      'dbdesign Peek 的复制动作应给出专用读命令');

    assert.deepEqual(errors, [], `页面报错：\n${errors.join('\n')}`);
  } finally {
    if (browser) await browser.close();
    child.kill();
  }
});
