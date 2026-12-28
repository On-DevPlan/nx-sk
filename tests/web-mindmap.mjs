// 任务 #154：mindmap（思维导图）真机回归。
// 覆盖：主页入口卡（节点规模）→ Peek 画布（Mind Elixir）→ 载入示例 → 添加子节点 →
// 导入 Markdown → 导出 Markdown → 复制定位与业务场景 → 保存 → 刷新 → 服务端值一致。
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

test('web mindmap：入口卡、Mind Elixir 画布、Markdown 导入导出与保存回读', { skip, timeout: 240_000 }, async () => {
  const { chromium } = await import('playwright-core');
  const home = await mkdtemp(join(tmpdir(), 'nx-sk-mindmap-web-'));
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
      method, headers: body ? { 'content-type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    }).then(async (r) => { const j = await r.json(); if (!j.ok) throw new Error(`${method} ${path}: ${j.error}`); return j.data; });

    const created = await api('/api/entries', 'POST', { title: '导图用例', desc: 'mindmap 浏览器回归' });
    await api(`/api/entries/${created.id}/blocks`, 'POST', { name: '学习路线', type: 'mindmap' });
    const K = (await api(`/api/entries/${created.id}`)).structure.find((n) => n.label === '学习路线')?.key;
    assert.ok(K, 'mindmap 字段没有建出来');

    browser = await chromium.launch({ executablePath: CHROME, headless: true });
    const context = await browser.newContext({ viewport: { width: 1440, height: 950 } });
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto(`${base}/#/entries?entry=${created.id}`, { waitUntil: 'networkidle' });
    await page.locator('.mmp-chip').waitFor({ timeout: 15_000 });
    assert.equal(await page.locator('.mmp-chip-count').innerText(), '空', '空态入口卡应报「空」');

    // 打开 Peek（默认整页）：空态自动给一个中心主题节点。
    await page.locator('.mmp-chip').click();
    await page.locator('.mmp-peek').waitFor({ timeout: 15_000 });
    await page.locator('.mmp-host .me-tpc').first().waitFor({ timeout: 15_000 });
    // 样式必须真的加载：漏引 mind-elixir/style.css 时节点 DOM 仍在、只是退化成无样式堆叠，
    // 所以断言计算样式与几何尺寸，而不是节点数量。
    const styled = await page.evaluate(() => {
      const nodes = document.querySelector('.mmp-host .me-nodes');
      const root = document.querySelector('.mmp-host .me-root');
      const box = root?.getBoundingClientRect();
      return { display: nodes ? getComputedStyle(nodes).display : '', width: box?.width ?? 0, height: box?.height ?? 0 };
    });
    assert.equal(styled.display, 'flex', 'mind-elixir/style.css 没生效：.me-nodes 不是 flex');
    assert.ok(styled.width > 0 && styled.height > 0, `根节点没有尺寸：${JSON.stringify(styled)}`);
    assert.ok((await page.evaluate(() => location.hash)).includes(`peek=${encodeURIComponent(K)}`), '打开后地址缺 peek 参数');
    assert.match(await page.locator('.mmp-chip-count').innerText(), /1 节点/, '空画布打开后应给一个中心节点');
    assert.equal(await page.locator('.mmp-meta-count').innerText(), '1 个节点 · 1 层');

    // 载入示例导图（Markdown 大纲 → 节点树），画布应出多个节点。
    await page.getByRole('button', { name: '载入示例' }).click();
    await page.waitForFunction(() => document.querySelectorAll('.mmp-host .me-tpc').length >= 10, null, { timeout: 15_000 });
    const demoCount = await page.locator('.mmp-host .me-tpc').count();
    assert.ok(demoCount >= 10, `示例导图节点太少：${demoCount}`);
    assert.ok((await page.locator('.mmp-meta-count').innerText()).includes('个节点'), 'Peek 头部应报节点规模');

    // 工具栏「添加子节点」：先选中示例根节点（未选中时默认取根），再添加一个子节点。
    await page.locator('.mmp-host .me-root .me-tpc').click();
    await page.getByRole('button', { name: '添加子节点' }).click();
    await page.waitForFunction((n) => document.querySelectorAll('.mmp-host .me-tpc').length > n, demoCount, { timeout: 10_000 });
    assert.ok((await page.locator('.mmp-host .me-tpc').count()) > demoCount, '添加子节点没生效');

    // 导出 Markdown 面板：应含示例大纲标题。
    await page.getByRole('button', { name: '导出 Markdown' }).click();
    const exported = await page.locator('.mmp-md-text').inputValue();
    assert.match(exported, /^# AI 学习路线/m, '导出的 Markdown 应含一级标题');
    assert.match(exported, /- RAG 知识库/, '导出的 Markdown 应含子节点');
    await page.locator('.mmp-md-panel').getByRole('button', { name: '关闭' }).click();

    // 导入自己的 Markdown 大纲：替换画布，节点数可预测。
    await page.getByRole('button', { name: '导入 Markdown' }).click();
    await page.locator('.mmp-md-text').fill('# 新导图\n- 甲\n  - 甲一\n- 乙\n');
    await page.getByRole('button', { name: '解析并导入' }).click();
    await page.waitForFunction(() => document.querySelectorAll('.mmp-host .me-tpc').length === 4, null, { timeout: 10_000 });
    assert.ok((await page.locator('.mmp-meta-count').innerText()).includes('4 个节点'), 'Peek 头部应报 5 个节点');
    assert.match(await page.locator('.mmp-host').innerText(), /新导图/);
    assert.match(await page.locator('.mmp-host').innerText(), /甲一/);

    // 复制定位 / 业务场景两项：任务 #191 起收进 Peek 边框的 ⋯「字段操作」菜单；业务场景含 mindmap 的 SOP。
    await page.locator('.mmp-peek .peek-head').getByRole('button', { name: '字段操作' }).click();
    await page.getByRole('menuitem', { name: '业务场景复制（给 AI / 终端）' }).last().click();
    const scenarioText = await page.evaluate(() => navigator.clipboard.readText());
    assert.match(scenarioText, /nx-sk mindmap get --entry/);
    assert.match(scenarioText, /mindmap import --entry .* --markdown @outline\.md/);

    // 关闭 Peek → 保存 → 刷新 → 服务端值与画布节点数一致。
    await page.keyboard.press('Escape');
    await page.locator('.mmp-peek').waitFor({ state: 'detached', timeout: 10_000 });
    await page.getByRole('button', { name: '保存', exact: true }).click();
    let saved = null;
    for (let i = 0; i < 60; i += 1) {
      try {
        saved = await api(`/api/mindmap?entry=${created.id}&field=${encodeURIComponent('学习路线')}`);
        if (saved.nodeCount === 4) break;
      } catch { /* 保存中 */ }
      await new Promise((r) => setTimeout(r, 150));
    }
    assert.equal(saved?.nodeCount, 4, '保存后服务端应有 4 个节点');
    assert.equal(saved.doc.nodeData.topic, '新导图');
    const before = await api(`/api/entries/${created.id}`);

    await page.reload({ waitUntil: 'networkidle' });
    await page.locator('.mmp-peek').waitFor({ state: 'detached', timeout: 5_000 }).catch(() => {});
    await page.locator('.mmp-chip').click();
    await page.locator('.mmp-peek').waitFor({ timeout: 20_000 });
    await page.waitForFunction(() => document.querySelectorAll('.mmp-host .me-tpc').length === 4, null, { timeout: 15_000 });
    assert.equal(await page.locator('.mmp-host .me-tpc').count(), 4, '刷新后画布节点数应与服务端一致');
    assert.equal(await page.locator('.mmp-chip-count').innerText(), '4 节点', '主页入口卡应报节点规模');

    assert.deepEqual(errors, [], `浏览器报错：${errors.join(' | ')}`);
    assert.ok(before.structure.length > 0);
  } catch (e) {
    throw new Error(`${e?.message || e}\n服务端日志:\n${log.join('')}`);
  } finally {
    if (browser) await browser.close();
    child.kill();
  }
});
