// 任务 #215：左侧栏底部的 dsh 全局任务台（#/dsh）。
//
// 钉四件事：
//   1. 侧栏工具导航里出现「dsh」（顺序在附件与设置之间），点进去是全局任务台；
//   2. 普通网页里不给发送按钮（不留死按钮），只给「复制提示词」；
//   3. 三种模式 + 像字段一样的配置行（可增删），提示词预览 = 任务 + 配置字段 + 目录树（含条目 id）+ CLI 口径；
//   4. `?embed=dsh` 的 iframe 里点「交给 DSH」：桥把 prompt 发给父窗口，entryId = 固定的全局会话 key。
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

async function waitUp(base, tries = 200) {
  for (let i = 0; i < tries; i += 1) {
    try { const r = await fetch(`${base}/api/bootstrap`); if (r.ok) return; } catch { /* 还没起来 */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`服务没起来: ${base}`);
}

const noPlaywright = !(await havePlaywright());
const skip = noPlaywright ? 'playwright-core 未安装' : (chromePath() ? false : '本机没有 Chrome');

test('dsh 全局任务台：侧栏入口 / 配置字段 / 提示词预览 / 交给 DSH 的桥', { skip, timeout: 240_000 }, async () => {
  const { chromium } = await import('playwright-core');
  const home = await mkdtemp(join(tmpdir(), 'nx-sk-dsh-global-'));
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const env = { ...process.env, NX_SK_HOME: home, NX_SK_STORE_DB: join(home, 'nxsk.db') };
  delete env.NX_SK_PASSPHRASE;
  const child = spawn(process.execPath, [BIN, 'serve', '--port', String(port), '--no-open'], {
    env, cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'],
  });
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
    const parent = await api('/api/entries', 'POST', { title: '资料' });
    const kid = await api('/api/entries', 'POST', { title: '笔记', parent: parent.id });
    const other = await api('/api/entries', 'POST', { title: '工作' });

    browser = await chromium.launch({ executablePath: chromePath(), headless: true });
    const context = await browser.newContext({ viewport: { width: 1440, height: 950 } });
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

    await page.goto(`${base}/#/entries`, { waitUntil: 'networkidle' });
    await page.locator('.sb-tools').waitFor({ timeout: 15_000 });

    // ① 侧栏底部工具导航：附件 / dsh / 设置，点 dsh 进入全局任务台
    const toolTexts = (await page.locator('.sb-tool').allTextContents()).map((s) => s.trim());
    assert.deepEqual(toolTexts, ['附件', 'dsh', '设置'], `侧栏工具入口应含 dsh，实际：${toolTexts.join(',')}`);
    await page.locator('.sb-tool', { hasText: 'dsh' }).click();
    await page.locator('.dsh-page').waitFor({ timeout: 10_000 });
    assert.match(page.url(), /#\/dsh$/, '点 dsh 应落到 #/dsh');

    // 普通网页里没有发送按钮（不留死按钮），只有复制
    assert.equal(await page.locator('[data-dsh-send="global"]').count(), 0, '不在 DSH 面板里不该有发送按钮');
    assert.equal(await page.getByRole('button', { name: '复制提示词' }).count(), 1);

    // ② 三种模式
    const tabs = (await page.locator('.dsh-mode').allTextContents()).map((s) => s.trim());
    assert.deepEqual(tabs, ['目录结构', '环境与设置', '自由任务']);

    // ③ 目录结构：填任务 → 预览带条目 id / CLI 口径；加一行配置字段 → 预览跟着变
    await page.locator('.dsh-task').fill('把「工作」挂到「资料」下面，排在「笔记」之后');
    const preview = page.locator('[data-dsh-preview]');
    await preview.waitFor();
    const previewText = await preview.textContent();
    assert.match(previewText, /—— 任务 ——/);
    assert.match(previewText, /—— 目录树/);
    assert.ok(previewText.includes(parent.id) && previewText.includes(kid.id) && previewText.includes(other.id), '预览应带条目 id');
    assert.match(previewText, /entry move/);
    assert.match(previewText, /把「工作」挂到「资料」下面/);

    await page.getByRole('button', { name: '添加字段' }).click();
    const rows = page.locator('.dsh-config-row');
    await rows.last().locator('.dsh-config-key').fill('目标父条目');
    await rows.last().locator('.dsh-config-val').fill(parent.id);
    await page.waitForTimeout(120);
    assert.match(await preview.textContent(), new RegExp(`目标父条目 → ${parent.id}`), '配置字段应进提示词');

    // ④ 环境与设置：预填的设置键都在，值留空（当前值只在上下文段）
    await page.locator('.dsh-mode', { hasText: '环境与设置' }).click();
    const keys = await page.locator('.dsh-config-key').evaluateAll((els) => els.map((el) => el.value));
    assert.ok(keys.includes('entryScopeLimit'), `应预填常用设置键：${keys.join(',')}`);
    assert.equal(keys.includes('routeApiKey'), false, '凭据类设置不该出现在配置行里');
    const vals = await page.locator('.dsh-config-val').evaluateAll((els) => els.map((el) => el.value));
    assert.deepEqual(vals, keys.map(() => ''), 'env 模式的值应全部留空（当前值只在上下文里）');

    // ⑤ 复制提示词
    await page.locator('.dsh-task').fill('把 status 条数上限改成 8');
    await page.getByRole('button', { name: '复制提示词' }).click();
    const clip = await page.evaluate(() => navigator.clipboard.readText());
    assert.match(clip, /把 status 条数上限改成 8/);
    assert.match(clip, /setting set/);
    assert.match(clip, /—— 目录树/);

    // ⑥ DSH 面板：iframe 里发送 → 桥把 prompt 交给父窗口，entryId 用固定的全局会话 key
    await page.evaluate(() => localStorage.removeItem('nx-sk-dsh-panel'));
    await page.evaluate((src) => {
      document.body.innerHTML = `<iframe data-test-embed style="width:1400px;height:900px;border:0" src="${src}"></iframe>`;
      window.__dshMessages = [];
      window.addEventListener('message', (event) => {
        const data = event.data;
        if (!data || data.source !== 'nx-sk') return;
        const frame = document.querySelector('iframe[data-test-embed]');
        if (!frame || event.source !== frame.contentWindow) return;
        if (data.type === 'nx-sk:dsh:ready') {
          frame.contentWindow.postMessage({ source: 'dsh-nx-sk', type: 'nx-sk:dsh:host', info: { url: location.origin, cli: 'nx-sk' } }, '*');
          return;
        }
        if (data.type === 'nx-sk:dsh:prompt') {
          window.__dshMessages.push(data);
          frame.contentWindow.postMessage({
            source: 'dsh-nx-sk', type: 'nx-sk:dsh:ack', requestId: data.requestId, ok: true, sessionId: 'sess-global', reused: false,
          }, '*');
        }
      });
    }, `${base}/?embed=dsh#/dsh`);
    const frame = page.frameLocator('iframe[data-test-embed]');
    await frame.locator('.dsh-page').waitFor({ timeout: 15_000 });
    await frame.locator('.dsh-task').fill('把「笔记」移回根目录');
    await frame.locator('[data-dsh-send="global"]').click();
    const sent = await (async () => {
      for (let i = 0; i < 80; i += 1) {
        const list = await page.evaluate(() => window.__dshMessages);
        if (list.length) return list;
        await new Promise((r) => setTimeout(r, 100));
      }
      return [];
    })();
    assert.equal(sent.length, 1, '应把一条 prompt 发给宿主');
    assert.equal(sent[0].entryId, 'nx-sk:dsh:global', '全局任务用固定会话 key（宿主据此复用会话）');
    assert.match(sent[0].prompt, /把「笔记」移回根目录/);
    assert.ok(sent[0].prompt.includes(kid.id), 'prompt 应带条目 id');

    assert.deepEqual(errors, [], `浏览器报错：${errors.join(' | ')}`);
  } catch (e) {
    throw new Error(`${e?.message || e}\n服务端日志:\n${log.join('')}`);
  } finally {
    if (browser) await browser.close();
    child.kill();
  }
});
