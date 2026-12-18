import { useEffect, useRef } from 'react';
import { TagsOutlined } from '@ant-design/icons';
import { Empty, Tag } from '../../components/ui/index.tsx';
import { MoreMenu } from '../../components/menu/index.tsx';
import { bagDefOf } from '../../components/fields/index.ts';
import { entryMenuItems } from './entryMenu.ts';
import CommandBar from './CommandBar.tsx';
import BlockBoard from '../../components/blockBoard/index.tsx';
import type { BlockMove, FieldActions } from '../../components/blockBoard/index.tsx';
import type { BlockView } from '../../../../shared/structureTree.ts';
import type { FieldDef, SourceItem } from '../../../../shared/fields/types.ts';
import type { SerializedEntry } from '../../../../shared/model.ts';
import { commandStatus, isCommandItem } from '../../../../shared/fields/source/command.ts';
import type { Draft } from './viewTypes.ts';

/**
 * 右栏：选中条目的详情（面包屑 / 标题 / 添加字段 / 已脱离字段 / 块版式 / 底部动作条）。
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
  onCopyRef,
  onDraftTitle,
  onCommitTitle,
  onDraftDesc,
  onEditTags,
  onAddField,
  onRestoreField,
  onPatchField,
  onMoveBlock,
  onSetBlock,
  onRemoveBlock,
  onAddPreset,
  onCreateGroup,
  onPickGroupFields,
  boardNotice,
  viewMode,
  onSetViewMode,
  onCloneEntry,
  onAddBlockAfter,
  addBlockTypes,
  onConvertBlock,
  convertBlockTypes,
  isDefaultEntry,
  onToggleDefault,
  onCommitField,
  onDiscard,
  onRemoveEntry,
  onOpenHistory,
  onAppendCommand,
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
  onCopyRef: (entry: { id: string; title: string } | null) => void;
  onDraftTitle: (title: string) => void;
  /** 标题失焦时落库（新建草稿后直接输入标题即可保存）。 */
  onCommitTitle: () => void;
  /** 任务 #63：条目 desc（一句话说明），随「保存」一起提交。 */
  onDraftDesc: (desc: string) => void;
  onEditTags: () => void;
  onAddField: () => void;
  onRestoreField: (key: string, label: string) => void;
  onPatchField: (key: string, value: unknown) => void;
  /** 结构树的一次移动（换序 / 移入 / 并排 / 回根）——服务端唯一入口。 */
  onMoveBlock: (key: string, target: BlockMove) => void;
  /** 容器属性：折叠 / 标题 / 并列比例。 */
  onSetBlock: (key: string, patch: { collapsed?: boolean; title?: string; ratios?: number[] }) => void;
  onRemoveBlock: (key: string) => void;
  /** 预设结构：四象限 / 纵向小节。 */
  onAddPreset: (kind: 'quad' | 'stack') => void;
  /** card：点字段左侧虚线 = 在它前面新建空分组并弹「选字段」窗。 */
  onCreateGroup?: (beforeKey: string | null) => void;
  /** card：悬浮分组 → 点「+ 字段」= 打开「选字段」窗往这个分组里挪。 */
  onPickGroupFields?: (groupKey: string) => void;
  /** 正文顶部的提示（如服务端没下发结构树）。 */
  boardNotice?: string;
  /** v14：呈现方式（card / doc）。 */
  viewMode: 'card' | 'doc';
  /** 切换呈现方式（落库，不丢值）。 */
  onSetViewMode: () => void;
  /** 复制本条目的结构为一条新条目（不复制值）。 */
  onCloneEntry: () => void;
  /** doc：在某块下方加一个块（key = null 表示文档末尾）。 */
  onAddBlockAfter: (key: string | null, type?: string) => void;
  /** doc：+ 菜单 / 斜杠指令可选的字段类型。 */
  addBlockTypes?: Array<{ type: string; label: string }>;
  /** doc：把空块转成另一种字段类型。 */
  onConvertBlock: (key: string, type: string) => void;
  convertBlockTypes?: Array<{ type: string; label: string }>;
  /** #70：当前条目是不是默认条目（决定菜单文案：设为 / 取消默认） */
  isDefaultEntry: boolean;
  /** #70：设为 / 取消默认条目（默认条目与其子条目会置顶到内容区头部） */
  onToggleDefault: () => void;
  /** 字段级直接回写（grill 确认按钮用；保存整份草稿）。 */
  onCommitField: (key: string, value: unknown) => Promise<boolean | undefined>;
  onDiscard: () => void;
  onRemoveEntry: () => void;
  /** 任务 #27：打开本条目全字段变化时间线。 */
  onOpenHistory: () => void;
  /** 任务 #114：命令入袋（写回该条目的 source 字段；不自动执行）。 */
  onAppendCommand?: (command: string) => Promise<boolean | undefined> | boolean | undefined;
}) {
  const titleRef = useRef<HTMLTextAreaElement | null>(null);
  useEffect(() => {
    const el = titleRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [draft?.title]);

  // 任务 #114：命令输入条只在「这条有原始资料字段」时出现（内置袋：每个条目都有）。
  const sourceDef = bagDefOf(fieldDefs);
  const sourceItems: SourceItem[] = sourceDef && Array.isArray(draft?.values?.[sourceDef.key])
    ? (draft!.values[sourceDef.key] as SourceItem[])
    : [];
  const pendingCommands = sourceItems.filter((it) => isCommandItem(it) && commandStatus(it) === 'pending').length;

  return (
    <div className="col">
      {!draft ? (
        <div className="card"><Empty>左边选一条，或新建一条</Empty></div>
      ) : (
        <div className={`card${viewMode === 'doc' ? ' entry-doc' : ' entry-card'}`}>
          {/* 顶栏固定在窗口右上角：长条目模板滚到一半也能看见「保存」——
              否则改完一个字段要翻到表单最底点保存，翻页越多越容易漏保存。 */}
          {/* 任务 #29：面包屑只留窗口顶栏那一条，这里不再重复「条目模板 › 条目」；
              原来挂在这条面包屑上的「点击复制定位」挪成一个常显的 ⧉ 按钮，功能不丢。 */}
          <div className="colhead sticky-head">
            <span className="muted mono nowrap">{draft.id}</span>
            <span className="grow" />
            {dirtyCount ? (
              <>
                <span className="hint nowrap">{dirtyCount} 处改动未保存</span>
                <button type="button" className="btn small" onClick={onSave} title="保存当前条目的改动">保存</button>
                <button type="button" className="btn small ghost" onClick={onDiscard} title="丢弃未保存的改动">放弃改动</button>
              </>
            ) : null}
            {/* 低频动作收进「更多」：顶栏只留保存/放弃与一个图标按钮，长条目读数不被按钮墙打断。
                任务 #9：更多按钮 + 下拉面板全站统一为 components/menu 的 MoreMenu。 */}
            <MoreMenu
              label="更多条目操作"
              searchable
              searchPlaceholder="搜索操作…"
              items={entryMenuItems({
                onCopyRef: () => onCopyRef(current || draft),
                onToggleDefault,
                onOpenHistory,
                onSetViewMode,
                onCloneEntry,
                onRemoveEntry,
              }, { viewMode, isDefaultEntry })}
            />
          </div>

          {/* 条目名是「这一页的标题」，不是第一个字段：给它一点标题的语气，
              但仍然是可编辑的输入，不让用户以为要另开弹窗改名 */}
          <div className="entry-title pad">
            <div className="entry-title-label">{'名称'}</div>
            <textarea
              ref={titleRef}
              className="entry-title-input"
              rows={1}
              value={draft.title}
              onChange={(e) => onDraftTitle(e.target.value)}
              onBlur={onCommitTitle}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  e.currentTarget.blur();
                }
              }}
              aria-label={'名称'}
            />
            {current ? <Tag kind={current.missing.length ? '' : 'strong'}>完整度 {current.completeness.ratio}%</Tag> : null}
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

          {/* 任务 #114：命令输入条常驻在头部——命令是「搭条目」的入口，
              埋进袋子深处就没人想得起来用。输入只入袋，不自动执行。 */}
          {sourceDef ? (
            <div className="pad">
              <CommandBar
                pending={pendingCommands}
                onAppend={(command) => onAppendCommand?.(command) ?? false}
              />
            </div>
          ) : null}

          {/* 条目内字段扩展正门（类型/分组可选）。#19：「字段=值 快填」旁路按验收反馈撤除 */}
          <div className="add-field-bar">
            <button
              type="button"
              className="btn small ghost"
              onClick={onAddField}
            >＋ 添加字段</button>
          </div>

          {/* 任务 #20：已脱离的条目模板字段管理条——弱字 chips + 恢复按钮（值一直在，restore 即回） */}
          {current?.detachedFields?.length ? (
            <div className="detached-bar">
              <span className="hint">已从本条目移除：</span>
              {current.detachedFields.map((f) => (
                <span key={f.key} className="tag detached-chip" title={`字段 ${f.key}：已从本条目移除，值仍保留`}>
                  {f.label || f.key}
                  <button type="button" className="chip-restore" onClick={() => onRestoreField(f.key, f.label || f.key)}>恢复</button>
                </span>
              ))}
            </div>
          ) : null}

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
            fieldActions={fieldActions}
            onMove={onMoveBlock}
            onSetBlock={onSetBlock}
            onRemoveBlock={onRemoveBlock}
            onAddPreset={onAddPreset}
            onCreateGroup={onCreateGroup}
            onPickGroupFields={onPickGroupFields}
            notice={boardNotice}
          />

          <div className="rowgap pad entry-hints">
            {current?.missing.length ? (
              <span className="hint">还有 {current.missing.length} 项没填（不影响使用）：{current.missing.slice(0, 5).map((m) => m.label).join('、')}{current.missing.length > 5 ? '…' : ''}</span>
            ) : null}
            {skippedExcluded.length ? (
              <span className="hint">另有 {skippedExcluded.length} 项已标不填、不计入完整度：{skippedExcluded.slice(0, 6).map((m) => m.label).join('、')}{skippedExcluded.length > 6 ? '…' : ''}</span>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
}

