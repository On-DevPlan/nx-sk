// 任务 #131：dbdesign（数据库设计画布）真机回归。
// 覆盖：空态 → 载入 RBAC 示例 → 画布 5 表 4 连线 → 拖动表位置 → 选列加外键 → 写评论 →
// 导出 PostgreSQL / MySQL DDL → 保存 → 刷新 → 服务端值与画布一致 → 删除字段块。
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

test('web dbdesign：RBAC 画布、评论、外键、DDL 导出与保存回读', { skip, timeout: 240_000 }, async () => {
  const { chromium } = await import('playwright-core');
  const home = await mkdtemp(join(tmpdir(), 'nx-sk-dbdesign-web-'));
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const env = { ...process.env, NX_SK_HOME: home, NX_SK_STORE_DB: join(home, 'nxsk.db') };
  delete env.NX_SK_PASSPHRASE;
  const child = spawn(process.execPath, [BIN, 'serve', '--port', String(port), '--no-open'], { env, cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
  const log = [];
  child.stdout.on('data', (c) => log.push(String(c)));
  child.stderr.on('data', (c) => log.push(String(c)));
  let browser;
  try {
    await waitUp(base);
    const api = (path, method = 'GET', body) => fetch(`${base}${path}`, {
      method,
      headers: body ? { 'content-type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    }).then(async (r) => { const j = await r.json(); if (!j.ok) throw new Error(`${method} ${path}: ${j.error}`); return j.data; });

    const created = await api('/api/entries', 'POST', { title: 'DB 设计用例', desc: 'dbdesign 浏览器回归' });
    await api(`/api/entries/${created.id}/blocks`, 'POST', { name: '数据库设计', type: 'dbdesign' });
    const K = (await api(`/api/entries/${created.id}`)).structure.find((n) => n.label === '数据库设计')?.key;
    assert.ok(K, 'dbdesign 字段没有建出来');

    browser = await chromium.launch({ executablePath: CHROME, headless: true });
    const page = await browser.newPage({ viewport: { width: 1440, height: 950 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto(`${base}/#/entries?entry=${created.id}`, { waitUntil: 'networkidle' });

    // 空态：一键载入 RBAC 示例。
    await page.locator('.dbd-empty').waitFor({ timeout: 15_000 });
    await page.getByRole('button', { name: '载入 RBAC 示例' }).click();
    await page.locator('.dbd-peek').waitFor({ timeout: 15_000 });
    assert.equal(await page.locator('.dbd-table').count(), 5, 'RBAC 应有 5 张表');
    assert.equal(await page.locator('.dbd-edge').count(), 4, 'RBAC 应有 4 条外键连线');
    assert.equal(await page.locator('.dbd-note').count(), 0, '未选表时不显示评论（评论挂在表/列上）');

    // 点一张表：右侧检查器显示它，评论列表里有 demo 的那条。
    await page.locator('.dbd-table[style*="left: 40px"] .dbd-table-head').first().click();
    await page.locator('.dbd-note').first().waitFor({ timeout: 5000 });
    assert.match(await page.locator('.dbd-note').first().innerText(), /邮箱要建唯一索引/);

    // 拖动 users 表（t1）→ 位置改变。
    const before = (await api(`/api/entries/${created.id}`));
    void before;
    const head = page.locator('.dbd-table').first().locator('.dbd-table-head');
    const box = await head.boundingBox();
    await page.mouse.move(box.x + 40, box.y + 16);
    await page.mouse.down();
    await page.mouse.move(box.x + 140, box.y + 76, { steps: 6 });
    await page.mouse.up();
    await page.waitForTimeout(120);

    // 选一列，写评论。
    await page.locator('.dbd-col').filter({ hasText: 'username' }).first().click();
    await page.locator('.dbd-note-input').fill('用户名要兼容大小写不敏感');
    await page.getByRole('button', { name: '添加评论' }).click();
    await page.waitForTimeout(120);

    // 选另一列 → 加外键 → 点目标列。
    await page.locator('.dbd-col').filter({ hasText: 'created_at' }).first().click();
    await page.getByRole('button', { name: '加外键' }).click();
    await page.locator('.dbd-linking').waitFor({ timeout: 3000 });
    await page.locator('.dbd-col').filter({ hasText: 'code' }).first().click();
    await page.waitForTimeout(120);
    assert.equal(await page.locator('.dbd-linking').count(), 0, '连线后应退出连线模式');

    // 导出 DDL：PostgreSQL 默认方言。
    await page.getByRole('button', { name: '展开', exact: true }).click();
    await page.locator('.dbd-ddl').waitFor({ timeout: 5000 });
    const pgSql = await page.locator('.dbd-ddl').innerText();
    assert.match(pgSql, /CREATE TABLE "users" \(/);
    assert.match(pgSql, /CONSTRAINT "fk_user_roles_user_id" FOREIGN KEY/);
    assert.match(pgSql, /COMMENT ON TABLE "users" IS '账号';/);
    // 切 MySQL 方言 → 反引号 + ENGINE + 内联 COMMENT。
    await page.locator('.dbd-inspector select').first().selectOption('mysql');
    await page.waitForTimeout(150);
    const mySql = await page.locator('.dbd-ddl').innerText();
    assert.match(mySql, /CREATE TABLE `users` \(/);
    assert.match(mySql, /ENGINE=InnoDB/);
    assert.match(mySql, /COMMENT '登录名'/);

    // 关 Peek → 保存 → 回读服务端值。
    await page.keyboard.press('Escape');
    await page.locator('.dbd-peek').waitFor({ state: 'detached', timeout: 5000 });
    await page.getByRole('button', { name: '保存', exact: true }).click();
    await page.waitForTimeout(900);
    const saved = await api(`/api/entries/${created.id}`);
    const doc = saved.values[K];
    assert.equal(doc.tables.length, 5, '保存后应有 5 张表');
    assert.equal(doc.dialect, 'mysql', '方言切换没保存');
    const users = doc.tables.find((t) => t.name === 'users');
    assert.ok(users.x !== 40 || users.y !== 40, `拖动没有写回位置（还是 ${users.x},${users.y}）`);
    const usernameCol = users.columns.find((c) => c.name === 'username');
    assert.ok(doc.notes.some((n) => n.text === '用户名要兼容大小写不敏感' && n.tableId === users.id && n.columnId === usernameCol.id), '评论没挂到对应列');
    const createdCol = users.columns.find((c) => c.name === 'created_at');
    assert.ok(createdCol.ref, '加外键没写进去');
    const target = doc.tables.find((t) => t.id === createdCol.ref.table);
    assert.equal(target.columns.find((c) => c.id === createdCol.ref.column).name, 'code');

    // 刷新：摘要卡（现在多了一条外键，4+1 条连线）。
    await page.reload({ waitUntil: 'networkidle' });
    await page.locator('.dbd-chip').waitFor({ timeout: 15_000 });
    assert.match(await page.locator('.dbd-chip').innerText(), /5 表 \/ 12 列/);
    await page.locator('.dbd-chip').click();
    await page.locator('.dbd-peek').waitFor({ timeout: 5000 });
    assert.equal(await page.locator('.dbd-edge').count(), 5, '刷新后应多出一条外键连线');

    // 删字段块 → 结构归档，不再渲染。
    await api(`/api/entries/${created.id}/blocks/${K}`, 'DELETE');
    const after = await api(`/api/entries/${created.id}`);
    assert.equal(after.structure.some((n) => n.label === '数据库设计'), false);
    assert.deepEqual(errors, [], `浏览器报错：${errors.join(' | ')}`);
  } catch (e) {
    throw new Error(`${e?.message || e}\n服务端日志:\n${log.join('')}`);
  } finally {
    if (browser) await browser.close();
    child.kill();
  }
});
