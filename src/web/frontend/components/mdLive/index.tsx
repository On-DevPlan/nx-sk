// 图文（md）字段的**单面实时编辑器**（任务 #159）。
//
// 用户原话：「对于 md 这个 field 正页当中我需要实时编辑功能，而不是一个编辑一个预览
// 面板，太分散了，不好看」。旧形态是「阅读态预览 / 点编辑再展开 textarea + 预览」，
// 一块内容占两块地方；现在收成**一个编辑面**：
//
//   · 底层是 CodeMirror 6（@codemirror/*，MIT），值仍是**纯 markdown 字符串**
//     （正文即真相 —— CLI、agent、导出读到的还是同一份）；
//   · 上面叠一层 live preview 装饰：标题按级放大、粗体/斜体/删除线/行内代码/链接
//     直接按效果显示，图片解析成缩略图（点开放大），待办 `[ ]` 换成可点的复选框；
//   · 光标所在行**露出源码**（`##`、`**`、`[ ]` 这些语法标记会显示出来），离开这行就
//     收成渲染效果 —— 和 Obsidian 的 Live Preview 同一套手感：要改语法时看得见语法，
//     平时看到的是排版好的正文；
//   · 图片粘贴 / 拖入 / 工具栏插入仍然走原来的上传链，插到光标处（`insertSnippetAt`）；
//   · 按住 Ctrl / ⌘ 点链接打开，点裸 IP 复制、裸域名打开（与预览里的语义一致）。
//
// 为什么用 CodeMirror 而不是 contenteditable + DOM→markdown 回写：回写要自己处理
// 转义、撤销、输入法、表格/列表结构，任何一处丢字符都会**改坏用户正文**；CodeMirror
// 的文档永远是 markdown 源码，装饰只是视觉层，不改数据。行列测量也由它负责
// （标题放大、图片撑高都不会让光标错位）。

import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { EditorState, StateEffect, StateField } from '@codemirror/state';
import type { Extension, Range } from '@codemirror/state';
import { Decoration, EditorView, keymap, placeholder, WidgetType } from '@codemirror/view';
import type { DecorationSet } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { syntaxTree } from '@codemirror/language';
import { imageRecord } from '../mdView/index.tsx';
import type { ImageMap, ImageRecord } from '../mdView/index.tsx';
import { cleanHttpUrl, isHttpUrl } from '../../../../shared/fields/md/inline.ts';
import { insertSnippetAt } from '../../../../shared/fields/md/source.ts';
import { smartTokenAt } from '../../../../shared/fields/md/smart.ts';
import { buildTableModel, TableWidget } from './table.ts';

/** 编辑器对外的几个命令：贴图 / 拖图 / 工具栏插图片都落到这里。 */
export interface MdLiveApi {
  /** 在光标处（或指定偏移）插入 markdown 片段，并把光标移到片段之后。 */
  insert: (snippet: string, at?: number) => void;
  focus: () => void;
  /** 屏幕坐标 → 文档偏移（拖图落点用）；落在编辑器外返回 null。 */
  posAtCoords: (x: number, y: number) => number | null;
}

interface LiveCtx {
  byId: ImageMap;
  onOpenImage: ((rec: ImageRecord) => void) | null;
  onCopy: ((value: string) => void) | null;
}

interface CtxBox {
  current: LiveCtx;
}

/** 通知装饰层重建（附件表变了 / 回调变了，图片与链接要按新数据重新解析）。 */
const refreshEffect = StateEffect.define<null>();

/** 焦点变化也走 effect：未聚焦时连第一行都按渲染效果显示（不露出源码标记）。 */
const focusEffect = StateEffect.define<boolean>();
const focusField = StateField.define<boolean>({
  create: () => false,
  update(value, tr) {
    for (const e of tr.effects) if (e.is(focusEffect)) return e.value;
    return value;
  },
});

class ImageWidget extends WidgetType {
  src: string;
  alt: string;
  rec: ImageRecord | null;
  ctx: CtxBox;

  constructor(src: string, alt: string, rec: ImageRecord | null, ctx: CtxBox) {
    super();
    this.src = src;
    this.alt = alt;
    this.rec = rec;
    this.ctx = ctx;
  }

  eq(other: WidgetType): boolean {
    if (!(other instanceof ImageWidget)) return false;
    return other.src === this.src && other.alt === this.alt
      && other.rec?.url === this.rec?.url && other.rec?.remote === this.rec?.remote
      && other.rec?.name === this.rec?.name;
  }

  toDOM(): HTMLElement {
    const wrap = document.createElement('span');
    wrap.className = 'md-live-imgwrap';
    if (!this.rec) {
      const miss = document.createElement('span');
      miss.className = 'md-missing';
      miss.textContent = `[图片缺失: ${this.src}]`;
      wrap.appendChild(miss);
      return wrap;
    }
    const rec = this.rec;
    const img = document.createElement('img');
    img.className = 'md-inline md-live-img';
    img.src = rec.url || '';
    img.alt = this.alt || rec.name || '';
    img.title = rec.remote ? '外链图片（点击放大）' : '点击放大';
    img.addEventListener('mousedown', (e) => e.preventDefault());
    img.addEventListener('click', (e) => {
      e.preventDefault();
      this.ctx.current.onOpenImage?.(rec);
    });
    wrap.appendChild(img);
    return wrap;
  }
}

class TaskWidget extends WidgetType {
  pos: number;
  checked: boolean;

  constructor(pos: number, checked: boolean) {
    super();
    this.pos = pos;
    this.checked = checked;
  }

  eq(other: WidgetType): boolean {
    return other instanceof TaskWidget && other.pos === this.pos && other.checked === this.checked;
  }

  toDOM(view: EditorView): HTMLElement {
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.className = 'md-task';
    box.checked = this.checked;
    box.title = this.checked ? '点一下标记为未完成（写回正文）' : '点一下标记为已完成（写回正文）';
    box.setAttribute('aria-label', this.checked ? '标记为未完成' : '标记为已完成');
    box.addEventListener('change', () => {
      const mark = this.checked ? ' ' : 'x';
      view.dispatch({
        changes: { from: this.pos, to: this.pos + 3, insert: `[${mark}]` },
        selection: { anchor: this.pos + 3 },
      });
      view.focus();
    });
    return box;
  }
}

/** 一行范围内是否有选区（光标所在行 = 露出源码的行）；未聚焦时一律不露。 */
function lineTouched(state: EditorState, lineNumber: number): boolean {
  if (!state.field(focusField, false)) return false;
  return state.selection.ranges.some((r) => {
    const a = state.doc.lineAt(r.from).number;
    const b = state.doc.lineAt(r.to).number;
    return a <= lineNumber && lineNumber <= b;
  });
}

/**
 * 把 markdown 语法树翻译成装饰集合：块级（标题字号、引用线、代码底、表格）落到行上，
 * 行内（粗体 / 斜体 / 删除线 / 行内代码 / 链接）用 mark，图片与待办用 replace 成控件。
 *
 * 语法标记（`##`、`**`、反引号、链接的 `(url)`）只在**光标所在行**显示；其余行隐藏，
 * 看起来就是排版后的正文。行内标记被隐藏时，其内部文字仍带样式（粗体还是粗体）。
 */
function buildDecorations(state: EditorState, box: CtxBox): DecorationSet {
  const ctx = box.current;
  const doc = state.doc;
  const ranges: Range<Decoration>[] = [];
  const lineClasses = new Map<number, Set<string>>();

  const addLine = (pos: number, cls: string) => {
    const at = doc.lineAt(Math.max(0, Math.min(pos, doc.length))).from;
    let set = lineClasses.get(at);
    if (!set) {
      set = new Set();
      lineClasses.set(at, set);
    }
    set.add(cls);
  };
  const hide = (from: number, to: number) => {
    if (to > from) ranges.push(Decoration.replace({}).range(from, to));
  };
  const hideWithSpace = (from: number, to: number) => {
    let end = to;
    if (doc.sliceString(end, Math.min(end + 1, doc.length)) === ' ') end += 1;
    hide(from, end);
  };
  const mark = (from: number, to: number, cls: string) => {
    if (to > from) ranges.push(Decoration.mark({ class: cls }).range(from, to));
  };

  syntaxTree(state).iterate({
    enter(ref) {
      const name = ref.name;
      const from = ref.from;
      const to = ref.to;
      const node = ref.node;

      // GFM 表格（任务 #162）：光标不在表内时整块渲染成真 `<table>`；光标进入表内才露出源码。
      // 只处理顶层表格（Document 直接子节点）——引用/列表里的表格没有独立行边界，保持源码样式。
      if (name === 'Table') {
        if (node.parent?.name !== 'Document') return undefined;
        const firstLine = doc.lineAt(from);
        const lastLine = doc.lineAt(Math.max(from, to - 1));
        let touched = false;
        for (let n = firstLine.number; n <= lastLine.number; n += 1) {
          if (lineTouched(state, n)) { touched = true; break; }
        }
        if (!touched) {
          const model = buildTableModel(state, node);
          if (model.header.length) {
            ranges.push(
              Decoration.replace({ widget: new TableWidget(model, ctx.byId, ctx.onOpenImage), block: true })
                .range(firstLine.from, lastLine.to),
            );
            return false;
          }
        }
        for (let n = firstLine.number; n <= lastLine.number; n += 1) {
          addLine(doc.line(n).from, 'cm-md-table-src');
        }
        return false;
      }

      if (/^ATXHeading[1-6]$/.test(name)) {
        const level = name.slice(-1);
        const line = doc.lineAt(from);
        addLine(line.from, `cm-md-h${level}`);
        if (!lineTouched(state, line.number)) {
          const hm = node.getChild('HeaderMark');
          if (hm && hm.from === from) hideWithSpace(hm.from, hm.to);
        }
        return undefined;
      }
      if (name === 'SetextHeading1' || name === 'SetextHeading2') {
        const level = name.slice(-1);
        const first = doc.lineAt(from);
        addLine(first.from, `cm-md-h${level}`);
        const last = doc.lineAt(to);
        if (last.number > first.number) addLine(last.from, 'cm-md-mark');
        return undefined;
      }
      if (name === 'Blockquote') {
        const a = doc.lineAt(from).number;
        const b = doc.lineAt(to).number;
        for (let n = a; n <= b; n += 1) addLine(doc.line(n).from, 'cm-md-quote');
        return undefined;
      }
      if (name === 'QuoteMark') {
        const line = doc.lineAt(from).number;
        if (!lineTouched(state, line)) hideWithSpace(from, to);
        else mark(from, to, 'cm-md-mark');
        return false;
      }
      if (name === 'FencedCode') {
        const a = doc.lineAt(from).number;
        const b = doc.lineAt(to).number;
        for (let n = a; n <= b; n += 1) {
          addLine(doc.line(n).from, n === a || n === b ? 'cm-md-fence' : 'cm-md-code');
        }
        return false;
      }
      if (name === 'Task') {
        const marker = node.getChild('TaskMarker');
        if (marker) {
          const text = doc.sliceString(marker.from, marker.to);
          ranges.push(
            Decoration.replace({ widget: new TaskWidget(marker.from, /\[[xX]\]/.test(text)) })
              .range(marker.from, marker.to),
          );
        }
        return undefined;
      }
      if (name === 'ListMark') {
        mark(from, to, 'cm-md-mark');
        return false;
      }
      if (name === 'StrongEmphasis' || name === 'Emphasis' || name === 'Strikethrough') {
        const markName = name === 'Strikethrough' ? 'StrikethroughMark' : 'EmphasisMark';
        const marks = node.getChildren(markName);
        const cls = name === 'StrongEmphasis' ? 'cm-md-strong' : (name === 'Emphasis' ? 'cm-md-em' : 'cm-md-del');
        if (marks.length) {
          mark(marks[0].to, marks[marks.length - 1].from, cls);
          if (lineTouched(state, doc.lineAt(from).number)) {
            for (const m of marks) mark(m.from, m.to, 'cm-md-mark');
          } else {
            for (const m of marks) hide(m.from, m.to);
          }
        } else {
          mark(from, to, cls);
        }
        return undefined;
      }
      if (name === 'InlineCode') {
        const marks = node.getChildren('CodeMark');
        if (marks.length >= 2) {
          mark(marks[0].to, marks[marks.length - 1].from, 'cm-md-inline-code');
          if (lineTouched(state, doc.lineAt(from).number)) {
            for (const m of marks) mark(m.from, m.to, 'cm-md-mark');
          } else {
            for (const m of marks) hide(m.from, m.to);
          }
        } else {
          mark(from, to, 'cm-md-inline-code');
        }
        return false;
      }
      if (name === 'Link') {
        const marks = node.getChildren('LinkMark');
        const urls = node.getChildren('URL');
        const titles = node.getChildren('LinkTitle');
        if (marks.length >= 2) mark(marks[0].to, marks[1].from, 'cm-md-link');
        if (lineTouched(state, doc.lineAt(from).number)) {
          for (const m of marks) mark(m.from, m.to, 'cm-md-mark');
          for (const u of urls) mark(u.from, u.to, 'cm-md-url');
        } else {
          for (const m of marks) hide(m.from, m.to);
          for (const u of urls) hide(u.from, u.to);
          for (const t of titles) hide(t.from, t.to);
        }
        return false;
      }
      if (name === 'Image') {
        if (!lineTouched(state, doc.lineAt(from).number)) {
          const marks = node.getChildren('LinkMark');
          const urlNode = node.getChild('URL');
          const src = urlNode ? doc.sliceString(urlNode.from, urlNode.to) : '';
          const alt = marks.length >= 2 ? doc.sliceString(marks[0].to, marks[1].from) : '';
          const rec = imageRecord(ctx.byId, src, alt);
          ranges.push(
            Decoration.replace({ widget: new ImageWidget(src, alt, rec, box) })
              .range(from, to),
          );
        }
        return false;
      }
      if (name === 'TableHeader') {
        addLine(doc.lineAt(from).from, 'cm-md-th');
        return undefined;
      }
      if (name === 'TableRow') {
        addLine(doc.lineAt(from).from, 'cm-md-tr');
        return undefined;
      }
      if (name === 'TableDelimiter') {
        if (node.parent?.name === 'Table') {
          addLine(doc.lineAt(from).from, 'cm-md-table-sep');
          return false;
        }
        mark(from, to, 'cm-md-mark');
        return false;
      }
      if (name === 'TableCell') return undefined;
      if (name === 'HorizontalRule') {
        addLine(doc.lineAt(from).from, 'cm-md-hr');
        return false;
      }
      if (name === 'URL') {
        mark(from, to, 'cm-md-link');
        return false;
      }
      if (name === 'CodeMark' || name === 'CodeInfo') return false;
      return undefined;
    },
  });

  for (const [from, classes] of [...lineClasses.entries()].sort((a, b) => a[0] - b[0])) {
    ranges.push(Decoration.line({ class: [...classes].join(' ') }).range(from));
  }
  return Decoration.set(ranges, true);
}

/**
 * Ctrl / ⌘ + 点击：与预览里的语义对齐 —— 链接/域名打开，裸 IP 复制。
 * 不按修饰键时一律交还编辑器（普通点击就是放光标）。
 */
function handleModClick(event: MouseEvent, view: EditorView, ctx: CtxBox): boolean {
  if (!event.ctrlKey && !event.metaKey) return false;
  const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
  if (pos == null) return false;
  const state = view.state;
  const line = state.doc.lineAt(pos);
  let node = syntaxTree(state).resolveInner(pos, 1) as any;
  while (node && node.name !== 'Link' && node.name !== 'URL') node = node.parent;
  if (node) {
    const urlNode = node.name === 'URL' ? node : node.getChild('URL');
    const raw = urlNode ? state.doc.sliceString(urlNode.from, urlNode.to) : '';
    event.preventDefault();
    if (isHttpUrl(raw)) {
      window.open(cleanHttpUrl(raw), '_blank', 'noopener,noreferrer');
    } else {
      const rec = ctx.current.byId?.get(raw);
      if (rec?.url) window.open(rec.url, '_blank', 'noopener,noreferrer');
    }
    return true;
  }
  const token = smartTokenAt(line.text, pos - line.from);
  if (!token) return false;
  event.preventDefault();
  if (token.kind === 'copy') {
    if (ctx.current.onCopy) ctx.current.onCopy(token.text);
    else navigator.clipboard?.writeText(token.text).catch(() => { /* 无反馈通道 */ });
  } else {
    window.open(`http://${token.text}`, '_blank', 'noopener,noreferrer');
  }
  return true;
}

export interface MdLiveEditorProps {
  value: string;
  onChange: (value: string) => void;
  byId: ImageMap;
  onOpenImage?: (rec: ImageRecord) => void;
  onCopy?: (value: string) => void;
  /** 剪贴板里有图片时交给外层上传；上传完成后外层调 api.insert 插回正文。 */
  onPasteImages?: (files: File[]) => void;
  placeholder?: string;
  /** 外层拦截按键（如「回车提交 / Ctrl+Enter 保存 / Esc 取消」）；返回 true = 已处理（拦掉编辑器默认行为）。 */
  onKeyDown?: (event: KeyboardEvent) => boolean | void;
  /** 可访问性标签（默认「markdown 正文（直接编辑）」）。 */
  ariaLabel?: string;
  className?: string;
}

export const MdLiveEditor = forwardRef<MdLiveApi, MdLiveEditorProps>(function MdLiveEditor({
  value, onChange, byId, onOpenImage, onCopy, onPasteImages, placeholder: placeholderText = '步骤说明…',
  onKeyDown, ariaLabel = 'markdown 正文（直接编辑）', className,
}: MdLiveEditorProps, ref) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const ctxBox = useRef<CtxBox>({
    current: { byId, onOpenImage: onOpenImage || null, onCopy: onCopy || null },
  });
  const changeRef = useRef(onChange);
  const pasteRef = useRef(onPasteImages);
  const placeholderRef = useRef(placeholderText);
  const keyDownRef = useRef(onKeyDown);

  useEffect(() => {
    ctxBox.current.current = { byId, onOpenImage: onOpenImage || null, onCopy: onCopy || null };
    changeRef.current = onChange;
    pasteRef.current = onPasteImages;
    placeholderRef.current = placeholderText;
    keyDownRef.current = onKeyDown;
  });

  // 附件表 / 回调变了：重建装饰（图片从「缺失」变成能解析、链接属性更新）
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({ effects: refreshEffect.of(null) });
  }, [byId, onOpenImage, onCopy]);

  useImperativeHandle(ref, () => ({
    insert(snippet: string, at?: number) {
      const view = viewRef.current;
      if (!view) return;
      const doc = view.state.doc.toString();
      const sel = view.state.selection.main;
      const from = typeof at === 'number' ? Math.max(0, Math.min(at, doc.length)) : sel.from;
      const to = typeof at === 'number' ? from : sel.to;
      const res = insertSnippetAt(doc, from, to, snippet);
      const inserted = res.text.slice(from, res.text.length - (doc.length - to));
      view.dispatch({
        changes: { from, to, insert: inserted },
        selection: { anchor: res.caret },
      });
      view.focus();
    },
    focus() {
      viewRef.current?.focus();
    },
    posAtCoords(x: number, y: number) {
      const view = viewRef.current;
      if (!view) return null;
      return view.posAtCoords({ x, y });
    },
  }), []);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return undefined;

    const decoField = StateField.define<DecorationSet>({
      create(state) {
        return buildDecorations(state, ctxBox.current);
      },
      update(deco, tr) {
        if (tr.docChanged || tr.selection
          || tr.effects.some((e) => e.is(refreshEffect) || e.is(focusEffect))) {
          return buildDecorations(tr.state, ctxBox.current);
        }
        return deco;
      },
      provide: (f) => EditorView.decorations.from(f),
    });

    const extensions: Extension[] = [
      history(),
      markdown({ base: markdownLanguage, pasteURLAsLink: false, completeHTMLTags: false }),
      EditorView.lineWrapping,
      keymap.of([...defaultKeymap, ...historyKeymap]),
      placeholder(placeholderRef.current),
      focusField,
      EditorView.focusChangeEffect.of((_state, focusing) => focusEffect.of(focusing)),
      decoField,
      EditorView.updateListener.of((update) => {
        if (!update.docChanged) return;
        changeRef.current(update.state.doc.toString());
      }),
      EditorView.domEventHandlers({
        keydown(event) {
          const handler = keyDownRef.current;
          if (!handler) return false;
          const handled = handler(event);
          if (handled === true) {
            event.preventDefault();
            return true;
          }
          return false;
        },
        paste(event) {
          const dt = (event as ClipboardEvent).clipboardData;
          if (!dt) return false;
          const files: File[] = [];
          for (const it of dt.items || []) {
            if (it.kind !== 'file') continue;
            if (!String(it.type || '').startsWith('image/')) continue;
            const f = it.getAsFile();
            if (f) files.push(f);
          }
          if (!files.length && dt.files) {
            files.push(...[...dt.files].filter((f) => String(f.type || '').startsWith('image/')));
          }
          if (!files.length) return false;
          event.preventDefault();
          pasteRef.current?.(files);
          return true;
        },
        mousedown(event, view) {
          return handleModClick(event as MouseEvent, view, ctxBox.current);
        },
      }),
    ];

    const view = new EditorView({
      state: EditorState.create({ doc: String(value ?? ''), extensions }),
      parent: host,
    });
    view.contentDOM.setAttribute('aria-label', ariaLabel);
    viewRef.current = view;

    return () => {
      view.destroy();
      viewRef.current = null;
    };
    // 只挂一次：value / 回调的后续变化走各自的同步 effect
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 外部值变化（切条目 / 保存后服务端回读）才替换文档；自己打字的回声不重写（保住选区和撤销）
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const next = String(value ?? '');
    const cur = view.state.doc.toString();
    if (next === cur) return;
    view.dispatch({ changes: { from: 0, to: cur.length, insert: next } });
  }, [value]);

  return <div className={className ? `md-live ${className}` : 'md-live'} ref={hostRef} />;
});
