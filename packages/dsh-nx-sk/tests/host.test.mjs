// dsh-nx-sk · Host 半边测试（不依赖 dsh 运行时：用一个假 ctx 接住路由与 effect）。
//
// 钉三件事：
//   1. GET /nx-sk-plugin/info 的权限（owner / 非 owner / 非 GET）与返回形状；
//   2. autoStart：地址不可达时真的拉起 `bin/nx-sk.mjs serve`（隔离 HOME / 端口），
//      info 返回 running，且能读到它的 /api/bootstrap；
//   3. 卸载（effect disposer）回收自动拉起的子进程；autoStart=false 时返回 stopped 且不拉进程。
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { apply } from '../lib/index.js';

const PKG_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const REPO_ROOT = resolve(PKG_ROOT, '..', '..');
const NX_SK_BIN = join(REPO_ROOT, 'bin', 'nx-sk.mjs');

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

function makeHostCtx() {
  const routes = new Map();
  const disposers = [];
  const ctx = {
    logger: { debug() {}, info() {}, warn() {}, error() {} },
    webServer: {
      register(route) {
        routes.set(route.path, route);
        return () => { routes.delete(route.path); };
      },
    },
    effect(fn) {
      const dispose = fn();
      if (typeof dispose === 'function') disposers.push(dispose);
      return () => {};
    },
  };
  const callInfo = async (overrides = {}) => {
    const route = routes.get('/nx-sk-plugin/info');
    assert.ok(route, 'info 路由应已注册');
    const req = { method: 'GET', ...(overrides.req || {}) };
    let status = 0;
    let headers = {};
    let body = '';
    const res = {
      writeHead(code, h) { status = code; headers = h || {}; },
      end(chunk) { if (chunk) body += String(chunk); },
    };
    const peer = 'peer' in overrides ? overrides.peer : { principal: { kind: 'owner' } };
    await route.handler(req, res, peer);
    return { status, headers, body, json: body ? JSON.parse(body) : null };
  };
  const disposeAll = async () => { for (const d of disposers.splice(0)) await d(); };
  return { ctx, routes, callInfo, disposeAll };
}

async function waitGone(url, timeoutMs = 8000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(500) });
      if (!r.ok) return true;
    } catch {
      return true;
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  return false;
}

test('info 路由：owner GET 200；非 owner 403；非 GET 405', { timeout: 30_000 }, async () => {
  const { ctx, callInfo, disposeAll } = makeHostCtx();
  apply(ctx, { nxSkUrl: 'http://127.0.0.1:1', autoStart: false, cli: 'nx-sk' });
  const ok = await callInfo();
  assert.equal(ok.status, 200);
  assert.equal(ok.json.name, 'dsh-nx-sk');
  assert.equal(ok.json.url, 'http://127.0.0.1:1');
  assert.equal(ok.json.cli, 'nx-sk');
  assert.equal(ok.json.status, 'stopped', 'autoStart=false 且不可达 → stopped');

  const denied = await callInfo({ peer: { principal: { kind: 'guest' } } });
  assert.equal(denied.status, 403);
  const anonymous = await callInfo({ peer: undefined });
  assert.equal(anonymous.status, 403);
  const post = await callInfo({ req: { method: 'POST' } });
  assert.equal(post.status, 405);
  await disposeAll();
});

test('autoStart：拉起隔离的 nx-sk serve → running；卸载后子进程被回收', { timeout: 60_000 }, async () => {
  const port = await freePort();
  const home = await mkdtemp(join(tmpdir(), 'nx-sk-dsh-host-'));
  const base = `http://127.0.0.1:${port}`;
  const { ctx, callInfo, disposeAll } = makeHostCtx();
  try {
    apply(ctx, {
      nxSkUrl: base,
      autoStart: true,
      nxSkBin: NX_SK_BIN,
      nxSkHome: home,
      startTimeoutMs: 25_000,
    });
    const info = await callInfo();
    assert.equal(info.status, 200, info.body);
    assert.equal(info.json.status, 'running', `应拉起 nx-sk：${info.body}`);
    assert.equal(info.json.error, null);
    const boot = await fetch(`${base}/api/bootstrap`).then((r) => r.json());
    assert.equal(boot.ok, true, '自动拉起的 nx-sk 应能响应 /api/bootstrap');

    await disposeAll();
    assert.equal(await waitGone(`${base}/api/bootstrap`), true, '卸载后自动拉起的 nx-sk 应退出');
  } finally {
    await disposeAll();
    await rm(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
  }
});

// Windows 专有回归：默认配置（cli: 'nx-sk'，PATH 上是 .cmd 垫片）走 shell: true 拉起，
// proc 是 cmd.exe 包装——只 kill 它会把真正的 node serve 留在后台继续占端口（实测踩过：
// dsh 退出后 7866 仍被占）。这里用一个临时 .cmd 垫片复现 shell 路径，钉「卸载后不留孤儿」。
test('autoStart（shell 垫片）：卸载后按进程树回收，不留孤儿 serve', { timeout: 60_000, skip: process.platform !== 'win32' }, async () => {
  const port = await freePort();
  const home = await mkdtemp(join(tmpdir(), 'nx-sk-dsh-shell-'));
  const shim = join(home, 'nx-sk-shim.cmd');
  await writeFile(shim, `@echo off\r\n"${process.execPath}" "${NX_SK_BIN}" %*\r\n`, 'utf8');
  const base = `http://127.0.0.1:${port}`;
  const { ctx, callInfo, disposeAll } = makeHostCtx();
  try {
    apply(ctx, {
      nxSkUrl: base,
      autoStart: true,
      nxSkBin: shim,
      nxSkHome: home,
      startTimeoutMs: 25_000,
    });
    const info = await callInfo();
    assert.equal(info.json.status, 'running', `应经 shell 垫片拉起 nx-sk：${info.body}`);
    await disposeAll();
    assert.equal(await waitGone(`${base}/api/bootstrap`), true, '卸载后 node serve 不能留成孤儿（要按进程树杀）');
  } finally {
    await disposeAll();
    await rm(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
  }
});

test('nxSkUrl 尾斜杠归一化：info 返回的 url 不带尾斜杠', async () => {
  const { ctx, callInfo, disposeAll } = makeHostCtx();
  apply(ctx, { nxSkUrl: 'http://127.0.0.1:65530/', autoStart: false });
  const info = await callInfo();
  assert.equal(info.json.url, 'http://127.0.0.1:65530');
  await disposeAll();
});

test('workDir：info 默认给 nx-sk 工作目录（仓库根），插件配置可覆写（支持 ~ 与相对路径）', async () => {
  // 默认：本仓库里跑时插件位于仓库内，默认工作目录 = 仓库根（bin/nx-sk.mjs 所在目录）。
  const first = makeHostCtx();
  apply(first.ctx, { nxSkUrl: 'http://127.0.0.1:1', autoStart: false });
  const info = await first.callInfo();
  assert.equal(info.json.workDir, REPO_ROOT, '默认 workDir 应为 nx-sk 仓库根');
  assert.equal(info.json.hostCwd, process.cwd(), '同时保留 hostCwd 供诊断');
  assert.equal('cwd' in info.json, false, '旧的 cwd 字段改名为 workDir + hostCwd');
  await first.disposeAll();

  // 显式配置 workDir 覆写默认值。
  const second = makeHostCtx();
  apply(second.ctx, { nxSkUrl: 'http://127.0.0.1:1', autoStart: false, workDir: join(tmpdir(), 'nx-sk-work-override') });
  const overridden = await second.callInfo();
  assert.equal(overridden.json.workDir, resolve(join(tmpdir(), 'nx-sk-work-override')));
  await second.disposeAll();

  // ~ 展开；相对路径按 Host 进程 cwd 解析。
  const { resolveWorkDir } = await import('../lib/index.js');
  assert.equal(resolveWorkDir({ workDir: '~/nx-sk-custom' }), join(homedir(), 'nx-sk-custom'));
  assert.equal(resolveWorkDir({ workDir: 'relative-work-dir' }), resolve('relative-work-dir'));
  // nxSkBin 指向仓库 bin/nx-sk.mjs 时也能推出仓库根。
  assert.equal(resolveWorkDir({ nxSkBin: NX_SK_BIN }, '/no/such/plugin-root'), REPO_ROOT);
  // 非仓库安装形态（npm 包）：回退 nx-sk 数据根目录（nxSkHome → NX_SK_HOME → ~/nx-sk）。
  const oldHome = process.env.NX_SK_HOME;
  delete process.env.NX_SK_HOME;
  try {
    assert.equal(resolveWorkDir({}, '/no/such/plugin-root'), join(homedir(), 'nx-sk'));
    assert.equal(resolveWorkDir({ nxSkHome: join(tmpdir(), 'nx-home') }, '/no/such/plugin-root'), resolve(join(tmpdir(), 'nx-home')));
    process.env.NX_SK_HOME = join(tmpdir(), 'env-nx-home');
    assert.equal(resolveWorkDir({ nxSkHome: '', workDir: '' }, '/no/such/plugin-root'), resolve(join(tmpdir(), 'env-nx-home')));
  } finally {
    if (oldHome === undefined) delete process.env.NX_SK_HOME;
    else process.env.NX_SK_HOME = oldHome;
  }
});
