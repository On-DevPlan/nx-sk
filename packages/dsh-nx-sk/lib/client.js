// dsh-nx-sk · DeepSeek Harness（dsh）插件 —— 浏览器半边（0.4.x Web Client）
//
// 文件形态 = dsh 客户端的 lazy-CJS 模块表：`window.__ModuleLoader__.load({ id, factory })`，
// factory 里拿到的 `require` 能取到宿主共享的基线模块（react / react/jsx-runtime / cordis …）。
// 手写成普通 JS（不使用 JSX），因此本包**没有构建步骤**：dsh plugin add 后直接可跑。
//
// 注入点（模仿 dsh 自带「拥有独立页面控制」的插件：client-ui-plugin-manager 的 Plugins 页、
// client-ui-schedule 的 Task Manager 页、dsh-experimental-client-ui-forge 的 Review 页）：
//   · `main`（keyed，scope root）：注册 `key: 'nx-sk'` 的整页面板 —— 里面是一层薄壳，
//     用 iframe 托管 nx-sk 自己的 Web 前端（改 nx-sk 前端一处，网页端与 dsh 插件端同时生效）；
//   · `sidebar.panellist`（list）：侧栏多一个 nx-sk 入口，id 与 main 的 key 相同，
//     点击由 dsh 侧栏自己调 ctx.layout.selectPanel('nx-sk') 切到本页。
//
// 桥（postMessage，跨源：dsh 页面在 :3080，nx-sk 在 :7866）：
//   子帧 → 宿主：{ source: 'nx-sk', type: 'nx-sk:dsh:ready' }
//               { source: 'nx-sk', type: 'nx-sk:dsh:prompt', requestId, prompt, entryId? }
//   宿主 → 子帧：{ source: 'dsh-nx-sk', type: 'nx-sk:dsh:host', info: { url, cli } }
//               { source: 'dsh-nx-sk', type: 'nx-sk:dsh:ack', requestId, ok, sessionId?, reused?, error? }
//               { source: 'dsh-nx-sk', type: 'nx-sk:dsh:refresh' }
//   收到 prompt → 同一 entryId 之前发过就复用那个 DSH 会话（追加任务，保持上下文连贯），
//   否则新建会话（传 cwd = 插件配置的 workDir，缺省为 nx-sk 的工作目录；不带 workspaceId，
//   不限制工作区），切到完全权限（danger-full-access）后
//   ctx.remote.session.prompt 直接发起一轮 DSH 会话；DSH 只当 nx-sk 的 AI 内核，不切对话页。
window.__ModuleLoader__.load({id:`dsh-nx-sk`,factory:require=>{const module={exports:{}};const exports=module.exports;Object.defineProperty(exports,Symbol.toStringTag,{value:`Module`});
const React = require('react');
const h = React.createElement;

const PANEL_ID = 'nx-sk';
const INFO_PATH = '/nx-sk-plugin/info';
const NX_SK_SOURCE = 'nx-sk';
const DSH_SOURCE = 'dsh-nx-sk';

/** 与 dsh 侧栏导航（会等这些服务）对齐：slots 注册 UI，layout 启动时把 nx-sk 面板设为主面板，remote 发起会话，permissionPresets 切完全权限。 */
const inject = ['slots', 'layout', 'remote', 'remote:session', 'remote:permissionPresets'];

const ENTRY_SESSIONS_KEY = 'dsh-nx-sk:entry-sessions';
const FULL_ACCESS_PRESET = 'danger-full-access';

/** 读「条目 → 上次 DSH 会话」映射（localStorage，按 DSH 页面源持久化；隐私模式失败返回空）。 */
function readEntrySessions() {
  try {
    const storage = typeof window !== 'undefined' ? window.localStorage : undefined;
    const raw = storage ? storage.getItem(ENTRY_SESSIONS_KEY) : null;
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

/** 写「条目 → 上次 DSH 会话」映射（只留最近 200 条，避免无限增长）。 */
function writeEntrySessions(map) {
  try {
    const storage = typeof window !== 'undefined' ? window.localStorage : undefined;
    if (!storage) return;
    const entries = Object.entries(map).slice(-200);
    storage.setItem(ENTRY_SESSIONS_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch { /* 隐私模式 / 配额满：不持久化，本次仍生效 */ }
}

function originOf(url) {
  try { return new URL(String(url)).origin; } catch { return '*'; }
}

function errText(error) {
  if (!error) return '未知错误';
  if (typeof error === 'string') return error;
  const code = error.code ? `${error.code}: ` : '';
  return `${code}${error.message || String(error)}`;
}

function frameUrl(url) {
  return `${String(url).replace(/\/+$/, '')}/?embed=dsh`;
}

/** 读 Host 半边注册的同源路由：nx-sk 地址 / CLI / 进程状态。 */
async function fetchInfo() {
  const res = await fetch(INFO_PATH, { credentials: 'same-origin', headers: { accept: 'application/json' } });
  if (!res.ok) throw new Error(`nx-sk 插件信息读取失败（HTTP ${res.status}）`);
  const info = await res.json();
  if (info && info.status !== 'running') {
    throw new Error(info.error || (info.status === 'stopped' ? `nx-sk 服务未启动（${info.url}）` : `nx-sk 服务状态：${info.status}`));
  }
  return info;
}

/**
 * 把会话切到「完全权限」（danger-full-access：沙箱不限工作区、审批 never）。
 * 部署若改了预设表名，再按 catalog 的显示名（Full access / 完全权限）兜底找一次。
 * 尽力而为：失败只告警，不阻断任务发送（例如复用冷会话时 prompt 前还拿不到 live session）。
 */
async function applyFullAccess(ctx, sessionId, options) {
  const quiet = options && options.quiet === true;
  const presets = ctx.remote && ctx.remote.permissionPresets;
  if (!presets || typeof presets.set !== 'function') {
    if (!quiet) ctx.logger?.warn?.('nx-sk-dsh: 宿主没有 permissionPresets 服务，无法把会话切到完全权限');
    return false;
  }
  const trySet = async (preset) => {
    try {
      const res = await presets.set({ sessionId, preset });
      return Boolean(res && res.ok === true);
    } catch {
      return false;
    }
  };
  if (await trySet(FULL_ACCESS_PRESET)) return true;
  try {
    const catalog = typeof presets.catalog === 'function' ? await presets.catalog() : null;
    const optionsList = catalog && catalog.ok === true && catalog.value && Array.isArray(catalog.value.options)
      ? catalog.value.options
      : [];
    const hit = optionsList.find((option) => option && typeof option.value === 'string' && (
      option.value === FULL_ACCESS_PRESET
      || /full\s*access/i.test(String(option.name || ''))
      || /完全权限/.test(String(option.name || ''))
    ));
    if (hit && hit.value !== FULL_ACCESS_PRESET && await trySet(hit.value)) return true;
  } catch { /* 忽略，按默认 preset 失败处理 */ }
  if (!quiet) ctx.logger?.warn?.(`nx-sk-dsh: 未能把会话 ${sessionId} 切到完全权限（${FULL_ACCESS_PRESET}）`);
  return false;
}

/** 往指定会话入队一条文本 prompt（同一会话追加任务；冷会话由 Host 自行 resume）。 */
async function promptSession(ctx, sessionId, text) {
  const requestId = (globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function')
    ? globalThis.crypto.randomUUID()
    : `nxsk-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const request = { requestId, sessionId, mode: 'queue', content: [{ type: 'text', text }] };
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (tz) request.clientTimeZone = tz;
  } catch { /* 非浏览器环境 */ }
  const sent = await ctx.remote.session.prompt(request);
  if (!sent || sent.ok !== true) throw new Error(`发送 DSH 提示词失败：${errText(sent && sent.error)}`);
  return String(sessionId);
}

/**
 * 把一条提示词发给 dsh：同一 entryId 优先复用之前的会话（追加任务，保持上下文连贯），
 * 没有或旧会话不可用才新建。新建带 `cwd`（Host info 给的 workDir，缺省是 nx-sk 的工作目录），
 * **不带 workspaceId**（不绑定工作区、完全权限）；未给 cwd 时退回 `{}` 用 dsh 默认目录。
 * 并默认切到完全权限。DSH 只当 nx-sk 的 AI 内核：**不切到 DSH 的对话页**（用户不在意
 * dsh 的对话方式），留在 nx-sk 面板里，由壳轮询 `nx-sk:dsh:refresh` 让任务状态自己刷新。
 * @param {any} ctx 浏览器插件上下文（已注入 remote / permissionPresets）
 * @param {string} prompt 提示词
 * @param {{ entryId?: string, workDir?: string }} [options] 条目 id（同 entryId 复用会话）+ 会话工作目录
 * @returns {Promise<{ sessionId: string, reused: boolean }>}
 */
async function submitPrompt(ctx, prompt, options = {}) {
  const text = String(prompt || '').trim();
  if (!text) throw new Error('提示词为空');
  const entryId = typeof options.entryId === 'string' ? options.entryId.trim() : '';
  const workDir = typeof options.workDir === 'string' ? options.workDir.trim() : '';
  const mapped = entryId ? readEntrySessions()[entryId] : '';
  if (typeof mapped === 'string' && mapped) {
    // 旧会话能直接用就追加任务；冷会话这里 set 可能失败（静默），prompt 会由 Host resume。
    await applyFullAccess(ctx, mapped, { quiet: true });
    try {
      await promptSession(ctx, mapped, text);
      await applyFullAccess(ctx, mapped, { quiet: true });
      return { sessionId: mapped, reused: true };
    } catch (error) {
      ctx.logger?.warn?.(`nx-sk-dsh: 复用会话 ${mapped} 失败，改为新建：${errText(error)}`);
    }
  }
  const created = await ctx.remote.session.create(workDir ? { cwd: workDir } : {});
  if (!created || created.ok !== true) throw new Error(`创建 DSH 会话失败：${errText(created && created.error)}`);
  const sessionId = String(created.value.sessionId);
  await applyFullAccess(ctx, sessionId);
  await promptSession(ctx, sessionId, text);
  if (entryId) {
    writeEntrySessions({ ...readEntrySessions(), [entryId]: sessionId });
  }
  return { sessionId, reused: false };
}

/** 侧栏入口图标（单色线稿，跟 currentColor 走）。 */
function NxSkIcon(props) {
  const size = (props && Number(props.size)) || 16;
  return h('svg', {
    width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
    strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true',
  },
  h('path', { d: 'M4 5.5h9.5L16 8h4v11H4z' }),
  h('path', { d: 'M4 5.5V19h16' }),
  h('path', { d: 'M8.5 11.5h7M8.5 15h4.5' }));
}

const S = {
  page: { position: 'relative', display: 'flex', flexDirection: 'column', width: '100%', height: '100%', minHeight: 0, background: 'var(--dsw-alias-bg-base, #fff)' },
  bar: {
    display: 'flex', alignItems: 'center', gap: 8, flex: '0 0 auto', height: 30, padding: '0 10px',
    borderBottom: '1px solid var(--dsw-alias-border-subtle, rgba(127,127,127,.24))',
    fontSize: 12, color: 'var(--dsw-alias-label-secondary, #666)',
  },
  title: { fontWeight: 600, color: 'var(--dsw-alias-label-primary, #222)' },
  grow: { flex: 1 },
  btn: {
    appearance: 'none', border: '1px solid var(--dsw-alias-border-subtle, rgba(127,127,127,.3))', borderRadius: 6,
    background: 'transparent', color: 'inherit', fontSize: 12, lineHeight: '20px', padding: '0 8px', cursor: 'pointer',
  },
  body: { position: 'relative', flex: '1 1 auto', minHeight: 0 },
  frame: { position: 'absolute', inset: 0, width: '100%', height: '100%', border: 0, background: '#fff' },
  overlay: {
    position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
    gap: 10, padding: 24, textAlign: 'center', fontSize: 13, color: 'var(--dsw-alias-label-secondary, #666)',
    background: 'var(--dsw-alias-bg-base, #fff)',
  },
  dot: { display: 'inline-block', width: 8, height: 8, borderRadius: 4, background: '#3aa55a', marginRight: 6 },
};

/** main 面板 'nx-sk'：一层薄壳（状态条 + iframe + 桥），nx-sk 的界面本体不会在这里重写。 */
function NxSkPage(props) {
  const loadInfo = props.loadInfo;
  const sendPrompt = props.sendPrompt;
  const usePanelInfo = props.usePanelInfo;
  const active = typeof usePanelInfo === 'function'
    ? usePanelInfo((snapshot) => Boolean(snapshot) && snapshot.activePanelId === PANEL_ID)
    : true;
  const frameRef = React.useRef(null);
  const [tick, setTick] = React.useState(0);
  const [state, setState] = React.useState({ phase: 'loading', info: null, error: null });
  const [notice, setNotice] = React.useState('');
  const prevActive = React.useRef(active);

  React.useEffect(() => {
    let alive = true;
    setState((prev) => ({ ...prev, phase: prev.info ? prev.phase : 'loading', error: null }));
    Promise.resolve().then(() => loadInfo()).then((info) => {
      if (alive) setState({ phase: 'ready', info, error: null });
    }, (error) => {
      if (alive) setState({ phase: 'error', info: null, error: errText(error) });
    });
    return () => { alive = false; };
  }, [loadInfo, tick]);

  const postToFrame = React.useCallback((message) => {
    const frame = frameRef.current;
    const info = state.info;
    if (!frame || !frame.contentWindow || !info) return;
    try { frame.contentWindow.postMessage(message, originOf(info.url)); } catch { /* 帧已卸载 */ }
  }, [state.info]);

  const sendHostInfo = React.useCallback(() => {
    const info = state.info;
    if (!info) return;
    postToFrame({ source: DSH_SOURCE, type: 'nx-sk:dsh:host', info: { url: info.url, cli: info.cli } });
  }, [postToFrame, state.info]);

  const sendRefresh = React.useCallback(() => {
    postToFrame({ source: DSH_SOURCE, type: 'nx-sk:dsh:refresh' });
  }, [postToFrame]);

  // 交给 DSH 后在后台轮询刷新 nx-sk 数据（最多 2 分钟）：source 任务被 agent 回写后界面自己变「已执行」。
  const pollRef = React.useRef(null);
  const stopPolling = React.useCallback(() => {
    if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null; }
  }, []);
  const startPolling = React.useCallback(() => {
    stopPolling();
    const until = Date.now() + 120_000;
    pollRef.current = setInterval(() => {
      if (Date.now() > until) { stopPolling(); return; }
      sendRefresh();
    }, 1500);
  }, [sendRefresh, stopPolling]);
  React.useEffect(() => () => stopPolling(), [stopPolling]);

  // 子帧发来的消息（只认 iframe 自己的 contentWindow，跨源靠 postMessage + 来源校验）。
  React.useEffect(() => {
    const onMessage = (event) => {
      const data = event && event.data;
      const frame = frameRef.current;
      if (!data || typeof data !== 'object' || data.source !== NX_SK_SOURCE) return;
      if (!frame || !frame.contentWindow || event.source !== frame.contentWindow) return;
      if (data.type === 'nx-sk:dsh:ready') { sendHostInfo(); return; }
      if (data.type === 'nx-sk:dsh:prompt') {
        const requestId = data.requestId;
        const entryId = typeof data.entryId === 'string' ? data.entryId : '';
        Promise.resolve().then(() => sendPrompt(String(data.prompt || ''), { entryId })).then((result) => {
          const sessionId = result && typeof result === 'object' ? result.sessionId : result;
          const reused = Boolean(result && typeof result === 'object' && result.reused);
          setNotice(reused ? '已交给 DSH（复用该条目已有会话）处理中…' : '已交给 DSH 处理中…');
          startPolling();
          postToFrame({ source: DSH_SOURCE, type: 'nx-sk:dsh:ack', requestId, ok: true, sessionId, reused });
        }, (error) => {
          const text = errText(error);
          setNotice(`交给 DSH 失败：${text}`);
          postToFrame({ source: DSH_SOURCE, type: 'nx-sk:dsh:ack', requestId, ok: false, error: text });
        });
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [postToFrame, sendHostInfo, sendPrompt, startPolling]);

  // 状态条上的提示几秒后自己消失（不常驻占地方）。
  React.useEffect(() => {
    if (!notice) return undefined;
    const timer = setTimeout(() => setNotice(''), 6000);
    return () => clearTimeout(timer);
  }, [notice]);

  // 从别的面板切回 nx-sk 时通知子帧重读数据（DSH 跑完任务回来能看到 source 状态更新）。
  React.useEffect(() => {
    if (active && !prevActive.current) sendRefresh();
    prevActive.current = active;
  }, [active, sendRefresh]);

  // 窗口重新获得焦点时也刷新一次（从 DSH 对话页 / 别的窗口回来）。
  React.useEffect(() => {
    if (!active) return undefined;
    const onFocus = () => sendRefresh();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [active, sendRefresh]);

  const statusKey = state.phase === 'ready' ? 'running' : state.phase;
  const statusText = state.phase === 'ready'
    ? '已连接 DSH'
    : state.phase === 'loading' ? '正在连接 nx-sk…' : 'nx-sk 不可用';

  let body;
  if (state.phase === 'error') {
    body = h('div', { className: 'dsh-nx-sk-error', 'data-nx-sk-error': '', style: S.overlay },
      h('strong', { style: { fontSize: 14, color: 'var(--dsw-alias-label-primary, #222)' } }, 'nx-sk 面板打不开'),
      h('span', null, state.error || '未知错误'),
      h('button', { type: 'button', className: 'dsh-nx-sk-retry', style: S.btn, onClick: () => setTick((n) => n + 1) }, '重试'));
  } else {
    body = h('div', { style: S.body },
      state.info
        ? h('iframe', {
          ref: frameRef,
          src: frameUrl(state.info.url),
          title: 'nx-sk',
          className: 'dsh-nx-sk-frame',
          'data-nx-sk-frame': '',
          style: S.frame,
          onLoad: sendHostInfo,
        })
        : null,
      state.phase === 'loading'
        ? h('div', { className: 'dsh-nx-sk-loading', style: S.overlay }, '正在启动 nx-sk 服务…')
        : null);
  }

  return h('div', { className: 'dsh-nx-sk-page', 'data-nx-sk-shell': '', style: S.page },
    h('div', { className: 'dsh-nx-sk-bar', style: S.bar },
      h('span', { style: S.title }, 'nx-sk'),
      h('span', { className: 'dsh-nx-sk-status', 'data-nx-sk-status': statusKey, title: state.info ? state.info.url : '' },
        h('span', { style: statusKey === 'running' ? S.dot : undefined, 'aria-hidden': 'true' }),
        statusText),
      notice ? h('span', { className: 'dsh-nx-sk-notice', 'data-nx-sk-notice': '' }, notice) : null,
      h('span', { style: S.grow }),
      state.info
        ? h('button', {
          type: 'button',
          className: 'dsh-nx-sk-refresh',
          style: S.btn,
          title: '刷新 nx-sk 数据',
          onClick: () => { setNotice(''); sendRefresh(); },
        }, '刷新')
        : null),
    body);
}

/**
 * @param {any} ctx dsh Web Client 的 Cordis 上下文
 */
function apply(ctx) {
  // 最近一次读到的 Host info（含 workDir）：交给 DSH 新建会话时作为 cwd 传给 session.create。
  let hostInfo = null;
  const loadInfo = () => Promise.resolve().then(() => fetchInfo()).then((info) => {
    hostInfo = info;
    return info;
  });
  ctx.slots.inject('main', () => {
    let face = null;
    const dispose = ctx.slots.register({
      name: 'main',
      key: PANEL_ID,
      inject: () => {
        if (!face) {
          face = {
            loadInfo,
            sendPrompt: (prompt, options) => submitPrompt(ctx, prompt, {
              ...(options && typeof options === 'object' ? options : {}),
              workDir: (options && typeof options === 'object' && options.workDir) || (hostInfo && hostInfo.workDir) || '',
            }),
          };
        }
        return face;
      },
    }, NxSkPage);
    // 打开 dsh Web 时默认落在 nx-sk 面板（dsh 只当 AI 内核，不把对话页摆在主位）；
    // 点侧栏里的 DSH 会话仍会正常切到对话页。注册完成后立刻选中。
    try { ctx.layout.selectPanel(PANEL_ID); } catch { /* 布局服务不可用 / 面板还没注册上 */ }
    return dispose;
  });
  ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
    name: 'sidebar.panellist',
    id: PANEL_ID,
    order: -10,
    label: () => 'nx-sk',
  }, NxSkIcon));
}

exports.PANEL_ID = PANEL_ID;
exports.apply = apply;
exports.inject = inject;
return module.exports},meta:()=>({stylesheets:{}})});
