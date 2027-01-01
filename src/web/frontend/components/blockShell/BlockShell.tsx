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
//
// 卡片模式（!doc）下的 group 不是「容器」而是**范围线**：左侧一条浅色竖线标出这一组的范围，
// 字段直接平铺在正文里；悬浮在线上才浮出分组信息（标题 / 改名 / 删除）。
// group 自己**不接落点、也不可拖**（分组只表达范围，编排走字段拖拽 + 弹窗勾选）。
// 根上的字段（没有 group）悬浮时左侧出现一条虚线，点它 = 在这里新建分组。
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Dropdown } from 'antd';
import type { FieldDef } from '../../../../shared/fields/types.ts';
import { fieldScenarioAvailable } from '../../../../shared/fieldScenario.ts';
import type { BlockView } from '../../../../shared/structureTree.ts';
import { useDraggable, useDroppable, useDragState, type DropEdge } from '../../dnd/engine.tsx';
import type { DragPayload } from '../../dnd/payload.ts';
import { MoreMenu, type MoreMenuEntry } from '../menu/index.tsx';
import { Icon } from '../../asset/icon/index.tsx';
import { SELF_HEAD_TYPES } from '../fields/index.ts';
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
  /** 这一块**不接落点**（卡片模式的 group：它只是范围线，编排不靠往它身上拖）。 */
  noDrop?: boolean;
  /** 这一块**不可拖**（同上：group 不参与拖拽）。 */
  noDrag?: boolean;
  /** 键盘编排。 */
  onKey: (dir: KeyMove) => void;
  /** 容器：折叠 / 改名 / 删除。 */
  onToggle?: () => void;
  onRename?: (title: string) => void;
  onRemove?: () => void;
  /** 容器里一个子块都没有（空分组要有东西可看）。 */
  empty?: boolean;
  /** 卡片模式、这块在根上：点左侧虚线 = 在它前面新建分组。 */
  onCreateGroup?: () => void;
  /** 卡片模式的 group：打开「选字段」窗往这个分组里挪字段。 */
  onPickFields?: () => void;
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

/**
 * 字段块头里跟名字并排的那一句：**只有评论与密文标记**。
 * 不再摆 key、也不再有 optional / avoid 这类内部标记——块头是给人读的。
 * v16：原来的一句描述（hint）退役成评论（meta.comments），这里只显示条数，
 * 悬浮看最后一条；内容在「字段信息」里读。
 */
function HeadDesc({ node, def }: { node: BlockView; def?: FieldDef }) {
  const comments = Array.isArray(node.comments) ? node.comments : [];
  const parts = [comments.length ? `批注 ${comments.length}` : '', def?.sensitive ? '密文' : ''].filter(Boolean);
  if (!parts.length) return null;
  const last = comments.length ? String(comments[comments.length - 1]?.text || '').trim() : '';
  return <span className="blk-desc" title={last ? `最后一条评论：${last}` : undefined}>{parts.join(' · ')}</span>;
}

/**
 * 给人看的块标题。**不拿 key 兜底**：并排拖出来的行容器是空标题建的（key 形如 `col1`），
 * 而服务端会把空标题一路兜成 key（`addBlock` 的 `label: label || key` → `title: opts.title ?? label`，
 * `buildTreeFromDefs` 的 `title: label ?? key`，写库 `row.props.title ?? row.label ?? row.key`），
 * 直接用就会在界面上漏出 `col1` 这种内部标识。
 * 所以「空」和「就是 key 自己」都认成没起名；字段块退回 key（它本来就是给人看的标识）。
 */
export function displayTitle(node: { key: string; kind: string; label?: string; props?: { title?: string } }): string {
  const propTitle = String(node.props?.title || '').trim();
  const label = String(node.label || '').trim();
  const named = (propTitle && propTitle !== node.key ? propTitle : '')
    || (label && label !== node.key ? label : '');
  return named || (node.kind === 'container' ? '未命名' : node.key);
}

/**
 * 字段块「⋯」菜单的动作清单（卡片模式与文档模式**共用一份**）。
 *
 * 任务 #139 把「定位复制」放在查看之后；任务 #141 在它下面加了「业务场景复制」——
 * 定位复制只说「去哪读」，业务场景复制补上「这个字段怎么干活」（字段类型自己的 SOP）。
 * 两个动作对**所有字段类型**都成立——命令与场景按类型在 shared/ 里选，壳不认识类型。
 * 删除隔着一条分隔线。
 */
export function fieldMenuItems(actions: FieldActions, def: FieldDef): MoreMenuEntry[] {
  return [
    { key: 'view', icon: 'eye', label: '查看字段', onClick: () => actions.view(def.key, def) },
    {
      key: 'copy', icon: 'copy', label: '定位复制（给 AI / 终端）',
      keywords: 'copy locator cli ai', onClick: () => actions.copy(def.key, def),
    },
    {
      key: 'scene', icon: 'book', label: '业务场景复制（给 AI / 终端）',
      keywords: 'copy scenario sop business ai', onClick: () => actions.scene(def.key, def),
    },
    // 任务 #187：DSH 面板里，有业务场景（非密文）的字段默认都带「交给 DSH」槽位——
    // 由页面注入 actions.dsh（不在 DSH 里时不给），不按字段类型逐个注册。
    ...(actions.dsh && fieldScenarioAvailable(def)
      ? [({
        key: 'dsh', icon: 'send', label: '交给 DSH（业务场景）',
        keywords: 'dsh ai send scenario', onClick: () => actions.dsh?.(def.key, def),
      } satisfies MoreMenuEntry)]
      : []),
    { key: 'history', icon: 'history', label: '变化历史…', onClick: () => actions.history(def.key, def) },
    { key: 'edit', icon: 'pencil', label: '编辑字段属性…', onClick: () => actions.edit(def.key, def) },
    ...(actions.extra ? actions.extra(def.key, def) : []),
    'divider',
    {
      key: 'remove', icon: 'x', danger: true,
      label: def.extension === true ? '删除扩展字段' : '从本条目移除',
      onClick: () => actions.remove(def.key, def),
    },
  ];
}

export default function BlockShell({
  node, def, actions, accept, onDropOn, noDrop = false, noDrag = false, onKey, onToggle, onRename, onRemove,
  empty = false, onCreateGroup, onPickFields, children, className = '',
  doc = false, onAddAfter, addTypes, onConvert, convertTypes, docEmpty = false,
}: BlockShellProps) {
  const isContainer = node.kind === 'container';
  /** 这个控件自己已经画了字段名（壳不再重复一行块头文字）。 */
  const selfHead = !isContainer && SELF_HEAD_TYPES.has(String(def?.type));
  /** 给人看的标题（见 `displayTitle`：不拿 key 兜底，空标题 = 「未命名」）。 */
  const title = displayTitle(node);
  const collapsed = node.props?.collapsed === true;
  const { payload } = useDragState();
  const dragging = payload?.key === node.key;
  /** 卡片模式的 group = 范围线：不画头、不接落点、不拖。 */
  const rail = isContainer && !doc;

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
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(title);
  /**
   * 类型菜单当前挂在哪个触发钮上：`'add'` = 左侧「+」（在下方加一块），
   * `'convert'` = 空块上的转换键（就地换类型），`false` = 收起。
   *
   * 任务 #156：原先两个菜单各有一套状态，**只有「+」那个带 filter**，转换菜单是
   * 一条没有 filter 的原生长列表。现在合成一个：同一个弹层、同一份 filter、同一张类型表，
   * 只是选完之后走 add 还是 convert。
   */
  const [typeMenu, setTypeMenu] = useState<false | 'add' | 'convert'>(false);
  const [typeQuery, setTypeQuery] = useState('');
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
      + `${rail ? ' panel-rail-mode' : ''}${dragging ? ' dragging' : ''}${dropCls}${doc ? ' doc-blk' : ''}${className ? ` ${className}` : ''}`
    : `blk${dragging ? ' dragging' : ''}${dropCls}${doc ? ' doc-blk' : ''}${className ? ` ${className}` : ''}`;

  const menuTypes = typeMenu === 'convert' && convertTypes?.length ? convertTypes : (addTypes || []);
  const shownTypes = typeQuery.trim()
    ? menuTypes.filter((t) => `${t.label} ${t.type}`.toLowerCase().includes(typeQuery.trim().toLowerCase()))
    : menuTypes;
  const pickType = (type: string) => {
    const mode = typeMenu;
    setTypeMenu(false);
    setTypeQuery('');
    if (mode === 'convert' && onConvert) onConvert(type);
    else onAddAfter?.(type);
  };
  /** 两个触发钮共用同一个弹层：打开时清空 filter，并按当前用途选类型表。 */
  const openTypeMenu = (mode: 'add' | 'convert') => (open: boolean) => {
    if (open) { setTypeMenu(mode); setTypeQuery(''); } else setTypeMenu(false);
  };
  /** 类型列表的弹层内容（filter + 列表）：加块与转换用的是同一份。 */
  const typeMenuPopup = (menuNode: ReactNode) => (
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
  );

  return (
    <div
      className={rootCls}
      data-block={node.key}
      data-name={node.label || node.props?.title || ''}
      data-kind={node.kind}
      data-depth={node.depth}
      {...(noDrop ? {} : side.targetProps)}
    >
      {!isContainer && onCreateGroup ? (
        <button
          type="button"
          className="blk-group-rail"
          title="在这里新建分组"
          aria-label="在这里新建分组"
          onClick={onCreateGroup}
        />
      ) : null}
      {rail ? (
        <div
          className="panel-rail"
          tabIndex={0}
          onKeyDown={onKeyDown}
          aria-label={`分组 ${title}：悬浮查看信息，Alt+方向键移动，Tab 缩进`}
          title="悬浮查看分组信息；双击标题改名"
        >
          <div className="panel-info">
            {editing ? (
              <input
                ref={inputRef}
                className="panel-title-edit"
                value={text}
                onChange={(e) => setText(e.target.value)}
                onBlur={commit}
                onKeyDown={(e) => {
                  e.stopPropagation();
                  if (e.key === 'Enter') commit();
                  if (e.key === 'Escape') { setEditing(false); setText(title); }
                }}
              />
            ) : (
              <span className="panel-title nowrap" title="双击改名" onDoubleClick={() => setEditing(true)}>{title}</span>
            )}
            {empty ? <span className="panel-info-empty">空分组</span> : null}
            {collapsed ? <span className="panel-info-empty">已折叠</span> : null}
            {onPickFields ? (
              <button
                type="button"
                className="panel-info-add"
                title="选字段移进这个分组"
                onClick={(e) => { e.stopPropagation(); onPickFields(); }}
              >+ 字段</button>
            ) : null}
            {onRemove ? (
              <MoreMenu
                label={`分组操作 ${title}`}
                buttonClass="panel-info-menu"
                items={[
                  { key: 'rename', icon: 'pencil', label: '改标题…', onClick: () => setEditing(true) },
                  // 折叠是**存了库的状态**（v12/v13 迁移会从旧 group 行带过来，CLI 也能写），
                  // 范围线模式下不能当它不存在：状态要照常生效，也得留一个改回去的入口。
                  ...(onToggle
                    ? [{ key: 'collapse', icon: 'eye' as const, label: collapsed ? '展开' : '折叠', onClick: () => onToggle() }]
                    : [] as MoreMenuEntry[]),
                  'divider',
                  { key: 'remove', icon: 'x', danger: true, label: '删除分组（字段回到上一层）', onClick: onRemove },
                ]}
              />
            ) : null}
          </div>
        </div>
      ) : (
        <div
          className={`${isContainer ? 'panel-head' : 'blk-head'}${selfHead && !doc ? ' blk-head--float' : ''}`}
          {...(noDrag ? {} : handleProps)}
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
                open={typeMenu === 'add'}
                onOpenChange={openTypeMenu('add')}
                trigger={['click']}
                placement="bottomLeft"
                menu={{
                  items: shownTypes.map((t) => ({ key: t.type, label: t.label })),
                  onClick: ({ key }) => pickType(String(key)),
                }}
                popupRender={typeMenuPopup}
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
                open={typeMenu === 'convert'}
                onOpenChange={openTypeMenu('convert')}
                trigger={['click']}
                placement="bottomLeft"
                menu={{
                  items: shownTypes.map((t) => ({ key: t.type, label: t.label })),
                  onClick: ({ key }) => pickType(String(key)),
                }}
                popupRender={typeMenuPopup}
              >
                <button
                  type="button"
                  className="doc-convert"
                  title="把这个空块转成别的类型"
                  aria-label="转换块类型"
                  onClick={(e) => e.stopPropagation()}
                ><Icon name="swap" size="sm" /></button>
              </Dropdown>
            ) : null}
            <span className="doc-grip" aria-hidden><Icon name="grip" size="sm" /></span>
            {!isContainer && actions && def ? (
              <MoreMenu
                label={`字段操作 ${def.label}`}
                buttonClass="doc-menu-btn"
                items={fieldMenuItems(actions, def)}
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
            {selfHead ? <span className="blk-grip" aria-hidden><Icon name="grip" size="sm" /></span> : null}
            {selfHead ? null : (
              <>
                <span className="blk-label nowrap">{node.label}</span>
                <HeadDesc node={node} def={def} />
              </>
            )}
            {actions && def ? (
              <MoreMenu
                label={`字段操作 ${def.label}`}
                buttonClass="blk-menu-btn"
                items={fieldMenuItems(actions, def)}
              />
            ) : null}
          </>
        )}
        </div>
      )}
      {isContainer ? (
        !collapsed ? (
          <div
            className={node.props?.layout === 'row' ? 'panel-cols' : 'panel-body'}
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
            {rail && empty ? <div className="panel-empty hint">这个分组还没有字段</div> : null}
          </div>
        ) : null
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
          // 斜杠 = 就地转换当前空块（与「转换」按钮同一份菜单与 filter）。
          setTypeQuery('');
          setTypeMenu('convert');
        }}
      >{children}</div>
      )}
    </div>
  );
}
