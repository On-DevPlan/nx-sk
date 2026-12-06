// 块壳：**一个块 = 一层壳**。字段块与容器块共用同一套把手 / 落点 / 键盘 / 菜单。
//
// 为什么合成一个壳（v12，设计 docs/block-tree.md）：
//   旧模型里「字段」与「分组」是两种东西，于是有两个壳、两套落点语义、两处拖拽分支。
//   新模型只有一种东西——**块**：有 children 就是容器，没有就是字段。
//   `props.layout` 决定容器的子块纵向排（stack）还是并列成列（row）。
//
// 壳只声明能力，不做领域判断：
//   · 可拖：块头整行是把手（块体里选词不会误触发拖动）；
//   · 可接：落在块的上/下缘 = 插到前/后，左/右缘 = 并排；容器正文 = 放进容器；
//   · 键盘：Alt+↑↓ 换序，Tab 缩进，Shift+Tab 提升，Alt+←/→ 与兄弟并排；
//   · 容器头：折叠、改名、删除。
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Dropdown } from 'antd';
import type { FieldDef } from '../../../../shared/fields/types.ts';
import type { BlockView } from '../../../../shared/structureTree.ts';
import { useDraggable, useDroppable, useDragState, type DropEdge } from '../../dnd/engine.tsx';
import type { DragPayload } from '../../dnd/payload.ts';
import { MoreMenu } from '../menu/index.tsx';
import type { FieldActions, KeyMove } from './types.ts';

export interface BlockShellProps {
  node: BlockView;
  /** 字段控件要用的定义（容器没有）。 */
  def?: FieldDef;
  /** 块头「⋯」菜单（字段）。 */
  actions?: FieldActions;
  /** 这块接不接当前载荷（领域层给：不接自己、不接自己的子孙）。 */
  accept?: (p: DragPayload) => boolean;
  /** 落在块的四条边。 */
  onDropOn: (payload: DragPayload, edge: DropEdge) => void;
  /** 落在容器正文（接尾）。只有容器有。 */
  onDropInto?: (payload: DragPayload) => void;
  /** 键盘编排。 */
  onKey: (dir: KeyMove) => void;
  /** 容器：折叠 / 改名 / 删除。 */
  onToggle?: () => void;
  onRename?: (title: string) => void;
  onRemove?: () => void;
  /** 容器里的子块（字段壳的 children 就是控件）。 */
  children?: ReactNode;
  /** 行容器里这一列的额外 class（比例由父层给）。 */
  className?: string;
  /** v14：整页文档式——不显示字段名/key/提示，块之间无边框，把手 hover 才出现。 */
  doc?: boolean;
  /** doc：在这一块下方加一个块（null 的语义由调用方定）。 */
  onAddAfter?: (type?: string) => void;
  /** doc：+ 菜单 / 斜杠指令可选的字段类型。 */
  addTypes?: Array<{ type: string; label: string }>;
  /** doc：把空字段转成另一种类型。 */
  onConvert?: (type: string) => void;
  convertTypes?: Array<{ type: string; label: string }>;
  /** doc：这一块当前没有值（只有空块能转类型）。 */
  docEmpty?: boolean;
}

// Alt+↑↓ 换序，Alt+←→ 与相邻兄弟并排（Tab / Shift+Tab 另走 indent/outdent）。
const KEY_DIRS: Record<string, KeyMove> = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };

/** 块头的通用内容：字段名 / 容器标题 + 标签 + 菜单。 */
function HeadTags({ def }: { def?: FieldDef }) {
  if (!def) return null;
  return (
    <>
      {def.sensitive ? <span className="tag bad">密文</span> : null}
      {def.fill && def.fill !== 'normal' ? <span className="tag">{def.fillLabel || def.fill}</span> : null}
      {def.hint ? <span className="blk-hint" title={def.hint}>{def.hint}</span> : null}
      <span className="blk-key mono nowrap">{def.key}</span>
    </>
  );
}

export default function BlockShell({
  node, def, actions, accept, onDropOn, onDropInto, onKey, onToggle, onRename, onRemove, children, className = '',
  doc = false, onAddAfter, addTypes, onConvert, convertTypes, docEmpty = false,
}: BlockShellProps) {
  const isContainer = node.kind === 'container';
  const title = node.props?.title || node.label || node.key;
  const collapsed = node.props?.collapsed === true;
  const { payload } = useDragState();
  const dragging = payload?.key === node.key;

  const { handleProps } = useDraggable({
    payload: { kind: 'block', key: node.key, container: isContainer, from: node.parent },
    preview: { title: title || node.key, sub: isContainer ? '容器' : (def?.type || '字段') },
  });
  const side = useDroppable({
    id: `blk:${node.key}`,
    // 四方向：上/下缘 = 插到前/后，左/右缘 = 并排（块宽 ≥ 160px 才给侧带）。
    axis: 'both',
    accept: (p) => p.key !== node.key && (accept ? accept(p) : true),
    onDrop: (p, ctx) => onDropOn(p, ctx.edge),
  });
  const into = useDroppable({
    id: `into:${node.key}`,
    accept: (p) => p.key !== node.key && (accept ? accept(p) : true),
    onDrop: (p) => onDropInto?.(p),
  });

  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(title);
  const [typeMenu, setTypeMenu] = useState(false);
  const [typeQuery, setTypeQuery] = useState('');
  const [convertMenu, setConvertMenu] = useState(false);
  const [menuMode, setMenuMode] = useState<'add' | 'convert'>('add');
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => { setText(title); }, [title]);
  useEffect(() => { if (editing) inputRef.current?.select(); }, [editing]);
  const commit = () => {
    setEditing(false);
    const next = text.trim();
    if (next && next !== title) onRename?.(next);
    else setText(title);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (e.key === 'Tab') {
      e.preventDefault();
      onKey(e.shiftKey ? 'outdent' : 'indent');
      return;
    }
    if (!e.altKey) return;
    const dir = KEY_DIRS[e.key];
    if (!dir) return;
    e.preventDefault();
    onKey(dir);
  };

  const edge = side.isInnermost ? side.edge : null;
  const dropCls = edge === 'before' ? ' drop-before'
    : edge === 'after' ? ' drop-after'
      : edge === 'left' ? ' drop-left'
        : edge === 'right' ? ' drop-right' : '';
  const rootCls = isContainer
    ? `panel${node.props?.layout === 'row' ? ' panel-row' : ' panel-stack'}${collapsed ? ' collapsed' : ''}`
      + `${dragging ? ' dragging' : ''}${into.isInnermost ? ' drop-into-group' : ''}${dropCls}${doc ? ' doc-blk' : ''}${className ? ` ${className}` : ''}`
    : `blk${dragging ? ' dragging' : ''}${dropCls}${doc ? ' doc-blk' : ''}${className ? ` ${className}` : ''}`;

  const menuTypes = menuMode === 'convert' && convertTypes?.length ? convertTypes : (addTypes || []);
  const shownTypes = typeQuery.trim()
    ? menuTypes.filter((t) => `${t.label} ${t.type}`.toLowerCase().includes(typeQuery.trim().toLowerCase()))
    : menuTypes;
  const pickType = (type: string) => {
    setTypeMenu(false);
    setTypeQuery('');
    if (menuMode === 'convert' && onConvert) onConvert(type);
    else onAddAfter?.(type);
  };

  return (
    <div className={rootCls} data-block={node.key} data-kind={node.kind} data-depth={node.depth} {...side.targetProps}>
      <div
        className={isContainer ? 'panel-head' : 'blk-head'}
        {...handleProps}
        tabIndex={0}
        onKeyDown={onKeyDown}
        onDoubleClick={isContainer && onRename ? () => setEditing(true) : undefined}
        aria-label={isContainer
          ? `容器 ${title}：按住这一行拖动，或 Alt+方向键移动，Tab 缩进`
          : `${node.label}：按住这一行拖动，或用 Alt+方向键移动、Tab 缩进`}
        title={doc
          ? '拖动排序；Alt+方向键移动'
          : isContainer
            ? '按住拖动：上/下缘换序，左/右缘并排，拖到别的容器 = 放进去；Tab 缩进，Shift+Tab 提升'
            : '按住拖动：插到块的上/下缘，或拖到块的左右缘并排；Alt+↑↓ 换序，Tab 缩进，Shift+Tab 提升'}
      >
        {doc ? (
          <div className="doc-head-inner">
            {onAddAfter ? (
              <Dropdown
                open={typeMenu}
                onOpenChange={(open) => {
                  if (open) { setMenuMode('add'); setTypeQuery(''); }
                  setTypeMenu(open);
                }}
                trigger={['click']}
                placement="bottomLeft"
                menu={{
                  items: shownTypes.map((t) => ({ key: t.type, label: t.label })),
                  onClick: ({ key }) => pickType(String(key)),
                }}
                popupRender={(menuNode) => (
                  <div className="doc-slash-menu" onClick={(e) => e.stopPropagation()}>
                    <input
                      className="doc-slash-filter"
                      autoFocus
                      value={typeQuery}
                      onChange={(e) => setTypeQuery(e.target.value)}
                      placeholder="筛选字段类型…"
                      aria-label="筛选字段类型"
                      onKeyDown={(e) => {
                        e.stopPropagation();
                        if (e.key === 'Enter') { e.preventDefault(); if (shownTypes[0]) pickType(shownTypes[0].type); }
                        if (e.key === 'Escape') setTypeMenu(false);
                      }}
                    />
                    {shownTypes.length ? menuNode : <div className="hint pad">没有匹配的类型</div>}
                  </div>
                )}
              >
                <button
                  type="button"
                  className="doc-plus"
                  title="在下方添加块（输入 / 也能打开）"
                  aria-label="在下方添加块"
                  onClick={(e) => e.stopPropagation()}
                >+</button>
              </Dropdown>
            ) : null}
            {!isContainer && onConvert && docEmpty && convertTypes?.length ? (
              <Dropdown
                open={convertMenu}
                onOpenChange={setConvertMenu}
                trigger={['click']}
                placement="bottomLeft"
                menu={{
                  items: convertTypes.map((t) => ({ key: t.type, label: t.label })),
                  onClick: ({ key }) => { setConvertMenu(false); onConvert(String(key)); },
                }}
              >
                <button
                  type="button"
                  className="doc-convert"
                  title="把这个空块转成别的类型"
                  aria-label="转换块类型"
                  onClick={(e) => e.stopPropagation()}
                >⇄</button>
              </Dropdown>
            ) : null}
            <span className="doc-grip" aria-hidden>⋮⋮</span>
            {!isContainer && actions && def ? (
              <MoreMenu
                label={`字段操作 ${def.label}`}
                buttonClass="doc-menu-btn"
                items={[
                  { key: 'view', icon: 'eye', label: '查看字段', onClick: () => actions.view(def.key, def) },
                  { key: 'history', icon: 'history', label: '变化历史…', onClick: () => actions.history(def.key, def) },
                  { key: 'edit', icon: 'pencil', label: '编辑字段属性…', onClick: () => actions.edit(def.key, def) },
                  'divider',
                  {
                    key: 'remove', icon: 'x', danger: true,
                    label: def.extension === true ? '删除扩展字段' : '从本条目移除',
                    onClick: () => actions.remove(def.key, def),
                  },
                ]}
              />
            ) : null}
            {isContainer && onRemove ? (
              <MoreMenu
                label={`容器操作 ${title}`}
                buttonClass="doc-menu-btn"
                items={[
                  { key: 'collapse', icon: 'eye', label: collapsed ? '展开' : '折叠', onClick: () => onToggle?.() },
                  'divider',
                  { key: 'remove', icon: 'x', danger: true, label: '删除容器（子块提升一层）', onClick: onRemove },
                ]}
              />
            ) : null}
          </div>
        ) : isContainer ? (
          <>
            <button
              type="button"
              className="panel-toggle"
              onClick={() => onToggle?.()}
              title={collapsed ? '展开这一块' : '折叠这一块'}
            >
              {collapsed ? '▸' : '▾'}
            </button>
            {editing ? (
              <input
                ref={inputRef}
                className="panel-title-edit"
                value={text}
                onChange={(e) => setText(e.target.value)}
                onBlur={commit}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') commit();
                  if (e.key === 'Escape') { setEditing(false); setText(title); }
                }}
              />
            ) : (
              <span className="panel-title nowrap" title="双击改名">{title}</span>
            )}
            {node.props?.layout === 'row' ? <span className="tag">并列</span> : null}
            {onRemove ? (
              <span className="right panel-acts">
                <MoreMenu
                  label={`容器操作 ${title}`}
                  buttonClass="blk-menu-btn"
                  items={[
                    { key: 'rename', icon: 'pencil', label: '改标题…', onClick: () => setEditing(true) },
                    { key: 'collapse', icon: 'eye', label: collapsed ? '展开' : '折叠', onClick: () => onToggle?.() },
                    'divider',
                    { key: 'remove', icon: 'x', danger: true, label: '删除容器（子块提升一层）', onClick: onRemove },
                  ]}
                />
              </span>
            ) : null}
          </>
        ) : (
          <>
            <span className="blk-label nowrap" title={`${node.label}（${node.key}）`}>{node.label}</span>
            <HeadTags def={def} />
            {actions && def ? (
              <MoreMenu
                label={`字段操作 ${def.label}`}
                buttonClass="blk-menu-btn"
                items={[
                  { key: 'view', icon: 'eye', label: '查看字段', onClick: () => actions.view(def.key, def) },
                  { key: 'history', icon: 'history', label: '变化历史…', onClick: () => actions.history(def.key, def) },
                  { key: 'edit', icon: 'pencil', label: '编辑字段属性…', onClick: () => actions.edit(def.key, def) },
                  'divider',
                  {
                    key: 'remove', icon: 'x', danger: true,
                    label: def.extension === true ? '删除扩展字段' : '从本条目移除',
                    onClick: () => actions.remove(def.key, def),
                  },
                ]}
              />
            ) : null}
          </>
        )}
      </div>
      {isContainer ? (
        collapsed ? null : (
          <div
            className={node.props?.layout === 'row' ? 'panel-cols' : 'panel-body'}
            {...(onDropInto ? into.targetProps : {})}
          >
            {doc && title ? (
              editing ? (
                <input
                  ref={inputRef}
                  className="doc-section-title-edit"
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  onBlur={commit}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') commit();
                    if (e.key === 'Escape') { setEditing(false); setText(title); }
                  }}
                />
              ) : (
                <div className="doc-section-title" onDoubleClick={() => setEditing(true)} title="双击改小节标题">
                  {title}
                </div>
              )
            ) : null}
            {children}
            {onDropInto && !doc && node.props?.layout !== 'row'
              ? <div className="panel-empty hint">拖到这里 = 放进这个容器</div>
              : null}
          </div>
        )
      ) : (
        <div
        className="blk-body"
        onKeyDownCapture={(e) => {
          // 斜杠指令：空块里输入 / = 打开「插入块」菜单（与左侧 + 同一份类型表）
          if (!doc || e.key !== '/' || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return;
          if ((e.nativeEvent as unknown as { isComposing?: boolean }).isComposing) return;
          const t = e.target as HTMLInputElement | HTMLTextAreaElement | null;
          if (!t || (t.tagName !== 'INPUT' && t.tagName !== 'TEXTAREA')) return;
          if (t.value) return;
          e.preventDefault();
          setMenuMode('convert');
          setTypeMenu(true);
        }}
      >{children}</div>
      )}
    </div>
  );
}
