// TaskComposer 的正文（contenteditable）文本工具（任务 #195 / #197 / #200 抽出）。
//
// 为什么单独一个文件：正文 DOM 的读法（文字 + 附件胶囊顺序 + @ 提及 token）、
// 胶囊插入与粘贴长文本的计数都是纯 DOM 操作，和 React 状态无关；留在 TaskComposer 里
// 会把那个组件撑过行数预算，也不方便被单测引用。
import type { UploadedFile } from './upload.ts';
import type { MentionField } from './mentionFields.ts';

export interface Chip {
  key: string;
  /** file = 附件胶囊；mention = @ 当前条目 file 字段的胶囊（任务 #200）。 */
  kind?: 'file' | 'mention';
  mention?: MentionField;
  name: string;
  size: number;
  isImage: boolean;
  previewUrl?: string;
  uploading: boolean;
  error?: string;
  rec?: UploadedFile;
  /** 嵌在正文里的宿主节点（`.src-chip-wrap`，contenteditable=false）。 */
  el?: HTMLElement;
}

/** 正在输入的 @ 提及上下文：@ 后面的关键字 + 它在正文里的位置 + 光标坐标。 */
export interface MentionState {
  query: string;
  node: Text;
  /** '@' 在文本节点里的下标。 */
  start: number;
  /** 光标在文本节点里的下标（关键字结束处）。 */
  end: number;
  left: number;
  top: number;
  bottom: number;
}

export const CHIP_ATTR = 'data-src-chip';
export const MENTION_ATTR = 'data-src-mention';
/** 序列化时的胶囊占位符（不会出现在用户文字里）。 */
const CHIP_SENTINEL = '\u0001';

/** 粘贴的纯文本超过这么多行就转成 .txt 附件胶囊（任务 #197：不把长文本塞进正文）。 */
export const LARGE_PASTE_LINES = 300;
let pasteNameSeq = 0;

export function countLines(value: string): number {
  if (!value) return 0;
  return value.split(/\r\n|\r|\n/).length;
}

/** 长文本转附件时的文件名：粘贴文本-YYYYMMDD-HHmmss.txt（同一秒多次粘贴加序号）。 */
export function pastedTextFileName(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
  pasteNameSeq += 1;
  return `粘贴文本-${stamp}${pasteNameSeq > 1 ? `-${pasteNameSeq}` : ''}.txt`;
}

/**
 * 把 contenteditable 正文读成「纯文本 + 附件胶囊顺序」：
 *   · 只收文字节点（附件胶囊节点不进正文，按一个词位收成空格，相邻的重复空格合并）；
 *   · @ 提及胶囊把落盘 token 原样写进正文（领取任务时再转成带短介绍的纯文本）；
 *   · `<br>` 与块级换行（浏览器回车可能产生 div）读成 `\n`；
 *   · 末尾的 `\n` 多是浏览器给光标垫的 `<br>`，不算用户输入。
 */
export function readEditor(root: HTMLElement): { text: string; keys: string[] } {
  let out = '';
  const keys: string[] = [];
  const walk = (n: ChildNode) => {
    if (n.nodeType === 3) {
      out += (n.nodeValue || '').replace(/\u00a0/g, ' ');
      return;
    }
    if (n.nodeType !== 1) return;
    const el = n as HTMLElement;
    const mentionToken = el.getAttribute?.(MENTION_ATTR);
    if (mentionToken) {
      out += mentionToken;
      return;
    }
    const key = el.getAttribute?.(CHIP_ATTR);
    if (key) {
      keys.push(key);
      out += CHIP_SENTINEL;
      return;
    }
    const tag = el.tagName;
    if (tag === 'BR') {
      out += '\n';
      return;
    }
    if ((tag === 'DIV' || tag === 'P') && out && !out.endsWith('\n')) out += '\n';
    for (const ch of Array.from(el.childNodes)) walk(ch);
  };
  for (const ch of Array.from(root.childNodes)) walk(ch);
  let text = out.replace(new RegExp(`[ \\t]*${CHIP_SENTINEL}(?:[ \\t]*${CHIP_SENTINEL})*[ \\t]*`, 'g'), ' ');
  text = text.replace(/\n+$/, '');
  return { text, keys };
}

/**
 * 把胶囊宿主节点插进正文光标处（没有选区就退回最近一次正文选区，再没有就追加到末尾），
 * 并在胶囊后补一个可落脚的空白、把光标放到空白之后。返回新的 caret range（调用方记作 savedRange）。
 */
export function insertChipNode(editor: HTMLElement, el: HTMLElement, saved: Range | null): Range | null {
  const sel = window.getSelection();
  let range: Range | null = null;
  if (sel && sel.rangeCount) {
    const r = sel.getRangeAt(0);
    if (editor.contains(r.commonAncestorContainer)) range = r.cloneRange();
  }
  if (!range && saved && editor.contains(saved.commonAncestorContainer)) range = saved.cloneRange();
  if (range) {
    range.collapse(false);
    range.insertNode(el);
  } else {
    editor.appendChild(el);
  }
  const next = el.nextSibling;
  const nextIsBreak = !!next && next.nodeType === 1 && /^(BR|DIV|P)$/.test((next as HTMLElement).tagName);
  const nextIsText = !!next && next.nodeType === 3;
  const nextStartsSpace = nextIsText && /^[\s\u00a0]/.test((next as Text).nodeValue || '');
  let spacer: Text | null = null;
  if (!next || (!nextIsBreak && !nextStartsSpace)) {
    spacer = document.createTextNode(' ');
    el.parentNode?.insertBefore(spacer, next);
  }
  const caret = document.createRange();
  if (spacer) {
    caret.setStartAfter(spacer);
  } else if (nextIsText && nextStartsSpace) {
    const lead = /^[\s\u00a0]*/.exec((next as Text).nodeValue || '')![0];
    caret.setStart(next as Text, lead.length);
  } else {
    caret.setStartAfter(el);
  }
  caret.collapse(true);
  editor.focus({ preventScroll: true });
  if (sel) {
    sel.removeAllRanges();
    sel.addRange(caret);
  }
  return caret;
}
