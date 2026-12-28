// source 字段的任务输入窗口（任务 #115 / #178 / #192）：主页面卡片与 Peek 左栏**同一套组件**。
//
// 形态（对应「对话框输入 + 胶囊附件 + 悬浮预览」）：
//   · 框内上方是一排**附件胶囊**（图标 + 文件名 + 移除按钮），鼠标悬停 / 键盘聚焦弹出预览卡片
//     （图片缩略图或「图标 + 文件名 + 本地 · 4.7 KB」）；
//   · 下方是自适应高度的 markdown 文本框：随内容长高，但**有上限**（超过上限在框内滚动）；
//   · 附件可「选文件 / 粘贴 / 拖入」进入胶囊（立即上传附件库，拿到附件 id）；发送时附件先成为
//     source 里的附件条目（记回执 ack），任务条目携带它们（files）——任务完成时附件一起完成；
//   · 回车 = 入袋（不自动执行）；Shift+回车 = 换行；
//   · 工具栏：资料袋入口（卡片模式）、条数 / 待领取、就地清单箭头、交给 DSH（DSH 面板里）、发送；
//   · 入袋后显示回执（ack）：任务 id + 携带附件数，几秒后自动退场。
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ClipboardEvent, DragEvent, Ref } from 'react';
import { Icon } from '../../../asset/icon/index.tsx';
import { useStore } from '../../../store.tsx';
import { fmtBytes, looksImage, uploadToLibrary } from './upload.ts';
import type { UploadedFile } from './upload.ts';

interface Chip {
  key: string;
  name: string;
  size: number;
  isImage: boolean;
  previewUrl?: string;
  uploading: boolean;
  error?: string;
  rec?: UploadedFile;
}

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
}) {
  const { toast } = useStore() as any;
  const [text, setText] = useState('');
  const [chips, setChips] = useState<Chip[]>([]);
  const [peekKey, setPeekKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [ack, setAck] = useState('');
  const ackTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const taRef = useRef<HTMLTextAreaElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const dragDepth = useRef(0);
  const previewUrls = useRef<Set<string>>(new Set());
  const chipsRef = useRef<Chip[]>([]);
  chipsRef.current = chips;

  // 回执不是常驻文字：它是「刚才那次输入被收下了」的确认，过几秒就该退场。
  useEffect(() => () => {
    if (ackTimer.current) clearTimeout(ackTimer.current);
    for (const url of previewUrls.current) URL.revokeObjectURL(url);
    previewUrls.current.clear();
  }, []);

  useEffect(() => { if (autoFocus) taRef.current?.focus(); }, [autoFocus]);

  // 自适应高度（最多约 6 行；再长就在框内滚动）：输入一行时也是一台「输入框」，不是一条细线。
  useLayoutEffect(() => {
    const el = taRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.max(46, Math.min(el.scrollHeight, 160))}px`;
  }, [text]);

  const uploading = chips.some((c) => c.uploading);
  const badChips = chips.some((c) => c.error);
  const readyFiles = () => chips.filter((c) => c.rec && !c.uploading && !c.error).map((c) => c.rec!);
  const canSend = !disabled && !busy && !uploading && !badChips && text.trim().length > 0;
  const canDsh = !!onSendToDsh && !disabled && !busy && !uploading && !badChips && (dshEmptyOk || text.trim().length > 0);

  const revokeChip = (chip: Chip) => {
    if (chip.previewUrl && previewUrls.current.has(chip.previewUrl)) {
      URL.revokeObjectURL(chip.previewUrl);
      previewUrls.current.delete(chip.previewUrl);
    }
  };

  const removeChip = (key: string) => {
    const hit = chipsRef.current.find((c) => c.key === key);
    if (hit) revokeChip(hit);
    setChips((prev) => prev.filter((c) => c.key !== key));
    if (peekKey === key) setPeekKey(null);
  };

  const addFiles = async (fileList: File[] | FileList | null | undefined) => {
    const picked = [...(fileList || [])].filter(Boolean);
    if (!picked.length) return;
    const fresh: Chip[] = picked.map((file) => {
      const isImage = looksImage(file);
      let previewUrl: string | undefined;
      if (isImage) {
        try {
          previewUrl = URL.createObjectURL(file);
          previewUrls.current.add(previewUrl);
        } catch { /* 隐私模式 / 无 objectURL：不预览图 */ }
      }
      return {
        key: nextChipKey(),
        name: file.name || '未命名附件',
        size: Number(file.size) || 0,
        isImage,
        previewUrl,
        uploading: true,
      };
    });
    setChips((prev) => [...prev, ...fresh]);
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
    setChips([]);
    setPeekKey(null);
    setText('');
  };

  const flashAck = (message: string) => {
    setAck(message);
    if (ackTimer.current) clearTimeout(ackTimer.current);
    ackTimer.current = setTimeout(() => setAck(''), 7000);
  };

  const send = async () => {
    if (!canSend) return;
    setBusy(true);
    try {
      const message = await onSend(text, readyFiles());
      if (message) {
        clearComposer();
        flashAck(message);
      }
    } finally {
      setBusy(false);
    }
  };

  const sendDsh = async () => {
    if (!canDsh || !onSendToDsh) return;
    setBusy(true);
    try {
      const message = await onSendToDsh(text, readyFiles());
      if (message) {
        if (text.trim() || chipsRef.current.length) clearComposer();
        flashAck(message);
      }
    } finally {
      setBusy(false);
    }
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
    if (!files.length) return;
    e.preventDefault();
    void addFiles(files);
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

  const peekChip = peekKey ? chips.find((c) => c.key === peekKey) || null : null;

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
        {chips.length ? (
          <div className="src-composer-chips" role="list" aria-label="待入袋的附件">
            {chips.map((c) => (
              <span
                key={c.key}
                role="listitem"
                className={`src-chip-wrap${peekKey === c.key ? ' open' : ''}${c.error ? ' bad' : ''}`}
                tabIndex={0}
                onMouseEnter={() => setPeekKey(c.key)}
                onMouseLeave={() => setPeekKey((k) => (k === c.key ? null : k))}
                onFocus={() => setPeekKey(c.key)}
                onBlur={() => setPeekKey((k) => (k === c.key ? null : k))}
                onKeyDown={(e) => { if (e.key === 'Escape') setPeekKey(null); }}
              >
                <span className="src-chip">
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
              </span>
            ))}
          </div>
        ) : null}
        <textarea
          ref={taRef}
          className="src-composer-input"
          value={text}
          rows={1}
          placeholder={placeholder || (variant === 'pane' ? '输入任务，回车入袋（Shift+Enter 换行）' : '输入任务，回车入袋（可带附件）')}
          title="任务正文按 markdown 写（命令任务按 nx-sk CLI 原样写，例如：entry add-field 本条目 --name 项目名称 --type text）"
          aria-label="任务输入（入原始资料袋）"
          spellCheck={false}
          disabled={disabled}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            // 回车 = 发送；Shift+回车 = 换行（长任务 / markdown 段落都还能写）。
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void send();
            }
          }}
        />
      </div>

      {/* 悬浮预览：图片看缩略图，其它文件看「图标 + 文件名 + 大小」的卡片（与对话框输入法一致）。 */}
      {peekChip ? (
        <div className="src-chip-pop" role="tooltip">
          <div className="src-file-card">
            {peekChip.previewUrl ? (
              <img className="src-file-thumb" src={peekChip.previewUrl} alt={peekChip.name} />
            ) : (
              <span className="src-file-ico" aria-hidden><Icon name={peekChip.isImage ? 'image' : 'book'} size="lg" /></span>
            )}
            <span className="src-file-meta">
              <span className="src-file-name">{peekChip.name}</span>
              <span className="src-file-sub">
                {peekChip.uploading ? '上传中…' : peekChip.error ? `上传失败：${peekChip.error}` : `本地 · ${fmtBytes(peekChip.rec?.bytes ?? peekChip.size)}`}
              </span>
            </span>
          </div>
        </div>
      ) : null}

      <div className="src-composer-tools">
        {/* 附件入口：选文件进胶囊（也可以直接粘贴 / 拖进输入框） */}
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
            交给 DSH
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
