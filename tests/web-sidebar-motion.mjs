// 任务 #175：侧栏交互质感（对照视频《同样是侧边栏，为什么差这么多？》六条）。
//
// 钉四件事（折叠 / 展开、拖拽调宽已有别的套件覆盖）：
//   ① 滑动指示器：高亮药丸跟着选中行 / 当前工具页走，切换后与选中行几何对齐，带过渡；
//   ② 平滑折叠：收起走过渡（.sb-anim / .sb-collapsing），宽度中途介于 52 与展开宽之间，
//      落定后进 collapsed 并显示 icon 轨；
//   ④ 浮出式菜单：收起态悬停 / 点击轨道「目录」直接浮出同一个 aside（.sb-float），
//      三态仍是 collapsed；浮层里点条目可跳转并收起；浮层头部「展开侧栏」才固定回布局；
//   ⑥ 拖拽排序：拖起后落点以下整体让位（translateY），松手重排并清掉所有拖拽态。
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
  if (fromEnv && existsSync(fromEnv)) return fromEnv;
  const cands = process.platform === 'win32'
    ? ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe']
    : ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'];
  return cands.find((p) => existsSync(p)) || null;
}

async function havePlaywright() {
  try { await import('playwright-core'); return true; } catch { return false; }
}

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
    try { const r = await fetch(`${base}/api/bootstrap`); if (r.ok) return; } catch { /* up soon */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`服务没起来: ${base}`);
}

const noPlaywright = !(await havePlaywright());
const skip = noPlaywright ? 'playwright-core 未安装' : (chromePath() ? false : '本机没有 Chrome');

test('web 侧栏质感：滑动指示器 / 平滑折叠 / 轨上浮出菜单 / 拖拽让位排序', { skip, timeout: 240_000 }, async () => {
  const { chromium } = await import('playwright-core');
  const home = await mkdtemp(join(tmpdir(), 'nx-sk-sbmotion-'));
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const { child, log } = startServer(port, home);
  let browser;
  try {
    await waitUp(base);
    const mk = (title) => fetch(`${base}/api/entries`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ title, desc: `${title} 的说明` }),
    }).then((r) => r.json()).then((j) => {
      assert.equal(j.ok, true, JSON.stringify(j));
      return j.data;
    });
    const A = await mk('甲条目');
    const B = await mk('乙条目');
    const C = await mk('丙条目');
    const D = await mk('丁条目');

    browser = await chromium.launch({ executablePath: chromePath(), headless: true });
    const page = await browser.newPage({ viewport: { width: 1440, height: 950 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto(`${base}/#/entries`, { waitUntil: 'networkidle' });
    await page.locator('.sb-tree .sb-row').first().waitFor({ timeout: 15_000 });

    const row = (id) => page.locator(`.sb-tree .sb-row[data-entry-id="${id}"]`);

    // ① 滑动指示器：选中行高亮药丸与选中行几何对齐，且带 transform 过渡
    await row(A.id).click();
    await page.waitForSelector('.sb-tree .sb-ind', { timeout: 5_000 });
    await page.waitForTimeout(350);
    const indA = await page.evaluate(() => {
      const ind = document.querySelector('.sb-tree .sb-ind');
      const sel = document.querySelector('.sb-tree .ant-tree-treenode-selected');
      if (!ind || !sel) return null;
      const a = ind.getBoundingClientRect(); const b = sel.getBoundingClientRect();
      return {
        dx: Math.round(a.x - b.x), dy: Math.round(a.y - b.y),
        dw: Math.round(a.width - b.width), dh: Math.round(a.height - b.height),
        top: Math.round(a.y),
        transition: getComputedStyle(ind).transitionProperty,
      };
    });
    assert.ok(indA, '选中行后应出现滑动指示器');
    for (const k of ['dx', 'dy', 'dw', 'dh']) assert.ok(Math.abs(indA[k]) <= 1, `指示器与选中行没对齐 ${k}=${indA[k]}`);
    assert.match(indA.transition, /transform/, '指示器过渡应包含 transform（滑过去而不是闪现）');

    await row(B.id).click();
    await page.waitForTimeout(350);
    const indB = await page.evaluate(() => {
      const ind = document.querySelector('.sb-tree .sb-ind');
      const sel = document.querySelector('.sb-tree .ant-tree-treenode-selected');
      const a = ind.getBoundingClientRect(); const b = sel.getBoundingClientRect();
      return { dx: Math.round(a.x - b.x), dy: Math.round(a.y - b.y), dh: Math.round(a.height - b.height), top: Math.round(a.y) };
    });
    for (const k of ['dx', 'dy', 'dh']) assert.ok(Math.abs(indB[k]) <= 1, `切行后指示器与选中行没对齐 ${k}=${indB[k]}`);
    assert.ok(indB.top > indA.top, '切到下一行后指示器应跟着下移');

    // 工具页也有自己的滑动指示器
    await page.locator('.sb-tool', { hasText: '设置' }).click();
    await page.waitForTimeout(350);
    const toolInd = await page.evaluate(() => {
      const ind = document.querySelector('.sb-tools .sb-ind');
      const on = document.querySelector('.sb-tool.on');
      if (!ind || !on) return null;
      const a = ind.getBoundingClientRect(); const b = on.getBoundingClientRect();
      return { dx: Math.round(a.x - b.x), dy: Math.round(a.y - b.y), dh: Math.round(a.height - b.height) };
    });
    assert.ok(toolInd, '工具页应出现滑动指示器');
    for (const k of ['dx', 'dy', 'dh']) assert.ok(Math.abs(toolInd[k]) <= 1, `工具指示器没对齐 ${k}=${toolInd[k]}`);

    await row(A.id).click(); // 回到条目页
    await page.waitForFunction((id) => location.hash.includes(id), A.id, { timeout: 5_000 });
    await page.waitForTimeout(350);

    // ② 平滑折叠：宽度过渡中途存在，落定进 collapsed 并露出 icon 轨
    const w0 = await page.evaluate(() => Math.round(document.querySelector('.sb').getBoundingClientRect().width));
    await page.locator('button[aria-label="收起为 icon 轨"]').click();
    await page.waitForFunction((startW) => {
      const sb = document.querySelector('.sb');
      if (!sb || !sb.classList.contains('sb-collapsing')) return false;
      const w = sb.getBoundingClientRect().width;
      return w < startW - 4 && w >= 52;
    }, w0, { timeout: 3_000 });
    const midW = await page.evaluate(() => Math.round(document.querySelector('.sb').getBoundingClientRect().width));
    assert.ok(midW >= 52 && midW < w0, `折叠中途宽度应在 52 与 ${w0} 之间，实际 ${midW}`);
    await page.waitForFunction(
      () => document.querySelector('.sb')?.classList.contains('sb-off')
        && localStorage.getItem('nx-sk-sidebar-state') === 'collapsed',
      null, { timeout: 3_000 },
    );
    assert.equal(await page.locator('.sb-rail').isVisible(), true, '收起后应显示 icon 轨');

    // ④ 浮出式菜单：悬停轨道「目录」直接浮出同一个 aside，保持 collapsed
    const railBox = await page.locator('.sb-rail-main').boundingBox();
    assert.ok(railBox, '轨道主按钮应有几何');
    await page.mouse.move(railBox.x + railBox.width / 2, railBox.y + 60);
    await page.locator('.sb.sb-float').waitFor({ state: 'visible', timeout: 3_000 });
    const peek = await page.evaluate(() => {
      const sb = document.querySelector('.sb');
      return { state: localStorage.getItem('nx-sk-sidebar-state'), pos: getComputedStyle(sb).position };
    });
    assert.equal(peek.state, 'collapsed', '浮层出现时三态仍应是 collapsed（临时态不落盘）');
    assert.equal(peek.pos, 'fixed', '浮层应是 fixed 覆盖层');
    // 移开 → 收回
    await page.mouse.move(700, 400);
    await page.waitForFunction(() => !document.querySelector('.sb.sb-float'), null, { timeout: 2_000 });

    // 点击轨道「目录」也能唤出浮层，点浮层里的条目直接跳转并收起
    await page.mouse.click(railBox.x + railBox.width / 2, railBox.y + 60);
    await page.locator('.sb.sb-float').waitFor({ state: 'visible', timeout: 3_000 });
    await page.locator('.sb.sb-float .sb-row').filter({ hasText: '乙条目' }).first().click();
    await page.waitForFunction(() => !document.querySelector('.sb.sb-float'), null, { timeout: 3_000 });
    assert.ok((await page.url()).includes(B.id), '浮层里点条目应跳转到该条目');
    assert.equal(await page.evaluate(() => localStorage.getItem('nx-sk-sidebar-state')), 'collapsed', '跳转后三态仍是 collapsed');

    // 浮层头部「展开侧栏」把它固定回布局
    await page.mouse.click(railBox.x + railBox.width / 2, railBox.y + 60);
    await page.locator('.sb.sb-float button[aria-label="展开侧栏"]').click();
    await page.waitForFunction(() => {
      const sb = document.querySelector('.sb');
      return !!sb && !sb.classList.contains('sb-float') && !sb.classList.contains('sb-off')
        && !sb.classList.contains('sb-anim') && sb.getBoundingClientRect().width >= 200;
    }, null, { timeout: 3_000 });
    assert.equal(await page.evaluate(() => localStorage.getItem('nx-sk-sidebar-state')), 'expanded');
    await page.waitForTimeout(250);

    // ⑥ 拖拽排序：拖起后落点以下整体让位，松手重排，拖拽态清干净
    const srcBox = await row(D.id).boundingBox();
    const dstBox = await row(B.id).boundingBox();
    assert.ok(srcBox && dstBox);
    await page.mouse.move(srcBox.x + 60, srcBox.y + srcBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(srcBox.x + 60, srcBox.y + srcBox.height / 2 + 6, { steps: 3 });
    await page.mouse.move(dstBox.x + 60, dstBox.y + 1, { steps: 5 });
    await page.mouse.move(dstBox.x + 60, dstBox.y + 2); // 冲掉 Chromium 合并的最后一个 dragover
    await page.waitForSelector('.sb-tree .ant-tree-treenode.sb-dragging', { timeout: 3_000 });
    await page.waitForSelector('.sb-tree .ant-tree-treenode.notion-drop-before', { timeout: 3_000 });
    const moved = await page.evaluate(() => {
      const nodes = [...document.querySelectorAll('.sb-tree .ant-tree-treenode')];
      return {
        shifted: nodes.filter((n) => n.style.transform.startsWith('translateY(')).length,
        dragging: nodes.filter((n) => n.classList.contains('sb-dragging')).length,
      };
    });
    assert.ok(moved.shifted >= 2, `落点及以下的行应整体下移让位（实际移位 ${moved.shifted} 行）`);
    assert.equal(moved.dragging, 1, '拖起的源行应标半透明');
    await page.mouse.up();
    await page.waitForFunction(([did, bid]) => {
      const ids = [...document.querySelectorAll('.sb-tree .sb-row')].map((r) => r.dataset.entryId);
      return ids.indexOf(did) > -1 && ids.indexOf(bid) > -1 && ids.indexOf(did) < ids.indexOf(bid);
    }, [D.id, B.id], { timeout: 8_000 });
    const orderAfter = await page.evaluate(() => [...document.querySelectorAll('.sb-tree .sb-row')].map((r) => r.dataset.entryId));
    assert.deepEqual(orderAfter, [A.id, D.id, B.id, C.id], '拖到乙条目前面后顺序应为 甲 / 丁 / 乙 / 丙');
    assert.equal(await page.locator('.sb-tree .ant-tree-treenode.sb-dragging').count(), 0, '松手后拖拽高亮应清掉');
    assert.equal(await page.locator('.sb-tree .ant-tree-treenode.notion-drop-before').count(), 0, '松手后落点线应清掉');
    const leftovers = await page.evaluate(() => [...document.querySelectorAll('.sb-tree .ant-tree-treenode')]
      .filter((n) => n.style.transform).length);
    assert.equal(leftovers, 0, '松手后不应残留让位位移');

    assert.deepEqual(errors, [], `浏览器报错：${errors.join(' | ')}`);
  } catch (e) {
    throw new Error(`${e?.message || e}\n服务端日志:\n${log.join('')}`);
  } finally {
    if (browser) await browser.close();
    child.kill();
  }
});
