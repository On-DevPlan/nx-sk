// 字段配置浮层（C 节）：一级搜索 + 字段列表（可编组缩进）→ 二级属性卡 → 三级字段类型列表。
//
// 行结构照飞书（任务 #210 像素对照）：左侧拖拽把手（hover 才出现）→ 类型图标 → 列名 → 眼睛 → ⋯；
// 行 ⋯ 弹出贴行右侧的上下文菜单（编辑 / 创建编组 / 删除 置顶与置底，其余列操作居中，动作与旧 D4 等价）；
// 编组（columnGroups）只是字段列表里的展示组织：组头可折叠/改名/删除，组内字段缩进一级。
import { useEffect, useMemo, useState } from 'react';
import { Icon } from '../../../asset/icon/index.tsx';
import { reorderAt, useListDrag } from '../../listDrag/index.tsx';
import { PopoverHead, usePopoverBack } from '../../ui/popover.tsx';
import {
  ColumnIcon, IconButton, SearchBox, TYPE_LABEL, Toggle, iconOfCol, useListNav,
} from './ui.tsx';
import type { ColumnGroup } from '../../../../../shared/fields/table/index.ts';

const TOTAL_OPTIONS: [string, string][] = [
  ['', '按类型自动'],
  ['none', '不统计'],
  ['sum', '求和'],
  ['avg', '平均'],
  ['count', '计数（非空）'],
  ['countTrue', '计数（是）'],
  ['countFalse', '计数（否）'],
  ['min', '最小'],
  ['max', '最大'],
  ['distinct', '去重计数'],
  ['median', '中位数'],
];

const STANDARD_TYPES = ['text', 'textarea', 'number', 'bool', 'select', 'date', 'month', 'tags'];

type Level =
  | { kind: 'list' }
  | { kind: 'card'; idx: number }
  | { kind: 'type'; idx: number };

interface RowMenuState { idx: number; left: number; top: number }

export interface FieldConfigProps {
  columns: any[];
  groups: ColumnGroup[];
  hidden: string[];
  onClose: () => void;
  onPatchColumn: (idx: number, patch: any) => void;
  onMoveColumn: (idx: number, dir: number) => void;
  onInsertColumn: (at: number) => number;
  onDuplicateColumn: (idx: number) => void;
  onRemoveColumn: (idx: number) => void;
  onReorderColumns: (from: number, insertAt: number) => void;
  onToggleHidden: (key: string) => void;
  onAddColumn: () => number;
  onGroupCreate: (key: string) => void;
  onGroupRemove: (id: string) => void;
  onGroupRename: (id: string, name: string) => void;
  /** 从表头 ⋯ 打开时直接落在该列属性卡（C1：两个入口、同一张卡）。 */
  initialIdx?: number | null;
}

export function FieldConfigPanel(props: FieldConfigProps) {
  const {
    columns, groups, hidden, onClose, onPatchColumn, onMoveColumn, onInsertColumn,
    onDuplicateColumn, onRemoveColumn, onReorderColumns, onToggleHidden, onAddColumn,
    onGroupCreate, onGroupRemove, onGroupRename, initialIdx = null,
  } = props;
  const [q, setQ] = useState('');
  const [level, setLevel] = useState<Level>(() => (
    initialIdx !== null && initialIdx >= 0 && initialIdx < columns.length
      ? { kind: 'card', idx: initialIdx }
      : { kind: 'list' }
  ));
  const [qType, setQType] = useState('');
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [confirmDel, setConfirmDel] = useState(false);
  const [menu, setMenu] = useState<RowMenuState | null>(null);

  const drag = useListDrag((from: number, insertAt: number) => {
    setMenu(null);
    if (reorderAt(columns.map((c) => c.key), from, insertAt) !== columns.map((c) => c.key)) onReorderColumns(from, insertAt);
  }, { axis: 'y' });

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return columns.map((c, idx) => ({ c, idx })).filter(({ c }) => {
      if (!needle) return true;
      return `${c.label} ${c.key}`.toLowerCase().includes(needle);
    });
  }, [columns, q]);

  const nav = useListNav(filtered.length, (i) => {
    const item = filtered[i];
    if (item) { setConfirmDel(false); setMenu(null); setLevel({ kind: 'card', idx: item.idx }); }
  });

  const typeOptions = useMemo(() => {
    const all: Array<{ key: string; label: string; group: string }> = [
      ...STANDARD_TYPES.map((t) => ({ key: t, label: TYPE_LABEL[t] || t, group: '常规' })),
      { key: 'formula', label: '公式（计算列）', group: '业务' },
    ];
    const needle = qType.trim().toLowerCase();
    if (!needle) return all;
    return all.filter((t) => `${t.label} ${t.key}`.toLowerCase().includes(needle));
  }, [qType]);
  const typeNav = useListNav(typeOptions.length, (i) => { const t = typeOptions[i]; if (t) pickType(t.key); });

  const goBack = () => { setConfirmDel(false); setMenu(null); setLevel({ kind: 'list' }); };
  usePopoverBack(level.kind === 'list' ? (menu ? () => { setMenu(null); setConfirmDel(false); } : null) : goBack);

  // 点菜单外的任何地方（浮层里其它行 / 搜索框 / 空白）收起上下文菜单。
  useEffect(() => {
    if (!menu) return undefined;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Element | null;
      if (t?.closest('.tbl-ctxmenu') || t?.closest('[data-tbl-row-dots]')) return;
      setMenu(null);
      setConfirmDel(false);
    };
    document.addEventListener('pointerdown', onDown, true);
    return () => document.removeEventListener('pointerdown', onDown, true);
  }, [menu]);

  const cardIdx = level.kind === 'card' || level.kind === 'type' ? level.idx : -1;
  const cardCol = cardIdx >= 0 && cardIdx < columns.length ? columns[cardIdx] : null;

  function pickType(t: string) {
    if (!cardCol || cardIdx < 0) return;
    if (t === 'formula') onPatchColumn(cardIdx, { type: 'number', formula: cardCol.formula || '' });
    else onPatchColumn(cardIdx, {
      type: t,
      formula: '',
      options: t === 'select' ? (cardCol.options?.length ? cardCol.options : ['选项1', '选项2']) : [],
    });
    setLevel({ kind: 'card', idx: cardIdx });
  }

  const groupOf = (key: string) => groups.find((g) => g.columns.includes(key)) || null;
  const shownGroups = new Set<string>();

  const openMenu = (idx: number, el: Element) => {
    const r = el.getBoundingClientRect();
    setConfirmDel(false);
    const top = Math.max(8, Math.min(r.top - 4, window.innerHeight - 320));
    setMenu({ idx, left: Math.min(r.right + 4, window.innerWidth - 190), top });
  };

  const renderRow = ({ c, idx }: { c: any; idx: number }, pos: number) => {
    const grouped = !!groupOf(c.key);
    const isHidden = hidden.includes(c.key);
    return (
      <div
        key={c.key}
        className={`tbl-row tbl-fieldrow${grouped ? ' tbl-indent' : ''}${nav.active === pos ? ' active' : ''}${menu?.idx === idx ? ' menu-open' : ''}${drag.dropClass(idx)}`}
        data-tbl-field={c.key}
        {...drag.itemProps(idx)}
      >
        <span className="tbl-rowgrip" {...drag.dragStartProps(idx)} title="拖动调整列顺序" aria-label="拖动调整列顺序">
          <Icon name="grip" size="lg" />
        </span>
        <ColumnIcon col={c} />
        <button
          type="button"
          className="tbl-rowmain"
          onClick={() => { setConfirmDel(false); setMenu(null); setLevel({ kind: 'card', idx }); }}
          onMouseEnter={() => nav.setActive(pos)}
        >
          <span className="tbl-rowlabel nowrap">{c.label}</span>
          {c.sensitive ? <span className="tf-badge bad" title="这一列的值密文落盘">密</span> : null}
        </button>
        <IconButton
          name={isHidden ? 'eye-off' : 'eye'}
          label={isHidden ? `显示「${c.label}」` : `隐藏「${c.label}」`}
          onClick={() => onToggleHidden(c.key)}
          className={isHidden ? ' off' : ''}
        />
        <IconButton
          name="dots"
          label={`「${c.label}」列操作`}
          className="tbl-rowdots"
          onClick={(e) => (menu?.idx === idx ? setMenu(null) : openMenu(idx, e.currentTarget))}
        />
      </div>
    );
  };

  const menuCol = menu ? columns[menu.idx] : null;
  const menuGroup = menuCol ? groupOf(menuCol.key) : null;

  return (
    <div className="tbl-panel tbl-fieldcfg">
      {level.kind === 'card' && cardCol ? (
        <PopoverHead title="字段属性" onBack={goBack} onClose={onClose} />
      ) : level.kind === 'type' && cardCol ? (
        <PopoverHead title="字段类型" onBack={() => setLevel({ kind: 'card', idx: cardIdx })} onClose={onClose} />
      ) : null}

      {/* 一级列表：保留 DOM，返回时搜索词与滚动位置都还在（B6） */}
      <div className="tbl-picklist" style={level.kind === 'list' ? undefined : { display: 'none' }}>
        <SearchBox
          value={q}
          onChange={(v) => { setQ(v); nav.reset(); setMenu(null); }}
          placeholder="搜索"
          ariaLabel="搜索字段"
          autoFocus={level.kind === 'list'}
          onKeyDown={nav.onKeyDown}
        />
        <div
          className="tbl-rows tbl-fieldlist"
          role="listbox"
          aria-label="字段列表"
          onScroll={() => { if (menu) { setMenu(null); setConfirmDel(false); } }}
        >
          {q.trim() ? filtered.map((it, pos) => renderRow(it, pos)) : columns.map((c, idx) => {
            const g = groupOf(c.key);
            const nodes: any[] = [];
            if (g && !shownGroups.has(g.id)) {
              shownGroups.add(g.id);
              const isCollapsed = !!collapsed[g.id];
              nodes.push(
                <div key={`g:${g.id}`} className="tbl-row tbl-grouprow" data-tbl-group={g.id}>
                  <button
                    type="button"
                    className="tbl-iconbtn tbl-groupchev"
                    aria-expanded={!isCollapsed}
                    aria-label={isCollapsed ? `展开编组「${g.name}」` : `收起编组「${g.name}」`}
                    title={isCollapsed ? '展开编组' : '收起编组'}
                    onClick={() => setCollapsed((m) => ({ ...m, [g.id]: !m[g.id] }))}
                  >
                    <Icon name="chevron" size="sm" className={isCollapsed ? 'tbl-rot-l' : ''} />
                  </button>
                  <Icon name="group" size="sm" />
                  <input
                    className="tbl-groupname"
                    value={g.name}
                    aria-label="编组名"
                    onChange={(e) => onGroupRename(g.id, e.target.value)}
                  />
                  <span className="tbl-count">{g.columns.length}</span>
                  <IconButton name="trash" label={`删除编组「${g.name}」`} title="删除编组（字段保留）" onClick={() => onGroupRemove(g.id)} />
                </div>,
              );
            }
            if (g && collapsed[g.id]) return nodes;
            nodes.push(renderRow({ c, idx }, idx));
            return nodes;
          })}
          {q.trim() && !filtered.length ? <div className="tbl-empty hint">没有匹配的字段</div> : null}
        </div>
        <div className="tbl-fieldfoot">
          <button type="button" className="tbl-row tbl-addrow-btn" data-tbl-add-field="" onClick={() => {
            const idx = onAddColumn();
            setConfirmDel(false);
            setMenu(null);
            setLevel({ kind: 'card', idx });
          }}>
            <Icon name="plus" size="lg" />
            <span className="tbl-rowlabel">新增字段</span>
          </button>
        </div>
      </div>

      {/* 行尾 ⋯ 上下文菜单（C4）：贴行右侧浮出，列表保持可见；编辑 / 创建编组 / 删除按飞书，其余列操作归组 */}
      {menu && menuCol ? (
        <div
          className="tbl-rowmenu tbl-ctxmenu"
          role="menu"
          aria-label="列操作"
          data-tbl-ctxmenu={menuCol.key}
          style={{ left: menu.left, top: menu.top }}
        >
          <button type="button" role="menuitem" className="tbl-menuitem" onClick={() => { setMenu(null); setConfirmDel(false); setLevel({ kind: 'card', idx: menu.idx }); }}>
            <Icon name="pencil" size="sm" /><span>编辑</span>
          </button>
          {menuGroup ? (
            <button type="button" role="menuitem" className="tbl-menuitem" onClick={() => { onGroupRemove(menuGroup.id); setMenu(null); }}>
              <Icon name="group" size="sm" /><span>移出编组</span>
            </button>
          ) : (
            <button type="button" role="menuitem" className="tbl-menuitem" onClick={() => { onGroupCreate(menuCol.key); setMenu(null); }}>
              <Icon name="group" size="sm" /><span>创建编组</span>
            </button>
          )}
          <div className="tbl-menusep" role="separator" />
          <button type="button" role="menuitem" className="tbl-menuitem" disabled={menu.idx === 0} onClick={() => { onMoveColumn(menu.idx, -1); setMenu({ ...menu, idx: menu.idx - 1 }); }}>
            <Icon name="chevron" size="sm" className="tbl-rot-u" /><span>上移</span>
          </button>
          <button type="button" role="menuitem" className="tbl-menuitem" disabled={menu.idx === columns.length - 1} onClick={() => { onMoveColumn(menu.idx, 1); setMenu({ ...menu, idx: menu.idx + 1 }); }}>
            <Icon name="chevron" size="sm" /><span>下移</span>
          </button>
          <button type="button" role="menuitem" className="tbl-menuitem" onClick={() => { const at = onInsertColumn(menu.idx); setMenu(null); setLevel({ kind: 'card', idx: at }); }}>
            <Icon name="plus" size="sm" /><span>向左插入列</span>
          </button>
          <button type="button" role="menuitem" className="tbl-menuitem" onClick={() => { const at = onInsertColumn(menu.idx + 1); setMenu(null); setLevel({ kind: 'card', idx: at }); }}>
            <Icon name="plus" size="sm" /><span>向右插入列</span>
          </button>
          <button type="button" role="menuitem" className="tbl-menuitem" onClick={() => { onDuplicateColumn(menu.idx); setMenu(null); }}>
            <Icon name="copy" size="sm" /><span>复制属性</span>
          </button>
          <div className="tbl-menusep" role="separator" />
          {confirmDel ? (
            <div className="tbl-confirm" role="alertdialog" aria-label="确认删除列">
              <span>删除「{menuCol.label}」？这一列的值会一起删除。</span>
              <button type="button" className="btn small danger" onClick={() => { onRemoveColumn(menu.idx); setMenu(null); setConfirmDel(false); }}>删除</button>
              <button type="button" className="btn small ghost" onClick={() => setConfirmDel(false)}>取消</button>
            </div>
          ) : (
            <button type="button" role="menuitem" className="tbl-menuitem danger" onClick={() => setConfirmDel(true)}>
              <Icon name="trash" size="sm" /><span>删除属性</span>
            </button>
          )}
        </div>
      ) : null}

      {/* 二级：字段属性卡（C5） */}
      {level.kind === 'card' && cardCol ? (
        <div className="tbl-card">
          <div className="tbl-prop">
            <span className="tbl-prop-k">列名</span>
            <input
              className="tbl-input"
              value={cardCol.label}
              placeholder="列名"
              aria-label="列名"
              onChange={(e) => onPatchColumn(cardIdx, { label: e.target.value })}
            />
          </div>

          <button type="button" className="tbl-row tbl-typerow" onClick={() => { setQType(''); setLevel({ kind: 'type', idx: cardIdx }); }}>
            <ColumnIcon col={cardCol} />
            <span className="tbl-rowlabel">{cardCol.computed ? '公式（计算列）' : (TYPE_LABEL[cardCol.type] || cardCol.type)}</span>
            <span className="grow" />
            <Icon name="chevron" size="sm" className="tbl-rot-r" />
          </button>

          <div className="tbl-prop">
            <span className="tbl-prop-k">key</span>
            <input
              className="tbl-input mono"
              value={cardCol.key}
              placeholder="列 key（公式里引用它）"
              aria-label="列 key"
              onChange={(e) => onPatchColumn(cardIdx, { key: e.target.value })}
            />
          </div>

          {cardCol.computed ? (
            <div className="tbl-prop">
              <span className="tbl-prop-k">公式</span>
              <input
                className="tbl-input mono"
                value={cardCol.formula || ''}
                placeholder="例如 qty * price"
                aria-label="公式"
                onChange={(e) => onPatchColumn(cardIdx, { formula: e.target.value })}
              />
            </div>
          ) : (
            <>
              <div className="tbl-prop">
                <span className="tbl-prop-k">单位</span>
                <input className="tbl-input" value={cardCol.unit || ''} placeholder="元 / 小时" aria-label="单位" onChange={(e) => onPatchColumn(cardIdx, { unit: e.target.value })} />
              </div>
              <div className="tbl-prop">
                <span className="tbl-prop-k">默认值</span>
                <input
                  className="tbl-input"
                  value={cardCol.default === undefined || cardCol.default === null ? '' : String(cardCol.default)}
                  placeholder="新增行时的初值"
                  aria-label="默认值"
                  onChange={(e) => onPatchColumn(cardIdx, { default: e.target.value })}
                />
              </div>
              {cardCol.type === 'select' ? (
                <div className="tbl-prop">
                  <span className="tbl-prop-k">选项</span>
                  <input
                    className="tbl-input"
                    value={(cardCol.options || []).join('，')}
                    placeholder="未开始，进行中，已完成"
                    aria-label="下拉选项"
                    onChange={(e) => {
                      const options = e.target.value.split(/[,，、]/).map((x) => x.trim()).filter(Boolean);
                      onPatchColumn(cardIdx, { options });
                    }}
                  />
                </div>
              ) : null}
            </>
          )}

          <div className="tbl-prop">
            <span className="tbl-prop-k">统计</span>
            <select
              className="tbl-input"
              value={cardCol.total || ''}
              aria-label="表尾统计方式"
              onChange={(e) => onPatchColumn(cardIdx, { total: e.target.value })}
            >
              {TOTAL_OPTIONS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
            </select>
          </div>

          {!cardCol.computed ? (
            <div className="tbl-row tbl-switchrow">
              <span className="tbl-grip-space" />
              <Icon name="eye-off" size="md" />
              <span className="tbl-rowlabel">密文（这一列的值以 AES-256-GCM 密文落盘）</span>
              <Toggle
                on={!!cardCol.sensitive}
                label="密文"
                onChange={(next) => onPatchColumn(cardIdx, { sensitive: next })}
              />
            </div>
          ) : null}

          <div className="tbl-hint">改类型不会清空已填的值；与类型不符的格子会标红，保存前请修正。</div>

          <div className="tbl-rows tbl-cardacts">
            <button type="button" className="tbl-row" disabled={cardIdx === 0} onClick={() => { onMoveColumn(cardIdx, -1); setLevel({ kind: 'card', idx: cardIdx - 1 }); }}>
              <span className="tbl-grip-space" /><Icon name="chevron" size="sm" className="tbl-rot-u" /><span className="tbl-rowlabel">上移</span>
            </button>
            <button type="button" className="tbl-row" disabled={cardIdx === columns.length - 1} onClick={() => { onMoveColumn(cardIdx, 1); setLevel({ kind: 'card', idx: cardIdx + 1 }); }}>
              <span className="tbl-grip-space" /><Icon name="chevron" size="sm" /><span className="tbl-rowlabel">下移</span>
            </button>
            <button type="button" className="tbl-row" onClick={() => { const at = onInsertColumn(cardIdx); setLevel({ kind: 'card', idx: at }); }}>
              <span className="tbl-grip-space" /><Icon name="plus" size="sm" /><span className="tbl-rowlabel">向左插入列</span>
            </button>
            <button type="button" className="tbl-row" onClick={() => { const at = onInsertColumn(cardIdx + 1); setLevel({ kind: 'card', idx: at }); }}>
              <span className="tbl-grip-space" /><Icon name="plus" size="sm" /><span className="tbl-rowlabel">向右插入列</span>
            </button>
            <button type="button" className="tbl-row" onClick={() => { onDuplicateColumn(cardIdx); goBack(); }}>
              <span className="tbl-grip-space" /><Icon name="copy" size="sm" /><span className="tbl-rowlabel">复制属性</span>
            </button>
            {confirmDel ? (
              <div className="tbl-confirm" role="alertdialog" aria-label="确认删除列">
                <span>删除「{cardCol.label}」？这一列的值会一起删除。</span>
                <button type="button" className="btn small danger" onClick={() => { onRemoveColumn(cardIdx); goBack(); }}>删除</button>
                <button type="button" className="btn small ghost" onClick={() => setConfirmDel(false)}>取消</button>
              </div>
            ) : (
              <button type="button" className="tbl-row danger" onClick={() => setConfirmDel(true)}>
                <span className="tbl-grip-space" /><Icon name="trash" size="sm" /><span className="tbl-rowlabel">删除属性</span>
              </button>
            )}
          </div>
          <div className="tbl-foot">改动立即生效（保存条目后落盘）。</div>
        </div>
      ) : null}

      {/* 三级：字段类型列表（C6）：可搜索 + 分组（常规 / 业务），当前类型打勾 */}
      {level.kind === 'type' && cardCol ? (
        <div className="tbl-picklist">
          <SearchBox value={qType} onChange={(v) => { setQType(v); typeNav.reset(); }} placeholder="搜索" ariaLabel="搜索字段类型" onKeyDown={typeNav.onKeyDown} />
          <div className="tbl-rows" role="listbox" aria-label="字段类型">
            {['常规', '业务'].map((groupName) => {
              const items = typeOptions.map((t, i) => ({ ...t, i })).filter((t) => t.group === groupName);
              if (!items.length) return null;
              return (
                <div key={groupName} className="tbl-typegroup">
                  <div className="tbl-subhead">{groupName}</div>
                  {items.map((t) => {
                    const current = cardCol.computed ? t.key === 'formula' : cardCol.type === t.key;
                    return (
                      <button
                        key={t.key}
                        type="button"
                        role="option"
                        aria-selected={current}
                        className={`tbl-row${typeNav.active === t.i ? ' active' : ''}`}
                        data-tbl-type={t.key}
                        onClick={() => pickType(t.key)}
                        onMouseEnter={() => typeNav.setActive(t.i)}
                      >
                        <span className="tbl-grip-space" />
                        <Icon name={t.key === 'formula' ? 'type-formula' : iconOfCol({ type: t.key })} size="lg" />
                        <span className="tbl-rowlabel">{t.label}</span>
                        <span className="tbl-check">{current ? <Icon name="check" size="sm" /> : null}</span>
                      </button>
                    );
                  })}
                </div>
              );
            })}
            {!typeOptions.length ? <div className="tbl-empty hint">没有匹配的字段类型</div> : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
