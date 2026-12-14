import { useMemo, useState } from 'react';
import type { DragEvent as ReactDragEvent, MouseEvent as ReactMouseEvent } from 'react';
import { Input } from 'antd';
import { Empty } from '../../components/ui/index.tsx';
import { Icon } from '../../asset/icon/index.tsx';
import { listCountOf } from '../../components/fields/index.ts';
import type { FieldDef } from '../../../../shared/fields/types.ts';
import type { SerializedEntry } from '../../../../shared/model.ts';

/** 列表的筛选口径。`all` 之外都只看状态，不碰数据。 */
export type EntryFilter = 'all' | 'filled' | 'partial' | 'empty';

const FILTERS: Array<{ id: EntryFilter; label: string; title: string }> = [
  { id: 'all', label: '全部', title: '不过滤' },
  { id: 'filled', label: '已填满', title: '完整度 100% 的条目' },
  { id: 'partial', label: '未填满', title: '还缺字段的条目' },
  { id: 'empty', label: '无标题', title: '标题还是空的草稿' },
];

/** 一个条目在筛选下的状态；与完整度口径一致（`missing.length` 为空 = 填满）。 */
function matchesFilter(e: SerializedEntry, f: EntryFilter): boolean {
  if (f === 'all') return true;
  if (f === 'empty') return !String(e.title || '').trim();
  if (f === 'filled') return e.missing.length === 0;
  return e.missing.length > 0;
}

function matchesQuery(e: SerializedEntry, needle: string): boolean {
  if (!needle) return true;
  if (String(e.title || '').toLowerCase().includes(needle)) return true;
  if ((e.tags || []).some((t) => String(t).toLowerCase().includes(needle))) return true;
  return String(e.desc || '').toLowerCase().includes(needle);
}

/**
 * 左栏条目列表（含拖宽分隔条与筛选条）。纯展示：选中态与回调全部由容器传入，
 * 筛选状态是本栏自己的视图状态（不落盘、不改数据），与「只持久化选择」同一条纪律。
 * 导出走「导入导出」页，这里不再有勾选列。
 */
export default function EntryListColumn({
  listW,
  entries,
  count,
  shortcutDefs,
  draftId,
  dragging,
  onPick,
  onCopyRef,
  onStartDrag,
  onResetDrag,
  onAdd,
  onMove,
}: {
  listW: number;
  entries: SerializedEntry[];
  count: number;
  shortcutDefs: FieldDef[];
  draftId: string | undefined;
  dragging: boolean;
  onPick: (entry: SerializedEntry) => void;
  onCopyRef: (entry: { id: string; title: string }) => void;
  onStartDrag: (e: ReactMouseEvent) => void;
  onResetDrag: () => void;
  /** 空列表时也要有个显眼的「新建条目」入口（#43）。 */
  onAdd: () => void;
  /** 任务 #107：拖动行到另一行前/后（同父级重排）。没有它时手柄只做视觉。 */
  onMove?: (id: string, before: string) => Promise<void> | void;
}) {
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<EntryFilter>('all');
  const [dragId, setDragId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);
  const needle = q.trim().toLowerCase();

  const shown = useMemo(
    () => entries.filter((e) => matchesFilter(e, filter) && matchesQuery(e, needle)),
    [entries, filter, needle],
  );
  const filtering = !!needle || filter !== 'all';

  const dropOn = (target: SerializedEntry) => {
    setOverId(null);
    const from = dragId;
    setDragId(null);
    if (!from || from === target.id || !onMove) return;
    void onMove(from, target.id);
  };

  return (
    <>
      <div className="col entry-list-col" style={{ flex: `0 0 ${listW}px` }}>
        <div className="card">
          <div className="colhead">
            <span className="pickall">条目列表</span>
            <span className="grow" />
            <span className="right muted">{filtering ? `${shown.length} / ${count}` : count}</span>
          </div>
          <div className="list-filter">
            <Input
              size="small"
              allowClear
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="筛选条目"
              aria-label="筛选条目"
              prefix={<Icon name="search" size="sm" />}
            />
            <div className="list-filter-tabs" role="group" aria-label="按状态筛选">
              {FILTERS.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  className={`chip-filter${filter === f.id ? ' on' : ''}`}
                  title={f.title}
                  aria-pressed={filter === f.id}
                  onClick={() => setFilter(f.id)}
                >{f.label}</button>
              ))}
            </div>
          </div>
          <div className="colbody">
            {shown.map((e) => (
              <div
                key={e.id}
                className={`row selectable${e.id === draftId ? ' selected' : ''}${overId === e.id ? ' drop-target' : ''}`}
                onClick={() => onPick(e)}
                onDragOver={(ev: ReactDragEvent) => {
                  if (!dragId || dragId === e.id) return;
                  ev.preventDefault();
                  setOverId(e.id);
                }}
                onDragLeave={() => setOverId((cur) => (cur === e.id ? null : cur))}
                onDrop={(ev: ReactDragEvent) => { ev.preventDefault(); dropOn(e); }}
              >
                <button
                  type="button"
                  className="row-grip"
                  draggable={!!onMove}
                  title={onMove ? '拖动调整顺序' : '拖动调整顺序（仅树视图）'}
                  aria-label={`拖动 ${e.title || '（无名）'}`}
                  onClick={(ev) => ev.stopPropagation()}
                  onDragStart={(ev: ReactDragEvent) => {
                    if (!onMove) return;
                    ev.stopPropagation();
                    setDragId(e.id);
                    ev.dataTransfer.effectAllowed = 'move';
                    ev.dataTransfer.setData('text/plain', e.id);
                  }}
                  onDragEnd={() => { setDragId(null); setOverId(null); }}
                >
                  <Icon name="grip" size="sm" />
                </button>
                <span className="name">{e.title || '（无名）'}</span>
                <span className="acts">
                  {shortcutDefs.map((def) => {
                    // 计数读法来自字段注册表（listCountOf），列表页不认识任何字段类型。
                    const count = listCountOf(String(def.type));
                    const c = count ? count(e.values[def.key]) : null;
                    if (!c) return null;
                    return (
                      <span key={def.key} className="tag" title={`${def.label}：${c.groups} 组 · ${c.items} 条`}>
                        {c.groups} 组 · {c.items} 条
                      </span>
                    );
                  })}
                  {e.missing.length ? <span className="tag">{e.completeness.ratio}%</span> : <span className="tag strong">已填满</span>}
                  <button
                    type="button"
                    className="row-copy"
                    title="复制条目定位（贴给 agent 即可修改）"
                    aria-label="复制条目定位"
                    onClick={(ev) => { ev.stopPropagation(); onCopyRef(e); }}
                  ><Icon name="copy" size="sm" /></button>
                </span>
              </div>
            ))}
            {/* 任务 #107：列表最后一个元素永远是「添加」——不加 selectable，不参与筛选计数。 */}
            <button type="button" className="row row-add" onClick={onAdd} title="新建条目">
              <Icon name="plus" size="sm" />
              <span>{filtering ? '新建条目（当前有筛选）' : '新建条目'}</span>
            </button>
            {!shown.length && filtering ? (
              <Empty>没有符合条件的条目</Empty>
            ) : null}
          </div>
        </div>
      </div>

      <div
        className={`col-splitter${dragging ? ' active' : ''}`}
        title="拖动调整左右宽度（双击恢复默认）"
        onMouseDown={onStartDrag}
        onDoubleClick={onResetDrag}
      />
    </>
  );
}
