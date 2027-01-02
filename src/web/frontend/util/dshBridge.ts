// 「交给 DSH」桥（dsh-nx-sk 插件的前端半边，本仓库 packages/dsh-nx-sk 的宿主页通过 iframe 托管本面板）。
//
// 形态：DSH 的 Web 页面（:3080）用 main 面板 iframe 载入本前端（:7866/?embed=dsh）。
// 跨源只走 postMessage，协议（与 packages/dsh-nx-sk/lib/client.js 的注释同一份）：
//   子帧 → 宿主：{ source: 'nx-sk', type: 'nx-sk:dsh:ready' }
//               { source: 'nx-sk', type: 'nx-sk:dsh:prompt', requestId, prompt, entryId? }
//   宿主 → 子帧：{ source: 'dsh-nx-sk', type: 'nx-sk:dsh:host', info: { url, cli } }
//               { source: 'dsh-nx-sk', type: 'nx-sk:dsh:ack', requestId, ok, sessionId?, reused?, error? }
//               { source: 'dsh-nx-sk', type: 'nx-sk:dsh:refresh' }
//
// 只有「在 DSH 里被 iframe 托管」时（location.search 含 embed=dsh 且不在顶层窗口）才启用：
// 单独打开 nx-sk 网页时不挂桥、不显示「交给 DSH」按钮（不留死按钮）。
// 提示词文本 = 字段的业务场景（shared/fieldScenario.ts，与「业务场景复制」同一份），
// 所以 scenario 一变，两边同时变。任务 #187：在 DSH 面板里，所有有业务场景的字段（非密文）默认
// 自动获得「交给 DSH」槽位（Peek 头部 + 块头「⋯」菜单），不需要按字段类型单独注册；
// 同一个条目（entryId）再次发送时带 entryId，宿主复用上次的 DSH 会话（追加任务保持上下文连贯）。
import {
  fieldScenarioBodyText, fieldScenarioText, isWrappedSystemContext,
} from '../../../shared/fieldScenario.ts';
import { wrapSystemContext } from '../../../shared/docLinks.ts';
import type { FieldRefContext, FieldRefOptions } from '../../../shared/fieldRef.ts';
import { REFRESH_EVENT } from '../store.tsx';

const NX_SK_SOURCE = 'nx-sk';
const DSH_SOURCE = 'dsh-nx-sk';
const ACK_TIMEOUT_MS = 20_000;

export interface DshHostInfo {
  /** nx-sk Web 地址（宿主半边 /nx-sk-plugin/info 给的） */
  url?: string;
  /** agent 用的 CLI 名（默认 nx-sk） */
  cli?: string;
}

export interface DshSendResult {
  ok: boolean;
  sessionId?: string;
  /** 复用了该条目之前发布的 DSH 会话（而不是新建）。 */
  reused?: boolean;
  error?: string;
}

interface PendingAck {
  resolve: (result: DshSendResult) => void;
  timer: ReturnType<typeof setTimeout>;
}

let installed = false;
let hostInfo: DshHostInfo = {};
const pending = new Map<string, PendingAck>();

/** 当前页面是否由 DSH 的 nx-sk 面板（iframe）托管。 */
export function isDshEmbedded(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (window.parent === window) return false;
    return new URLSearchParams(window.location.search).get('embed') === 'dsh';
  } catch {
    return false;
  }
}

/** 父窗口的源：优先从 document.referrer 读；读不到再退回 '*'（宿主仍会按 iframe.contentWindow 校验来源）。 */
function parentOrigin(): string {
  try {
    if (document.referrer) return new URL(document.referrer).origin;
  } catch { /* 非法 referrer */ }
  return '*';
}

function postToParent(message: Record<string, unknown>): boolean {
  if (typeof window === 'undefined' || window.parent === window) return false;
  try {
    window.parent.postMessage({ source: NX_SK_SOURCE, ...message }, parentOrigin());
    return true;
  } catch {
    return false;
  }
}

function install(): void {
  if (installed || !isDshEmbedded()) return;
  installed = true;
  window.addEventListener('message', (event) => {
    const data = event && event.data;
    if (!data || typeof data !== 'object' || data.source !== DSH_SOURCE) return;
    if (event.source !== window.parent) return;
    if (data.type === 'nx-sk:dsh:host') {
      hostInfo = { ...hostInfo, ...(data.info && typeof data.info === 'object' ? data.info : {}) };
      return;
    }
    if (data.type === 'nx-sk:dsh:ack') {
      const hit = typeof data.requestId === 'string' ? pending.get(data.requestId) : undefined;
      if (!hit) return;
      pending.delete(data.requestId);
      clearTimeout(hit.timer);
      hit.resolve(data.ok === true
        ? {
          ok: true,
          sessionId: typeof data.sessionId === 'string' ? data.sessionId : undefined,
          reused: data.reused === true,
        }
        : { ok: false, error: typeof data.error === 'string' && data.error ? data.error : 'DSH 拒绝了这次请求' });
      return;
    }
    if (data.type === 'nx-sk:dsh:refresh') {
      // 与「保存后自动重读」同一条刷新链：entries 页重读条目与草稿。
      window.dispatchEvent(new Event(REFRESH_EVENT));
    }
  });
  postToParent({ type: 'nx-sk:dsh:ready' });
}

/** 当前宿主信息（未收到握手前为空对象）。 */
export function dshHostInfo(): DshHostInfo {
  install();
  return hostInfo;
}

/**
 * 把一段提示词交给 DSH 宿主：同一 entryId 之前发过就复用那个会话（追加任务，保持上下文连贯），
 * 否则新建一个 DSH 会话；宿主负责新建/复用 + 默认完全权限 + prompt。
 */
export function sendPromptToDsh(prompt: string, opts: { entryId?: string } = {}): Promise<DshSendResult> {
  install();
  const text = String(prompt || '').trim();
  if (!text) return Promise.resolve({ ok: false, error: '提示词为空' });
  if (!isDshEmbedded()) return Promise.resolve({ ok: false, error: '当前不在 DSH 面板中' });
  const entryId = String(opts.entryId ?? '').trim();
  const requestId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  return new Promise<DshSendResult>((resolve) => {
    const timer = setTimeout(() => {
      pending.delete(requestId);
      resolve({ ok: false, error: 'DSH 宿主没有响应（超时）' });
    }, ACK_TIMEOUT_MS);
    pending.set(requestId, { resolve, timer });
    if (!postToParent({ type: 'nx-sk:dsh:prompt', requestId, prompt: text, ...(entryId ? { entryId } : {}) })) {
      pending.delete(requestId);
      clearTimeout(timer);
      resolve({ ok: false, error: '找不到 DSH 宿主窗口' });
    }
  });
}

/** 组装「交给 DSH」的提示词：字段业务场景（与业务场景复制同一份）+ 可选的一条重点任务。 */
export function buildFieldScenarioPrompt(
  ctx: FieldRefContext,
  opts: FieldRefOptions = {},
  task?: { id?: string; text?: string },
): string {
  const isSource = isWrappedSystemContext(ctx);
  const intro = isSource
    ? '请处理这个 nx-sk 字段的业务场景：按下面的说明领取任务、执行，并把 status / result 回写到 source 字段（做完后 nx-sk task list 里不应再有待领取）。'
    : '请处理这个 nx-sk 字段的业务场景：按下面的说明读取这个字段、完成任务，并把结果写回该字段。';
  const lines: string[] = [];
  if (isSource) {
    // 任务 #218：source 的标准上下文统一包在 <nx-sk> 里；用户要求（本次任务）在块外，
    // 方便 agent 分清层级（用户要求永远大于系统上下文）。
    const body = fieldScenarioBodyText(ctx, opts);
    lines.push(wrapSystemContext(`${intro}\n\n${body}`));
  } else {
    lines.push(intro, '', fieldScenarioText(ctx, opts));
  }
  if (task && (task.id || task.text)) {
    lines.push('', '—— 本次优先处理的任务（用户要求，优先于系统上下文）——');
    if (task.id) lines.push(`资料 id：${task.id}`);
    if (task.text) lines.push(`原命令：${task.text}`);
  }
  return lines.join('\n');
}
