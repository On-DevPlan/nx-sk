// 浏览器 SOP（v15 条目优先）：一条新条目在 Web 上的完整生命周期。
//
//   新建条目（带字段）→ 打开条目页 → 结构树渲染 → 改字段 → 保存 → 服务端读回 →
//   删除条目 → 列表不再出现。
//
// 全程真起服务、真开 Chrome、真点按钮；数据住在一次性 NX_SK_HOME 里。
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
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

async function waitUp(base, tries = 160) {
  for (let i = 0; i < tries; i += 1) {
    try {
      const r = await fetch(`${base}/api/bootstrap`);
      if (r.ok) return await r.json();
    } catch { /* 还没起来 */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`服务没起来: ${base}`);
}

const noPlaywright = !(await havePlaywright());
const noChrome = !chromePath();
const skip = noPlaywright ? 'playwright-core 未安装（pnpm i 后再跑）' : (noChrome ? '本机没有 Chrome（用 NX_SK_CHROME 指定）' : false);

test('web SOP：条目 / 字段 / 保存 / 删除', { skip, timeout: 240_000 }, async () => {
  const { chromium } = await import('playwright-core');
  const home = await mkdtemp(join(tmpdir(), 'nx-sk-web-'));
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const { child, log } = startServer(port, home);
  let browser;
  let page;
  const step = async (name, fn) => {
    try { await fn(); process.stdout.write(`  ok · ${name}\n`); } catch (e) { throw new Error(`[${name}] ${e?.message || e}`); }
  };
  const api = async (path, method = 'GET', body) => {
    const r = await fetch(`${base}${path}`, {
      method,
      headers: body ? { 'content-type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    const j = await r.json();
    if (!j.ok) throw new Error(`${method} ${path}: ${j.error}`);
    return j.data;
  };

  try {
    await waitUp(base);
    const created = await api('/api/entries', 'POST', {
      title: 'SOP 条目', desc: '浏览器生命周期用例',
      set: { 名称: 'SOP 条目', 数量: 3, 完成: true },
    });
    await api(`/api/entries/${created.id}/blocks`, 'POST', { key: 'sec', kind: 'container', layout: 'stack', title: '小节' });
    // v16：字段 key 由系统生成；测试按名称（名称/数量/完成）定位。
    for (const name of ['名称', '数量', '完成']) {
      const k = (await api(`/api/entries/${created.id}`)).structure.find((n) => n.label === name)?.key;
      await api(`/api/entries/${created.id}/blocks/move`, 'POST', { key: k, to: 'sec' });
    }

    browser = await chromium.launch({ executablePath: chromePath(), headless: true });
    page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

    await page.goto(`${base}/#/entries?entry=${created.id}`, { waitUntil: 'networkidle' });
    await page.locator('.board-tree').waitFor({ timeout: 15_000 });

    await step('条目页按结构树渲染块', async () => {
      const ent = await api(`/api/entries/${created.id}`);
      assert.ok(ent.structure.some((n) => n.key === 'sec' && n.kind === 'container'));
      assert.equal(await page.locator('.board-tree .blk').count(), ent.structure.filter((n) => n.kind === 'field').length);
    });

    await step('修改字段后保存，服务端读回新值', async () => {
      const input = page.locator('[data-name="名称"] input, [data-name="名称"] textarea').first();
      await input.fill('SOP 改名');
      await page.getByRole('button', { name: '保存', exact: true }).click();
      await page.waitForTimeout(600);
      const ent = await api(`/api/entries/${created.id}`);
      const nameKey = ent.structure.find((n) => n.label === '名称')?.key;
      assert.equal(ent.values[nameKey], 'SOP 改名');
    });

    await step('切换文档模式', async () => {
      await page.getByRole('button', { name: '更多条目操作' }).click();
      await page.getByText('切换为文档视图').click();
      await page.locator('.board-doc').waitFor({ timeout: 10_000 });
      const ent = await api(`/api/entries/${created.id}`);
      assert.equal(ent.viewMode, 'doc');
    });

    await step('删除条目后列表不再出现', async () => {
      await api(`/api/entries/${created.id}`, 'DELETE');
      const list = await api('/api/entries');
      assert.equal(list.entries.some((e) => e.id === created.id), false);
    });

    await step('没有页面级异常', async () => {
      assert.deepEqual(errors.filter((e) => !/favicon|ResizeObserver/.test(e)), []);
    });
  } finally {
    if (browser) await browser.close().catch(() => {});
    child.kill();
    await new Promise((r) => setTimeout(r, 300));
    if (process.env.NX_SK_KEEP_HOME !== '1') await rm(home, { recursive: true, force: true }).catch(() => {});
    if (log.some((l) => /Error|error TS/.test(l))) process.stderr.write(log.join(''));
  }
});