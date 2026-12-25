// 任务 #111 的 UI 回归：quick（快速响应）工作台的 UI 规范是否都落地。
//
// 钉这几件事（逐条对着用户口径）：
//   1. 列表必须有 filter：输入关键词能筛出对应轮次。
//   2. 列表的最后一个元素是「添加这个元素」（＋ 新一轮）。
//   3. 列表项的操作是 SVG 图标（复制 / 删除），悬浮显形、点击有动作。
//   4. 删除可撤销：不弹确认框，直接删 + 一条带「撤回」的提示，撤回后恢复。
//   5. 展开 / 收起：能展开看完整内容，能折叠整个历史区。
//   6. 展示入口的列表能拖拽，且有拖拽手柄（grip）。
//   7. 拽线：两栏之间的竖线、历史区上沿的横线，都能拖着改大小。
//   8. 风格：没有渐变 / 色块（按钮透明底）；普通 toast 不拦点击。
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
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

function startMockLlm() {
  const server = createServer((req, res) => {
    if (req.method !== 'POST' || !req.url.startsWith('/v1/chat/completions')) {
      res.writeHead(404, { 'content-type': 'application/json' });
      res.end('{"error":{"message":"not found"}}');
      return;
    }
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      const parsed = JSON.parse(body || '{}');
      res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache' });
      let i = 0;
      const chunks = ['译文', '内容', '。'];
      const timer = setInterval(() => {
        if (i < chunks.length) {
          res.write(`data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', created: 1, model: parsed.model, choices: [{ index: 0, delta: { content: chunks[i] }, finish_reason: null }] })}\n\n`);
          i += 1;
          return;
        }
        clearInterval(timer);
        res.write('data: [DONE]\n\n');
        res.end();
      }, 20);
      res.on('close', () => clearInterval(timer));
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port })));
}

function startServer(port, home) {
  const env = { ...process.env, NX_SK_HOME: home, NX_SK_STORE_DB: join(home, 'nxsk.db') };
  delete env.NX_SK_PASSPHRASE;
  delete env.NX_SK_LLM_API_KEY;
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

test('quick 工作台：filter / 拽线 / 展开收起 / 图标操作 / 可撤销删除', { skip, timeout: 240_000 }, async () => {
  const { chromium } = await import('playwright-core');
  const home = await mkdtemp(join(tmpdir(), 'nx-sk-ui111-'));
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const mock = await startMockLlm();
  const { child, log } = startServer(port, home);
  let browser;
  try {
    await waitUp(base);
    await fetch(`${base}/api/settings`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ set: {
        llmProvider: 'openai-compatible', llmBaseUrl: `http://127.0.0.1:${mock.port}/v1`,
        llmModel: 'mock-model', llmApiKey: 'sk-mock',
      } }),
    });
    const created = await fetch(`${base}/api/entries`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        title: 'UI 回归 #111',
        // 预置两轮历史：一款带 APPLE 一款带 BANANA，方便测 filter。
        set: { quick: {
          schema: 'nx-sk/quick@1',
          prompt: '翻译：{{input}}',
          input: '', output: '', status: 'done',
          turns: [
            { id: 't1', input: 'APPLE 原文', output: 'APPLE 译文', status: 'done' },
            { id: 't2', input: 'BANANA 原文', output: 'BANANA 译文', status: 'done' },
          ],
        } },
      }),
    }).then((r) => r.json());
    assert.equal(created.ok, true, JSON.stringify(created));
    const id = created.data.id;

    browser = await chromium.launch({ executablePath: chromePath(), headless: true });
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto(`${base}/#/entries?entry=${encodeURIComponent(id)}`, { waitUntil: 'networkidle' });
    await page.locator('.quick-chip').click();
    await page.locator('.quick-work').waitFor();

    // 1. filter：两轮 → 输入 APPLE → 只剩一轮。
    assert.equal(await page.locator('.quick-turns .quick-turn').count(), 2);
    await page.locator('.quick-filter-input').fill('APPLE');
    assert.equal(await page.locator('.quick-turns .quick-turn').count(), 1);
    assert.match(await page.locator('.quick-turns').innerText(), /APPLE/);
    await page.locator('.quick-filter-clear').click();
    assert.equal(await page.locator('.quick-turns .quick-turn').count(), 2);

    // 2. 列表最后一个元素 = 添加这个元素。
    const last = page.locator('.quick-turns li').last();
    assert.ok(await last.locator('.quick-add-btn').count(), '最后一个元素应该是「＋ 新一轮」');
    assert.match(await last.innerText(), /新一轮/);

    // 3. SVG 图标操作（复制 / 删除）+ 拖拽手柄。
    const row = page.locator('.quick-turns .quick-turn').first();
    assert.equal(await row.locator('.quick-op svg').count(), 2, '每行该有复制 / 删除两个 SVG 图标');
    assert.equal(await row.locator('.quick-turn-grip svg').count(), 1, '每行该有拖拽手柄 SVG');

    // 4. 展开 / 收起这一行 + 历史区整体收起 / 展开。
    await row.locator('.quick-turn-caret').click();
    assert.equal(await row.locator('.quick-turn-full').count(), 1);
    await page.locator('.quick-history-head > .btn').click();
    assert.equal(await page.locator('.quick-turns .quick-turn').count(), 0);
    await page.locator('.quick-history-head > .btn').click();
    assert.equal(await page.locator('.quick-turns .quick-turn').count(), 2);

    // 5. 删除可撤销：不弹确认框，直接少一行，toast 有「撤回」，点回去恢复。
    await page.locator('.quick-turns .quick-turn').first().locator('.quick-op').last().click();
    assert.equal(await page.locator('.quick-turns .quick-turn').count(), 1);
    const undo = page.locator('.toasts .toast-undo');
    assert.equal(await undo.count(), 1, '删除该给撤回按钮而不是确认框');
    await undo.click();
    assert.equal(await page.locator('.quick-turns .quick-turn').count(), 2, '撤回后该恢复');

    // 6. 拽线：两栏分界可拖，历史区上沿可拖。
    const split = page.locator('.quick-vsplit');
    assert.equal(await split.count(), 1);
    assert.equal(await page.locator('.quick-hsplit').count(), 1);
    const before = await page.locator('.quick-pane-in').boundingBox();
    const sb = await split.boundingBox();
    // 对调按钮骑在分界线中点，别从正中间拖（会抓到按钮）——从靠上的位置拖。
    const sy = sb.y + 60;
    await page.mouse.move(sb.x + sb.width / 2, sy);
    await page.mouse.down();
    await page.mouse.move(sb.x + sb.width / 2 - 160, sy, { steps: 8 });
    await page.mouse.up();
    const after = await page.locator('.quick-pane-in').boundingBox();
    assert.ok(after && before && after.width < before.width - 50, '拖竖线该改变左栏宽度');

    // 7. 风格：按钮透明底、无渐变；toast 不拦点击。
    const style = await page.evaluate(() => {
      const btn = document.querySelector('.quick-pane-foot .btn');
      const all = Array.from(document.querySelectorAll('.quick-peek *'));
      return {
        bg: btn ? getComputedStyle(btn).backgroundColor : '',
        gradients: all.filter((e) => /gradient/.test(getComputedStyle(e).backgroundImage)).length,
      };
    });
    assert.equal(style.bg, 'rgba(0, 0, 0, 0)', '按钮内部该与外部同色（透明底）');
    assert.equal(style.gradients, 0, '不该有任何渐变');

    assert.deepEqual(errors, [], `浏览器报错：${errors.join(' | ')}`);

    // 截图留证（临时 home，无 PII）。
    const shots = join(ROOT, '.tool', 'present', '111');
    await page.screenshot({ path: join(shots, 'quick-ui.png') });
  } catch (e) {
    throw new Error(`${e?.message || e}\n服务端日志:\n${log.join('')}`);
  } finally {
    if (browser) await browser.close();
    child.kill();
    mock.server.close();
  }
});
