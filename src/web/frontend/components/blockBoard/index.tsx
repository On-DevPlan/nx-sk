// 正文板：**结构树 → 块壳**。这里只剩领域语义，没有一行「怎么拖」。
//
//   · 拖拽引擎（dnd/engine.tsx）管：谁可拖、谁可接、指针下面最内层的落点是谁、落在哪个方向；
//   · 壳（components/blockShell）管：把手、落点反馈、键盘、并列比例；
//   · 本文件管：**接住之后做什么** —— 全部归一成服务端一个 `move`
//     （换序 / 移入容器 / 并排 / 回到根），面板不再自己维护版式坐标。
//
// v12 起「顺序」与「归属」只有一份：条目自己的结构树。所以一次拖拽就是一次 API 调用，
// 没有「本地先摆好、稍后再存」的第二条链——服务端返回的树就是唯一真相。
import { useMemo, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import type { FieldDef } from '../../../../shared/fields/types.ts';
import type { BlockView } from '../../../../shared/structureTree.ts';
import { DEFAULT_FIELD_TYPE } from '../../../../shared/fields/types.ts';
import { DragProvider, useDragState, useDroppable, type DropEdge } from '../../dnd/engine.tsx';
import type { DragPayload } from '../../dnd/payload.ts';
import { FieldControl } from '../fieldEditor/index.tsx';
import { DocFieldControl, DOC_CONVERT_EXCLUDED, DOC_ENTER_TYPES, docKindFor } from '../fields/doc.ts';
import BlockShell from '../blockShell/BlockShell.tsx';
import RowColumns from '../blockShell/RowColumns.tsx';
import MergedDocBlock from '../docBoard/MergedDocBlock.tsx';
import { isDocMergeNode } from '../../../../shared/docBlocks.ts';
import type { FieldActions, KeyMove } from '../blockShell/types.ts';

export type { FieldActions } from '../blockShell/types.ts';
export type { BlockView } from '../../../../shared/structureTree.ts';

/** 控件要用的一层上下文（source / shortcut 等少数控件会读）。 */
export type BoardContext = {
  entryTitle?: string;
  entryId?: string;
  /** v14：doc 模式（控件可据此换多行排版）。 */
  doc?: boolean;
  /**
   * 右侧大纲开着「只看空」筛选：空字段一律展开成可写的形态
   * （用户评审 N03：否则只看空时点进一条空 source，看到的还是一行折叠条）。
   */
  onlyEmpty?: boolean;
  onCommitField?: (key: string, value: unknown) => Promise<boolean | undefined>;
  /** 任务 #200：条目当前草稿里的字段定义 / 值 / 结构（source 的 @ 提及要知道同条目有哪些 file 字段）。 */
  entryFields?: FieldDef[];
  entryValues?: Record<string, unknown>;
  entryStructure?: BlockView[];
};

/** 一次移动的落点：与 CLI `entry block-move` 一一对应。 */
export interface BlockMove {
  /** 目标容器 key；null = 根（正文）。 */
  to: string | null;
  /** 插到这个兄弟之前（缺省接尾）。 */
  before?: string;
  /** 并排到锚点块（`before`）的左侧/右侧。 */
  side?: 'left' | 'right';
}

export interface BlockBoardProps {
  /** 条目自己的结构树（`getEntry` / dump 下发的 structure）。 */
  structure: BlockView[];
  /** 叶子字段定义（控件要 options / columns / entrylist 子列…）。 */
  fieldDefs: FieldDef[];
  draft: Record<string, unknown>;
  onPatch: (key: string, value: unknown) => void;
  entryTitle?: string;
  entryId?: string;
  onCommitField?: (key: string, value: unknown) => Promise<boolean | undefined>;
  /** 大纲「只看空」开着：空字段展开成可写形态（见 BoardContext.onlyEmpty）。 */
  onlyEmpty?: boolean;
  fieldActions?: FieldActions;
  onMove: (key: string, target: BlockMove) => void;
  onSetBlock: (key: string, patch: { collapsed?: boolean; title?: string; ratios?: number[] }) => void;
  onRemoveBlock: (key: string) => void;
  /** card：点根上字段左侧的虚线 = 在它前面新建一个空分组（弹窗由调用方开）。 */
  onCreateGroup?: (beforeKey: string | null) => void;
  /** card：悬浮某个分组 → 点「+ 字段」= 打开「选字段」窗往这个分组里挪。 */
  onPickGroupFields?: (groupKey: string) => void;
  /** v14：card = 卡片块版式；doc = 整页文档式（无标题/无边框，hover 才有把手）。 */
  variant?: 'card' | 'doc';
  /** doc：在某块下方加一个新块（key 为 null = 文档末尾）。 */
  onAddAfter?: (key: string | null, type?: string) => void;
  /** doc：可插入的字段类型（+ 菜单与斜杠指令共用）。 */
  addTypes?: Array<{ type: string; label: string }>;
  /** doc：把空字段转成另一种类型。 */
  onConvertBlock?: (key: string, type: string) => void;
  convertTypes?: Array<{ type: string; label: string }>;
  /** 顶部提示（如：服务端是旧进程，没有下发结构树）。 */
  notice?: string;
  /** 卡片视图的只读文档合并块上「去文档视图编辑」的出口（任务 #216）。 */
  onEditDoc?: () => void;
}

export default function BlockBoard(props: BlockBoardProps) {
  return (
    <DragProvider>
      <BlockBoardInner {...props} />
    </DragProvider>
  );
}

function BlockBoardInner({
  structure, fieldDefs, draft, onPatch, entryTitle, entryId, onCommitField, onlyEmpty,
  fieldActions, onMove, onSetBlock, onRemoveBlock, notice,
  variant = 'card', onAddAfter, addTypes, onConvertBlock, convertTypes, onCreateGroup,
  onPickGroupFields, onEditDoc,
}: BlockBoardProps) {
  const { payload } = useDragState();
  const ctx = useMemo<BoardContext>(
    () => ({
      entryTitle, entryId, doc: variant === 'doc', onlyEmpty: onlyEmpty === true, onCommitField,
      entryFields: fieldDefs, entryValues: draft as Record<string, unknown>, entryStructure: structure,
    }),
    [entryTitle, entryId, variant, onlyEmpty, onCommitField, fieldDefs, draft, structure],
  );
  const defByKey = useMemo(() => new Map(fieldDefs.map((f) => [String(f.key), f])), [fieldDefs]);
  const isBlankValue = (v: unknown) => v === undefined || v === null || v === ''
    || (Array.isArray(v) && v.length === 0);
  const parentOf = useMemo(() => new Map(structure.map((n) => [n.key, n.parent])), [structure]);
  const kidsOf = useMemo(() => {
    const map = new Map<string | null, BlockView[]>();
    for (const n of structure) {
      const list = map.get(n.parent) || [];
      list.push(n);
      map.set(n.parent, list);
    }
    for (const list of map.values()) list.sort((a, b) => a.sort - b.sort);
    return map;
  }, [structure]);
  const childrenOf = (parent: string | null) => kidsOf.get(parent) || [];

  /** node 是不是 ancestor 的子孙（拖自己的父块到自己身上没有意义）。 */
  const isInside = (node: string, ancestor: string): boolean => {
    let cur = parentOf.get(node) ?? null;
    const seen = new Set<string>();
    while (cur && !seen.has(cur)) {
      if (cur === ancestor) return true;
      seen.add(cur);
      cur = parentOf.get(cur) ?? null;
    }
    return false;
  };
  const accept = (p: DragPayload, nodeKey: string) => p.key !== nodeKey && !isInside(nodeKey, p.key);

  /** 落在块的哪条边：上/下 = 插到前/后，左/右 = 并排（服务端负责包 row）。 */
  const dropOn = (p: DragPayload, node: BlockView, edge: DropEdge) => {
    if (edge === 'left' || edge === 'right') {
      onMove(p.key, { to: node.parent, before: node.key, side: edge });
      return;
    }
    if (edge === 'before') { onMove(p.key, { to: node.parent, before: node.key }); return; }
    const sibs = childrenOf(node.parent);
    const at = sibs.findIndex((s) => s.key === node.key);
    onMove(p.key, { to: node.parent, before: sibs[at + 1]?.key });
  };

  /** 键盘：全部翻译成同一次 move。 */
  const keyMove = (node: BlockView, dir: KeyMove) => {
    const sibs = childrenOf(node.parent);
    const at = sibs.findIndex((s) => s.key === node.key);
    const prev = at > 0 ? sibs[at - 1] : null;
    const next = at >= 0 ? sibs[at + 1] ?? null : null;
    if (dir === 'up') {
      if (!prev) return;
      onMove(node.key, { to: node.parent, before: prev.key });
      return;
    }
    if (dir === 'down') {
      if (!next) return;
      onMove(node.key, { to: node.parent, before: sibs[at + 2]?.key });
      return;
    }
    if (dir === 'indent') {
      // Tab：成为上一个兄弟的子块（上一个兄弟必须是容器；字段没有肚子可装）。
      if (!prev || prev.kind !== 'container') return;
      onMove(node.key, { to: prev.key });
      return;
    }
    if (dir === 'outdent') {
      const grand = node.parent ? parentOf.get(node.parent) ?? null : null;
      if (!node.parent) return; // 已经在正文
      onMove(node.key, { to: grand });
      return;
    }
    if (dir === 'left') {
      if (!prev) return;
      onMove(node.key, { to: node.parent, before: prev.key, side: 'left' });
      return;
    }
    // right
    if (!next) return;
    onMove(node.key, { to: node.parent, before: next.key, side: 'right' });
  };

  const renderNode = (node: BlockView): ReactNode => {
    if (node.kind === 'container') {
      const kids = childrenOf(node.key);
      const isRow = node.props?.layout === 'row';
      // 卡片模式的 group 是范围线：不可拖、不接落点（分组只表达范围）。
      // doc 模式不渲染容器（调用方已拍平），这里仍按原逻辑走。
      const rail = variant !== 'doc';
      return (
        <BlockShell
          key={node.key}
          node={node}
          doc={variant === 'doc'}
          noDrop={rail}
          noDrag={rail}
          empty={kids.length === 0}
          onPickFields={rail && onPickGroupFields ? () => onPickGroupFields(node.key) : undefined}
          accept={(p) => accept(p, node.key)}
          onDropOn={(p, edge) => dropOn(p, node, edge)}
          onKey={(dir) => keyMove(node, dir)}
          onToggle={() => onSetBlock(node.key, { collapsed: !(node.props?.collapsed === true) })}
          onRename={(title) => onSetBlock(node.key, { title })}
          onRemove={() => onRemoveBlock(node.key)}
          onAddAfter={onAddAfter ? (type) => onAddAfter(node.key, type) : undefined}
          addTypes={addTypes}
        >
          {isRow ? (
            <RowColumns
              ratios={node.props?.ratios || []}
              onCommit={(ratios) => onSetBlock(node.key, { ratios })}
              items={kids.map((k) => ({ key: k.key, node: renderNode(k) }))}
            />
          ) : kids.map(renderNode)}
        </BlockShell>
      );
    }
    // 任务 #216：卡片视图的只读文档合并块（docMerge 投影节点，虚拟 key，不落盘）。
    if (variant !== 'doc' && isDocMergeNode(node as unknown as { props?: Record<string, unknown> })) {
      const props = node.props || {};
      const rawKeys = props.sourceKeys;
      const keys = Array.isArray(rawKeys) ? rawKeys.map(String) : [];
      return (
        <BlockShell
          key={node.key}
          node={node}
          doc={false}
          noDrag
          noDrop
          accept={() => false}
          onDropOn={() => {}}
          onKey={() => {}}
        >
          <MergedDocBlock markdown={String(props.markdown || '')} sourceKeys={keys} onEditDoc={onEditDoc} />
        </BlockShell>
      );
    }
    const def = defByKey.get(node.key);
    return (
      <BlockShell
        key={node.key}
        node={node}
        def={def}
        doc={variant === 'doc'}
        onCreateGroup={
          variant === 'card' && node.parent === null && onCreateGroup && !isDocMergeNode(node as unknown as { props?: Record<string, unknown> })
            ? () => onCreateGroup(node.key)
            : undefined
        }
        actions={fieldActions}
        accept={(p) => accept(p, node.key)}
        onDropOn={(p, edge) => dropOn(p, node, edge)}
        onKey={(dir) => keyMove(node, dir)}
        onAddAfter={onAddAfter ? (type) => onAddAfter(node.key, type) : undefined}
        addTypes={addTypes}
        onConvert={onConvertBlock && def && !DOC_CONVERT_EXCLUDED.has(String(def.type)) ? (type) => onConvertBlock(node.key, type) : undefined}
        convertTypes={convertTypes}
        docEmpty={isBlankValue(draft[node.key])}
      >
        {def ? (
          variant === 'doc' ? (() => {
            // v16：文档视图只显示值，不显示字段名称——字段名只在卡片视图 / 字段详情里出现。
            const docKind = docKindFor(String(def.type));
            return (
              <div className={`doc-field-row doc-field-row--${docKind}`}>
                <div className="doc-prop-value">
                  <DocFieldControl def={def} value={draft[def.key]} onChange={(v) => onPatch(def.key, v)} ctx={ctx} />
                </div>
              </div>
            );
          })()
            : <FieldControl def={def} value={draft[def.key]} onChange={(v) => onPatch(def.key, v)} ctx={ctx} />
        ) : (
          <div className="hint pad">这个字段的定义没读到（刷新一次试试）</div>
        )}
      </BlockShell>
    );
  };

  // 拖到空白处 = 回到正文末尾。它是最外层的落点，指针落在任何块上时都会被更内层的落点接管。
  const rootDrop = useDroppable({
    id: 'into:root',
    accept: (p) => !!p.key,
    onDrop: (p) => onMove(p.key, { to: null }),
  });

  /** doc：正文里按 Enter = 在下方续一个新文本块（Shift+Enter 保留软换行）。
   *  只对纯文本类字段生效；表格/清单控件里的 Enter 是它们自己的语义。 */
  const onDocKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return;
    if ((e.nativeEvent as KeyboardEvent).isComposing) return;
    const t = e.target as HTMLInputElement | HTMLTextAreaElement | null;
    if (!t || (t.tagName !== 'INPUT' && t.tagName !== 'TEXTAREA')) return;
    const holder = t.closest('[data-block]');
    const key = holder?.getAttribute('data-block') || '';
    const def = key ? defByKey.get(key) : null;
    if (!def || !DOC_ENTER_TYPES.has(String(def.type))) return;
    // 空块开头 Backspace = 删除这块（Notion 基础编辑手感）；有内容时交还控件。
    if (e.key === 'Backspace') {
      const start = t.selectionStart ?? 0;
      const end = t.selectionEnd ?? 0;
      if (start === 0 && end === 0 && t.value === '') {
        e.preventDefault();
        const node = structure.find((n) => n.key === key);
        const siblings = node ? childrenOf(node.parent) : [];
        const at = siblings.findIndex((n) => n.key === key);
        const target = siblings[at - 1] || siblings[at + 1];
        onRemoveBlock(key);
        if (target) {
          setTimeout(() => {
            const next = document.querySelector<HTMLElement>(
              `[data-block="${target.key.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"] textarea,`
              + ` [data-block="${target.key.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"] input`,
            );
            next?.focus({ preventScroll: true });
          }, 220);
        }
      }
      return;
    }
    if (e.key !== 'Enter') return;
    // 只处理「光标在末尾」的 Enter：光标在中间时交还控件（textarea 换行 / input 不拦截），
    // 避免 Notion 式拆分没做对却先把用户的内容截断。
    const start = t.selectionStart ?? 0;
    const end = t.selectionEnd ?? 0;
    if (start !== end || start < t.value.length) return;
    e.preventDefault();
    onAddAfter?.(key, DEFAULT_FIELD_TYPE);
  };

  return (
    <div className={`board${variant === 'doc' ? ' board-doc' : ''}${payload ? ' is-dragging' : ''}`} {...rootDrop.targetProps} onKeyDownCapture={variant === 'doc' ? onDocKeyDown : undefined}>
      {variant === 'card' && notice ? (
        <div className="board-bar">
          <span className="tag bad" title={notice}>{notice}</span>
        </div>
      ) : null}
      <div className="board-tree">
        {childrenOf(null).map(renderNode)}
        {!structure.length ? (
          variant === 'doc' && onAddAfter
            ? <button type="button" className="doc-empty-start" onClick={() => onAddAfter(null)}>开始写…（点击这里，或按 / 选择块）</button>
            : <div className="hint pad">还没有字段</div>
        ) : null}
        {variant === 'doc' && onAddAfter ? (
          <button type="button" className="doc-add-tail" onClick={() => onAddAfter(null)}
          >
            <span className="doc-add-plus">+</span> 添加块
          </button>
        ) : null}
        {variant === 'card' && onCreateGroup ? (
          <button
            type="button"
            className="blk-group-rail blk-group-rail--tail"
            title="在末尾新建分组"
            aria-label="在末尾新建分组"
            onClick={() => onCreateGroup(null)}
          />
        ) : null}
      </div>
    </div>
  );
}
