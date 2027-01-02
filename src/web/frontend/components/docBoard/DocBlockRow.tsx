// 文档视图的一个块行（任务 #216）：hover 沟槽（+ / 拖柄 / 转换 / 菜单）+ 块体 + 落点反馈。
// 块体按「文档块样式 / 字段角色」分派（见 DocBoard 的 kind 判定）：
//   · text  —— 单行文字块（DocTextBlock）
//   · media —— 图片 / 附件块（DocMediaBlock）
//   · code  —— 代码块按钮（DocCodeBlock，点开 Peek）
//   · divider —— 分割线
//   · field —— 普通字段：继续用该类型的 doc 适配控件（两边通用、双向可编辑）
import { memo, useCallback, useMemo, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode } from 'react';
import { Dropdown } from 'antd';
import type { FieldDef } from '../../../../shared/fields/types.ts';
import type { BlockView } from '../../../../shared/structureTree.ts';
import {
  DOC_STYLE_LABELS, DOC_TEXT_STYLES, docCheckedOf, docIndentOf, docStyleOf, type DocStyle,
} from '../../../../shared/docBlocks.ts';
import { useDragState, useDraggable, useDroppable, type DropEdge } from '../../dnd/engine.tsx';
import type { DragPayload } from '../../dnd/payload.ts';
import { Icon } from '../../asset/icon/index.tsx';
import { MoreMenu } from '../menu/index.tsx';
import { displayTitle, fieldMenuItems } from '../blockShell/BlockShell.tsx';
import type { FieldActions } from '../blockShell/types.ts';
import { DocFieldControl, docEmptyChipOf, docRoleOf } from '../fields/doc.ts';
import DocTextBlock from './DocTextBlock.tsx';
import DocMediaBlock from './DocMediaBlock.tsx';
import DocCodeBlock from './DocCodeBlock.tsx';
import DocTypeMenu from './DocTypeMenu.tsx';
import DocRefBlock from './DocRefBlock.tsx';
import type { DocMentionHit } from './DocMentionMenu.tsx';
import type { DocMenuItem } from './menu.ts';
import type { ParsedPasteBlock } from '../../../../shared/docBlocks.ts';

export interface DocBlockRowProps {
  node: BlockView;
  def: FieldDef;
  value: unknown;
  number?: number;
  first?: boolean;
  fieldActions?: FieldActions;
  ctx: Record<string, unknown>;
  menuOpen: boolean;
  menuMode: 'add' | 'convert';
  menuItems: DocMenuItem[];
  onOpenMenu: (key: string, mode: 'add' | 'convert') => void;
  onCloseMenu: () => void;
  onPickMenu: (key: string, item: DocMenuItem, mode: 'add' | 'convert') => void;
  onPatch: (key: string, value: unknown) => void;
  onSplit: (key: string, before: string, after: string, nextStyle: DocStyle) => void;
  onBackspaceStart: (key: string, value: string, style: DocStyle) => void;
  onMoveFocus: (key: string, dir: 'up' | 'down') => void;
  onSlash: (key: string) => void;
  onPasteBlocks: (key: string, nextCurrent: string, nextBlocks: ParsedPasteBlock[], firstStyle: DocStyle | null, firstIndent?: number) => void;
  /** Markdown 输入语法（`# ` / `- ` / `1. ` / `[] ` / `> ` / `---` / 围栏）就地转块样式。 */
  onShortcut: (key: string, style: DocStyle, text: string) => void;
  /** Alt+↑↓ = 整块上移 / 下移。 */
  onMoveBlock: (key: string, dir: 'up' | 'down') => void;
  /** 粘贴 / 拖入图片 → 上传并插入图片块。 */
  onImageFiles: (key: string, files: File[]) => void;
  /** Tab / Shift+Tab：列表 / 待办缩进一级 / 退一级。 */
  onIndent: (key: string, dir: 'in' | 'out') => void;
  /** 当前缩进层级（父层给的乐观值优先；没给就从字段定义读）。 */
  indent?: number;
  onToggleCheck: (key: string, checked: boolean) => void;
  onRemoveBlock: (key: string) => void;
  onDropOn: (payload: DragPayload, node: BlockView, edge: DropEdge) => void;
  /** 任务 #218：@ 提及选中一个页面 → 追加页面链接块（底层 reference 字段）。 */
  onMentionPick: (key: string, hit: DocMentionHit, nextText: string, caret: number) => void;
  /** 任务 #218：空块行首敲一次空格 → 打开「问 AI」会话框。 */
  onAsk: (key: string) => void;
}

type Kind = 'text' | 'media' | 'code' | 'divider' | 'ref' | 'field';

function kindOf(def: FieldDef): { kind: Kind; style: DocStyle | null } {
  const style = docStyleOf(def);
  if (style) {
    if (style === 'image' || style === 'attachment') return { kind: 'media', style };
    if (style === 'divider') return { kind: 'divider', style };
    if (style === 'code') return { kind: 'code', style };
    if (style === 'ref') return { kind: 'ref', style };
    if (DOC_TEXT_STYLES.has(style)) return { kind: 'text', style };
  }
  // 没有 docStyle 的历史 text 字段：文档视图里同样按「单行文字块」编辑（不参与块视图合并）。
  if (docRoleOf(String(def.type)) === 'text') return { kind: 'text', style: 'p' };
  return { kind: 'field', style: null };
}

function refCountOf(value: unknown): number {
  const refs = (value && typeof value === 'object') ? (value as { refs?: unknown }).refs : null;
  return Array.isArray(refs) ? refs.length : 0;
}

function DocBlockRow({
  node, def, value, number, first = false, fieldActions, ctx, menuOpen, menuMode, menuItems,
  onOpenMenu, onCloseMenu, onPickMenu, onPatch, onSplit, onBackspaceStart, onMoveFocus, onSlash,
  onPasteBlocks, onShortcut, onMoveBlock, onImageFiles, onIndent, indent, onToggleCheck, onRemoveBlock, onDropOn,
  onMentionPick, onAsk,
}: DocBlockRowProps) {
  const { kind, style } = useMemo(() => kindOf(def), [def]);
  // 空态重字段点按钮后就地展开控件本体（不跳路由：这些字段的 Peek 是控件自己的 open 状态，
  // 不走 `?peek=` 深链；实测跳 hash 后什么也不会打开）。
  const [hideEmptyChip, setHideEmptyChip] = useState(false);
  const { payload } = useDragState();
  const dragging = payload?.key === node.key;
  const { handleProps } = useDraggable({
    payload: { kind: 'block', key: node.key, container: false, from: node.parent ?? null },
    preview: { title: displayTitle(node), sub: DOC_STYLE_LABELS[style as DocStyle] || def.type },
  });
  const accept = useCallback((p: DragPayload) => p.key !== node.key, [node.key]);
  const side = useDroppable({
    id: `docblk:${node.key}`,
    axis: 'y',
    accept: (p) => p.key !== node.key && accept(p),
    onDrop: (p, c) => onDropOn(p, node, c.edge),
  });
  const edge = side.isInnermost ? side.edge : null;
  const dropCls = edge === 'before' ? ' drop-before' : edge === 'after' ? ' drop-after' : '';

  const blank = value === undefined || value === null || value === ''
    || (Array.isArray(value) && value.length === 0) || kind === 'divider'
    || (kind === 'ref' && refCountOf(value) === 0);
  const styleCls = style ? ` doc-blk--${style}` : '';
  const label = String(def.label || node.label || '');

  let body: ReactNode;
  if (kind === 'text') {
    body = (
      <DocTextBlock
        blockKey={node.key}
        style={style as DocStyle}
        value={String(value ?? '')}
        checked={docCheckedOf(def)}
        number={number}
        first={first}
        onChange={(v) => onPatch(node.key, v)}
        onSplit={(before, after, next) => onSplit(node.key, before, after, next)}
        onBackspaceStart={(v, s) => onBackspaceStart(node.key, v, s)}
        onMoveFocus={(dir) => onMoveFocus(node.key, dir)}
        onSlash={() => onSlash(node.key)}
        onPasteBlocks={(cur, blocks, firstStyle, firstIndent) => onPasteBlocks(node.key, cur, blocks, firstStyle, firstIndent)}
        onShortcut={(next, txt) => onShortcut(node.key, next, txt)}
        onMoveSelf={(dir) => onMoveBlock(node.key, dir)}
        onImageFiles={(files) => onImageFiles(node.key, files)}
        indent={indent ?? docIndentOf(def)}
        onIndent={(dir) => onIndent(node.key, dir)}
        onToggleCheck={() => onToggleCheck(node.key, docCheckedOf(def))}
        onMentionPick={(hit, nextText, caret) => onMentionPick(node.key, hit, nextText, caret)}
        onAsk={() => onAsk(node.key)}
      />
    );
  } else if (kind === 'ref') {
    body = (
      <DocRefBlock
        def={def}
        value={value}
        onChange={(v) => onPatch(node.key, v)}
        entryId={String((ctx as { entryId?: unknown })?.entryId || '')}
      />
    );
  } else if (kind === 'media') {
    body = <DocMediaBlock def={def} value={value} onChange={(v) => onPatch(node.key, v)} ctx={ctx} />;
  } else if (kind === 'code') {
    body = <DocCodeBlock def={def} value={value} onChange={(v) => onPatch(node.key, v)} ctx={ctx} />;
  } else if (kind === 'divider') {
    body = <hr className="doc-divider" aria-label="分割线" />;
  } else if (blank && !hideEmptyChip && docEmptyChipOf(String(def.type))) {
    // 空态的重字段（artifact / html-hub / mindmap …）：正文里只留一个按钮，点开走该字段的 Peek。
    // 不这样收的话，空值在文档里是一大段说明文案，而 owner 的口径是「有 Peek 页的字段就是按钮」。
    body = (
      <div className="doc-field-row">
        <button
          type="button"
          className="doc-peek-btn doc-peek-btn--empty"
          title={`展开「${label}」：还没有内容`}
          onClick={() => setHideEmptyChip(true)}
        >
          <span className="doc-peek-title">{label}</span>
          <span className="doc-peek-summary">空</span>
          <span className="doc-peek-meta">点开编辑</span>
          <span className="doc-peek-go" aria-hidden>{'→'}</span>
        </button>
      </div>
    );
  } else {
    const docKindCls = 'doc-field-row';
    body = (
      <div className={docKindCls}>
        <div className="doc-prop-value">
          <DocFieldControl def={def} value={value} onChange={(v) => onPatch(node.key, v)} ctx={ctx} />
        </div>
      </div>
    );
  }

  const onWrapperKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget) return;
    if (kind === 'divider' && (e.key === 'Backspace' || e.key === 'Delete')) {
      e.preventDefault();
      onRemoveBlock(node.key);
    }
  };

  return (
    <div
      className={`blk doc-blk doc-blk--${kind}${styleCls}${dropCls}${side.isOver ? ' is-drop-over' : ''}${dragging ? ' dragging' : ''}`}
      data-block={node.key}
      data-name={label}
      data-doc-style={style || ''}
      data-doc-num={style === 'ol' ? String(number || 1) : undefined}
      tabIndex={kind === 'divider' ? 0 : undefined}
      onKeyDown={onWrapperKeyDown}
      {...side.targetProps}
    >
      <div className="doc-gutter" aria-hidden={false}>
        <button
          type="button"
          className="doc-plus"
          title="在下方添加块（输入 / 也能打开）"
          aria-label="在下方添加块"
          onClick={(e) => { e.stopPropagation(); onOpenMenu(node.key, 'add'); }}
        >+</button>
        <span className="doc-grip" title="拖动排序（拖到块的上 / 下缘插入）；也可用 Alt+↑↓ 移动" {...handleProps}>
          <Icon name="grip" size="sm" />
        </span>
        {((blank && kind !== 'ref') || kind === 'text' || kind === 'media') ? (
          <button
            type="button"
            className="doc-convert"
            title="转换块类型"
            aria-label="转换块类型"
            onClick={(e) => { e.stopPropagation(); onOpenMenu(node.key, 'convert'); }}
          ><Icon name="swap" size="sm" /></button>
        ) : null}
        {fieldActions ? (
          <MoreMenu
            label={`块操作 ${label}`}
            buttonClass="doc-menu-btn"
            items={fieldMenuItems(fieldActions, def)}
          />
        ) : null}
      </div>
      <div className="doc-block-body">{body}</div>
      {menuOpen ? (
        <Dropdown
          open
          onOpenChange={(open) => { if (!open) onCloseMenu(); }}
          trigger={['click']}
          placement="bottomLeft"
          destroyPopupOnHide
          menu={{ items: menuItems.map((it) => ({ key: it.key, label: it.label })) }}
          popupRender={() => (
            <DocTypeMenu
              items={menuItems}
              onPick={(it) => onPickMenu(node.key, it, menuMode)}
              onClose={onCloseMenu}
            />
          )}
        >
          <span className="doc-menu-anchor" aria-hidden />
        </Dropdown>
      ) : null}
    </div>
  );
}

/** 浅比较：两个普通对象逐键相等（嵌套值走 JSON；def/node 都很小）。 */
function samePlain(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  const ak = Object.keys(a as object);
  const bk = Object.keys(b as object);
  if (ak.length !== bk.length) return false;
  for (const k of ak) {
    const av = (a as Record<string, unknown>)[k];
    const bv = (b as Record<string, unknown>)[k];
    if (av === bv) continue;
    if (av && bv && typeof av === 'object' && typeof bv === 'object') {
      if (JSON.stringify(av) !== JSON.stringify(bv)) return false;
    } else return false;
  }
  return true;
}

const ROW_HANDLER_KEYS = [
  'onOpenMenu', 'onCloseMenu', 'onPickMenu', 'onPatch', 'onSplit', 'onBackspaceStart', 'onMoveFocus',
  'onSlash', 'onPasteBlocks', 'onShortcut', 'onMoveBlock', 'onImageFiles', 'onIndent', 'onToggleCheck',
  'onRemoveBlock', 'onDropOn', 'onMentionPick', 'onAsk',
] as const;

/**
 * 任务 #217（性能）：行级 memo。自动保存 / 打字都会让条目页重渲染；没有 memo 时 120 行
 * 全部跟着重画（4x CPU 节流下 Enter 出块要 300ms+）。比较口径：
 *   · 值 / 序号 / 缩进 / 菜单 / 回调引用（DocBoard 给的是稳定引用）任一变化 → 重渲染；
 *   · 文字块（p / h1 / ul / todo …）与分割线不吃 ctx（ctx 里的 entryValues 每次草稿变化都换），忽略它；
 *   · 其它块（媒体 / 代码 / 普通字段）保留 ctx 比较（它们真的读上下文）。
 */
function sameRow(a: DocBlockRowProps, b: DocBlockRowProps): boolean {
  if (a.value !== b.value || a.number !== b.number || a.first !== b.first || a.indent !== b.indent) return false;
  if (a.menuOpen !== b.menuOpen || a.menuMode !== b.menuMode) return false;
  if (a.menuOpen && a.menuItems !== b.menuItems) return false;
  if (a.fieldActions !== b.fieldActions) return false;
  for (const k of ROW_HANDLER_KEYS) {
    if (a[k] !== b[k]) return false;
  }
  if (!samePlain(a.def, b.def) || !samePlain(a.node, b.node)) return false;
  const kind = kindOf(b.def).kind;
  if (kind === 'text' || kind === 'divider') return true;
  return a.ctx === b.ctx;
}

export default memo(DocBlockRow, sameRow);
