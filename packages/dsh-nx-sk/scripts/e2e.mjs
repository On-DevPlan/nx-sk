// dsh-nx-sk · 端到端自动化测试（真实 dsh 0.4 Web + 真实 nx-sk Web + 一个本地假模型）
//
// 流程（全程隔离：临时 DSH_HOME / NX_SK_HOME / 随机端口，不碰 ~/.dsh 与 ~/.nx-sk）：
//   1. 起隔离的 nx-sk serve → 建一个条目 + 一条待领取 source 命令任务；
//   2. 起本地 OpenAI 兼容假模型：首轮回一个 pwsh 工具调用（执行 nx-sk task mark ... --status done），
//      看到 tool 结果后回文本 DONE；
//   3. 在临时 DSH_HOME 里建 web profile → `dsh plugin add` 本包 → 写 profile patch
//      （nxSkUrl 指向隔离 nx-sk、agent-default-model 指向假模型）；
//   4. 起 dsh Web → 无头 Chrome 打开 → 关掉引导弹窗 → 点侧栏 nx-sk 入口 →
//      iframe 里打开 source 资料袋 → 选中命令任务 → 点「交给 DSH 处理」；
//   5. 断言：DSH 新建会话并收到场景提示词 → 假模型走工具调用 → nx-sk 里任务变「已执行」并回写结果；
//      全程留在 nx-sk 面板（DSH 只当 AI 内核，不切对话页），界面自动刷新为「已执行」。
//
// 运行：node packages/dsh-nx-sk/scripts/e2e.mjs
// 前置：仓库根 node_modules 有 playwright-core 与 Chrome；dsh 0.4 装在 .tool/dsh（或设 DSH_BIN_JS）。
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import http from 'node:http';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const PKG_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const REPO_ROOT = resolve(PKG_ROOT, '..', '..');
const NX_BIN = join(REPO_ROOT, 'bin', 'nx-sk.mjs');

function freePort() {
  return new Promise((resolvePort, reject) => {
    const srv = createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolvePort(port));
    });
  });
}

function chromePath() {
  const fromEnv = process.env.NX_SK_CHROME;
  if (fromEnv && existsSync(fromEnv)) return fromEnv;
  const cands = process.platform === 'win32'
    ? ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe']
    : ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'];
  return cands.find((p) => existsSync(p)) || null;
}

function dshBinJs() {
  const fromEnv = process.env.DSH_BIN_JS;
  if (fromEnv && existsSync(fromEnv)) return fromEnv;
  const local = join(REPO_ROOT, '.tool', 'dsh', 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js');
  return existsSync(local) ? local : null;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitFor(fn, { timeout = 60_000, interval = 250, label = '条件' } = {}) {
  const deadline = Date.now() + timeout;
  let lastError;
  while (Date.now() < deadline) {
    try {
      const value = await fn();
      if (value) return value;
    } catch (error) {
      lastError = error;
    }
    await sleep(interval);
  }
  throw new Error(`等待超时：${label}${lastError ? `（最后错误：${lastError.message}）` : ''}`);
}

function runNx(env, args) {
  const res = spawnSync(process.execPath, [NX_BIN, ...args], {
    env: { ...process.env, ...env },
    encoding: 'utf8',
  });
  if (res.status !== 0) throw new Error(`nx-sk ${args.join(' ')} 失败：${res.stdout}${res.stderr}`);
  return JSON.parse(res.stdout.trim().split('\n').pop());
}

function startNxServer(port, env, log) {
  const child = spawn(process.execPath, [NX_BIN, 'serve', '--port', String(port), '--no-open'], {
    env: { ...process.env, ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout.on('data', (c) => log.push(String(c)));
  child.stderr.on('data', (c) => log.push(String(c)));
  return child;
}

function startDsh(args, env, log) {
  const bin = dshBinJs();
  const child = bin
    ? spawn(process.execPath, [bin, ...args], { env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] })
    : spawn('dsh', args, { env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'], shell: process.platform === 'win32' });
  child.stdout.on('data', (c) => log.push(String(c)));
  child.stderr.on('data', (c) => log.push(String(c)));
  return child;
}

function runDshSync(args, env) {
  const bin = dshBinJs();
  const res = bin
    ? spawnSync(process.execPath, [bin, ...args], { env: { ...process.env, ...env }, encoding: 'utf8', timeout: 180_000 })
    : spawnSync('dsh', args, { env: { ...process.env, ...env }, encoding: 'utf8', timeout: 180_000, shell: process.platform === 'win32' });
  if (res.status !== 0) {
    throw new Error(`dsh ${args.join(' ')} 失败（exit ${res.status}）：\n${res.stdout || ''}\n${res.stderr || ''}`);
  }
  return res.stdout || '';
}

/** 本地 OpenAI 兼容假模型：首轮回 pwsh 工具调用，看到 tool 结果后回 DONE。 */
function startMockLlm(port, toolArgs) {
  const state = { requests: [] };
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      if (req.method !== 'POST' || !String(req.url).includes('chat/completions')) {
        res.writeHead(404, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: { message: 'not found' } }));
        return;
      }
      let json = {};
      try { json = JSON.parse(body); } catch { /* 非 JSON */ }
      state.requests.push(json);
      const id = `chatcmpl-mock-${state.requests.length}`;
      const created = Math.floor(Date.now() / 1000);
      const base = { id, object: 'chat.completion.chunk', created, model: json.model || 'mock-model' };
      const send = (obj) => res.write(`data: ${JSON.stringify(obj)}\n\n`);
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' });
      const seenToolResult = Array.isArray(json.messages) && json.messages.some((m) => m.role === 'tool');
      if (!seenToolResult) {
        send({ ...base, choices: [{ index: 0, delta: { role: 'assistant', tool_calls: [{ index: 0, id: 'call_mock_1', type: 'function', function: { name: 'pwsh', arguments: '' } }] }, finish_reason: null }] });
        send({ ...base, choices: [{ index: 0, delta: { tool_calls: [{ index: 0, function: { arguments: JSON.stringify(toolArgs) } }] }, finish_reason: null }] });
        send({ ...base, choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }] });
      } else {
        send({ ...base, choices: [{ index: 0, delta: { role: 'assistant', content: 'DONE' }, finish_reason: null }] });
        send({ ...base, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] });
      }
      res.write('data: [DONE]\n\n');
      res.end();
    });
  });
  return new Promise((resolveServer, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => resolveServer({ server, state }));
  });
}

async function dismissDialogs(page) {
  for (let i = 0; i < 8; i += 1) {
    const dialog = page.locator('[role=dialog]');
    if (!(await dialog.count())) return;
    const first = dialog.first();
    let clicked = false;
    for (const label of ['继续', '取消', '关闭', '我知道了', '跳过']) {
      const button = first.locator('button', { hasText: label });
      if (await button.count()) {
        await button.first().click().catch(() => {});
        clicked = true;
        break;
      }
    }
    if (!clicked) {
      const close = first.locator('button[aria-label="关闭"]');
      if (await close.count()) await close.first().click().catch(() => {});
      else await page.keyboard.press('Escape').catch(() => {});
    }
    await page.waitForTimeout(800);
  }
  assert.equal(await page.locator('[role=dialog]').count(), 0, '引导弹窗应已关闭');
}

async function openSourceTask(page) {
  const frame = page.frameLocator('iframe[data-nx-sk-frame]');
  await frame.locator('.source-strip').first().waitFor({ timeout: 30_000 });
  await frame.locator('.source-strip').first().click();
  await frame.locator('.cmd-panel').waitFor({ timeout: 15_000 });
  return frame;
}

async function main() {
  const chrome = chromePath();
  assert.ok(chrome, '找不到 Chrome（可用 NX_SK_CHROME 指定）');
  const { chromium } = await import('playwright-core');

  const nxPort = await freePort();
  const dshPort = await freePort();
  const mockPort = await freePort();
  const base = await mkdtemp(join(tmpdir(), 'nx-sk-dsh-e2e-'));
  const dshHome = join(base, 'dsh-home');
  const nxHome = join(base, 'nxsk-home');
  // 任务 #189：交给 DSH 的会话工作目录由插件配置 workDir 覆写（默认是 nx-sk 工作目录）；e2e 用隔离目录验证。
  const workDir = join(base, 'nx-work');
  const cwdFile = join(base, 'dsh-cwd.txt');
  await mkdir(dshHome, { recursive: true });
  await mkdir(nxHome, { recursive: true });
  const nxEnv = { NX_SK_HOME: nxHome, NX_SK_STORE_DB: join(nxHome, 'nxsk.db') };
  const dshEnv = { DSH_HOME: dshHome, DSH_PERMISSION_MODE: 'danger-full-access' };

  const logs = { nx: [], dsh: [] };
  let nxProc = null;
  let dshProc = null;
  let mock = null;
  let browser = null;
  try {
    // ── 1. 隔离 nx-sk 服务 + 种子数据 ──────────────────────────────────────────
    nxProc = startNxServer(nxPort, nxEnv, logs.nx);
    await waitFor(async () => (await fetch(`http://127.0.0.1:${nxPort}/api/bootstrap`)).ok, { label: 'nx-sk serve 起来' });

    const created = runNx(nxEnv, ['entry', 'add', '--title', '命令条目测试', '--desc', 'e2e source 命令', '--json']);
    const entryId = created.id;
    assert.ok(entryId, `建条目失败：${JSON.stringify(created)}`);
    const command = `entry add-field ${entryId} --name 项目名称 --type text`;
    const added = runNx(nxEnv, ['task', 'add', '命令条目测试', '--command', command, '--json']);
    const itemId = added.ack?.item?.id;
    assert.ok(itemId, `投递命令任务失败：${JSON.stringify(added)}`);
    // 任务 #187：给条目加一个普通 text 字段，验证 DSH 面板里「所有有业务场景的字段」都默认有「交给 DSH」菜单槽位。
    runNx(nxEnv, ['entry', 'add-field', entryId, '--name', '备注', '--type', 'text', '--value', '一段备注（e2e）', '--json']);
    console.log(`[e2e] nx-sk 种子：entry=${entryId} item=${itemId} port=${nxPort}`);

    // ── 2. 假模型 ──────────────────────────────────────────────────────────────
    const nodeQ = process.execPath.replace(/'/g, "''");
    const nxBinQ = NX_BIN.replace(/'/g, "''");
    const homeQ = nxHome.replace(/'/g, "''");
    const dbQ = join(nxHome, 'nxsk.db').replace(/'/g, "''");
    const resultText = '已添加字段 项目名称（e2e mock）';
    const cwdQ = cwdFile.replace(/'/g, "''");
    const toolCommand = [
      `$env:NX_SK_HOME='${homeQ}'`,
      `$env:NX_SK_STORE_DB='${dbQ}'`,
      `& '${nodeQ}' '${nxBinQ}' task mark ${entryId} ${itemId} --status done --result '${resultText}'`,
      `(Get-Location).Path | Out-File -FilePath '${cwdQ}' -Encoding utf8`,
    ].join('; ');
    mock = await startMockLlm(mockPort, { description: '标记 nx-sk source 任务已完成', command: toolCommand });
    console.log(`[e2e] 假模型 port=${mockPort}`);

    // ── 3. 临时 DSH profile：web 模板 + 本插件 + 测试 patch ─────────────────────
    runDshSync(['--profile', 'nxsk', '--from-default-profile', 'web', '--help'], dshEnv);
    runDshSync(['plugin', '--profile', 'nxsk', 'add', '-w', PKG_ROOT], dshEnv);
    const profileDir = join(dshHome, 'profiles', 'nxsk');
    const patch = [
      '# e2e：插件指向隔离的 nx-sk；默认模型指向本地假模型',
      '- id: nx-sk-dsh',
      '  config:',
      `    nxSkUrl: http://127.0.0.1:${nxPort}`,
      '    autoStart: false',
      `    workDir: ${JSON.stringify(workDir)}`,
      '# 标记「预览版说明」已读，避免启动时的欢迎弹窗盖住 nx-sk 面板（真实 profile 里点过「继续」后也是这一条）',
      '- id: ui-settings-general',
      '  config:',
      '    welcomeNoticeVersion: 2026-09-28.1',
      '- insert:',
      '    - id: llm-pi-ai-mock',
      "      name: '@deepseek-ai/dsh-llm-pi-ai/provider'",
      '      config:',
      '        provider: mock',
      '        displayName: Mock',
      '        api: openai-completions',
      `        baseURL: http://127.0.0.1:${mockPort}/v1`,
      '        headers:',
      '          Authorization: Bearer mock',
      '        models:',
      '          - id: mock-model',
      '- id: agent-default-model',
      '  config:',
      '    provider: mock',
      '    model: mock-model',
      '',
    ].join('\n');
    await writeFile(join(profileDir, 'cordis.patch.yml'), patch, 'utf8');

    // ── 4. 起 dsh Web ──────────────────────────────────────────────────────────
    dshProc = startDsh(['--profile', 'nxsk', '--no-open', '--port', String(dshPort)], dshEnv, logs.dsh);
    const webUrl = await waitFor(() => {
      const text = logs.dsh.join('');
      const m = text.match(/dsh web: (http:\/\/127\.0\.0\.1:\d+\/\?token=\S+)/);
      return m ? m[1] : null;
    }, { label: `dsh web 打印地址（日志：${logs.dsh.join('').slice(-500)}）` });
    await waitFor(async () => (await fetch(`http://127.0.0.1:${dshPort}/`)).status > 0, { label: 'dsh web 监听' });
    console.log(`[e2e] dsh web: ${webUrl.replace(/token=.*/, 'token=<redacted>')}`);

    // ── 5. 无头浏览器：点侧栏 nx-sk → source 字段 → 交给 DSH 处理 ───────────────
    browser = await chromium.launch({ executablePath: chrome, headless: true });
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const pageErrors = [];
    const consoleMessages = [];
    page.on('pageerror', (e) => pageErrors.push(e.message));
    page.on('console', (m) => consoleMessages.push(`${m.type()}: ${m.text()}`));
    await page.goto(webUrl, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(5000);
    await dismissDialogs(page);

    // 启动默认就落在 nx-sk 面板（dsh 只当 AI 内核，不把对话页摆在主位）——不用先点侧栏
    const frameEl = page.locator('iframe[data-nx-sk-frame]');
    await frameEl.waitFor({ timeout: 25_000 });
    assert.equal(await page.locator('button[aria-label="nx-sk"]').count(), 1, '侧栏有 nx-sk 入口');
    assert.match(await frameEl.getAttribute('src'), /\/\?embed=dsh$/, 'iframe 应带 ?embed=dsh');
    await waitFor(async () => (await page.locator('[data-nx-sk-status]').getAttribute('data-nx-sk-status')) === 'running', { label: '壳状态 running' });

    const frame = await openSourceTask(page);
    assert.equal(await frame.locator('[data-dsh-send="field"]').count(), 1, 'Peek 头部应有「交给 DSH」');
    assert.equal(await frame.locator('.cmd-panel-dsh').count(), 1, '命令面板应有「交给 DSH 处理」');
    assert.equal((await frame.locator('.cmd-status').first().innerText()).trim(), '待领取');

    // 任务 #187：普通 text 字段（非密文）在 DSH 面板里也默认有「交给 DSH（业务场景）」菜单槽位，
    // 不需要按字段类型单独注册。点开 ⋯ 菜单确认后关掉。
    await frame.locator('.source-drawer').waitFor({ state: 'hidden', timeout: 5_000 }).catch(() => {});
    await page.keyboard.press('Escape');
    const noteBlock = frame.locator('[data-name="备注"]').first();
    await noteBlock.waitFor({ timeout: 10_000 });
    await noteBlock.hover();
    await noteBlock.locator('.blk-menu-btn').click();
    const dshMenuItem = frame.getByRole('menuitem', { name: /交给 DSH/ }).first();
    await dshMenuItem.waitFor({ timeout: 10_000 });
    assert.ok(await dshMenuItem.count() >= 1, 'DSH 面板里普通字段也应默认带「交给 DSH」槽位');
    await page.keyboard.press('Escape');
    if (!(await frame.locator('.cmd-panel').count())) {
      await frame.locator('.source-strip').first().click();
    }
    await frame.locator('.cmd-panel').waitFor({ timeout: 15_000 });

    await frame.locator('.cmd-panel-dsh').click();

    // DSH 只当 AI 内核：不切到 DSH 对话页，nx-sk 面板（iframe）保持在前台
    await waitFor(async () => (await page.locator('[data-nx-sk-notice]').count()) > 0, { label: '壳状态条提示已交给 DSH', timeout: 20_000 });
    assert.equal(await page.locator('iframe[data-nx-sk-frame]').count(), 1, '点完仍留在 nx-sk 面板（不切 DSH 对话页）');

    // 假模型第一轮发 pwsh 工具调用 → nx-sk 里任务被回写为已执行
    await waitFor(async () => {
      const res = await fetch(`http://127.0.0.1:${nxPort}/api/entries/${encodeURIComponent(entryId)}`).then((r) => r.json());
      const field = (res.data.entryFields || []).find((f) => f.type === 'source');
      const item = (res.data.values[field.key] || []).find((x) => x.id === itemId);
      return item && item.status === 'done' ? item : null;
    }, { label: 'nx-sk source 任务变 done', timeout: 45_000 });
    const finalEntry = await fetch(`http://127.0.0.1:${nxPort}/api/entries/${encodeURIComponent(entryId)}`).then((r) => r.json());
    const sourceField = finalEntry.data.entryFields.find((f) => f.type === 'source');
    const finalItem = finalEntry.data.values[sourceField.key].find((x) => x.id === itemId);
    assert.equal(finalItem.status, 'done');
    assert.equal(finalItem.result, resultText);
    assert.equal(finalItem.text, `nx-sk ${command}`, '任务原文不改');
    // 任务 #189：会话工作目录 = 插件配置的 workDir（agent 的 pwsh 工具在 workDir 里跑）。
    const ranIn = (await readFile(cwdFile, 'utf8')).trim();
    const samePath = (a, b) => {
      const norm = (p) => { const s = resolve(String(p).trim().replace(/^\uFEFF/, '')); return process.platform === 'win32' ? s.toLowerCase() : s; };
      return norm(a) === norm(b);
    };
    assert.ok(samePath(ranIn, workDir), `DSH 会话应在 workDir 里执行：期望 ${workDir}，实际 ${ranIn}`);

    // 假模型第二轮看到 tool 结果；第一轮的提示词 = source 业务场景 + 本次任务
    await waitFor(() => mock.state.requests.length >= 2, { label: '假模型收到第二轮（tool 结果回传）', timeout: 20_000 });
    const firstPrompt = JSON.stringify(mock.state.requests[0].messages);
    assert.match(firstPrompt, /nx-sk 字段业务场景/, '提示词应含字段业务场景（scenario）');
    assert.match(firstPrompt, /本次优先处理的任务/, '提示词应含本次任务定位');
    assert.ok(mock.state.requests.some((r) => r.messages.some((m) => m.role === 'tool')), '假模型第二轮应看到 tool 结果');

    // ── 6. 界面自己刷新：不手动点刷新，source 任务状态变「已执行」并显示结果 ──────
    await waitFor(async () => (await frame.locator('.cmd-status').first().innerText().catch(() => '')).includes('已执行'), { label: 'nx-sk 面板自动刷新为已执行', timeout: 20_000 });
    assert.match(await frame.locator('.cmd-panel-result').innerText(), /已添加字段 项目名称（e2e mock）/);
    assert.equal(pageErrors.length, 0, `页面不应有未捕获异常：${pageErrors.join(' | ')}`);
    // 任务 #187：切完全权限失败才告警（ctx.logger.warn）；正常不应出现。
    const permissionWarnings = consoleMessages.filter((m) => /未能把会话|permissionPresets|切到完全权限/.test(m));
    assert.deepEqual(permissionWarnings, [], `完全权限切换不应告警：${permissionWarnings.join(' | ')}`);

    if (process.env.NX_SK_E2E_SHOT) await page.screenshot({ path: process.env.NX_SK_E2E_SHOT });
    console.log('[e2e] PASS：点「交给 DSH 处理」→ DSH 新建会话执行 → source 任务已执行并回写结果');
  } catch (error) {
    if (logs.dsh.length) console.error('[e2e] dsh log tail:\n' + logs.dsh.join('').slice(-3000));
    if (logs.nx.length) console.error('[e2e] nx-sk log tail:\n' + logs.nx.join('').slice(-1500));
    throw error;
  } finally {
    try { await browser?.close(); } catch { /* ignore */ }
    try { mock?.server.close(); } catch { /* ignore */ }
    for (const proc of [dshProc, nxProc]) {
      if (proc && !proc.killed) { try { proc.kill(); } catch { /* ignore */ } }
    }
    await sleep(800);
    await rm(base, { recursive: true, force: true, maxRetries: 12, retryDelay: 300 }).catch(() => {});
  }
}

await main();
