// dsh-nx-sk · 浏览器半边（lib/client.js）测试。
//
// 不启动浏览器：用 vm 提供一个最小的 `window.__ModuleLoader__` 与假的 `require('react')`，
// 载入手写的 lazy-CJS bundle，断言：
//   1. 注册声明（dsh.client 形状）与模块导出（apply / inject）；
//   2. 注入点模仿 dsh 自带独立页面插件：`main`（keyed 'nx-sk'）+ `sidebar.panellist`（id 'nx-sk'）；
//   3. 收到 prompt → ctx.remote.session.create + prompt；不切到 DSH 对话页（只当 AI 内核）；
//   4. 失败路径（create / prompt 返回 ok:false）会抛出带错误码的异常。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import vm from 'node:vm';

const PKG_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CLIENT_FILE = join(PKG_ROOT, 'lib', 'client.js');

const plain = (value) => JSON.parse(JSON.stringify(value));

function loadClientBundle() {
  const source = readFileSync(CLIENT_FILE, 'utf8');
  let registration = null;
  const window = { __ModuleLoader__: { load(reg) { registration = reg; } } };
  vm.runInNewContext(source, { window, URL, Intl, globalThis: {} }, { filename: CLIENT_FILE });
  assert.ok(registration, 'client bundle 必须调用 window.__ModuleLoader__.load(...)');
  assert.equal(registration.id, 'dsh-nx-sk');
  assert.equal(typeof registration.factory, 'function');
  const fakeReact = {
    createElement: () => null,
    useRef: (v) => ({ current: v }),
    useState: (v) => [v, () => {}],
    useEffect: () => {},
    useCallback: (fn) => fn,
  };
  const required = [];
  const exports = registration.factory((specifier) => {
    required.push(specifier);
    if (specifier === 'react') return fakeReact;
    throw new Error(`unexpected require: ${specifier}`);
  });
  return { registration, exports, required };
}

function makeClientCtx(overrides = {}) {
  const registered = [];
  const calls = { create: [], prompt: [], openSession: [], selectPanel: [] };
  const ctx = {
    logger: { warn() {}, debug() {} },
    slots: {
      inject(_name, callback) {
        callback();
        return () => {};
      },
      register(options, component) {
        registered.push({ options, component });
        return () => {};
      },
    },
    layout: { selectPanel: (id) => { calls.selectPanel.push(id); } },
    uiWorkspace: { openSession: (id) => { calls.openSession.push(id); } },
    workspaces: {
      list: { getSnapshot: () => ({ items: [{ workspaceId: 'w1' }] }) },
      initializeDefault: async () => ({ workspaceId: 'w-default' }),
    },
    remote: {
      session: {
        create: async (req) => {
          calls.create.push(req);
          return overrides.createResult || { ok: true, value: { sessionId: 'sess-1' } };
        },
        prompt: async (req) => {
          calls.prompt.push(req);
          return overrides.promptResult || { ok: true, value: { accepted: true } };
        },
      },
    },
  };
  return { ctx, registered, calls };
}

test('client bundle：导出 apply/inject，注册 main + sidebar.panellist 两个注入点', () => {
  const { registration, exports, required } = loadClientBundle();
  assert.deepEqual(required, ['react'], '只用宿主基线里的 react');
  assert.equal(typeof registration.factory, 'function');
  assert.equal(typeof exports.apply, 'function');
  assert.ok(Array.isArray(exports.inject));
  for (const dep of ['slots', 'remote', 'remote:session', 'workspaces']) {
    assert.ok(exports.inject.includes(dep), `inject 应包含 ${dep}`);
  }
  assert.ok(!exports.inject.includes('uiWorkspace'), 'DSH 只当 AI 内核：不注入 uiWorkspace、不切对话页');
  assert.equal(exports.PANEL_ID, 'nx-sk');

  const { ctx, registered } = makeClientCtx();
  exports.apply(ctx);
  assert.equal(registered.length, 2, '应注册 main 与 sidebar.panellist 各一次');
  const main = registered.find((r) => r.options.name === 'main');
  const side = registered.find((r) => r.options.name === 'sidebar.panellist');
  assert.ok(main, '缺少 main 注册');
  assert.equal(main.options.key, 'nx-sk');
  assert.equal(typeof main.component, 'function');
  assert.equal(typeof main.options.inject, 'function');
  assert.ok(side, '缺少 sidebar.panellist 注册');
  assert.equal(side.options.id, 'nx-sk', '侧栏入口 id 与 main key 相同（dsh 侧栏据此切面板）');
  assert.equal(typeof side.options.label, 'function');
  assert.equal(side.options.label(), 'nx-sk');
  assert.equal(typeof side.component, 'function');
});

test('sendPrompt：create({workspaceId}) → prompt(queue 文本)；不切到 DSH 对话页', async () => {
  const { exports } = loadClientBundle();
  const { ctx, registered, calls } = makeClientCtx();
  exports.apply(ctx);
  assert.deepEqual(calls.selectPanel, ['nx-sk'], '插件激活时把 nx-sk 设为主面板');
  calls.selectPanel.length = 0;
  const main = registered.find((r) => r.options.name === 'main');
  const face = main.options.inject();
  assert.equal(typeof face.loadInfo, 'function');
  assert.equal(typeof face.sendPrompt, 'function');

  const sessionId = await face.sendPrompt('  请处理 source 任务  ');
  assert.equal(sessionId, 'sess-1');
  assert.deepEqual(plain(calls.create), [{ workspaceId: 'w1' }]);
  assert.equal(calls.prompt.length, 1);
  const req = calls.prompt[0];
  assert.equal(req.sessionId, 'sess-1');
  assert.equal(req.mode, 'queue');
  assert.deepEqual(plain(req.content), [{ type: 'text', text: '请处理 source 任务' }]);
  assert.equal(typeof req.requestId, 'string');
  assert.ok(req.requestId.length > 0);
  assert.deepEqual(calls.openSession, [], '不调用 openSession（留在 nx-sk 面板）');
  assert.deepEqual(calls.selectPanel, [], '不切 DSH 主面板');
});

test('sendPrompt：没有工作区时先 initializeDefault；空提示词直接报错', async () => {
  const { exports } = loadClientBundle();
  const { ctx, registered, calls } = makeClientCtx();
  ctx.workspaces.list.getSnapshot = () => ({ items: [] });
  exports.apply(ctx);
  const face = registered.find((r) => r.options.name === 'main').options.inject();
  await face.sendPrompt('任务');
  assert.deepEqual(plain(calls.create), [{ workspaceId: 'w-default' }]);
  await assert.rejects(() => face.sendPrompt('   '), /提示词为空/);
});

test('sendPrompt：create / prompt 失败时抛出带错误码的异常', async () => {
  const { exports } = loadClientBundle();
  const failingCreate = makeClientCtx({ createResult: { ok: false, error: { code: 'workspace/not-found', message: 'gone' } } });
  exports.apply(failingCreate.ctx);
  const face1 = failingCreate.registered.find((r) => r.options.name === 'main').options.inject();
  await assert.rejects(() => face1.sendPrompt('任务'), /创建 DSH 会话失败.*workspace\/not-found.*gone/);

  const failingPrompt = makeClientCtx({ promptResult: { ok: false, error: { code: 'session/busy', message: 'busy now' } } });
  exports.apply(failingPrompt.ctx);
  const face2 = failingPrompt.registered.find((r) => r.options.name === 'main').options.inject();
  await assert.rejects(() => face2.sendPrompt('任务'), /发送 DSH 提示词失败.*session\/busy.*busy now/);
  assert.deepEqual(failingPrompt.calls.openSession, [], 'prompt 失败不应切走会话');
});

test('package.json：dsh.bundle / dsh.client / exports["./client"] / engines.dsh 就位', () => {
  const pkg = JSON.parse(readFileSync(join(PKG_ROOT, 'package.json'), 'utf8'));
  assert.equal(pkg.name, 'dsh-nx-sk');
  assert.equal(pkg.private, undefined, '要发布到 npm，不能是 private 包');
  assert.equal(pkg.type, 'module');
  assert.equal(pkg.main, 'lib/index.js');
  assert.equal(pkg.exports['.'], './lib/index.js');
  assert.equal(pkg.exports['./client'], './lib/client.js');
  assert.equal(pkg.dsh.bundle.patch, './cordis.patch.yml');
  assert.equal(pkg.dsh.client.platform, 'web');
  assert.ok(pkg.dsh.client.inject.includes('@deepseek-ai/dsh-client-ui-layout'));
  assert.ok(pkg.dsh.client.inject.includes('@deepseek-ai/dsh-client-ui-sidebar'));
  assert.match(pkg.engines.dsh, /0\.4/);
  const patch = readFileSync(join(PKG_ROOT, 'cordis.patch.yml'), 'utf8');
  assert.match(patch, /insert:/);
  assert.match(patch, /id: nx-sk-dsh/);
  assert.match(patch, /name: 'dsh-nx-sk'/);
});
