import { useMemo, type KeyboardEvent } from 'react';
import { Empty } from '../../components/ui/index.tsx';
import { AutoTextarea } from '../../components/ui/autoTextarea.tsx';
import { capsOf } from '../../components/fields/index.ts';
import BlockBoard from '../../components/blockBoard/index.tsx';
import type { BlockMove, FieldActions } from '../../components/blockBoard/index.tsx';
import DocBoard from '../../components/docBoard/index.tsx';
import type { DocBoardProps } from '../../components/docBoard/types.ts';
import type { DocStyle } from '../../../../shared/docBlocks.ts';
import type { BlockView } from '../../../../shared/structureTree.ts';
import { projectCardNodes } from '../../../../shared/docBlocks.ts';
import type { FieldDef } from '../../../../shared/fields/types.ts';
import type { SerializedEntry } from '../../../../shared/model.ts';
import type { Draft } from './viewTypes.ts';
import type { EntrySaveError } from './useEntrySave.ts';

/**
 * 右栏：选中条目的详情（标题 / 添加字段 / 块版式 / 底部动作条）。
 * 纯展示——草稿、脏值、版式与保存类动作全部由容器持有并用 props 传入。
 */
export default function EntryDetailColumn({
  draft,
  current,
  dirtyCount,
  autoSave,
  saveError,
  skippedExcluded,
  structure,
  fieldDefs,
  fieldActions,
  onSave,
  onDraftTitle,
  onCommitTitle,
  onAddField,
  onPatchField,
  onMoveBlock,
  onSetBlock,
  onRemoveBlock,
  onCreateGroup,
  onPickGroupFields,
  boardNotice,
  viewMode,
  onAddBlockAfter,
  addBlockTypes,
  onConvertBlock,
  convertBlockTypes,
  onCommitField,
  onDiscard,
  onlyEmpty,
  files,
  onEditDoc,
}: {
  draft: Draft | null;
  current: SerializedEntry | null;
  dirtyCount: number;
  /** 自动保存开着（任务 #217：文档模式恒开）：正常不显示「未保存」条，只有 saveError 才显示。 */
  autoSave: boolean;
  /** 自动保存失败 / 断网：才常驻显示「未保存 · 失去连接 / 保存失败」。 */
  saveError: EntrySaveError | null;
  skippedExcluded: Array<{ key: string; label: string }>;
  /** 条目自己的结构树（正文板直接按它渲染）。 */
  structure: BlockView[];
  /** 叶子字段定义（控件要 options / columns 等）。 */
  fieldDefs: FieldDef[];
  fieldActions: FieldActions;
  onSave: () => void;
  onDraftTitle: (title: string) => void;
  /** 标题失焦时落库（新建草稿后直接输入标题即可保存）。 */
  onCommitTitle: () => void;
  onAddField: () => void;
  onPatchField: (key: string, value: unknown) => void;
  /** 结构树的一次移动（换序 / 移入 / 并排 / 回根）——服务端唯一入口。 */
  onMoveBlock: (key: string, target: BlockMove) => Promise<void> | void;
  /** 块属性：容器折叠 / 标题 / 并列比例；文档块样式 / 待办勾选 / 名称。 */
  onSetBlock: (key: string, patch: {
    collapsed?: boolean; title?: string; ratios?: number[]; docStyle?: DocStyle; docChecked?: boolean; name?: string;
  }) => Promise<void> | void;
  onRemoveBlock: (key: string, opts?: { set?: Record<string, unknown> }) => Promise<void> | void;
  /** card：点字段左侧虚线 = 在它前面新建空分组并弹「选字段」窗。 */
  onCreateGroup?: (beforeKey: string | null) => void;
  /** card：悬浮分组 → 点「+ 字段」= 打开「选字段」窗往这个分组里挪。 */
  onPickGroupFields?: (groupKey: string) => void;
  /** 正文顶部的提示（如服务端没下发结构树）。 */
  boardNotice?: string;
  /** v14：呈现方式（card / doc）。 */
  viewMode: 'card' | 'doc';
  /** doc：在某块下方加一个块（key = null 表示文档末尾），可带文档块样式 / 初值。 */
  onAddBlockAfter: DocBoardProps['onAddAfter'];
  /** doc：+ 菜单 / 斜杠指令可选的字段类型。 */
  addBlockTypes?: Array<{ type: string; label: string }>;
  /** doc：把空块转成另一种字段类型 / 文档块样式。 */
  onConvertBlock: (key: string, patch: { type?: string; docStyle?: DocStyle; name?: string }) => Promise<void> | void;
  convertBlockTypes?: Array<{ type: string; label: string }>;
  /** 字段级直接回写（grill 确认按钮用；保存整份草稿）。 */
  onCommitField: (key: string, value: unknown) => Promise<boolean | undefined>;
  onDiscard: () => void;
  /** 右侧大纲「只看空」开着：空字段展开成可写的形态（用户评审 N03）。 */
  onlyEmpty?: boolean;
  /** 条目引用的附件表（卡片只读合并块把 f_xxx 解析成文件名）。 */
  files?: Record<string, { name: string }>;
  /** 卡片只读合并块「去文档视图编辑」的出口。 */
  onEditDoc?: () => void;
}) {
  // 任务 #216：卡片视图的只读投影——连续的文档块收拢成一个只读 md 块，特殊字段处切开。
  const cardStructure = useMemo(() => {
    if (viewMode === 'doc' || !draft) return structure;
    const resolveFile = files
      ? (id: string) => (files[id] ? { name: files[id].name } : undefined)
      : undefined;
    return projectCardNodes(structure, fieldDefs, draft.values, resolveFile);
  }, [viewMode, structure, fieldDefs, draft, files]);
  return (
    <div className="col">
      {!draft ? (
        <div className="card"><Empty>左边选一条，或新建一条</Empty></div>
      ) : (
        <div className={`card${viewMode === 'doc' ? ' entry-doc' : ' entry-card'}`}>
          {/* 任务 #151：干净状态下不再常驻一条只有「更多」的空白顶栏——条目「更多」按钮收进
              页面工具栏右上角。
              任务 #217：默认直接落盘，**不再常驻「N 处改动未保存」条**（Notion 也不会时时提醒）；
              只有自动保存失败 / 断网时才显示「未保存 · 失去连接 / 保存失败」+ 重试。
              手动模式（autoSave=false，只有旧卡片视图的设置关掉）保留原来的保存条。 */}
          {saveError ? (
            <div className="colhead sticky-head entry-dirty-bar entry-save-error" role="status">
              <span className="grow" />
              <span className="hint nowrap">{saveError.message}</span>
              <button type="button" className="btn small" onClick={onSave} title="重试保存当前条目的改动">重试</button>
              <button type="button" className="btn small ghost" onClick={onDiscard} title="丢弃未保存的改动">放弃改动</button>
            </div>
          ) : !autoSave && dirtyCount ? (
            <div className="colhead sticky-head entry-dirty-bar">
              <span className="grow" />
              <span className="hint nowrap">{dirtyCount} 处改动未保存</span>
              <button type="button" className="btn small" onClick={onSave} title="保存当前条目的改动">保存</button>
              <button type="button" className="btn small ghost" onClick={onDiscard} title="丢弃未保存的改动">放弃改动</button>
            </div>
          ) : null}

          {/* 条目名是「这一页的标题」，不是第一个字段：给它一点标题的语气，
              但仍然是可编辑的输入，不让用户以为要另开弹窗改名。
              任务 #191：去掉左侧「名称」小标签——标题输入框本身就是最清楚的自解释，
              留着只是给顶部再叠一层字。 */}
          <div className="entry-title pad">
            <AutoTextarea
              className="entry-title-input"
              minRows={1}
              value={draft.title}
              onChange={onDraftTitle}
              onBlur={onCommitTitle}
              placeholder="未命名条目"
              onKeyDown={(e: KeyboardEvent<HTMLTextAreaElement>) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  e.currentTarget.blur();
                }
              }}
              aria-label={'名称'}
            />
            {/* 任务 #76：条目标签不再出现在正文（原来的 tag-row chip 行已删）——
                标签只在右侧大纲属性区展示与编辑（EntryOutlineRail 的「标签」行）。 */}
            {/* 任务 #74：「＋ 添加字段」挂在标题行尾（原挂在标签行右端，标签行已撤）。
                卡片视图里它与标题同行；文档视图维持原来的隐藏口径（doc 有自己的
                + 菜单 / 斜杠加块入口）。 */}
            <button
              type="button"
              className="btn small ghost add-field-btn"
              onClick={onAddField}
            >＋ 添加字段</button>
          </div>

          {/* 任务 #150：已移除字段不再在主页面常驻管理条——恢复入口收进「更多」菜单。 */}
          {viewMode === 'doc' ? (
            <DocBoard
              structure={structure}
              fieldDefs={fieldDefs}
              draft={draft.values}
              onPatch={onPatchField}
              onAddAfter={onAddBlockAfter}
              onSetBlock={onSetBlock}
              onRemoveBlock={onRemoveBlock}
              onMove={onMoveBlock}
              onConvertBlock={onConvertBlock}
              addTypes={addBlockTypes || []}
              convertTypes={convertBlockTypes || []}
              fieldActions={fieldActions}
              entryTitle={current?.title || draft.title}
              entryId={draft.id}
              onCommitField={onCommitField}
              onlyEmpty={onlyEmpty}
              notice={boardNotice}
            />
          ) : (
            <BlockBoard
              structure={cardStructure}
              fieldDefs={fieldDefs}
              draft={draft.values}
              onPatch={onPatchField}
              entryTitle={current?.title || draft.title}
              entryId={draft.id}
              onCommitField={onCommitField}
              onlyEmpty={onlyEmpty}
              fieldActions={fieldActions}
              onMove={onMoveBlock}
              onSetBlock={onSetBlock}
              onRemoveBlock={onRemoveBlock}
              onCreateGroup={onCreateGroup}
              onPickGroupFields={onPickGroupFields}
              notice={boardNotice}
              onEditDoc={onEditDoc}
            />
          )}

          {/* 任务 #126：底部提示条只在真有「没填 / 已标不填」可报时才渲染——
              完整条目（3/3 · 100%）挂一个空的 .pad 会在正文底下白占 20px。
              任务 #152：「已标不填」里只有内置「原始资料」袋时不再单起一行——它是暂存区，
              不是用户决定回避的字段；单独挂在正文底下会白占一整块区域。 */}
          {(() => {
            // 「原始资料」袋是暂存区（fill: optional），不是用户决定回避的字段；按能力表
            // builtinBag 过滤，页面不写死字段类型名（字段自封闭约束）。
            const bagKeys = new Set(fieldDefs.filter((d) => capsOf(String(d.type)).builtinBag).map((d) => String(d.key)));
            const skipped = skippedExcluded.filter((m) => !bagKeys.has(m.key));
            const missing = current?.missing.length || 0;
            if (!missing && !skipped.length) return null;
            return (
              <div className="rowgap pad entry-hints">
                {missing ? (
                  <span className="hint">还有 {missing} 项没填（不影响使用）：{current?.missing.slice(0, 5).map((m) => m.label).join('、')}{missing > 5 ? '…' : ''}</span>
                ) : null}
                {skipped.length ? (
                  <span className="hint">另有 {skipped.length} 项已标不填、不计入完整度：{skipped.slice(0, 6).map((m) => m.label).join('、')}{skipped.length > 6 ? '…' : ''}</span>
                ) : null}
              </div>
            );
          })()}
        </div>
      )}
    </div>
  );
}

