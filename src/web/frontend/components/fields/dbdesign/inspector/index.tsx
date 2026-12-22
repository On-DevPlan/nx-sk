// dbdesign 检查器（任务 #144）：主视图只留高频操作（表 / 列 / 评论），
// 设计名、方言、SQL 导入、DDL 导出、复合唯一、回收箱收进第二层「设置」视图。
// 删除直接做 + toast 撤回 + 回收箱地址，不弹确认框；撤回按整份 doc 快照还原。
import { useRef, useState } from 'react';
import type { NotePromptContext } from '../../../../../../shared/fields/dbdesign/prompt.ts';
import type { DbDesignDoc } from '../../../../../../shared/fields/types.ts';
import { useStore } from '../../../../store.tsx';
import type { Selection } from '../canvas.tsx';
import { NotesSection } from './notes.tsx';
import { SettingsSections, type TrashItem } from './settings.tsx';
import { IconAct } from './shared.tsx';
import { ColumnSection, TableSection } from './tables.tsx';

interface InspectorProps {
  doc: DbDesignDoc;
  selection: Selection;
  onChange: (doc: DbDesignDoc) => void;
  onSelect: (sel: Selection) => void;
  onStartLink: (columnId: string) => void;
  promptCtx: NotePromptContext;
  /** Esc：设置视图里先返回主视图，主视图再关 Peek（由字段控件处理）。 */
  view: 'main' | 'settings';
  onView: (view: 'main' | 'settings') => void;
}

export function DbInspector({ doc, selection, onChange, onSelect, onStartLink, promptCtx, view, onView }: InspectorProps) {
  const { toast } = useStore();
  const [trash, setTrash] = useState<TrashItem[]>([]);
  // 撤回防陈旧：toast 的 run 是删除那一刻的闭包，必须和「当前」doc 比较。
  const docRef = useRef(doc);
  docRef.current = doc;
  const table = selection ? doc.tables.find((t) => t.id === selection.tableId) || null : null;
  const column = table && selection?.kind === 'column'
    ? table.columns.find((c) => c.id === selection.columnId) || null
    : null;

  // 删除：先把 before/after 整份 doc 存进回收箱，再给一条带撤回的 toast。
  // 撤回时仅在当前 doc 仍是 after 时还原，避免盖掉删除后的其它编辑。
  const toTrash = (label: string, before: DbDesignDoc, after: DbDesignDoc) => {
    const item: TrashItem = { id: `${Date.now()}-${Math.random().toString(36).slice(2)}`, label, before, after };
    setTrash((list) => [item, ...list]);
    toast(`已删除${label}`, 'ok', {
      label: '撤回',
      run: () => {
        setTrash((list) => list.filter((x) => x.id !== item.id));
        restore(item);
      },
    });
  };
  const restore = (item: TrashItem) => {
    if (docRef.current !== item.after) {
      toast('设计已改动，请到「设置 → 回收箱」确认后再撤回', 'bad');
      return;
    }
    onChange(item.before);
    setTrash((list) => list.filter((x) => x.id !== item.id));
    toast(`已恢复${item.label}`);
  };

  if (view === 'settings') {
    return (
      <SettingsSections
        doc={doc}
        trash={trash}
        onChange={onChange}
        onSelect={onSelect}
        onRestore={restore}
        onBack={() => onView('main')}
      />
    );
  }

  return (
    <div className="dbd-inspector">
      <div className="dbd-insp-sec">
        <div className="dbd-insp-head">
          <strong>检查器</strong>
          <span className="grow" />
          <IconAct name="sliders" label="检查器设置" onClick={() => onView('settings')} />
        </div>
      </div>

      {!table ? (
        <NotesSection doc={doc} promptCtx={promptCtx} onChange={onChange} onTrash={toTrash} global onGoto={(tableId, columnId) => onSelect(
          columnId ? { kind: 'column', tableId, columnId } : { kind: 'table', tableId },
        )} />
      ) : (
        <>
          <TableSection doc={doc} table={table} onChange={onChange} onSelect={onSelect} onTrash={toTrash} />
          {column ? (
            <ColumnSection
              doc={doc}
              column={column}
              onChange={onChange}
              onStartLink={onStartLink}
              onTrash={toTrash}
              onClear={() => onSelect({ kind: 'table', tableId: table.id })}
            />
          ) : null}
          <NotesSection
            key={column ? `${table.id}:${column.id}` : table.id}
            doc={doc}
            table={table}
            column={column}
            promptCtx={promptCtx}
            onChange={onChange}
            onTrash={toTrash}
          />
        </>
      )}
    </div>
  );
}
