// source 字段的任务输入窗口（任务 #115 / #178 / #192 / #195）：主页面卡片与 Peek 左栏**同一套组件**。
//
// 形态（对应「对话框输入 + 胶囊附件 + 悬浮预览」）：
//   · 输入框本体是一块 **contenteditable 正文**：附件胶囊（图标 + 文件名 + 移除按钮）是**嵌在正文里的
//     行内节点**（`data-src-chip`，contenteditable=false），光标停在哪就插到哪，胶囊前后接着打字，
//     视觉上就是「文字 [胶囊] 文字」（任务 #195 反馈：胶囊要嵌套在正文里面，不是正文上方单独一排）；
//   · 鼠标悬停 / 键盘聚焦胶囊弹出预览卡片（图片缩略图或「图标 + 文件名 + 本地 · 4.7 KB」）；
//   · 正文随内容长高，但**有上限**（超过上限在框内滚动）；Shift+回车换行，回车 = 入袋（不自动执行）；
//   · 附件可「选文件 / 粘贴 / 拖入」进入正文胶囊（立即上传附件库，拿到附件 id）；发送时附件先成为
//     source 里的附件条目（记回执 ack），任务条目携带它们（files）——任务完成时附件一起完成；
//     入正文的胶囊不把文件名写进任务原文（正文只取文字节点，胶囊按一个词位收成空格）；
//   · 工具栏：资料袋入口（卡片模式）、条数 / 待领取、就地清单箭头、交给 DSH（DSH 面板里）、发送；
//   · 入袋后显示回执（ack）：任务 id + 携带附件数，几秒后自动退场。
//
// 为什么不用 React 管 contenteditable 的子节点：React 重渲染会跟浏览器自己插入的文字 / 换行打架，
// 光标会跳。这里正文 DOM 由本组件命令式维护（文字靠浏览器编辑，胶囊节点自己插 / 删），
// React 只通过 portal 往每个胶囊宿主节点里画内容和挂事件。
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ClipboardEvent, DragEvent, KeyboardEvent as ReactKeyboardEvent, Ref } from 'react';
import { createPortal } from 'react-dom';
import { DeepSeekLogo, Icon } from '../../../asset/icon/index.tsx';
import { useStore } from '../../../store.tsx';
import { fmtBytes, looksImage, uploadToLibrary } from './upload.ts';
import type { UploadedFile } from './upload.ts';
import { ChipPreview, useChipPreview } from './FilePreview.tsx';
import MentionMenu from './MentionMenu.tsx';
import { filterMentionFields } from './mentionFields.ts';
import type { MentionField } from './mentionFields.ts';
import { formatFieldMention } from '../../../../../shared/fields/source/mention.ts';
import {
  CHIP_ATTR, LARGE_PASTE_LINES, countLines, insertChipNode, pastedTextFileName, readEditor,
} from './composerEditor.ts';
import type { Chip, MentionState } from './composerEditor.ts';

let chipSeq = 0;
const nextChipKey = () => `chip_${Date.now().toString(36)}_${(chipSeq += 1)}`;

export default function TaskComposer({
  label = '原始资料',
  total = 0,
  pending = 0,
  onSend,
  onSendToDsh,
  onOpenBag,
  onToggleList,
  expanded = false,
  disabled = false,
  bagRef,
  variant = 'card',
  placeholder,
  dshEmptyOk = false,
  autoFocus = false,
  mentionFields = [],
  onMentionOpen,
}: {
  /** 资料袋的名字（字段标签，默认「原始资料」）。 */
  label?: string;
  /** 袋里共几条。 */
  total?: number;
  /** 待领取的任务条数（0 = 不显示角标）。 */
  pending?: number;
  /**
   * 入袋；返回回执文案（ack）表示成功，返回 null/undefined 表示没成
   * （保留输入，别让人重打）。回执在输入框下方短暂显示，几秒后自动退场。
   */
  onSend: (text: string, files: UploadedFile[]) => Promise<string | null | undefined> | string | null | undefined;
  /** 交给 DSH（仅 DSH 面板里传入）：父组件负责入袋 + 发提示词；返回回执文案 = 已交付。 */
  onSendToDsh?: (text: string, files: UploadedFile[]) => Promise<string | null | undefined> | string | null | undefined;
  /** 打开资料袋（Peek）。 */
  onOpenBag?: () => void;
  /** 就地展开 / 收起清单。 */
  onToggleList?: () => void;
  expanded?: boolean;
  disabled?: boolean;
  /** 资料袋按钮的 ref：Peek 关掉后焦点还给它（可访问性）。 */
  bagRef?: Ref<HTMLButtonElement>;
  /** card = 条目正文档位里的卡片；pane = Peek 左栏的任务输入窗口。 */
  variant?: 'card' | 'pane';
  placeholder?: string;
  /** 输入框为空时也允许「交给 DSH」（例如把袋里待领取的任务交给它处理）。 */
  dshEmptyOk?: boolean;
  autoFocus?: boolean;
  /** 当前条目里可被 @ 提及的 file 字段（任务 #200）。 */
  mentionFields?: MentionField[];
  /** 每次从非 @ 状态进入 @ 时回调（父组件可刷新字段 / 附件缓存）。 */
  onMentionOpen?: () => void;
}) {
  const { toast } = useStore() as any;
  const [text, setText] = useState('');
  const [chips, setChips] = useState<Chip[]>([]);
  const preview = useChipPreview();
  const previewRef = useRef(preview);
  previewRef.current = preview;
  const [busy, setBusy] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [ack, setAck] = useState('');
  const ackTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const editorRef = useRef<HTMLDivElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const dragDepth = useRef(0);
  const previewUrls = useRef<Set<string>>(new Set());
  const chipsRef = useRef<Chip[]>([]);
  chipsRef.current = chips;
  /** 最近一次落在正文里的选区：点「＋」选文件时焦点会离开正文，胶囊仍要插回光标处。 */
  const savedRange = useRef<Range | null>(null);
  const [mention, setMention] = useState<MentionState | null>(null);
  const mentionRef = useRef<MentionState | null>(null);
  mentionRef.current = mention;
  const mentionOpenRef = useRef(false);
  const mentionOpenCb = useRef(onMentionOpen);
  mentionOpenCb.current = onMentionOpen;
  const [mentionIdx, setMentionIdx] = useState(0);

  /** @ 菜单的关闭（选区离开 / Esc / 选完）。 */
  const closeMention = useCallback(() => {
    mentionOpenRef.current = false;
    setMention(null);
  }, []);

  /** 读光标前的文本：是不是正处在 `@关键字` 里；是就记下位置与坐标给菜单定位。 */
  const detectMention = useCallback(() => {
    const ed = editorRef.current;
    const sel = window.getSelection();
    if (!ed || !sel || !sel.rangeCount) { mentionOpenRef.current = false; setMention(null); return; }
    const r = sel.getRangeAt(0);
    if (!r.collapsed || !ed.contains(r.startContainer) || r.startContainer.nodeType !== 3) {
      mentionOpenRef.current = false;
      setMention(null);
      return;
    }
    const node = r.startContainer as Text;
    const before = (node.nodeValue || '').slice(0, r.startOffset);
    const m = /(?:^|[^A-Za-z0-9_])[@＠]([^\s@＠]*)$/.exec(before);
    if (!m) { mentionOpenRef.current = false; setMention(null); return; }
    const query = m[1];
    const start = r.startOffset - query.length - 1;
    const range = document.createRange();
    range.setStart(node, Math.max(0, start));
    range.setEnd(node, r.startOffset);
    const rect = range.getBoundingClientRect();
    const box = ed.getBoundingClientRect();
    setMention({
      query,
      node,
      start,
      end: r.startOffset,
      left: rect.left || box.left,
      top: rect.top || box.top,
      bottom: rect.bottom || box.bottom,
    });
    setMentionIdx(0);
    if (!mentionOpenRef.current) {
      mentionOpenRef.current = true;
      mentionOpenCb.current?.();
    }
  }, []);

  // 回执不是常驻文字：它是「刚才那次输入被收下了」的确认，过几秒就该退场。
  useEffect(() => () => {
    if (ackTimer.current) clearTimeout(ackTimer.current);
    for (const url of previewUrls.current) URL.revokeObjectURL(url);
    previewUrls.current.clear();
  }, []);

  useEffect(() => { if (autoFocus) editorRef.current?.focus(); }, [autoFocus]);

  // 记下正文里的选区（只认落在编辑器里的 selectionchange；点到工具栏不会把它冲掉）。
  useEffect(() => {
    const onSel = () => {
      const ed = editorRef.current;
      const sel = window.getSelection();
      if (!ed || !sel || !sel.rangeCount) return;
      const r = sel.getRangeAt(0);
      if (ed.contains(r.commonAncestorContainer)) savedRange.current = r.cloneRange();
      detectMention();
    };
    document.addEventListener('selectionchange', onSel);
    return () => document.removeEventListener('selectionchange', onSel);
  }, [detectMention]);

  // 点到编辑器与 @ 菜单之外 → 收起菜单。
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (editorRef.current?.contains(t) || t.closest?.('.src-mention-menu'))) return;
      closeMention();
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [closeMention]);

  const revokeChip = useCallback((chip: Chip) => {
    if (chip.previewUrl && previewUrls.current.has(chip.previewUrl)) {
      URL.revokeObjectURL(chip.previewUrl);
      previewUrls.current.delete(chip.previewUrl);
    }
  }, []);

  /** 从正文 DOM 重新读一次状态：文字进 state；被键盘删掉的胶囊同步清理（撤销预览 URL）。 */
  const syncFromEditor = useCallback(() => {
    const ed = editorRef.current;
    if (!ed) return;
    const { text: next } = readEditor(ed);
    setText(next);
    setChips((prev) => {
      const alive = prev.filter((c) => c.el && c.el.isConnected);
      if (alive.length === prev.length) return prev;
      for (const c of prev) {
        if (!c.el || !c.el.isConnected) {
          revokeChip(c);
          previewRef.current.hide(c.key);
        }
      }
      return alive;
    });
  }, [revokeChip]);

  const uploading = chips.some((c) => c.uploading);
  const badChips = chips.some((c) => c.error);
  const empty = !text.trim() && !chips.length;
  const canSend = !disabled && !busy && !uploading && !badChips && text.trim().length > 0;
  const canDsh = !!onSendToDsh && !disabled && !busy && !uploading && !badChips && (dshEmptyOk || text.trim().length > 0);
  const placeholderText = placeholder || (variant === 'pane' ? '输入任务，回车入袋（Shift+Enter 换行）' : '输入任务，回车入袋（可带附件）');

  /** 正文当前值 + 按正文里胶囊出现顺序取到的已上传附件。 */
  const readPayload = () => {
    const ed = editorRef.current;
    if (!ed) return { text: '', files: [] as UploadedFile[] };
    const { text: curText, keys } = readEditor(ed);
    const map = new Map(chipsRef.current.map((c) => [c.key, c]));
    const files: UploadedFile[] = [];
    for (const k of keys) {
      const c = map.get(k);
      if (c && c.rec && !c.uploading && !c.error) files.push(c.rec);
    }
    return { text: curText, files };
  };

  /** 往正文光标处插入一个胶囊宿主节点，并把光标落到胶囊后面（没有选区就落到正文末尾）。 */
  const insertChipElement = (el: HTMLElement) => {
    const editor = editorRef.current;
    if (!editor) return;
    const caret = insertChipNode(editor, el, savedRange.current);
    if (caret) savedRange.current = caret;
  };

  const makeChipElement = (key: string, mentionToken?: string): HTMLElement => {
    const el = document.createElement('span');
    el.className = `src-chip-wrap${mentionToken ? ' mention' : ''}`;
    el.setAttribute('contenteditable', 'false');
    if (mentionToken) el.setAttribute('data-src-mention', mentionToken);
    else el.setAttribute(CHIP_ATTR, key);
    el.setAttribute('tabindex', '0');
    el.addEventListener('mouseenter', () => previewRef.current.show(key, el));
    el.addEventListener('mouseleave', () => previewRef.current.hide(key));
    el.addEventListener('focusin', () => previewRef.current.show(key, el));
    el.addEventListener('focusout', () => previewRef.current.hide(key));
    el.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') previewRef.current.hide(key); });
    return el;
  };

  const removeChip = (key: string) => {
    const hit = chipsRef.current.find((c) => c.key === key);
    if (hit) {
      revokeChip(hit);
      hit.el?.parentNode?.removeChild(hit.el);
    }
    setChips((prev) => prev.filter((c) => c.key !== key));
    previewRef.current.hide(key);
    syncFromEditor();
  };

  /** 选中一个 file 字段：把光标前的 `@关键字` 换成一颗内嵌胶囊，token 直接进任务正文。 */
  const pickMention = (field: MentionField) => {
    const st = mentionRef.current;
    const ed = editorRef.current;
    if (!st || !ed || !st.node.isConnected) { closeMention(); return; }
    const len = (st.node.nodeValue || '').length;
    const range = document.createRange();
    range.setStart(st.node, Math.max(0, Math.min(st.start, len)));
    range.setEnd(st.node, Math.max(0, Math.min(st.end, len)));
    range.deleteContents();
    const sel = window.getSelection();
    if (sel) { sel.removeAllRanges(); sel.addRange(range); }
    savedRange.current = range.cloneRange();
    const key = nextChipKey();
    const el = makeChipElement(key, formatFieldMention(field.entryId, field.key, field.label));
    insertChipElement(el);
    setChips((prev) => [...prev, {
      key, kind: 'mention', mention: field, name: `@${field.label}`,
      size: 0, isImage: false, uploading: false, el,
    }]);
    closeMention();
    syncFromEditor();
  };

  const addFiles = async (fileList: File[] | FileList | null | undefined) => {
    const picked = [...(fileList || [])].filter(Boolean);
    if (!picked.length || !editorRef.current) return;
    const fresh: Chip[] = picked.map((file) => {
      const key = nextChipKey();
      const isImage = looksImage(file);
      let previewUrl: string | undefined;
      if (isImage) {
        try {
          previewUrl = URL.createObjectURL(file);
          previewUrls.current.add(previewUrl);
        } catch { /* 隐私模式 / 无 objectURL：不预览图 */ }
      }
      const el = makeChipElement(key);
      insertChipElement(el);
      return {
        key,
        kind: 'file' as const,
        name: file.name || '未命名附件',
        size: Number(file.size) || 0,
        isImage,
        previewUrl,
        uploading: true,
        el,
      };
    });
    setChips((prev) => [...prev, ...fresh]);
    syncFromEditor();
    for (let i = 0; i < picked.length; i += 1) {
      const chip = fresh[i];
      try {
        const rec = await uploadToLibrary(picked[i]);
        setChips((prev) => prev.map((c) => (c.key === chip.key ? { ...c, uploading: false, rec } : c)));
      } catch (e: any) {
        const message = e?.message || String(e);
        setChips((prev) => prev.map((c) => (c.key === chip.key ? { ...c, uploading: false, error: message } : c)));
        toast(`上传失败：${message}`, 'bad');
      }
    }
  };

  const clearComposer = () => {
    for (const c of chipsRef.current) revokeChip(c);
    editorRef.current?.replaceChildren();
    savedRange.current = null;
    setChips([]);
    previewRef.current.clear();
    closeMention();
    setText('');
  };

  const flashAck = (message: string) => {
    setAck(message);
    if (ackTimer.current) clearTimeout(ackTimer.current);
    ackTimer.current = setTimeout(() => setAck(''), 7000);
  };

  const send = async () => {
    if (disabled || busy || uploading || badChips) return;
    const { text: curText, files } = readPayload();
    if (!curText.trim()) return;
    setBusy(true);
    try {
      const message = await onSend(curText, files);
      if (message) {
        clearComposer();
        flashAck(message);
      }
    } finally {
      setBusy(false);
    }
  };

  const sendDsh = async () => {
    if (!onSendToDsh || disabled || busy || uploading || badChips) return;
    const { text: curText, files } = readPayload();
    if (!dshEmptyOk && !curText.trim()) return;
    setBusy(true);
    try {
      const message = await onSendToDsh(curText, files);
      if (message) {
        if (curText.trim() || chipsRef.current.length) clearComposer();
        flashAck(message);
      }
    } finally {
      setBusy(false);
    }
  };

  /** 往正文光标处插入纯文本（粘贴 / Shift+Enter 的兜底），不落 HTML。 */
  const insertPlainText = (value: string) => {
    if (!value) return;
    let ok = false;
    try { ok = document.execCommand('insertText', false, value); } catch { ok = false; }
    if (!ok) {
      const sel = window.getSelection();
      if (sel && sel.rangeCount) {
        const r = sel.getRangeAt(0);
        r.deleteContents();
        const node = document.createTextNode(value);
        r.insertNode(node);
        r.setStartAfter(node);
        r.collapse(true);
        sel.removeAllRanges();
        sel.addRange(r);
      }
    }
    syncFromEditor();
  };

  const insertLineBreak = () => {
    let ok = false;
    try { ok = document.execCommand('insertLineBreak'); } catch { ok = false; }
    if (!ok) insertPlainText('\n');
    syncFromEditor();
  };

  const mentionItems = mention ? filterMentionFields(mentionFields, mention.query) : [];
  const safeMentionIdx = mentionItems.length ? Math.min(mentionIdx, mentionItems.length - 1) : 0;

  const onEditorKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (mention) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setMentionIdx((i) => (mentionItems.length ? (i + 1) % mentionItems.length : 0));
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setMentionIdx((i) => (mentionItems.length ? (i - 1 + mentionItems.length) % mentionItems.length : 0));
        return;
      }
      if ((e.key === 'Enter' || e.key === 'Tab') && mentionItems.length) {
        if (e.nativeEvent.isComposing) return;
        e.preventDefault();
        pickMention(mentionItems[safeMentionIdx]);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        closeMention();
        return;
      }
    }
    if (e.key === 'Enter') {
      if (e.nativeEvent.isComposing) return;
      e.preventDefault();
      if (e.shiftKey) {
        insertLineBreak();
      } else {
        void send();
      }
      return;
    }
    if (e.key === 'Escape') previewRef.current.clear();
  };

  const onPaste = (e: ClipboardEvent<HTMLDivElement>) => {
    const dt = e.clipboardData;
    if (!dt) return;
    const files: File[] = [];
    for (const it of dt.items || []) {
      if (it.kind !== 'file') continue;
      const f = it.getAsFile();
      if (f) files.push(f);
    }
    if (!files.length && dt.files?.length) files.push(...[...dt.files]);
    if (files.length) {
      e.preventDefault();
      void addFiles(files);
      return;
    }
    const ed = editorRef.current;
    if (!ed || !ed.contains(e.target as Node)) return;
    const plain = dt.getData('text/plain');
    if (plain) {
      e.preventDefault();
      if (countLines(plain) > LARGE_PASTE_LINES) {
        // 超过 300 行的长文本别塞进正文：直接存成 .txt 附件，以文件胶囊插在光标处（链接到附件库）。
        const name = pastedTextFileName();
        const file = new File([plain], name, { type: 'text/plain;charset=utf-8' });
        void addFiles([file]);
        toast(`粘贴文本超过 ${LARGE_PASTE_LINES} 行，已存成附件「${name}」并插入胶囊`);
        return;
      }
      insertPlainText(plain);
    }
  };

  const onDragEnter = (e: DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer?.types?.includes('Files')) return;
    e.preventDefault();
    e.stopPropagation();
    dragDepth.current += 1;
    setDragOver(true);
  };
  const onDragLeave = () => {
    dragDepth.current -= 1;
    if (dragDepth.current <= 0) { dragDepth.current = 0; setDragOver(false); }
  };
  const onDragOver = (e: DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer?.types?.includes('Files')) return;
    e.preventDefault();
    e.stopPropagation();
  };
  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer?.files?.length) return;
    e.preventDefault();
    e.stopPropagation();
    dragDepth.current = 0;
    setDragOver(false);
    void addFiles([...e.dataTransfer.files]);
  };

  const peekChip = preview.active ? chips.find((c) => c.key === preview.active!.key) || null : null;
  const peekIsMention = peekChip?.kind === 'mention';

  // 预览开合时给对应胶囊宿主节点挂 .open（样式沿用旧胶囊）。
  useEffect(() => {
    for (const c of chips) c.el?.classList.toggle('open', preview.active?.key === c.key);
  }, [chips, preview.active]);

  return (
    <div
      className={`src-composer${variant === 'pane' ? ' pane' : ''}${dragOver ? ' drag' : ''}`}
      data-variant={variant}
      onPaste={onPaste}
      onDragEnter={onDragEnter}
      onDragLeave={onDragLeave}
      onDragOver={onDragOver}
      onDrop={onDrop}
    >
      <div className="src-composer-body">
        {/* 正文 + 内嵌附件胶囊：同一块 contenteditable，胶囊插在光标处、随文字换行。 */}
        <div
          ref={editorRef}
          className={`src-composer-input${empty ? ' is-empty' : ''}`}
          contentEditable={!disabled}
          suppressContentEditableWarning
          role="textbox"
          aria-multiline="true"
          aria-label="任务输入（入原始资料袋）"
          aria-disabled={disabled || undefined}
          data-placeholder={placeholderText}
          title="任务正文按 markdown 写（命令任务按 nx-sk CLI 原样写）；输入 @ 可提及当前条目的 file 字段（领取时转成带短介绍的纯文本）"
          spellCheck={false}
          onInput={() => { syncFromEditor(); detectMention(); }}
          onKeyDown={onEditorKeyDown}
        />
      </div>

      {/* 每个胶囊的内容用 portal 画进正文里的宿主节点（.src-chip-wrap），React 不碰正文的文字节点。 */}
      {chips.map((c) => (c.el ? createPortal(
        c.kind === 'mention' ? (
          <span className="src-chip mention">
            <span className="src-chip-ico" aria-hidden>@</span>
            <span className="src-chip-name" title={c.mention?.intro || c.name}>@{c.mention?.label || ''}</span>
            <button
              type="button"
              className="src-chip-x"
              onClick={(e) => { e.stopPropagation(); removeChip(c.key); }}
              title="移除这个提及"
              aria-label={`移除提及 @${c.mention?.label || ''}`}
            >
              <Icon name="x" size="sm" />
            </button>
          </span>
        ) : (
          <span className={`src-chip${c.error ? ' bad' : ''}`}>
            <span className="src-chip-ico" aria-hidden>
              <Icon name={c.isImage ? 'image' : 'book'} size="sm" />
            </span>
            <span className="src-chip-name" title={c.name}>{c.name}</span>
            {c.uploading ? <span className="src-chip-state">上传中…</span> : null}
            {c.error ? <span className="src-chip-state bad">失败</span> : null}
            <button
              type="button"
              className="src-chip-x"
              onClick={(e) => { e.stopPropagation(); removeChip(c.key); }}
              title="移除这个附件"
              aria-label={`移除附件 ${c.name}`}
            >
              <Icon name="x" size="sm" />
            </button>
          </span>
        ),
        c.el,
        c.key,
      ) : null))}

      {mention ? (
        <MentionMenu
          anchor={{ left: mention.left, top: mention.top, bottom: mention.bottom }}
          items={mentionItems}
          activeIndex={safeMentionIdx}
          query={mention.query}
          onHover={setMentionIdx}
          onPick={pickMention}
        />
      ) : null}

      {/* 悬浮预览（portal 到 body，不会被卡片的 overflow 裁掉）：图片看缩略图，其它看「图标 + 文件名 + 大小」。 */}
      <ChipPreview
        anchor={peekChip && preview.active ? preview.active : null}
        name={peekChip ? (peekIsMention ? `@${peekChip.mention?.label || ''}` : peekChip.name) : ''}
        sub={peekChip ? (
          peekIsMention
            ? (peekChip.mention?.intro || '')
            : (peekChip.uploading ? '上传中…' : peekChip.error ? `上传失败：${peekChip.error}` : `本地 · ${fmtBytes(peekChip.rec?.bytes ?? peekChip.size)}`)
        ) : ''}
        imageUrl={peekIsMention ? undefined : peekChip?.previewUrl}
        isImage={peekIsMention ? false : peekChip?.isImage}
      />

      <div className="src-composer-tools">
        {/* 附件入口：选文件进正文胶囊（也可以直接粘贴 / 拖进输入框） */}
        <button
          type="button"
          className="src-composer-attach"
          onClick={() => fileRef.current?.click()}
          disabled={disabled}
          title="添加附件（随任务一起入袋；也可粘贴 / 拖入）"
          aria-label="添加附件"
        >
          <Icon name="upload" size="sm" />
        </button>
        <input
          ref={fileRef}
          type="file"
          multiple
          style={{ display: 'none' }}
          onChange={(e) => {
            const list = [...(e.target.files || [])];
            e.target.value = '';
            if (list.length) void addFiles(list);
          }}
        />
        {variant === 'card' && onOpenBag ? (
          <button
            type="button"
            ref={bagRef}
            className="source-strip"
            onClick={onOpenBag}
            title="打开资料袋（看清单 / 改任务 / 领取并执行）"
            aria-label={`打开资料袋（${total} 条）`}
          >
            <span className="source-strip-label">{label}</span>
            {total ? <span className="src-composer-count">{total} 条</span> : null}
          </button>
        ) : null}
        {variant === 'card' && total && onToggleList ? (
          <button
            type="button"
            className={`src-composer-caret${expanded ? ' open' : ''}`}
            onClick={onToggleList}
            title={expanded ? '收起清单' : '展开看看袋里有什么'}
            aria-expanded={expanded}
            aria-label={expanded ? '收起资料袋清单' : '展开资料袋清单'}
          >
            <Icon name="chevron" size="sm" />
          </button>
        ) : null}
        {pending ? <span className="src-composer-pending">{pending} 待领取</span> : null}
        <span className="grow" />
        {onSendToDsh ? (
          <button
            type="button"
            className="src-composer-dsh"
            onClick={() => void sendDsh()}
            disabled={!canDsh}
            data-dsh-send="composer"
            title="把这条任务连同字段业务场景交给 DSH：入袋后新建 / 复用 DSH 会话并立即执行"
            aria-label="交给 DSH"
          >
            {/* 任务 #199：纯图标按钮——DeepSeek 鲸鱼 logo 当图标，不再显示文字。 */}
            <DeepSeekLogo />
          </button>
        ) : null}
        <button
          type="button"
          className="src-composer-send"
          onClick={() => void send()}
          disabled={!canSend}
          title="入袋（不自动执行）"
          aria-label="发送到原始资料袋"
        >
          <Icon name="send" size="sm" />
        </button>
      </div>
      {ack ? <div className="src-composer-ack" role="status">{ack}</div> : null}
    </div>
  );
}
