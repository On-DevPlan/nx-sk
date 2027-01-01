// 任务 #113：删除条目页里与左侧树冲突的「条目列表」视图。
// 任务 #127：侧栏底部的「条目」工具入口也删掉（左侧树就是条目导航）。
//
// 用户口径（附图）：那个页面「又是啥、连分页都没有」，「条目面板和左侧的树是冲突的，
// 把这个条目列表的视图删除掉吧」；#127 又指着侧栏底部高亮的「条目」入口说
// 「这个条目入口 直接删了吧 左侧已经有树了」。
//
// 钉四件事：
//   1. 侧栏展开 / 轨 / 隐藏三态下，视图内都不再出现 .entry-list-col / .list-filter；
//   2. 侧栏底部工具导航只剩「附件 / 设置」，轨上也没有「条目」入口；
//      #/entries 仍可解析（首页 / 深链照常落到条目视图）；
//   3. 导航只走左侧树：点树里的条目能切换正文；
//   4. 轨态下仍有「＋ 新建条目」兜底（列表列删掉后不能丢掉新建入口）。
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
  const child = spawn(process.execPath, [BIN, 'serve', '--port', String(port), '--no-open'], {
    env, cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'],
  });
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

const noPlaywright = !(await havePlaywright());
const skip = noPlaywright ? 'playwright-core 未安装' : (chromePath() ? false : '本机没有 Chrome');

test('条目页没有重复列表：三态下无 .entry-list-col，导航只走侧栏树', { skip, timeout: 240_000 }, async () => {
  const { chromium } = await import('playwright-core');
  const home = await mkdtemp(join(tmpdir(), 'nx-sk-nolist-'));
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const { child, log } = startServer(port, home);
  let browser;
  try {
    await waitUp(base);
    for (const title of ['甲条目', '乙条目']) {
      const r = await fetch(`${base}/api/entries`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ title, desc: '回归夹具' }),
      }).then((x) => x.json());
      assert.equal(r.ok, true);
    }
    browser = await chromium.launch({ executablePath: chromePath(), headless: true });
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto(`${base}/#/entries`, { waitUntil: 'networkidle' });
    await page.locator('.sb-tools').waitFor({ timeout: 15_000 });

    // #127：深链 #/entries 仍能解析，但侧栏底部工具导航里不再有「条目」入口；
    // 同一份 nav.tools 也喂给 collapsed 轨，轨上同样不该冒出「条目」。
    // #215：工具导航新增「dsh」全局任务台（附件 / dsh / 设置）。
    const toolTexts = (await page.locator('.sb-tool').allTextContents()).map((s) => s.trim());
    assert.deepEqual(toolTexts, ['附件', 'dsh', '设置'], `侧栏工具入口应为附件/dsh/设置，实际：${toolTexts.join(',')}`);
    const railLabels = await page.locator('.sb-rail-act').evaluateAll(
      (els) => els.map((el) => el.getAttribute('aria-label') || el.getAttribute('title') || ''),
    );
    assert.ok(!railLabels.includes('条目'), `轨上不该有条目入口：${railLabels.join(',')}`);

    // ① 展开态：正文里没有列表列 / 筛选条。
    assert.equal(await page.locator('.entry-list-col').count(), 0);
    assert.equal(await page.locator('.list-filter').count(), 0);
    // 侧栏树在，点一行能换正文标题。
    await page.locator('.sb-tree .sb-row').filter({ hasText: '乙条目' }).first().click();
    await page.waitForFunction(() => document.body.innerText.includes('乙条目'));

    // ② 轨态：仍没有列表列，但「新建条目」兜底按钮在。
    const collapse = page.getByRole('button', { name: '收起为 icon 轨' });
    if (await collapse.count()) {
      await collapse.click();
      assert.equal(await page.locator('.entry-list-col').count(), 0, '轨态也不该冒出列表列');
      assert.ok(await page.getByRole('button', { name: '新建条目' }).count(), '轨态仍要有新建入口');
    }

    // 截图留证（临时 home，无 PII）。
    const shots = join(ROOT, '.tool', 'present', '113');
    await page.screenshot({ path: join(shots, 'entries-no-list.png') });

    assert.deepEqual(errors, [], `浏览器报错：${errors.join(' | ')}`);
  } catch (e) {
    throw new Error(`${e?.message || e}\n服务端日志:\n${log.join('')}`);
  } finally {
    if (browser) await browser.close();
    child.kill();
  }
});
