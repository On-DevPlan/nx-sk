// table 字段主页面顶部：视图标签栏（H1 / H8）+ 工具条（A2 八个入口）+ 行菜单 / 视图菜单。
// 从 index.tsx 拆出（K3 单文件 < 600 行）。
import { useState } from 'react';
import { Icon } from '../../../asset/icon/index.tsx';
import { Popover } from '../../ui/popover.tsx';
import type { PopoverAnchor } from '../../ui/popover.tsx';
import type { TableView } from '../../../../../shared/fields/table/index.ts';

export interface ViewTabsProps {
  views: TableView[];
  activeId: string;
  renaming: { id: string; text: string } | null;
  menuOpen: boolean;
  onSwitch: (id: string) => void;
  onStartRename: (id: string, text: string) => void;
  onRenameText: (text: string) => void;
  onCommitRename: () => void;
  onCancelRename: () => void;
  onAdd: () => void;
  onToggleMenu: (e: { currentTarget: Element }) => void;
}

export function ViewTabs(props: ViewTabsProps) {
  const { views, activeId, renaming, menuOpen, onSwitch, onStartRename, onRenameText, onCommitRename, onCancelRename, onAdd, onToggleMenu } = props;
  return (
    <div className="tbl-views" role="tablist" aria-label="视图">
      {views.map((v) => (renaming && renaming.id === v.id ? (
        <input
          key={v.id}
          className="tbl-vrename"
          value={renaming.text}
          aria-label="视图名称"
          autoFocus
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => onRenameText(e.target.value)}
          onBlur={onCommitRename}
          onKeyDown={(e) => {
            if (e.key === 'Enter') { e.preventDefault(); onCommitRename(); }
            if (e.key === 'Escape') { e.stopPropagation(); onCancelRename(); }
          }}
        />
      ) : (
        <button
          key={v.id}
          type="button"
          role="tab"
          aria-selected={v.id === activeId}
          className={`tbl-vtab${v.id === activeId ? ' on' : ''}`}
          data-tbl-viewtab={v.id}
          title="单击切换视图，双击重命名"
          onClick={() => onSwitch(v.id)}
          onDoubleClick={() => onStartRename(v.id, v.name)}
        >
          <Icon name="grid" size="sm" />
          <span className="nowrap">{v.name}</span>
        </button>
      )))}
      <button type="button" className="tbl-iconbtn tbl-vadd" title="新建视图（复制当前视图配置）" aria-label="新建视图" onClick={onAdd}>
        <Icon name="plus" size="sm" />
      </button>
      <button
        type="button"
        className={`tbl-iconbtn tbl-vmore${menuOpen ? ' on' : ''}`}
        title="视图操作"
        aria-label="视图操作"
        onClick={onToggleMenu}
      >
        <Icon name="dots" size="sm" />
      </button>
    </div>
  );
}

export interface TableToolbarProps {
  panelKind: string | undefined;
  hasCols: boolean;
  filterCount: number;
  sortCount: number;
  groupActive: boolean;
  onAddRecord: () => void;
  onAddRecordOnly?: () => void;
  onToggle: (kind: 'field' | 'view' | 'filter' | 'group' | 'sort' | 'rowHeight' | 'color', e: { currentTarget: Element }) => void;
}

/** 工具条（A2 / #214）：照飞书实时版一行 8 个纯图标入口（24×26 触区 + tooltip/aria-label），顺序同飞书；窄容器横向滚动（A3）。 */
export function TableToolbar({ panelKind, hasCols, filterCount, sortCount, groupActive, onAddRecord, onAddRecordOnly, onToggle }: TableToolbarProps) {
  const [addMenu, setAddMenu] = useState<PopoverAnchor | null>(null);
  const btn = (kind: 'field' | 'view' | 'filter' | 'group' | 'sort' | 'rowHeight' | 'color', icon: any, text: string, badge?: number | string, title?: string) => (
    <button
      type="button"
      className={`tbl-tool${panelKind === kind ? ' on' : ''}`}
      data-tbl-tool={kind}
      aria-pressed={panelKind === kind}
      aria-label={text}
      title={title || text}
      onClick={(e) => onToggle(kind, e)}
    >
      {icon}
      {badge ? <span className="tbl-badge" aria-label={`${badge} 条`}>{badge}</span> : null}
    </button>
  );
  return (
    <div className="tbl-toolbar" role="toolbar" aria-label="表格工具条">
      <span className="tbl-tool-split">
        <button
          type="button"
          className="tbl-tool tbl-tool-add"
          data-tbl-tool="addRecord"
          aria-label="添加记录"
          disabled={!hasCols}
          title={hasCols ? '添加一条记录并打开详情' : '先添加列'}
          onClick={onAddRecord}
        >
          <Icon name="plus" size="lg" />
        </button>
        <button
          type="button"
          className="tbl-tool-caret"
          aria-label="添加记录 更多"
          title="更多添加方式"
          aria-haspopup="menu"
          aria-expanded={!!addMenu}
          data-popover-ignore=""
          disabled={!hasCols}
          onClick={(e) => {
            const r = (e.currentTarget as Element).getBoundingClientRect();
            setAddMenu(addMenu ? null : { left: r.left, top: r.top, bottom: r.bottom });
          }}
        >
          <Icon name="chevron" size="sm" />
        </button>
      </span>
      {addMenu ? (
        <Popover anchor={addMenu} onClose={() => setAddMenu(null)} width={200} label="添加记录">
          <div className="tbl-rows tbl-rowmenu" role="menu" aria-label="添加记录">
            <button type="button" role="menuitem" className="tbl-row" onClick={() => { setAddMenu(null); onAddRecord(); }}>
              <Icon name="plus" size="sm" /><span className="tbl-rowlabel">添加记录并打开详情</span>
            </button>
            <button type="button" role="menuitem" className="tbl-row" onClick={() => { setAddMenu(null); (onAddRecordOnly || onAddRecord)(); }}>
              <Icon name="plus" size="sm" /><span className="tbl-rowlabel">仅添加一行</span>
            </button>
          </div>
        </Popover>
      ) : null}
      {btn('field', <Icon name="columns" size="lg" />, '字段配置', undefined, '字段配置（字段列表 / 属性 / 类型）')}
      {btn('view', <Icon name="sliders" size="lg" />, '视图配置', undefined, '视图配置（布局 / 属性可见性 / 筛选 / 排序 / 分组 / 行高 / 填色 / 统计行）')}
      {btn('filter', <Icon name="filter" size="lg" />, '筛选', filterCount || undefined, '筛选条件')}
      {btn('group', <Icon name="group" size="lg" />, '分组', groupActive ? '●' : undefined, '分组')}
      {btn('sort', <Icon name="sort" size="lg" />, '排序', sortCount || undefined, '排序条件')}
      {btn('rowHeight', <Icon name="row-height" size="lg" />, '行高', undefined, '行高')}
      {btn('color', <Icon name="palette" size="lg" />, '填色', undefined, '填色（按单选选项给单元格着色）')}
    </div>
  );
}

export function RowMenu({ onOpenRecord, onInsertBefore, onInsertAfter, onDuplicate, onRemove }: {
  onOpenRecord: () => void;
  onInsertBefore: () => void;
  onInsertAfter: () => void;
  onDuplicate: () => void;
  onRemove: () => void;
}) {
  return (
    <div className="tbl-rows tbl-rowmenu" role="menu" aria-label="行操作">
      <button type="button" role="menuitem" className="tbl-row" data-tbl-row-open="" onClick={onOpenRecord}>
        <span className="tbl-grip-space" /><Icon name="arrow-right" size="sm" /><span className="tbl-rowlabel">打开记录</span>
      </button>
      <button type="button" role="menuitem" className="tbl-row" onClick={onInsertBefore}>
        <span className="tbl-grip-space" /><Icon name="plus" size="sm" /><span className="tbl-rowlabel">在上方插入一行</span>
      </button>
      <button type="button" role="menuitem" className="tbl-row" onClick={onInsertAfter}>
        <span className="tbl-grip-space" /><Icon name="plus" size="sm" /><span className="tbl-rowlabel">在下方插入一行</span>
      </button>
      <button type="button" role="menuitem" className="tbl-row" onClick={onDuplicate}>
        <span className="tbl-grip-space" /><Icon name="copy" size="sm" /><span className="tbl-rowlabel">复制这一行</span>
      </button>
      <button type="button" role="menuitem" className="tbl-row danger" onClick={onRemove}>
        <span className="tbl-grip-space" /><Icon name="trash" size="sm" /><span className="tbl-rowlabel">删除这一行</span>
      </button>
    </div>
  );
}

export function ViewMenu({ canDelete, onRename, onDuplicate, onDelete }: {
  canDelete: boolean;
  onRename: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
}) {
  return (
    <div className="tbl-rows tbl-rowmenu" role="menu" aria-label="视图操作">
      <button type="button" role="menuitem" className="tbl-row" onClick={onRename}>
        <span className="tbl-grip-space" /><Icon name="pencil" size="sm" /><span className="tbl-rowlabel">重命名视图</span>
      </button>
      <button type="button" role="menuitem" className="tbl-row" data-tbl-view-dup="" onClick={onDuplicate}>
        <span className="tbl-grip-space" /><Icon name="copy" size="sm" /><span className="tbl-rowlabel">复制视图</span>
      </button>
      <button
        type="button"
        role="menuitem"
        className="tbl-row danger"
        disabled={!canDelete}
        title={canDelete ? '删除当前视图' : '不能删除最后一个视图'}
        onClick={onDelete}
      >
        <span className="tbl-grip-space" /><Icon name="trash" size="sm" /><span className="tbl-rowlabel">删除视图</span>
      </button>
    </div>
  );
}
