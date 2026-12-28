// dsh-nx-sk 插件包的守门测试（根仓库门禁里的一条；更细的 Host autoStart / 浏览器 e2e 在
// packages/dsh-nx-sk/tests 与 packages/dsh-nx-sk/scripts/e2e.mjs）。
//
// 钉三件事：
//   1. 包声明齐全且可发布：包名 dsh-nx-sk（npm 上发布名）非 private，dsh.bundle.patch（cordis.patch.yml
//      一行 insert）+ dsh.client（platform web）+ exports["./client"] + engines.dsh 面向 0.4；
//   2. 浏览器半边是手写 lazy-CJS bundle：加载后注册 `main`（keyed 'nx-sk'）与
//      `sidebar.panellist`（id 'nx-sk'）——模仿 dsh 自带独立页面插件的注入点；
//   3. 「交给 DSH」的契约：main 的 inject face 只调 remote.session.create + prompt（留在 nx-sk 面板，不切对话页）。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const PKG = join(ROOT, 'packages', 'dsh-nx-sk');

function loadClient() {
  const source = readFileSync(join(PKG, 'lib', 'client.js'), 'utf8');
  let registration = null;
  const window = { __ModuleLoader__: { load(reg) { registration = reg; } } };
  vm.runInNewContext(source, { window, URL, Intl, globalThis: {} }, { filename: 'client.js' });
  assert.ok(registration, 'client.js 必须调用 window.__ModuleLoader__.load');
  const fakeReact = { createElement: () => null, useRef: (v) => ({ current: v }), useState: (v) => [v, () => {}], useEffect: () => {}, useCallback: (fn) => fn };
  return registration.factory((name) => {
    if (name === 'react') return fakeReact;
    throw new Error(`unexpected require: ${name}`);
  });
}

test('dsh-nx-sk 包声明：bundle patch / client manifest / exports / engines', () => {
  const pkg = JSON.parse(readFileSync(join(PKG, 'package.json'), 'utf8'));
  assert.equal(pkg.name, 'dsh-nx-sk');
  assert.equal(pkg.private, undefined, '要发布到 npm，不能是 private 包');
  assert.equal(pkg.type, 'module');
  assert.equal(pkg.main, 'lib/index.js');
  assert.equal(pkg.exports['.'], './lib/index.js');
  assert.equal(pkg.exports['./client'], './lib/client.js');
  assert.equal(pkg.dsh.bundle.patch, './cordis.patch.yml');
  assert.equal(pkg.dsh.client.platform, 'web');
  for (const dep of ['@deepseek-ai/dsh-api-session-controller', '@deepseek-ai/dsh-client-ui-layout', '@deepseek-ai/dsh-client-ui-sidebar']) {
    assert.ok(pkg.dsh.client.inject.includes(dep), `dsh.client.inject 缺 ${dep}`);
  }
  assert.match(pkg.engines.dsh, /0\.4/);
  const patch = readFileSync(join(PKG, 'cordis.patch.yml'), 'utf8');
  assert.match(patch, /insert:/);
  assert.match(patch, /id: nx-sk-dsh/);
  assert.match(patch, /name: 'dsh-nx-sk'/);
});

test('dsh-nx-sk 浏览器半边：注册 main + sidebar.panellist，sendPrompt 走 dsh 会话链路', async () => {
  const exports = loadClient();
  assert.equal(typeof exports.apply, 'function');
  assert.equal(exports.PANEL_ID, 'nx-sk');
  for (const dep of ['slots', 'remote', 'remote:session', 'workspaces']) {
    assert.ok(exports.inject.includes(dep), `inject 缺 ${dep}`);
  }
  const registered = [];
  const calls = { create: [], prompt: [], open: [], panel: [] };
  const ctx = {
    logger: { warn() {}, debug() {} },
    slots: { inject: (_name, cb) => { cb(); return () => {}; }, register: (options, component) => { registered.push({ options, component }); return () => {}; } },
    layout: { selectPanel: (id) => calls.panel.push(id) },
    uiWorkspace: { openSession: (id) => calls.open.push(id) },
    workspaces: { list: { getSnapshot: () => ({ items: [{ workspaceId: 'w1' }] }) }, initializeDefault: async () => ({ workspaceId: 'w2' }) },
    remote: { session: {
      create: async (req) => { calls.create.push(req); return { ok: true, value: { sessionId: 'sess-9' } }; },
      prompt: async (req) => { calls.prompt.push(req); return { ok: true, value: { accepted: true } }; },
    } },
  };
  exports.apply(ctx);
  assert.deepEqual(calls.panel, ['nx-sk'], '激活时把 nx-sk 设为主面板');
  calls.panel.length = 0;
  const main = registered.find((r) => r.options.name === 'main');
  const side = registered.find((r) => r.options.name === 'sidebar.panellist');
  assert.equal(main.options.key, 'nx-sk');
  assert.equal(side.options.id, 'nx-sk');
  assert.equal(side.options.label(), 'nx-sk');
  const face = main.options.inject();
  const sessionId = await face.sendPrompt('请处理 source 任务');
  assert.equal(sessionId, 'sess-9');
  const plain = (value) => JSON.parse(JSON.stringify(value));
  assert.deepEqual(plain(calls.create), [{ workspaceId: 'w1' }]);
  const req = calls.prompt[0];
  assert.equal(req.sessionId, 'sess-9');
  assert.equal(req.mode, 'queue');
  assert.deepEqual(plain(req.content), [{ type: 'text', text: '请处理 source 任务' }]);
  assert.deepEqual(calls.open, [], '不切到 DSH 对话页（DSH 只当 AI 内核）');
  assert.deepEqual(calls.panel, []);
});

test('dsh-nx-sk Host 半边：info 路由形状与权限（autoStart=false，不拉进程）', async () => {
  const { apply } = await import('../../packages/dsh-nx-sk/lib/index.js');
  let route = null;
  const ctx = {
    logger: { debug() {}, warn() {} },
    webServer: { register(r) { route = r; return () => {}; } },
    effect(fn) { fn(); return () => {}; },
  };
  apply(ctx, { nxSkUrl: 'http://127.0.0.1:1', autoStart: false, cli: 'nx-sk' });
  assert.ok(route, '应注册 /nx-sk-plugin/info');
  assert.equal(route.path, '/nx-sk-plugin/info');
  assert.equal(route.kind, 'exact');
  assert.equal(route.auth, 'required');
  const call = async (peer, method = 'GET') => {
    let status = 0; let body = '';
    await route.handler({ method }, { writeHead(c) { status = c; }, end(chunk) { if (chunk) body += String(chunk); } }, peer);
    return { status, json: body ? JSON.parse(body) : null };
  };
  const ok = await call({ principal: { kind: 'owner' } });
  assert.equal(ok.status, 200);
  assert.equal(ok.json.name, 'dsh-nx-sk');
  assert.equal(ok.json.url, 'http://127.0.0.1:1');
  assert.equal(ok.json.status, 'stopped');
  assert.equal((await call({ principal: { kind: 'guest' } })).status, 403);
  assert.equal((await call({ principal: { kind: 'owner' } }, 'POST')).status, 405);
});
