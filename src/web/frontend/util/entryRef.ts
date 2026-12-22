// 条目定位文本与剪贴板复制：条目视图（⧉ 按钮）与侧栏右键菜单共用一份。
// #14 从条目页（pages/entries/index.tsx）原样抽出——文本与行为不变，只是两处消费。
// #18 补一行内部资源定位符（locator）：写法唯一来源是 shared/locator.ts，
// 原有三行 CLI 命令文案逐字不变（行为等价红线）。
import { formatLocator } from '../../../shared/locator.ts';

/** 条目页的视图 id（唯一内容视图；v15 起没有模板页）。 */
export const ENTRY_VIEW_ID = 'entries';

/** 条目深链里的「打开哪个字段的 Peek 子页」参数名（`#/entries?entry=<id>&peek=<fieldKey>`）。 */
export const PEEK_PARAM = 'peek';
/** 地址栏里的 Peek 参数被打开/关闭后广播的事件：同类控件的 hook 据此互斥同步。 */
export const PEEK_ROUTE_EVENT = 'nx-sk:peek-route';

/** 条目深链：`#/entries?entry=<id>`。 */
export function entryHash(entryId: string): string {
  return entryId
    ? `#/${ENTRY_VIEW_ID}?entry=${encodeURIComponent(entryId)}`
    : `#/${ENTRY_VIEW_ID}`;
}

/** 字段 Peek 子页的深链：`#/entries?entry=<id>&peek=<fieldKey>`。 */
export function peekHash(entryId: string, fieldKey: string): string {
  const base = entryHash(entryId);
  return entryId && fieldKey
    ? `${base}&${PEEK_PARAM}=${encodeURIComponent(fieldKey)}`
    : base;
}

export interface EntryRoute {
  /** 视图 id（未做旧别名归一，调用方按需 normalizeViewId）。 */
  view: string;
  entry: string;
  /** 当前地址要直接打开的字段 key（Peek 子页）；空串 = 没指定。 */
  peek: string;
}

/** 解析 `#/<view>?entry=<id>&peek=<key>`（只做字符串解析，不碰 DOM）。 */
export function parseEntryRoute(hash: string): EntryRoute {
  const raw = String(hash || '').replace(/^#/, '');
  const cut = raw.indexOf('?');
  const path = cut >= 0 ? raw.slice(0, cut) : raw;
  const m = /^\/?([^/]*)/.exec(path);
  let view = '';
  try { view = m ? decodeURIComponent(m[1]) : ''; } catch { view = m ? m[1] : ''; }
  let entry = '';
  let peek = '';
  if (cut >= 0) {
    try {
      const params = new URLSearchParams(raw.slice(cut + 1));
      entry = params.get('entry') || '';
      peek = params.get(PEEK_PARAM) || '';
    } catch {
      /* 查询串坏了就当没有 */
    }
  }
  return { view, entry, peek };
}

/**
 * 把「当前条目打开了哪个字段的 Peek 子页」写回地址栏（replaceState，不新增历史）。
 * fieldKey 为空 = 关闭 Peek（去掉 peek 参数，保留 entry 等其它查询参数）。
 * 只在地址栏本来就在条目视图、且指向同一条目时生效；返回是否真的改了地址。
 */
export function syncPeekHash(entryId: string, fieldKey: string | null): boolean {
  if (typeof window === 'undefined' || !entryId) return false;
  const raw = String(window.location.hash || '').replace(/^#/, '');
  const cut = raw.indexOf('?');
  const path = cut >= 0 ? raw.slice(0, cut) : raw;
  if (path !== `/${ENTRY_VIEW_ID}`) return false;
  const params = new URLSearchParams(cut >= 0 ? raw.slice(cut + 1) : '');
  const curEntry = params.get('entry') || '';
  if (curEntry && curEntry !== entryId) return false;
  params.set('entry', entryId);
  if (fieldKey) params.set(PEEK_PARAM, fieldKey);
  else params.delete(PEEK_PARAM);
  const next = `#/${ENTRY_VIEW_ID}?${params.toString()}`;
  const changed = String(window.location.hash || '') !== next;
  if (changed) window.history.replaceState(null, '', next);
  window.dispatchEvent(new Event(PEEK_ROUTE_EVENT));
  return changed;
}

/**
 * 条目定位文本（点击复制用）：人读的标题 + agent 可直接执行的 CLI。
 * 条目是唯一存储单元，命令只认条目 id。
 */
export function entryRefText(entry: { id: string; title: string }) {
  return [
    `nx-sk 条目「${entry.title}」(${entry.id})`,
    `读: nx-sk entry get ${entry.id}`,
    `改: nx-sk entry update ${entry.id} --set 字段=值`,
    `定位: ${formatLocator({ kind: 'entry', entryId: entry.id })}`,
  ].join('\n');
}

/**
 * 复制文本：优先剪贴板 API，被拒（非安全上下文/权限）时退回 textarea+execCommand。
 * 返回是否走了 API 直路——调用方按它决定 toast 文案（与抽出前的两条分支一致）。
 */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
    return false;
  }
}

