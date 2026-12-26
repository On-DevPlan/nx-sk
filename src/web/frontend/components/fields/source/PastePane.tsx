// 原始资料袋 Peek 左栏的写作区：文字 / 任务 两种提交物 + 图片粘贴拖入 + 草稿实时预览。
//
// 任务 #178：除了普通文字，还能切到「任务」提交一条命令任务（待领取、补 nx-sk 前缀）；
// 任务 / 文字都从这一台输入框出，不再出现「只能提交文本」。
import type { MutableRefObject, RefObject } from 'react';
import { useStore } from '../../../store.tsx';
import { toggleTaskAtLine } from '../../../../../shared/fields/md/source.ts';
import { Icon } from '../../../asset/icon/index.tsx';
import { MdView } from '../../mdView/index.tsx';
import { copyText, InfoDot } from '../../ui/index.tsx';

export type ComposeMode = 'text' | 'task';

export interface PastePaneProps {
  editing: boolean;
  composeMode: ComposeMode;
  onComposeMode: (mode: ComposeMode) => void;
  draft: string;
  onDraft: (value: string) => void;
  textareaRef: RefObject<any>;
  editorOver: boolean;
  editorDepth: MutableRefObject<number>;
  onEditorOverChange: (over: boolean) => void;
  uploading: number;
  fileRef: RefObject<any>;
  imgRef: RefObject<any>;
  onUpload: (files: any[]) => void;
  onUploadIntoDraft: (files: any[]) => void;
  onPaste: (e: any) => void;
  onDrop: (e: any) => void;
  onCancelEdit: () => void;
  onCommit: () => void | Promise<void>;
  byId: Map<string, any>;
  onOpenImage: (item: any) => void;
}

/** 拖拽高亮：dragenter/dragleave 在子元素间穿梭成对触发，用深度计数避免闪。 */
export default function SourcePastePane({
  editing,
  composeMode,
  onComposeMode,
  draft,
  onDraft,
  textareaRef,
  editorOver,
  editorDepth,
  onEditorOverChange,
  uploading,
  fileRef,
  imgRef,
  onUpload,
  onUploadIntoDraft,
  onPaste,
  onDrop,
  onCancelEdit,
  onCommit,
  byId,
  onOpenImage,
}: PastePaneProps) {
  const { toast } = useStore();
  const isTaskMode = composeMode === 'task' && !editing;
  return (
    <div
      className={`source-paste${editorOver ? ' drag' : ''}`}
      onDragEnter={(e) => { e.preventDefault(); e.stopPropagation(); editorDepth.current += 1; onEditorOverChange(true); }}
      onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); }}
      onDragLeave={() => { editorDepth.current -= 1; if (editorDepth.current <= 0) { editorDepth.current = 0; onEditorOverChange(false); } }}
      onDrop={onDrop}
    >
      <div className="source-paste-head">
        {editing ? (
          <span className="source-paste-label">正在编辑这条文字</span>
        ) : (
          <div className="source-compose-tabs" role="tablist" aria-label="提交内容类型">
            <button
              type="button"
              role="tab"
              aria-selected={composeMode === 'text'}
              className={`source-compose-tab${composeMode === 'text' ? ' on' : ''}`}
              onClick={() => onComposeMode('text')}
            >
              文字
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={composeMode === 'task'}
              className={`source-compose-tab${composeMode === 'task' ? ' on' : ''}`}
              onClick={() => onComposeMode('task')}
              title="提交一条命令任务（待领取队列，可被 AI / 领取并执行）"
            >
              任务
            </button>
          </div>
        )}
        <span className="grow" />
        {uploading ? <span className="hint nowrap">上传中 {uploading}…</span> : null}
        <button type="button" className="btn small ghost icon-btn" onClick={() => fileRef.current?.click()} title="选择文件入袋（也可直接拖入这一栏）" aria-label="选择文件入袋"><Icon name="upload" size="sm" /></button>
        <input
          ref={fileRef}
          type="file"
          multiple
          style={{ display: 'none' }}
          onChange={(e) => {
            const list = [...(e.target.files || [])];
            e.target.value = '';
            if (list.length) onUpload(list);
          }}
        />
        <button type="button" className="btn small ghost icon-btn" onClick={() => imgRef.current?.click()} title="选图片/文件插进正文" aria-label="插入图片"><Icon name="image" size="sm" /></button>
        <input
          ref={imgRef}
          type="file"
          multiple
          style={{ display: 'none' }}
          onChange={(e) => {
            const list = [...(e.target.files || [])];
            e.target.value = '';
            if (list.length) onUploadIntoDraft(list);
          }}
        />
        {editing ? (
          <button type="button" className="btn small ghost icon-btn" onClick={onCancelEdit} title="取消编辑" aria-label="取消编辑"><Icon name="x" size="sm" /></button>
        ) : null}
      </div>
      <textarea
        ref={textareaRef}
        value={draft}
        onChange={(e) => onDraft(e.target.value)}
        onKeyDown={(e) => {
          if (editing || !isTaskMode) {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void onCommit(); }
            return;
          }
          if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void onCommit(); }
        }}
        onPaste={onPaste}
        placeholder={isTaskMode ? '输入命令（nx-sk CLI 写法），回车提交任务' : '直接粘贴，图片 Ctrl+V / 拖入'}
        title={isTaskMode ? '命令按 nx-sk CLI 写法输入，提交后进入待领取队列' : 'markdown 文本；图片 Ctrl+V / 拖入会插进正文'}
        rows={5}
      />
      {draft.trim() ? (
        <div className="source-draft-preview">
          <div className="md-preview reading source-draft-md">
            <MdView
              text={draft}
              byId={byId}
              onOpenImage={onOpenImage}
              onToggleTask={(line: number) => onDraft(toggleTaskAtLine(draft, line))}
              onCopy={async (value: string) => {
                const ok = await copyText(value);
                toast(ok ? `已复制 ${value}` : '复制失败：浏览器拒绝了剪贴板访问', ok ? 'ok' : 'bad');
              }}
            />
          </div>
        </div>
      ) : null}
      <div className="rowgap">
        <button
          type="button"
          className="btn source-paste-add"
          onClick={() => void onCommit()}
          disabled={!draft.trim()}
          title={isTaskMode ? '提交任务（回车）' : '加入（Ctrl+Enter）'}
        >
          {editing ? '保存修改' : isTaskMode ? '提交任务' : '加入'}
        </button>
        <InfoDot
          text={isTaskMode
            ? '提交后进入待领取队列（正文自动补 nx-sk 前缀），可被 AI 领取执行；回车提交，Shift+回车换行。'
            : '图和文存在同一条里，不会分开；Ctrl+Enter 也能加入。'}
        />
      </div>
    </div>
  );
}
