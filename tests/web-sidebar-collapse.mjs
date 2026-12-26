// 任务 #176：去掉选中行最左侧的竖线 + 树顶「收起全部条目」竖排 >><< 图标。
//
// 钉五件事：
//   1. 选中指示器药丸只剩整行底色，没有 ::before 左侧 accent 竖条（药丸本体仍对齐选中行）；
//   2. 树顶工具行有「收起全部条目」图标钮（aria-label / 两枚 chevron 的竖排 >><< 图标）；
//   3. 点它把全部目录折叠：只剩根行，展开态落盘为 []，按钮随即置灰；
//   4. 刷新后保持全收起（落盘空数组 = 用户主动收起，不再被「没落过盘 → 默认全展开」撑开）；
//   5. 再点父目录行展开它自己：子行与孙行按层级回来，按钮重新可用；搜索过滤时按钮置灰。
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
const CHROME = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe'].find((p) => existsSync(p));
const skip = !CHROME ? '本机没有 Chrome（用 NX_SK_CHROME 指定）' : false;

function startServer(port, home) {
  const env = { ...process.env, NX_SK_HOME: home, NX_SK_STORE_DB: join(home, 'nxsk.db') };
  delete env.NX_SK_PASSPHRASE;
  const child = spawn(process.execPath, [BIN, 'serve', '--port', String(port), '--no-open'], { env, cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
  const log = [];
  child.stdout.on('data', (c) => log.push(String(c)));
  child.stderr.on('data', (c) => log.push(String(c)));
  return { child, log };
}

async function waitUp(base, tries = 200) {
  for (let i = 0; i < tries; i += 1) {
    try { const r = await fetch(`${base}/api/bootstrap`); if (r.ok) return; } catch { /* 还没起来 */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`服务没起来: ${base}`);
}

test('侧栏 #176：去选中竖条 + 收起全部条目图标（折叠 / 持久化 / 再展开 / 搜索置灰）', { skip, timeout: 240_000 }, async () => {
  const { chromium } = await import('playwright-core');
  const home = await mkdtemp(join(tmpdir(), 'nx-sk-sbcollapse-'));
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const { child, log } = startServer(port, home);
  let browser;
  try {
    await waitUp(base);
    const mk = async (title, parent) => {
      const res = await fetch(`${base}/api/entries`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ title, desc: `${title} 的说明`, ...(parent ? { parent } : {}) }),
      }).then((r) => r.json());
      assert.equal(res.ok, true, JSON.stringify(res));
      return res.data;
    };
    const parentA = await mk('项目经历', null);
    const kidA1 = await mk('勇者象棋', parentA.id);
    const grandA = await mk('勇者象棋-子项', kidA1.id);
    const kidA2 = await mk('高性能领券中心', parentA.id);
    const parentB = await mk('实习工作', null);
    const kidB = await mk('成都公司', parentB.id);
    const leaf = await mk('独立文档', null);

    browser = await chromium.launch({ executablePath: CHROME, headless: true });
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto(`${base}/#/entries?entry=${encodeURIComponent(leaf.id)}`, { waitUntil: 'networkidle' });

    const row = (id) => page.locator(`.sb-tree .sb-row[data-entry-id="${id}"]`);
    const visibleIds = () => page.evaluate(() => [...document.querySelectorAll('.sb-tree .sb-row[data-entry-id]')]
      .map((r) => r.dataset.entryId));
    const btn = page.locator('[data-testid="sb-collapse-all"]');

    // 首载默认全展开：子行与孙行都在
    await row(leaf.id).waitFor({ timeout: 15_000 });
    assert.deepEqual(
      (await visibleIds()).sort(),
      [parentA.id, kidA1.id, grandA.id, kidA2.id, parentB.id, kidB.id, leaf.id].sort(),
      '首载应默认展开所有目录（含孙行）',
    );

    // ① 选中指示器：药丸还在、与选中行对齐，但不再有左侧 accent 竖条（::before 不存在）
    await row(grandA.id).click();
    await page.waitForSelector('.sb-tree .sb-ind', { timeout: 5_000 });
    await page.waitForTimeout(350);
    const ind = await page.evaluate(() => {
      const el = document.querySelector('.sb-tree .sb-ind');
      const sel = document.querySelector('.sb-tree .ant-tree-treenode-selected');
      if (!el || !sel) return null;
      const a = el.getBoundingClientRect(); const b = sel.getBoundingClientRect();
      const before = getComputedStyle(el, '::before');
      return {
        dx: Math.round(a.x - b.x), dy: Math.round(a.y - b.y),
        beforeContent: before.content, beforeBg: before.backgroundImage + ' ' + before.backgroundColor,
      };
    });
    assert.ok(ind, '选中行后应出现滑动指示器');
    assert.ok(Math.abs(ind.dx) <= 1 && Math.abs(ind.dy) <= 1, `药丸仍应对齐选中行 dx=${ind.dx} dy=${ind.dy}`);
    assert.equal(ind.beforeContent, 'none', `指示器不应再有左侧竖条（::before content=${ind.beforeContent}）`);

    // ② 图标钮：树顶工具行、可访问名、两枚 chevron 的竖排 >><<、初始可用
    assert.equal(await btn.count(), 1, '应有「收起全部条目」按钮');
    assert.equal(await btn.getAttribute('aria-label'), '收起全部条目');
    const icon = await btn.evaluate((el) => {
      const svg = el.querySelector('svg');
      if (!svg) return null;
      const paths = [...svg.querySelectorAll('path')].map((p) => p.getAttribute('d'));
      return { paths, w: svg.getBoundingClientRect().width, h: svg.getBoundingClientRect().height };
    });
    assert.ok(icon, '图标钮里应有 svg');
    assert.equal(icon.paths.length, 2, '竖排 >><< 由上下两枚 chevron 组成');
    assert.ok(icon.h >= icon.w, `图标应竖向排布（w=${icon.w} h=${icon.h}）`);
    assert.equal(await btn.isDisabled(), false, '目录都展开时按钮应可用');

    // ③ 点「收起全部条目」：子 / 孙行全消失，只剩根行；落盘 []；按钮置灰
    await btn.click();
    await page.waitForFunction((ids) => {
      const cur = new Set([...document.querySelectorAll('.sb-tree .sb-row[data-entry-id]')].map((r) => r.dataset.entryId));
      return ids.every((id) => !cur.has(id));
    }, [kidA1.id, grandA.id, kidA2.id, kidB.id], { timeout: 5_000 });
    assert.deepEqual((await visibleIds()).sort(), [parentA.id, parentB.id, leaf.id].sort(), '收起全部后只剩根行');
    assert.equal(await page.evaluate(() => localStorage.getItem('nx-sk-sidebar-expanded')), '[]', '展开态应落盘为空数组');
    assert.equal(await btn.isDisabled(), true, '全收起后按钮应置灰');

    // ④ 刷新：保持全收起（空数组不再被默认全展开覆盖）
    await page.reload({ waitUntil: 'networkidle' });
    await row(parentA.id).waitFor({ timeout: 15_000 });
    await page.waitForTimeout(400);
    assert.deepEqual((await visibleIds()).sort(), [parentA.id, parentB.id, leaf.id].sort(), '刷新后应保持全收起');
    assert.equal(await btn.isDisabled(), true, '刷新后仍无展开目录，按钮保持置灰');

    // ⑤ 点父目录行（#63）：只展开它自己，子行回来、孙行仍收起；按钮恢复可用
    await row(parentA.id).click();
    await page.waitForFunction((id) => !!document.querySelector(`.sb-row[data-entry-id="${id}"]`), kidA1.id, { timeout: 5_000 });
    await page.waitForTimeout(250);
    const afterExpand = await visibleIds();
    assert.ok(afterExpand.includes(kidA1.id) && afterExpand.includes(kidA2.id), '点子目录行应展开其直接子行');
    assert.ok(!afterExpand.includes(grandA.id), '孙行仍应保持收起（只展开了被点的那一层）');
    assert.ok(!afterExpand.includes(kidB.id), '另一个目录仍保持收起');
    assert.equal(await page.evaluate(() => localStorage.getItem('nx-sk-sidebar-expanded')), JSON.stringify([parentA.id]));
    assert.equal(await btn.isDisabled(), false, '有展开目录后按钮恢复可用');

    // ⑥ 搜索过滤时展开态交给结果接管：按钮置灰
    await page.locator('.sb-search input').fill('勇者');
    await page.waitForTimeout(100);
    assert.equal(await btn.isDisabled(), true, '搜索过滤时「收起全部条目」应置灰');
    await page.locator('.sb-search input').fill('');
    await page.waitForTimeout(100);

    // 再点一次收起全部：确认可重复收起，且指示器在选中行被收起隐藏后不残留
    await btn.click();
    await page.waitForFunction((id) => !document.querySelector(`.sb-row[data-entry-id="${id}"]`), kidA1.id, { timeout: 5_000 });
    assert.deepEqual((await visibleIds()).sort(), [parentA.id, parentB.id, leaf.id].sort(), '第二次收起全部同样只剩根行');

    assert.deepEqual(errors, [], `浏览器报错：${errors.join(' | ')}`);
  } catch (e) {
    throw new Error(`${e?.message || e}\n服务端日志:\n${log.join('')}`);
  } finally {
    if (browser) await browser.close();
    child.kill();
  }
});
