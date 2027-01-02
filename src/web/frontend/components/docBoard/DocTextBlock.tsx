// 文档视图的单行文字块（任务 #216）：一个句子就是一个块，**块内严禁换行符**。
//
//   · Enter / Shift+Enter：在光标处把当前块拆成两块（新块样式由 docNextStyle 决定）；
//   · 块首 Backspace：空块 → 删块 / 列表等回退成段落；非空 → 并把内容并进上一块；
//   · ↑ / ↓ 在块首 / 块尾跨块移动焦点；
//   · 多行粘贴：自动拆成多个块（一行一块）；
//   · 空块输入 `/`：打开块类型菜单（Notion 斜杠指令）。
// 值的兜底：onChange / 展示时都把意外混入的 \n 折成空格，单块内永远不会有换行符。
import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type {
  ClipboardEvent as ReactClipboardEvent, DragEvent as ReactDragEvent, KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import { AutoTextarea } from '../ui/autoTextarea.tsx';
import { Icon } from '../../asset/icon/index.tsx';
import { api } from '../../api/client.ts';
import { isHttpUrl } from '../../../../shared/fields/md/inline.ts';
import { mentionQueryAt } from '../../../../shared/docLinks.ts';
import DocMentionMenu, { type DocMentionHit } from './DocMentionMenu.tsx';
import {
  DOC_INDENT_STYLES, DOC_STYLE_LABELS, docNextStyle, mdShortcutOf, parsePastedBlocks,
  type DocStyle, type ParsedPasteBlock,
} from '../../../../shared/docBlocks.ts';

const PLACEHOLDERS: Record<string, string> = {
  p: "输入文本，按 '/' 调用指令…",
  h1: '标题 1',
  h2: '标题 2',
  h3: '标题 3',
  ul: '无序列表项',
  ol: '有序列表项',
  todo: '待办事项',
  toggle: '折叠列表',
  quote: '引用',
  callout: '提示内容',
  link: '粘贴链接地址',
};

export interface DocTextBlockProps {
  blockKey: string;
  style: DocStyle;
  value: string;
  checked?: boolean;
  /** 有序列表的序号（由 DocBoard 按连续 ol 块计算）。 */
  number?: number;
  /** 第一块且文档里还没有内容时用更醒目的占位。 */
  first?: boolean;
  placeholder?: string;
  onToggleCheck?: () => void;
  onChange: (value: string) => void;
  /** 光标处拆块：当前块改成 before，新块初始值 after。 */
  onSplit: (before: string, after: string, nextStyle: DocStyle) => void;
  /** 光标在块首按 Backspace。 */
  onBackspaceStart: (value: string, style: DocStyle) => void;
  /** ↑ / ↓ 到块边界。 */
  onMoveFocus: (dir: 'up' | 'down') => void;
  /** 空块里按 `/`。 */
  onSlash: () => void;
  /** Markdown 输入语法（`# ` / `- ` / `1. ` / `[] ` / `> ` / `---` / 围栏）就地转块样式。 */
  onShortcut: (style: DocStyle, text: string) => void;
  /** 多行粘贴：当前块改成 nextCurrent，后续行拆成新块（按行首 markdown 前缀识别样式）。 */
  /** 多行粘贴：当前块新值 + 后续块 + （空块时）首块样式与缩进。 */
  onPasteBlocks: (nextCurrent: string, nextBlocks: ParsedPasteBlock[], firstStyle: DocStyle | null, firstIndent?: number) => void;
  /** Alt+上下键 = 整块上移 / 下移（与卡片视图同一组键位）。 */
  onMoveSelf?: (dir: 'up' | 'down') => void;
  /** 粘贴 / 拖入图片：上传后在本块下方插入图片块（Notion 手感：截图直接进正文）。 */
  onImageFiles?: (files: File[]) => void;
  /** 当前缩进层级（只有列表 / 待办可能 > 0）。 */
  indent?: number;
  /** Tab / Shift+Tab：列表 / 待办缩进一级 / 退一级。 */
  onIndent?: (dir: 'in' | 'out') => void;
  /** 任务 #218：@ 搜索选中一个条目 → 追加页面链接块（底层 reference 字段）。 */
  onMentionPick?: (hit: DocMentionHit, nextText: string, caret: number) => void;
  /** 任务 #218：空块行首敲一次空格 → 打开提问框（问题进 source）。 */
  onAsk?: () => void;
}

interface MentionState {
  query: string;
  start: number;
  end: number;
  left: number;
  top: number;
  bottom: number;
}

export default function DocTextBlock({
  style, value, checked = false, number = 1, first = false, placeholder, onToggleCheck, onChange,
  onSplit, onBackspaceStart, onMoveFocus, onSlash, onPasteBlocks, onShortcut, onMoveSelf, onImageFiles,
  indent = 0, onIndent, onMentionPick, onAsk,
}: DocTextBlockProps) {
  const ref = useRef<HTMLTextAreaElement | null>(null);
  const text = String(value ?? '').replace(/\r?\n+/g, ' ');

  // —— 输入缓冲（任务 #216 性能 / #217 调整）——
  // 正在输入的这一段只停在块内本地 state，**停手 300ms** 才落进草稿（一次渲染代替几十次）。
  // #217 起去掉了「首字符立即落草稿」：以前那样做是为了让旧的「N 处改动未保存」条在打字开始
  // 就出现（免得中途插入把点击挤丢）；现在文档模式默认自动保存、不再渲染那条常驻条，
  // 也就没有插入位移——而且首字落草稿会让自动保存定时器在**连续打字途中**把半句存进服务端
  //（草稿里只有首字，缓冲里还压着后面几个字）。现在连续输入停手 300ms 后才落草稿，
  // 800ms 防抖的自动保存只会在停手后触发一次完整保存。
  //   · 失焦 / 拆块 / 并块 / 缩进 / 移动 / 斜杠 / Ctrl+S 之前一律先 flush 缓冲，不跨语义操作。
  const [buf, setBuf] = useState<string | null>(null);
  const pushed = useRef<string | null>(null);
  useEffect(() => {
    // 自己刚推上去的那份不算「外部变化」；否则缓冲每键都会被清空、退化成逐字落盘。
    if (pushed.current !== null && String(value ?? '') === pushed.current) return;
    pushed.current = null;
    setBuf(null);
  }, [value]);
  const shown = buf ?? text;

  const flush = (next: string) => {
    pushed.current = next;
    onChange(next);
  };
  /** 把缓冲里还没落盘的那段推进 draft（拆块 / 并块 / 缩进 / 移动 / 失焦前调用）。 */
  const flushBuf = () => {
    if (buf !== null && buf !== String(value ?? '')) flush(buf);
    setBuf(null);
  };
  // 停手 300ms：把这一段输入的尾巴落进 draft。此刻焦点还在输入框里，
  // 插入「未保存」条不会挤走任何点击。
  useEffect(() => {
    if (buf === null) return undefined;
    const timer = setTimeout(() => {
      if (String(value ?? '') === buf) { setBuf(null); return; }
      pushed.current = buf;
      onChange(buf);
    }, 300);
    return () => clearTimeout(timer);
  }, [buf, value, onChange]);

  // —— 任务 #218：@ 提及（页面链接搜索） ——
  const [mention, setMention] = useState<MentionState | null>(null);
  const mentionState = useRef<MentionState | null>(null);
  const [hits, setHits] = useState<DocMentionHit[]>([]);
  const [hitIdx, setHitIdx] = useState(0);
  const [hitLoading, setHitLoading] = useState(false);

  const closeMention = () => {
    if (mentionState.current === null && !hits.length) { setMention(null); return; }
    mentionState.current = null;
    setMention(null);
    setHits([]);
    setHitIdx(0);
  };

  /** 光标前是 `@关键字` 就开菜单（位置锚在输入框下方）；不是就关掉。 */
  const syncMention = (next: string) => {
    const el = ref.current;
    if (!el) { closeMention(); return; }
    const caret = typeof el.selectionStart === 'number' ? el.selectionStart : next.length;
    const q = mentionQueryAt(next, caret);
    if (!q) { if (mentionState.current) closeMention(); return; }
    const prev = mentionState.current;
    if (prev && prev.start === q.start && prev.end === q.end && prev.query === q.query) return;
    const rect = el.getBoundingClientRect();
    const st: MentionState = { ...q, left: rect.left + 6, top: rect.bottom, bottom: rect.bottom };
    mentionState.current = st;
    setMention(st);
    setHitIdx(0);
  };

  const mentionQuery = mention?.query ?? null;
  useEffect(() => {
    if (mentionQuery === null) { setHits([]); setHitLoading(false); return undefined; }
    let dead = false;
    setHitLoading(true);
    const timer = setTimeout(() => {
      void (async () => {
        try {
          // 底层 = reference 字段同一套资源检索（scope=reference）；页面链接只要条目。
          const d = await api<{ items: DocMentionHit[] }>(
            `/api/resources/search?q=${encodeURIComponent(mentionQuery.trim())}&scope=reference&kind=entry`,
          );
          if (!dead) { setHits(Array.isArray(d?.items) ? d.items : []); setHitIdx(0); }
        } catch {
          if (!dead) setHits([]);
        } finally {
          if (!dead) setHitLoading(false);
        }
      })();
    }, 180);
    return () => { dead = true; clearTimeout(timer); };
  }, [mentionQuery]);

  const pickMentionHit = (hit: DocMentionHit) => {
    const st = mentionState.current;
    if (!st) return;
    const cur = String(ref.current?.value ?? shown);
    const start = Math.max(0, Math.min(st.start, cur.length));
    const end = Math.max(start, Math.min(st.end, cur.length));
    const next = cur.slice(0, start) + cur.slice(end);
    closeMention();
    setBuf(null);
    flush(next);
    onMentionPick?.(hit, next, start);
    requestAnimationFrame(() => {
      const el = ref.current;
      if (!el) return;
      el.focus({ preventScroll: true });
      try { el.setSelectionRange(start, start); } catch { /* ignore */ }
    });
  };

  const emit = (next: string) => {
    const clean = String(next ?? '').replace(/\r?\n+/g, ' ');
    // Notion 手感：普通段落里敲 `# ` / `- ` / `1. ` / `[] ` / `> ` / `---` / ``` 就地换成对应块。
    // 只对段落生效——列表 / 标题里再敲前缀不该继续降级（这类要立即落 draft，走换样式链）。
    if (style === 'p') {
      const hit = mdShortcutOf(clean);
      // 前缀是「指令」不是内容：把块值清空，只换样式。
      // 注意：首字符（`-` / `#`）在上一次按键就已经落过草稿，只 setBuf(null) 不够——
      // 块里会留下那个前缀（实测变成 `-快捷列表`）。这里必须把空串推上去。
      if (hit) { closeMention(); setBuf(null); flush(hit.text); onShortcut(hit.style, hit.text); return; }
    }
    syncMention(clean);
    // 任务 #217：不再在首字符就 flush 进草稿——统一停在本地缓冲，停手 300ms（见上面定时器）
    // 或失焦 / 语义操作前才进草稿；连打时整页一次都不重渲染，自动保存也不会存到半句。
    setBuf(clean);
  };

  const onKeyDown = (e: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.nativeEvent as KeyboardEvent).isComposing || e.keyCode === 229) return;
    // Ctrl/⌘+S：全局保存监听在 window 上，它在同一个 keydown 事件里读页面草稿。
    // 缓冲里若还压着最后几个字（停手 300ms 窗口内），保存就会漏掉它们（实测存成「起始尾」）。
    // 这里在事件冒泡到 window 之前 flushSync 把缓冲推进草稿，保存读到的是最新值。
    if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key.toLowerCase() === 's' || e.code === 'KeyS')) {
      flushSync(() => { if (buf !== null) flush(buf); });
      return;
    }
    // 任务 #218：@ 提及菜单打开时，方向键 / Enter / Tab / Esc 归菜单。
    if (mention) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (hits.length) setHitIdx((i) => (i + 1) % hits.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (hits.length) setHitIdx((i) => (i - 1 + hits.length) % hits.length);
        return;
      }
      if ((e.key === 'Enter' || e.key === 'Tab') && hits.length) {
        e.preventDefault();
        pickMentionHit(hits[Math.min(hitIdx, hits.length - 1)]);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        closeMention();
        return;
      }
    }
    // 任务 #218：空块行首敲一次空格 → 打开「问 AI」会话框（在 keydown 拦，和 `/` 菜单同一理由：
    // 缓冲不会把空格吞成本地文字）。
    if (e.key === ' ' && shown === '' && onAsk) {
      e.preventDefault();
      if (buf !== null) flush(buf);
      closeMention();
      onAsk();
      return;
    }
    // Alt+↑↓ = 整块上移 / 下移：不依赖光标位置，与卡片视图的键位一致。
    if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault();
      onMoveSelf?.(e.key === 'ArrowUp' ? 'up' : 'down');
      return;
    }
    // Tab / Shift+Tab = 列表 / 待办缩进一级 / 退一级。
    // 只对列表类块拦：段落 / 标题上按 Tab 仍走浏览器默认的焦点导航（否则键盘用户会被困在正文里）。
    if (e.key === 'Tab' && onIndent && DOC_INDENT_STYLES.has(style)) {
      e.preventDefault();
      onIndent(e.shiftKey ? 'out' : 'in');
      return;
    }
    // 斜杠指令：空块里敲 `/` 打开块类型菜单。在 keydown 拦（而不是等 input 事件），
    // 缓冲就不会把 `/` 吞成本地文字——那是实测过的回归（菜单永远不弹）。
    // 判空用画面值 shown：用户清空后缓冲里可能还是空串，而草稿仍压着旧文字；
    // 先把空值推上去，菜单才会按「空块」列出可换的字段类型。
    if (e.key === '/' && shown === '') {
      e.preventDefault();
      if (buf !== null) flush(buf);
      onSlash();
      return;
    }
    const el = e.currentTarget;
    const start = el.selectionStart ?? 0;
    const end = el.selectionEnd ?? 0;
    if (e.key === 'Enter') {
      // 一句一块：Enter 与 Shift+Enter 都在光标处拆块，不产生块内换行。
      e.preventDefault();
      onSplit(shown.slice(0, start), shown.slice(end), docNextStyle(style));
      // 拆块会把「左半句」写回本块（服务端 set）；缓冲必须丢弃，否则本块还显示整句（重字）。
      setBuf(null);
      return;
    }
    if (e.key === 'Backspace') {
      if (start !== 0 || end !== 0) return;
      e.preventDefault();
      closeMention();
      onBackspaceStart(shown, style);
      setBuf(null);
      return;
    }
    if (e.key === 'ArrowUp') {
      if (start === 0 && end === 0) { e.preventDefault(); onMoveFocus('up'); }
      return;
    }
    if (e.key === 'ArrowDown') {
      if (start === el.value.length && end === el.value.length) { e.preventDefault(); onMoveFocus('down'); }
      return;
    }
  };

  const imageFilesOf = (list: FileList | null | undefined): File[] =>
    [...(list || [])].filter((f) => String(f.type || '').startsWith('image/'));

  const onPaste = (e: ReactClipboardEvent<HTMLTextAreaElement>) => {
    // 截图粘贴优先：有图片就按图片处理，不再把它当文本拆块。
    const images = imageFilesOf(e.clipboardData?.files);
    if (images.length) {
      e.preventDefault();
      onImageFiles?.(images);
      return;
    }
    const raw = e.clipboardData?.getData('text/plain') || '';
    if (!/\r?\n/.test(raw)) return;
    e.preventDefault();
    const el = e.currentTarget;
    const start = el.selectionStart ?? shown.length;
    const end = el.selectionEnd ?? start;
    const before = shown.slice(0, start);
    const after = shown.slice(end);
    const fallback = docNextStyle(style);
    const parsed = parsePastedBlocks(raw, fallback);
    const first: ParsedPasteBlock = parsed[0] || { style: fallback, text: '' };
    const tail: ParsedPasteBlock[] = parsed.slice(1);
    if (after) {
      if (tail.length) {
        const last = tail[tail.length - 1];
        tail[tail.length - 1] = { ...last, text: last.text + after };
      } else {
        tail.push({ style: fallback, text: after });
      }
    }
    // 空块里粘贴带 markdown 前缀的文本（`# 标题` / `- 项` / 围栏代码…）：当前块也切成对应样式。
    const firstStyle = text === '' ? first.style : null;
    // 首块被当前块吸收：它的缩进（`  - 子` 粘进空段落）不能丢，否则嵌套第一项就平了。
    onPasteBlocks(before + first.text, tail, firstStyle, text === '' ? first.indent : undefined);
  };

  const ph = placeholder || (style === 'p' && first ? "从这里开始写，按 '/' 选择块类型…" : PLACEHOLDERS[style] || '');
  const showOpen = style === 'link' && isHttpUrl(text);

  return (
    <div
      className={`doc-text-block doc-text-block--${style}`}
      data-doc-indent={indent || undefined}
      style={indent ? { paddingLeft: 18 + indent * 22 } : undefined}
    >
      {style === 'ul' ? <span className="doc-list-marker" aria-hidden>{'•'}</span> : null}
      {style === 'ol' ? <span className="doc-list-marker" aria-hidden>{`${number}.`}</span> : null}
      {style === 'toggle' ? <span className="doc-toggle-marker" aria-hidden>{'▸'}</span> : null}
      {style === 'callout' ? <span className="doc-callout-marker" aria-hidden>{'!'}</span> : null}
      {style === 'todo' ? (
        <label className={`doc-check${checked ? ' is-checked' : ''}`} title={checked ? '已完成' : '未完成'}>
          <input
            type="checkbox"
            checked={checked}
            aria-label="待办勾选"
            onChange={() => onToggleCheck?.()}
          />
          <span className="doc-check-box" aria-hidden>{checked ? <Icon name="check" size="sm" /> : null}</span>
        </label>
      ) : null}
      {style === 'link' ? <span className="doc-link-glyph" aria-hidden>@</span> : null}
      <AutoTextarea
        textareaRef={ref}
        className={`doc-line-input doc-text-line doc-line-input--${style}`}
        data-doc-input="1"
        data-doc-style={style}
        aria-label={DOC_STYLE_LABELS[style] || '文本'}
        value={shown}
        onChange={emit}
        onBlur={() => { flushBuf(); closeMention(); }}
        onClick={() => { const el = ref.current; if (el) syncMention(el.value); }}
        onKeyUp={(e: ReactKeyboardEvent<HTMLTextAreaElement>) => {
          if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
          const el = ref.current;
          if (el) syncMention(el.value);
        }}
        minRows={1}
        placeholder={ph}
        onKeyDown={onKeyDown}
        onPaste={onPaste}
        onDragOver={(e: ReactDragEvent<HTMLTextAreaElement>) => {
          if (imageFilesOf(e.dataTransfer?.files).length) e.preventDefault();
        }}
        onDrop={(e: ReactDragEvent<HTMLTextAreaElement>) => {
          const images = imageFilesOf(e.dataTransfer?.files);
          if (!images.length) return;
          e.preventDefault();
          onImageFiles?.(images);
        }}
        spellCheck={false}
      />
      {showOpen ? (
        <a className="doc-link-open" href={text} target="_blank" rel="noopener noreferrer" title="在新标签页打开链接">打开</a>
      ) : null}
      {mention ? (
        <DocMentionMenu
          anchor={{ left: mention.left, top: mention.top, bottom: mention.bottom }}
          items={hits}
          activeIndex={hits.length ? Math.min(hitIdx, hits.length - 1) : 0}
          query={mention.query}
          loading={hitLoading}
          onHover={setHitIdx}
          onPick={pickMentionHit}
        />
      ) : null}
    </div>
  );
}
