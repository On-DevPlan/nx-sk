// 任务 #89：一个条目用上全部 FIELD_TYPE，完成一轮 API + 面板 CRUD；顺带钉住
// v15 的「新建即空标题草稿」、card/doc 切换、去饱和蓝、doc 不渲染 undefined。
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
const CHROME = ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe']
  .find((p) => existsSync(p));
const skip = !CHROME ? '本机没有 Chrome（用 NX_SK_CHROME 指定）' : false;

async function waitUp(base) {
  for (let i = 0; i < 160; i += 1) {
    try { const r = await fetch(`${base}/api/bootstrap`); if (r.ok) return; } catch { /* up soon */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`服务没起来: ${base}`);
}

test('web 全字段：一条条目用上所有 FIELD_TYPE，create/read/update/delete + 模式切换', { skip, timeout: 240_000 }, async () => {
  const { chromium } = await import('playwright-core');
  const home = await mkdtemp(join(tmpdir(), 'nx-sk-all-fields-'));
  const port = 7860 + Math.floor(Math.random() * 20);
  const base = `http://127.0.0.1:${port}`;
  const env = { ...process.env, NX_SK_HOME: home, NX_SK_STORE_DB: join(home, 'nxsk.db') };
  delete env.NX_SK_PASSPHRASE;
  const child = spawn(process.execPath, [BIN, 'serve', '--port', String(port), '--no-open'], { env, cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
  const log = [];
  child.stdout.on('data', (c) => log.push(String(c)));
  child.stderr.on('data', (c) => log.push(String(c)));
  let browser;
  let page;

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
    const created = await api('/api/entries', 'POST', { title: '全字段用例', 'view-mode': 'doc' });
    const id = created.id;

    const blocks = [
      { key: 'text', type: 'text' },
      { key: 'textarea', type: 'textarea' },
      { key: 'number', type: 'number' },
      { key: 'month', type: 'month' },
      { key: 'date', type: 'date' },
      { key: 'bool', type: 'bool' },
      { key: 'tags', type: 'tags' },
      { key: 'select', type: 'select', options: ['A', 'B'] },
      { key: 'md', type: 'md' },
      { key: 'secret', type: 'secret' },
      { key: 'file', type: 'file' },
      {
        key: 'entrylist', type: 'entrylist',
        fields: [{ key: 'name', label: '名称' }, { key: 'value', label: '值', sensitive: true }],
        maxRows: 5,
      },
      {
        key: 'table', type: 'table',
        columns: [{ key: 'a', label: 'A', type: 'text' }, { key: 'n', label: 'N', type: 'number' }],
      },
      { key: 'shortcut', type: 'shortcut' },
      { key: 'debug', type: 'debug' },
      { key: 'grill', type: 'grill' },
    ];
    for (const b of blocks) await api(`/api/entries/${id}/blocks`, 'POST', b);

    const values = {
      text: 'hello', textarea: 'line1\nline2', number: 42, month: '2026-01', date: '2026-01-01',
      bool: true, tags: ['a', 'b'], select: 'A', md: '# hi', secret: 'sk-1234567890', file: [],
      entrylist: [{ name: 'n1', value: 'v1' }],
      table: { columns: [{ key: 'a', label: 'A', type: 'text' }, { key: 'n', label: 'N', type: 'number' }], rows: [{ a: 'x', n: 2 }] },
      shortcut: [{ name: '常用', shortcuts: [{ keys: 'Ctrl+K', desc: '命令' }] }],
      debug: [],
      grill: { questions: [{ id: 'q1', text: 'Q?' }] },
      source: [{ kind: 'text', text: '原始一段' }],
    };
    await api(`/api/entries/${id}`, 'PATCH', { set: values });
    const read = await api(`/api/entries/${id}`);
    assert.equal(read.values.text, 'hello');
    assert.equal(read.values.number, 42);
    assert.equal(read.values.secret, 'sk-1234567890', 'secret 读侧应解出原文');
    assert.equal(read.values.select, 'A');
    assert.equal(read.values.entrylist[0].name, 'n1');
    assert.equal(read.values.table.rows[0].n, 2);
    assert.ok(read.values.source.length >= 1, 'source 值应写入');
    assert.equal(read.structure.filter((n) => n.kind === 'field').length >= blocks.length, true);

    // 更新所有标量 + 清单行
    await api(`/api/entries/${id}`, 'PATCH', {
      set: {
        text: 'hello2', number: 43, bool: false, tags: ['c'],
        entrylist: [{ name: 'n2', value: 'v2' }], md: '## hi2',
      },
    });
    const updated = await api(`/api/entries/${id}`);
    assert.equal(updated.values.text, 'hello2');
    assert.equal(updated.values.number, 43);
    assert.equal(updated.values.bool, false);
    assert.deepEqual(updated.values.tags, ['c']);
    assert.equal(updated.values.entrylist[0].value, 'v2');

    // 面板：doc 模式不出现 undefined；切 card 再切回
    browser = await chromium.launch({ executablePath: CHROME, headless: true });
    page = await browser.newPage({ viewport: { width: 1440, height: 950 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto(`${base}/#/entries?entry=${id}`, { waitUntil: 'networkidle' });
    await page.locator('.board-doc').waitFor({ timeout: 15_000 });
    const boardText = await page.locator('.board-doc').innerText();
    assert.equal(/undefined/.test(boardText), false, `doc 正文出现 undefined: ${boardText.slice(0, 300)}`);

    // 面板里改一个字段并保存（UI 侧 update），保存链路与 CLI/API 同源
    await page.locator('[data-block="text"] textarea').fill('ui-hello');
    await page.getByRole('button', { name: '保存', exact: true }).click();
    await page.waitForTimeout(900);
    assert.equal((await api(`/api/entries/${id}`)).values.text, 'ui-hello', 'UI 改字段没落库');
    const accent = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--accent').trim());
    assert.notEqual(accent.toLowerCase(), '#2563eb', '强调色不应还是高饱和亮蓝');

    await page.getByRole('button', { name: '更多条目操作' }).click();
    await page.getByRole('menuitem', { name: '切换为卡片视图' }).click();
    await page.waitForTimeout(900);
    assert.equal(await page.locator('.board-doc').count(), 0, '没有切到卡片模式');
    await page.getByRole('button', { name: '更多条目操作' }).click();
    await page.getByRole('menuitem', { name: '切换为文档视图' }).click();
    await page.waitForTimeout(900);
    assert.ok(await page.locator('.board-doc').count() > 0, '没有切回文档模式');

    // 新建 = 空标题草稿，标题可实时输入并保存
    const draft = await api('/api/entries', 'POST', { title: '', draft: true, 'view-mode': 'doc' });
    assert.equal(draft.title, '');
    await page.goto(`${base}/#/entries?entry=${draft.id}`, { waitUntil: 'networkidle' });
    await page.locator('.entry-title-input').waitFor({ timeout: 15_000 });
    assert.equal(await page.locator('.entry-title-input').inputValue(), '', '新建草稿标题应为空');
    assert.equal(/undefined/.test(await page.locator('.board-doc').innerText()), false, '空草稿 doc 正文出现 undefined');
    await page.locator('.entry-title-input').fill('实时标题');
    await page.locator('.entry-title-input').press('Tab');
    await page.waitForTimeout(900);
    assert.equal((await api(`/api/entries/${draft.id}`)).title, '实时标题');

    // 设置默认布局 → 面板「新建条目」一键生成空标题草稿，且采用设置的默认模式
    await api('/api/settings', 'PATCH', { set: { defaultViewMode: 'doc' } });
    const settingsNow = await api('/api/settings');
    assert.equal(settingsNow.settings.defaultViewMode, 'doc', '设置没有持久化 defaultViewMode');
    await page.goto(`${base}/#/entries`, { waitUntil: 'networkidle' });
    await page.reload({ waitUntil: 'networkidle' });
    await page.locator('.sb-new-btn').first().click();
    await page.waitForTimeout(900);
    const oneClickId = await page.evaluate(() => (location.hash.match(/entry=([^&]+)/) || [])[1]);
    assert.ok(oneClickId, '一键新建没有跳到条目页');
    const oneClick = await api(`/api/entries/${oneClickId}`);
    assert.equal(oneClick.title, '', '一键新建应是空标题草稿');
    assert.equal(oneClick.viewMode, 'doc', '一键新建应采用设置里的默认布局');

    // 删除所有块：结构行应消失（字段归档）
    for (const b of blocks) await api(`/api/entries/${id}/blocks/${b.key}`, 'DELETE');
    const afterDelete = await api(`/api/entries/${id}`);
    for (const b of ['text', 'number', 'entrylist', 'table', 'secret']) {
      assert.equal(afterDelete.structure.some((n) => n.key === b), false, `${b} 删除后仍在结构里`);
    }
    assert.deepEqual(errors, [], `浏览器报错：${errors.join(' | ')}`);
  } catch (e) {
    throw new Error(`${e?.message || e}\n服务端日志:\n${log.join('')}`);
  } finally {
    if (browser) await browser.close();
    child.kill();
  }
});