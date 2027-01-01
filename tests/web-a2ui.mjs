// 任务 #202：a2ui（A2UI 组件面）真机回归。
// 覆盖：空态 → 载入示例 → 官方 @a2ui/react / basic catalog 真渲染（自定义元素）→ 点 Button 出 action 回执
// → 保存 → 刷新后主页只剩摘要卡 → 缺 root / 未注册 catalog 如实报错不白屏。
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

test('web a2ui：官方组件在 Peek 里真渲染，Button 产 action 回执，错误如实报', { skip, timeout: 240_000 }, async () => {
  const { chromium } = await import('playwright-core');
  const home = await mkdtemp(join(tmpdir(), 'nx-sk-a2ui-'));
  const port = 8180 + Math.floor(Math.random() * 19);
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

    const created = await api('/api/entries', 'POST', { title: 'A2UI 用例', 'view-mode': 'doc' });
    await api(`/api/entries/${created.id}/blocks`, 'POST', { name: '确认单', type: 'a2ui' });
    const keyOf = async () => (await api(`/api/entries/${created.id}`)).structure.find((n) => n.label === '确认单')?.key;
    const K = await keyOf();

    browser = await chromium.launch({ executablePath: CHROME, headless: true });
    const page = await browser.newPage({ viewport: { width: 1440, height: 950 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto(`${base}/#/entries?entry=${created.id}`, { waitUntil: 'networkidle' });
    // 任务 #216：空态重字段先是一个按钮，点开才是控件本体。
    await page.locator('.doc-peek-btn').filter({ hasText: '确认单' }).click();
    await page.locator('.a2ui-empty').waitFor({ timeout: 15_000 });

    // 空态：1 次点击载入示例并打开 Peek
    await page.getByRole('button', { name: '载入示例 A2UI' }).click();
    await page.locator('.a2ui-peek').waitFor({ timeout: 15_000 });
    await page.locator('.a2ui-host').waitFor({ timeout: 15_000 });
    await page.waitForTimeout(600);

    const view = await page.evaluate(() => {
      const host = document.querySelector('.a2ui-host');
      const count = (tag) => host.querySelectorAll(tag).length;
      return {
        surfaceId: host.getAttribute('data-a2ui-surface-id'),
        errors: document.querySelectorAll('.a2ui-errors').length,
        divider: count('a2ui-divider'),
        card: count('a2ui-card'),
        column: count('a2ui-basic-column'),
        row: count('a2ui-basic-row'),
        text: count('a2ui-basic-text'),
        textfield: count('a2ui-basic-textfield'),
        choicepicker: count('a2ui-choicepicker'),
        slider: count('a2ui-slider'),
        datetime: count('a2ui-datetimeinput'),
        checkbox: count('a2ui-checkbox'),
        button: count('a2ui-basic-button'),
        tabs: count('a2ui-tabs'),
        list: count('a2ui-list'),
        h2: host.querySelector('h2')?.textContent || '',
        inputValue: host.querySelector('a2ui-basic-textfield input')?.value || '',
        height: host.getBoundingClientRect().height,
      };
    });
    assert.equal(view.surfaceId, 'release-review');
    assert.equal(view.errors, 0, '示例 surface 不该有渲染错误');
    assert.ok(view.divider >= 1 && view.card >= 1 && view.column >= 1 && view.row >= 1, '布局组件没渲染出来');
    assert.ok(view.text >= 3, `Text 太少：${view.text}`);
    assert.equal(view.textfield, 1);
    assert.equal(view.choicepicker, 2);
    assert.equal(view.slider, 1);
    assert.equal(view.datetime, 1);
    assert.equal(view.checkbox, 1);
    assert.equal(view.button, 2);
    assert.equal(view.tabs, 1);
    assert.ok(view.list >= 1);
    assert.ok(view.h2.includes('发布前确认'), `markdown 没渲染成标题：${view.h2}`);
    assert.equal(view.inputValue, '陈墨', 'dataModel 的 @path 绑定没生效');
    assert.ok(view.height > 400, `surface 高度异常：${view.height}`);

    // 点「提交发布确认」→ 底部出现 action 回执（name / sourceComponentId / context 绑定值）
    const submit = page.locator('a2ui-basic-button').filter({ hasText: '提交发布确认' }).first();
    await submit.locator('button').first().click();
    const actionBox = page.locator('.a2ui-action[data-a2ui-action="submit"]');
    await actionBox.waitFor({ timeout: 5000 });
    const receipt = await actionBox.evaluate((el) => ({
      head: el.querySelector('.a2ui-action-head')?.textContent || '',
      context: JSON.parse(el.querySelector('.a2ui-action-json')?.textContent || '{}'),
    }));
    assert.ok(receipt.head.includes('submit'));
    assert.ok(receipt.head.includes('submitBtn'), `回执没带 sourceComponentId：${receipt.head}`);
    assert.equal(receipt.context.owner, '陈墨');
    assert.deepEqual(receipt.context.env, ['staging']);
    assert.equal(receipt.context.rollout, 20);

    // 保存到服务端（先关 Peek，侧边 Peek 会盖住右上保存按钮）
    await page.keyboard.press('Escape');
    await page.locator('.a2ui-peek').waitFor({ state: 'detached', timeout: 5000 });
    await page.getByRole('button', { name: '保存', exact: true }).click();
    await page.waitForTimeout(900);
    const saved = await api(`/api/entries/${created.id}`);
    assert.equal(saved.values[K].schema, 'nx-sk/a2ui@1');
    assert.equal(saved.values[K].components.length, 23);
    assert.equal(saved.values[K].dataModel.owner, '陈墨');

    // 主页只剩摘要卡；点开仍是同一张 surface
    assert.equal(await page.locator('.a2ui-chip').isVisible(), true);
    // 任务 #72：入口卡只留图标 + 标题 + 箭头（摘要 / 类型行小字已删）。
    assert.ok((await page.locator('.a2ui-chip').innerText()).includes('A2UI 示例 · 发布确认单'));
    await page.locator('.a2ui-chip').click();
    await page.locator('.a2ui-peek').waitFor({ timeout: 5000 });
    await page.locator('.a2ui-host').waitFor({ timeout: 15_000 });
    await page.keyboard.press('Escape');
    await page.locator('.a2ui-peek').waitFor({ state: 'detached', timeout: 5000 });

    // 缺 root：Peek 里如实报错，不白屏
    await api(`/api/entries/${created.id}`, 'PATCH', { set: { 确认单: { v: 1, title: '缺根', components: [{ id: 'a', component: 'Text', text: 'hi' }] } } });
    await page.reload({ waitUntil: 'networkidle' });
    await page.locator('.a2ui-chip').waitFor({ timeout: 15_000 });
    await page.locator('.a2ui-chip').click();
    await page.locator('.a2ui-errors').waitFor({ timeout: 5000 });
    assert.ok((await page.locator('.a2ui-errors').innerText()).includes('root'));
    await page.keyboard.press('Escape');
    await page.locator('.a2ui-peek').waitFor({ state: 'detached', timeout: 5000 });

    // 未注册 catalog：同样如实报错
    await api(`/api/entries/${created.id}`, 'PATCH', { set: { 确认单: { v: 1, title: '怪 catalog', catalogId: 'https://example.com/custom.json', components: [{ id: 'root', component: 'Text', text: 'hi' }] } } });
    await page.reload({ waitUntil: 'networkidle' });
    await page.locator('.a2ui-chip').waitFor({ timeout: 15_000 });
    await page.locator('.a2ui-chip').click();
    await page.locator('.a2ui-errors').waitFor({ timeout: 5000 });
    assert.ok((await page.locator('.a2ui-errors').innerText()).includes('未注册'));

    // 删除字段块 → 结构归档，不再渲染
    await page.keyboard.press('Escape');
    await api(`/api/entries/${created.id}/blocks/${K}`, 'DELETE');
    const after = await api(`/api/entries/${created.id}`);
    assert.equal(after.structure.some((n) => n.label === '确认单'), false);

    // 浏览器的 console.error 只要不是官方组件已知的噪声，就不能有
    assert.deepEqual(errors, [], `浏览器报错：${errors.join(' | ')}`);
  } catch (e) {
    throw new Error(`${e?.message || e}\n服务端日志:\n${log.join('')}`);
  } finally {
    if (browser) await browser.close();
    child.kill();
  }
});