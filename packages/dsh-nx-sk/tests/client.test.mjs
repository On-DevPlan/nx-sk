// dsh-nx-sk · 浏览器半边（lib/client.js）测试。
//
// 不启动浏览器：用 vm 提供一个最小的 `window.__ModuleLoader__`、内存 localStorage 与假的
// `require('react')`，载入手写的 lazy-CJS bundle，断言：
//   1. 注册声明（dsh.client 形状）与模块导出（apply / inject）；
//   2. 注入点模仿 dsh 自带独立页面插件：`main`（keyed 'nx-sk'）+ `sidebar.panellist`（id 'nx-sk'）；
//   3. 收到 prompt → session.create（带 Host info 的 workDir 作为 cwd；不传 workspaceId，不限制工作区）
//      + 默认切完全权限（permissionPresets.set danger-full-access）+ prompt；不切到 DSH 对话页（只当 AI 内核）；
//   4. 同一 entryId 第二次发送复用上次会话（追加任务），旧会话不可用才新建；
//   5. 失败路径（create / prompt 返回 ok:false）会抛出带错误码的异常。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import vm from 'node:vm';

const PKG_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CLIENT_FILE = join(PKG_ROOT, 'lib', 'client.js');

const plain = (value) => JSON.parse(JSON.stringify(value));

function createStorage() {
  const map = new Map();
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => { map.set(key, String(value)); },
    removeItem: (key) => { map.delete(key); },
  };
}

function loadClientBundle(globals = {}) {
  const source = readFileSync(CLIENT_FILE, 'utf8');
  let registration = null;
  const storage = createStorage();
  const window = { __ModuleLoader__: { load(reg) { registration = reg; } }, localStorage: storage };
  vm.runInNewContext(source, { window, URL, Intl, globalThis: {}, ...globals }, { filename: CLIENT_FILE });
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
  return { registration, exports, required, storage };
}

function makeClientCtx(overrides = {}) {
  const registered = [];
  const calls = { create: [], prompt: [], setPreset: [], catalog: [], openSession: [], selectPanel: [], order: [] };
  let createdCount = 0;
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
    remote: {
      session: {
        create: async (req) => {
          calls.create.push(req);
          calls.order.push('create');
          if (overrides.createResult !== undefined) {
            return typeof overrides.createResult === 'function' ? overrides.createResult(req) : overrides.createResult;
          }
          createdCount += 1;
          return { ok: true, value: { sessionId: `sess-${createdCount}` } };
        },
        prompt: async (req) => {
          calls.prompt.push(req);
          calls.order.push('prompt');
          if (overrides.promptResult !== undefined) {
            return typeof overrides.promptResult === 'function' ? overrides.promptResult(req) : overrides.promptResult;
          }
          return { ok: true, value: { accepted: true } };
        },
      },
      permissionPresets: {
        set: async (req) => {
          calls.setPreset.push(req);
          calls.order.push('setPreset');
          if (overrides.setPresetResult !== undefined) {
            return typeof overrides.setPresetResult === 'function' ? overrides.setPresetResult(req) : overrides.setPresetResult;
          }
          return { ok: true, value: { currentValue: req.preset } };
        },
        catalog: async () => {
          calls.catalog.push(true);
          if (overrides.catalogResult !== undefined) return overrides.catalogResult;
          return { ok: true, value: { options: [{ value: 'workspace-write', name: 'workspace-write' }, { value: 'danger-full-access', name: 'Full access' }] } };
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
  for (const dep of ['slots', 'remote', 'remote:session', 'remote:permissionPresets']) {
    assert.ok(exports.inject.includes(dep), `inject 应包含 ${dep}`);
  }
  assert.ok(!exports.inject.includes('uiWorkspace'), 'DSH 只当 AI 内核：不注入 uiWorkspace、不切对话页');
  assert.ok(!exports.inject.includes('workspaces'), '不绑工作区：不注入 workspaces');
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

test('sendPrompt：create({ cwd })（workDir，不传 workspaceId）→ setPreset(完全权限) → prompt(queue 文本)；不切对话页', async () => {
  const { exports } = loadClientBundle();
  const { ctx, registered, calls } = makeClientCtx();
  exports.apply(ctx);
  assert.deepEqual(calls.selectPanel, ['nx-sk'], '插件激活时把 nx-sk 设为主面板');
  calls.selectPanel.length = 0;
  const main = registered.find((r) => r.options.name === 'main');
  const face = main.options.inject();
  assert.equal(typeof face.loadInfo, 'function');
  assert.equal(typeof face.sendPrompt, 'function');

  const result = await face.sendPrompt('  请处理 source 任务  ', { workDir: 'D:\\work\\nx-sk' });
  assert.deepEqual(plain(result), { sessionId: 'sess-1', reused: false });
  assert.deepEqual(plain(calls.create), [{ cwd: 'D:\\work\\nx-sk' }], '带 cwd=workDir；不传 workspaceId');
  assert.deepEqual(plain(calls.setPreset), [{ sessionId: 'sess-1', preset: 'danger-full-access' }], '默认切完全权限');
  assert.deepEqual(calls.order, ['create', 'setPreset', 'prompt'], '顺序：建会话 → 完全权限 → 发提示词');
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

test('sendPrompt：没拿到 workDir 时 create({}) 用 dsh 默认目录；loadInfo 后自动带 Host 配置的 workDir 作 cwd', async () => {
  const { exports } = loadClientBundle({
    fetch: async () => ({
      ok: true,
      json: async () => ({ name: 'dsh-nx-sk', url: 'http://127.0.0.1:7866', cli: 'nx-sk', status: 'running', workDir: 'C:\\Users\\me\\nx-sk' }),
    }),
  });
  const { ctx, registered, calls } = makeClientCtx();
  exports.apply(ctx);
  const face = registered.find((r) => r.options.name === 'main').options.inject();
  assert.equal(face, registered.find((r) => r.options.name === 'main').options.inject(), 'inject face 同一份（loadInfo 引用稳定，不触发重复加载）');
  const bare = await face.sendPrompt('任务零');
  assert.deepEqual(plain(bare), { sessionId: 'sess-1', reused: false });
  assert.deepEqual(plain(calls.create), [{}], '没有 workDir：不传 cwd（用 dsh 默认目录）');
  const info = await face.loadInfo();
  assert.equal(info.workDir, 'C:\\Users\\me\\nx-sk');
  const withDir = await face.sendPrompt('任务一');
  assert.deepEqual(plain(withDir), { sessionId: 'sess-2', reused: false });
  assert.deepEqual(plain(calls.create[1]), { cwd: 'C:\\Users\\me\\nx-sk' }, 'Host info 的 workDir 作为 cwd');
});

test('sendPrompt：同一 entryId 复用上次会话；不同条目新建；空提示词直接报错', async () => {
  const { exports } = loadClientBundle();
  const { ctx, registered, calls } = makeClientCtx();
  exports.apply(ctx);
  const face = registered.find((r) => r.options.name === 'main').options.inject();

  const first = await face.sendPrompt('任务一', { entryId: 'e_1' });
  assert.deepEqual(plain(first), { sessionId: 'sess-1', reused: false });
  const second = await face.sendPrompt('任务二', { entryId: 'e_1' });
  assert.deepEqual(plain(second), { sessionId: 'sess-1', reused: true }, '同一 entryId 复用上次会话');
  assert.equal(calls.create.length, 1, '复用时不再新建会话');
  assert.equal(calls.prompt.length, 2);
  assert.equal(calls.prompt[1].sessionId, 'sess-1', '追加任务发到同一会话');
  assert.deepEqual(plain(calls.prompt[1].content), [{ type: 'text', text: '任务二' }]);

  const other = await face.sendPrompt('别的条目', { entryId: 'e_2' });
  assert.deepEqual(plain(other), { sessionId: 'sess-2', reused: false }, '不同条目各自新建');
  assert.equal(calls.create.length, 2);
  await assert.rejects(() => face.sendPrompt('   '), /提示词为空/);
});

test('sendPrompt：旧会话不可用时回退新建并更新映射', async () => {
  const { exports } = loadClientBundle();
  let promptCalls = 0;
  const { ctx, registered, calls } = makeClientCtx({
    promptResult: () => {
      promptCalls += 1;
      // 第二次（复用旧会话）失败 → 应回退新建，再发成功
      return promptCalls === 2
        ? { ok: false, error: { code: 'session/not-found', message: 'gone' } }
        : { ok: true, value: { accepted: true } };
    },
  });
  exports.apply(ctx);
  const face = registered.find((r) => r.options.name === 'main').options.inject();
  const first = await face.sendPrompt('任务一', { entryId: 'e_1' });
  assert.deepEqual(plain(first), { sessionId: 'sess-1', reused: false });
  const second = await face.sendPrompt('任务二', { entryId: 'e_1' });
  assert.deepEqual(plain(second), { sessionId: 'sess-2', reused: false }, '复用失败回退新建');
  assert.equal(calls.create.length, 2);
  const third = await face.sendPrompt('任务三', { entryId: 'e_1' });
  assert.deepEqual(plain(third), { sessionId: 'sess-2', reused: true }, '映射已更新到新会话');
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
