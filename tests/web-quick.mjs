// quick 浏览器 SOP：状态卡 → Peek 工作台 → 左贴 → 流式右出 → 收进历史 → 刷新后历史还在。
//
// 为什么必须在浏览器里跑：值形状能单测，但「两栏是否并排、流式是否逐段出现、
// 完成后历史是否追加进同一条字段值、刷新后是否还能读回」只有真点一遍才知道。
// 上游用进程内的 mock OpenAI 兼容服务（真 SDK、真 SSE，只是不花钱）。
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
  if (fromEnv) return existsSync(fromEnv) ? fromEnv : null;
  const cands = process.platform === 'win32'
    ? ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe']
    : ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'];
  return cands.find((p) => existsSync(p)) || null;
}

async function havePlaywright() {
  try {
    await import('playwright-core');
    return true;
  } catch {
    return false;
  }
}

/** 进程内 mock：OpenAI 兼容的 /v1/chat/completions，分 4 段吐固定文本。 */
function startMockLlm() {
  const chunks = ['译文', '从这里', '开始', '。'];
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
      const timer = setInterval(() => {
        if (i < chunks.length) {
          res.write(`data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', created: 1, model: parsed.model, choices: [{ index: 0, delta: { content: chunks[i] }, finish_reason: null }] })}\n\n`);
          i += 1;
          return;
        }
        clearInterval(timer);
        res.write(`data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', created: 1, model: parsed.model, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 3, completion_tokens: 4, total_tokens: 7 } })}\n\n`);
        res.write('data: [DONE]\n\n');
        res.end();
      }, 30);
      res.on('close', () => clearInterval(timer));
    });
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port }));
  });
}

function startServer(port, home) {
  const env = { ...process.env, NX_SK_HOME: home, NX_SK_STORE_DB: join(home, 'nxsk.db') };
  delete env.NX_SK_PASSPHRASE;
  delete env.NX_SK_LLM_API_KEY; // 强制用设置表里的 key（验证设置链路，而不是环境变量）
  const child = spawn(process.execPath, [BIN, 'serve', '--port', String(port), '--no-open'], {
    env, cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'],
  });
  const log = [];
  child.stdout.on('data', (c) => log.push(String(c)));
  child.stderr.on('data', (c) => log.push(String(c)));
  return { child, log };
}

async function waitUp(base, tries = 160) {
  for (let i = 0; i < tries; i += 1) {
    try {
      const r = await fetch(`${base}/api/bootstrap`);
      if (r.ok) return;
    } catch { /* 还没起来 */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`服务没起来: ${base}`);
}

const noPlaywright = !(await havePlaywright());
const skip = noPlaywright ? 'playwright-core 未安装（pnpm i 后再跑）' : (chromePath() ? false : '本机没有 Chrome（用 NX_SK_CHROME 指定）');

test('web quick SOP：状态卡 → 左贴右答流式 → 收进历史 → 刷新读回', { skip, timeout: 240_000 }, async () => {
  const { chromium } = await import('playwright-core');
  const home = await mkdtemp(join(tmpdir(), 'nx-sk-quick-'));
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const mock = await startMockLlm();
  const { child, log } = startServer(port, home);
  let browser;
  try {
    await waitUp(base);

    // 连接走设置表：平台 / 地址 / 模型 / key 全部写进设置（和用户在设置页填的一致）。
    const patched = await fetch(`${base}/api/settings`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        set: {
          llmProvider: 'openai-compatible',
          llmBaseUrl: `http://127.0.0.1:${mock.port}/v1`,
          llmModel: 'mock-model',
          llmApiKey: 'sk-mock',
        },
      }),
    }).then((r) => r.json());
    assert.equal(patched.ok, true, JSON.stringify(patched));

    const created = await fetch(`${base}/api/entries`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        title: 'Quick 浏览器测试',
        set: {
          quick: {
            schema: 'nx-sk/quick@1',
            prompt: '把下面这段翻成中文，只给译文：\n{{input}}',
            input: '',
            output: '',
            status: 'idle',
            turns: [],
          },
        },
      }),
    }).then((r) => r.json());
    assert.equal(created.ok, true, JSON.stringify(created));
    const id = created.data.id;

    browser = await chromium.launch({ executablePath: chromePath(), headless: true });
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto(`${base}/#/demo?entry=${id}`, { waitUntil: 'networkidle' });

    // ① 主页面只是一张小卡：不铺输入框
    const chip = page.locator('.quick-chip');
    await chip.waitFor();
    const chipBox = await chip.boundingBox();
    assert.ok(chipBox && chipBox.height <= 64, '入口应该是一张小状态卡');
    assert.equal(await page.locator('.quick-input').count(), 0, '主页面不该有工作台输入框');

    // ② 点开 → 整页 Peek 工作台，左右两栏并排
    await chip.click();
    await page.locator('.quick-work').waitFor();
    const left = await page.locator('.quick-pane-in').boundingBox();
    const right = await page.locator('.quick-pane-out').boundingBox();
    assert.ok(left && right && left.x < right.x, '两栏应左右并排（左输入、右输出）');

    // ③ 左贴 → 生成 → 右边流式出现 → 收进历史
    await page.locator('.quick-input').fill('Hello world');
    await page.getByRole('button', { name: '生成', exact: true }).click();
    await page.locator('.quick-output').getByText('译文从这里开始。').waitFor({ timeout: 30_000 });
    await page.locator('.quick-turns .quick-turn').first().waitFor({ timeout: 10_000 });
    assert.match(await page.locator('.quick-turns').innerText(), /Hello world/);
    assert.match(await page.locator('.quick-turns').innerText(), /译文从这里开始。/);

    // ③b 任务 #107：粘贴即自动生成——不点按钮，直接触发一轮
    await page.locator('.quick-input').fill('');
    await page.locator('.quick-input').evaluate((el, text) => {
      const dt = new DataTransfer();
      dt.setData('text/plain', text);
      el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    }, 'Paste auto runs');
    await page.locator('.quick-turns .quick-turn').nth(1).waitFor({ timeout: 30_000 });
    assert.match(await page.locator('.quick-turns').innerText(), /Paste auto runs/);

    // ④ 刷新后历史还在（值内嵌 turns，不靠内存）。
    // Peek 子页有深链路由（?peek=<字段 key>）：先关掉再刷新，验证的是「数据仍在」而不是深链重开。
    await page.keyboard.press('Escape');
    await page.locator('.quick-work').waitFor({ state: 'detached', timeout: 5000 });
    await page.reload({ waitUntil: 'networkidle' });
    await page.locator('.quick-chip').waitFor();
    assert.match(await page.locator('.quick-chip').innerText(), /2 轮/);
    await page.locator('.quick-chip').click();
    await page.locator('.quick-turns .quick-turn').first().waitFor({ timeout: 10_000 });

    // ⑤ 服务端值形状：turns 里是每一轮的输入 + 完整输出
    const dump = await (await fetch(`${base}/api/entries/${encodeURIComponent(id)}`)).json();
    const key = dump.data.structure.find((n) => n.label === 'quick')?.key;
    const doc = dump.data.values[key];
    assert.equal(doc.turns.length, 2);
    assert.equal(doc.turns[0].input, 'Hello world');
    assert.equal(doc.turns[0].output, '译文从这里开始。');
    assert.equal(doc.turns[0].status, 'done');
    assert.equal(doc.turns[1].input, 'Paste auto runs');
    assert.equal(doc.turns[1].status, 'done');

    assert.deepEqual(errors, [], `浏览器报错：${errors.join(' | ')}`);
  } catch (e) {
    throw new Error(`${e?.message || e}\n服务端日志:\n${log.join('')}`);
  } finally {
    if (browser) await browser.close();
    child.kill();
    mock.server.close();
  }
});
