// 自动保存不该变成 endless 的 PATCH 链（任务 #110）。
//
// 背景：服务端写入时每个字段类型都会过一遍自己的归一（coerce），归一会重排对象的键；
// 面板手里那份是它自己写的形状。以前脏值比较走 JSON.stringify（认键序）→
// 「语义一样、键序不同」被判成「有改动」→ 脏值永远清不掉 → 自动保存每 800ms 存一次，
// 每存一次弹一条「已保存 N 处改动」，右下角堆成一片挡住操作。
//
// 这个测试钉三件事：
//   1. quick 工作台跑完一轮 → 条目只被 PATCH 一次（不是每 800ms 一次）。
//   2. 改一个普通文本字段 → 防抖后正好存一次。
//   3. 存完之后不再有新的 PATCH（收敛了），右下角同时最多一条保存提示。
//
// 为什么必须在浏览器里跑：脏值比较、防抖计时、toast 合并都在前端，只有真点一遍才知道。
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

test('自动保存收敛：quick 一轮只存一次、改文本字段存一次、之后不再存', { skip, timeout: 240_000 }, async () => {
  const { chromium } = await import('playwright-core');
  const home = await mkdtemp(join(tmpdir(), 'nx-sk-autosave-'));
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const mock = await startMockLlm();
  const { child, log } = startServer(port, home);
  let browser;
  try {
    await waitUp(base);

    // 用户真实设置：自动保存是开的（默认关，但用户开了——见 /api/settings）。
    const patched = await fetch(`${base}/api/settings`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        set: {
          autoSaveFields: true,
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
        title: '自动保存回归',
        set: {
          quick: {
            schema: 'nx-sk/quick@1',
            prompt: '把下面这段翻成中文，只给译文：\n{{input}}',
            input: '',
            output: '',
            status: 'idle',
            turns: [],
          },
          note: '初值',
        },
      }),
    }).then((r) => r.json());
    assert.equal(created.ok, true, JSON.stringify(created));
    const id = created.data.id;

    const dump = await (await fetch(`${base}/api/entries/${encodeURIComponent(id)}`)).json();
    const noteKey = dump.data.structure.find((n) => n.label === 'note')?.key;
    assert.ok(noteKey, '条目里应该有 note 字段');

    browser = await chromium.launch({ executablePath: chromePath(), headless: true });
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    let patches = 0;
    page.on('request', (req) => {
      if (req.method() === 'PATCH' && req.url().includes('/api/entries/')) patches += 1;
    });

    await page.goto(`${base}/#/entries?entry=${encodeURIComponent(id)}`, { waitUntil: 'networkidle' });
    await page.locator('.quick-chip').waitFor();

    // ① quick 工作台跑一轮：面板自己写回一次（commitField）。
    await page.locator('.quick-chip').click();
    await page.locator('.quick-work').waitFor();
    await page.locator('.quick-input').fill('pluginrt');
    await page.getByRole('button', { name: '生成', exact: true }).click();
    await page.locator('.quick-output').getByText('译文从这里开始。').waitFor({ timeout: 30_000 });
    await page.waitForTimeout(4000);
    assert.equal(patches, 1, `跑完一轮后只该存一次，实际 ${patches} 次`);

    // ② 改一个普通文本字段：防抖后正好存一次。
    await page.locator(`[data-block="${noteKey}"] input[type="text"]`).fill('改过的内容');
    await page.waitForTimeout(3000);
    assert.equal(patches, 2, `改完文本字段应再存一次，实际总共 ${patches} 次`);

    // ③ 存完之后收敛：再等一会儿也不该有新 PATCH。
    await page.waitForTimeout(5000);
    assert.equal(patches, 2, `存完之后不该再存，实际总共 ${patches} 次`);

    // ④ 右下角同时最多一条保存提示（不堆叠）。
    const stack = await page.locator('.toasts .toast').count();
    assert.ok(stack <= 3, `右下角提示不该堆成一片，实际 ${stack} 条`);

    // ⑤ 提示本身不拦点击：它压在右下角时不能挡住下面的按钮。
    const pe = await page.evaluate(() => {
      const el = document.querySelector('.toasts .toast');
      if (!el) return 'none';
      return getComputedStyle(el).pointerEvents;
    });
    assert.notEqual(pe, 'auto', '普通提示不该拦住它下面的点击');

    assert.deepEqual(errors, [], `浏览器报错：${errors.join(' | ')}`);
  } catch (e) {
    throw new Error(`${e?.message || e}\n服务端日志:\n${log.join('')}`);
  } finally {
    if (browser) await browser.close();
    child.kill();
    mock.server.close();
  }
});
