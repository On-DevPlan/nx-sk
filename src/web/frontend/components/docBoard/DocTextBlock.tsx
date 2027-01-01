// 文档视图的单行文字块（任务 #216）：一个句子就是一个块，**块内严禁换行符**。
//
//   · Enter / Shift+Enter：在光标处把当前块拆成两块（新块样式由 docNextStyle 决定）；
//   · 块首 Backspace：空块 → 删块 / 列表等回退成段落；非空 → 并把内容并进上一块；
//   · ↑ / ↓ 在块首 / 块尾跨块移动焦点；
//   · 多行粘贴：自动拆成多个块（一行一块）；
//   · 空块输入 `/`：打开块类型菜单（Notion 斜杠指令）。
// 值的兜底：onChange / 展示时都把意外混入的 \n 折成空格，单块内永远不会有换行符。
import { useRef } from 'react';
import type {
  ClipboardEvent as ReactClipboardEvent, DragEvent as ReactDragEvent, KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import { AutoTextarea } from '../ui/autoTextarea.tsx';
import { Icon } from '../../asset/icon/index.tsx';
import { isHttpUrl } from '../../../../shared/fields/md/inline.ts';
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
  onPasteBlocks: (nextCurrent: string, nextBlocks: ParsedPasteBlock[], firstStyle: DocStyle | null) => void;
  /** Alt+上下键 = 整块上移 / 下移（与卡片视图同一组键位）。 */
  onMoveSelf?: (dir: 'up' | 'down') => void;
  /** 粘贴 / 拖入图片：上传后在本块下方插入图片块（Notion 手感：截图直接进正文）。 */
  onImageFiles?: (files: File[]) => void;
  /** 当前缩进层级（只有列表 / 待办可能 > 0）。 */
  indent?: number;
  /** Tab / Shift+Tab：列表 / 待办缩进一级 / 退一级。 */
  onIndent?: (dir: 'in' | 'out') => void;
}

export default function DocTextBlock({
  style, value, checked = false, number = 1, first = false, placeholder, onToggleCheck, onChange,
  onSplit, onBackspaceStart, onMoveFocus, onSlash, onPasteBlocks, onShortcut, onMoveSelf, onImageFiles,
  indent = 0, onIndent,
}: DocTextBlockProps) {
  const ref = useRef<HTMLTextAreaElement | null>(null);
  const text = String(value ?? '').replace(/\r?\n+/g, ' ');

  const emit = (next: string) => {
    const clean = String(next ?? '').replace(/\r?\n+/g, ' ');
    // Notion 手感：普通段落里敲 `# ` / `- ` / `1. ` / `[] ` / `> ` / `---` / ``` 就地换成对应块。
    // 只对段落生效——列表 / 标题里再敲前缀不该继续降级。
    if (style === 'p') {
      const hit = mdShortcutOf(clean);
      if (hit) { onShortcut(hit.style, hit.text); return; }
    }
    onChange(clean);
  };

  const onKeyDown = (e: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.nativeEvent as KeyboardEvent).isComposing || e.keyCode === 229) return;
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
    const el = e.currentTarget;
    const start = el.selectionStart ?? 0;
    const end = el.selectionEnd ?? 0;
    if (e.key === 'Enter') {
      // 一句一块：Enter 与 Shift+Enter 都在光标处拆块，不产生块内换行。
      e.preventDefault();
      onSplit(text.slice(0, start), text.slice(end), docNextStyle(style));
      return;
    }
    if (e.key === 'Backspace') {
      if (start !== 0 || end !== 0) return;
      e.preventDefault();
      onBackspaceStart(text, style);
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
    if (e.key === '/' && text === '' && start === 0) {
      e.preventDefault();
      onSlash();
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
    const start = el.selectionStart ?? text.length;
    const end = el.selectionEnd ?? start;
    const before = text.slice(0, start);
    const after = text.slice(end);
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
    onPasteBlocks(before + first.text, tail, firstStyle);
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
        value={text}
        onChange={emit}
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
    </div>
  );
}
