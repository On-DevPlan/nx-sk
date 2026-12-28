import type { KeyboardEvent } from 'react';
import { TagsOutlined } from '@ant-design/icons';
import { Empty } from '../../components/ui/index.tsx';
import { AutoTextarea } from '../../components/ui/autoTextarea.tsx';
import { capsOf } from '../../components/fields/index.ts';
import BlockBoard from '../../components/blockBoard/index.tsx';
import type { BlockMove, FieldActions } from '../../components/blockBoard/index.tsx';
import type { BlockView } from '../../../../shared/structureTree.ts';
import type { FieldDef } from '../../../../shared/fields/types.ts';
import type { SerializedEntry } from '../../../../shared/model.ts';
import type { Draft } from './viewTypes.ts';

/**
 * 右栏：选中条目的详情（标题 / 添加字段 / 块版式 / 底部动作条）。
 * 纯展示——草稿、脏值、版式与保存类动作全部由容器持有并用 props 传入。
 */
export default function EntryDetailColumn({
  draft,
  current,
  dirtyCount,
  skippedExcluded,
  structure,
  fieldDefs,
  fieldActions,
  onSave,
  onDraftTitle,
  onCommitTitle,
  onDraftDesc,
  onEditTags,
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
}: {
  draft: Draft | null;
  current: SerializedEntry | null;
  dirtyCount: number;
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
  /** 任务 #63：条目 desc（一句话说明），随「保存」一起提交。 */
  onDraftDesc: (desc: string) => void;
  onEditTags: () => void;
  onAddField: () => void;
  onPatchField: (key: string, value: unknown) => void;
  /** 结构树的一次移动（换序 / 移入 / 并排 / 回根）——服务端唯一入口。 */
  onMoveBlock: (key: string, target: BlockMove) => void;
  /** 容器属性：折叠 / 标题 / 并列比例。 */
  onSetBlock: (key: string, patch: { collapsed?: boolean; title?: string; ratios?: number[] }) => void;
  onRemoveBlock: (key: string) => void;
  /** card：点字段左侧虚线 = 在它前面新建空分组并弹「选字段」窗。 */
  onCreateGroup?: (beforeKey: string | null) => void;
  /** card：悬浮分组 → 点「+ 字段」= 打开「选字段」窗往这个分组里挪。 */
  onPickGroupFields?: (groupKey: string) => void;
  /** 正文顶部的提示（如服务端没下发结构树）。 */
  boardNotice?: string;
  /** v14：呈现方式（card / doc）。 */
  viewMode: 'card' | 'doc';
  /** doc：在某块下方加一个块（key = null 表示文档末尾）。 */
  onAddBlockAfter: (key: string | null, type?: string) => void;
  /** doc：+ 菜单 / 斜杠指令可选的字段类型。 */
  addBlockTypes?: Array<{ type: string; label: string }>;
  /** doc：把空块转成另一种字段类型。 */
  onConvertBlock: (key: string, type: string) => void;
  convertBlockTypes?: Array<{ type: string; label: string }>;
  /** 字段级直接回写（grill 确认按钮用；保存整份草稿）。 */
  onCommitField: (key: string, value: unknown) => Promise<boolean | undefined>;
  onDiscard: () => void;
  /** 右侧大纲「只看空」开着：空字段展开成可写的形态（用户评审 N03）。 */
  onlyEmpty?: boolean;
}) {
  return (
    <div className="col">
      {!draft ? (
        <div className="card"><Empty>左边选一条，或新建一条</Empty></div>
      ) : (
        <div className={`card${viewMode === 'doc' ? ' entry-doc' : ' entry-card'}`}>
          {/* 任务 #151：干净状态下不再常驻一条只有「更多」的空白顶栏——条目「更多」按钮收进
              页面工具栏右上角；这一条只在有未保存改动时出现（sticky 吸顶，长条目滚到一半也能
              看见「保存 / 放弃改动」，这正是它存在的理由）。 */}
          {dirtyCount ? (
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
            {/* 用户评审 N05：完整度胶囊从名称行搬到 sticky 条目头，并改成可点开看明细。 */}
            {current?.tags?.length ? (
              <span className="tag-row" aria-label="条目标签">
                {current.tags.map((t) => <span key={t} className="tag chip-tag">#{t}</span>)}
                <button
                  type="button"
                  className="btn icon-btn tag-edit-btn"
                  onClick={onEditTags}
                  aria-label="编辑条目标签"
                  title="编辑条目标签"
                >
                  <TagsOutlined />
                </button>
              </span>
            ) : (
              <button
                type="button"
                className="btn small ghost icon-btn tag-edit-btn"
                onClick={onEditTags}
                aria-label="添加条目标签"
                title="添加条目标签"
              >
                <TagsOutlined />
              </button>
            )}
          </div>

          {/* 任务 #63：条目 desc —— 给 agent / 人「这条是什么」的一句话。
              它不是字段（不进完整度、不占块版式），所以放在标题下、字段区之前。 */}
          <div className="entry-desc pad">
            <input
              className="entry-desc-input"
              value={draft.desc}
              onChange={(e) => onDraftDesc(e.target.value)}
              placeholder="一句话说明：这条是什么（给 agent 认条目用，可留空）"
              aria-label="条目说明"
            />
          </div>

          {/* 条目内字段扩展正门（类型/分组可选）。#19：「字段=值 快填」旁路按验收反馈撤除 */}
          <div className="add-field-bar">
            <button
              type="button"
              className="btn small ghost"
              onClick={onAddField}
            >＋ 添加字段</button>
          </div>

          {/* 任务 #150：已移除字段不再在主页面常驻管理条——恢复入口收进「更多」菜单。 */}
          <BlockBoard
            structure={structure}
            fieldDefs={fieldDefs}
            draft={draft.values}
            onPatch={onPatchField}
            variant={viewMode}
            onAddAfter={onAddBlockAfter}
            addTypes={addBlockTypes}
            onConvertBlock={onConvertBlock}
            convertTypes={convertBlockTypes}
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
          />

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

