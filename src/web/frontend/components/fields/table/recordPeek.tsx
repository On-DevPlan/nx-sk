// 记录详情的 Peek 外壳装配（I 节）：把 Peek（侧边 / 居中 / 整页）+ 记录列视图拼在一起。
// 从 index.tsx 拆出（K3 单文件 < 600 行）。
import { Peek } from '../../peek/index.tsx';
import type { PeekMode } from '../../peek/index.tsx';
import { peekHash } from '../../peek/route.ts';
import { RecordDetail } from './recordDetail.tsx';

export interface RecordPeekProps {
  label: string;
  recTitle: string;
  recordIdx: number | null;
  rowCount: number;
  entryId: string;
  entryTitle: string;
  defKey: string;
  defLabel: string;
  defSensitive: boolean;
  value: unknown;
  mode: PeekMode;
  onMode: (mode: PeekMode) => void;
  onClose: () => void;
  table: any;
  columns: any[];
  colors: Record<string, Record<string, string>>;
  mask: boolean;
  onCell: (rowIndex: number, key: string, value: any) => void;
  onAddOption: (rowIndex: number, key: string, option: string) => void;
  onAddField: () => void;
}

export function RecordPeek(props: RecordPeekProps) {
  const {
    label, recTitle, recordIdx, rowCount, entryId, entryTitle, defKey, defLabel, defSensitive, value,
    mode, onMode, onClose, table, columns, colors, mask, onCell, onAddOption, onAddField,
  } = props;
  return (
    <Peek
      ariaLabel={`${label} 记录详情`}
      title={recTitle}
      subtitle={`记录 ${recordIdx !== null ? recordIdx + 1 : '—'} / ${rowCount}`}
      entryTitle={entryTitle}
      fieldCopy={{
        def: { key: defKey, label: defLabel, type: 'table', sensitive: defSensitive } as any,
        entryId,
        entryTitle,
        value,
      }}
      mode={mode}
      onMode={onMode}
      onClose={onClose}
      className="tbl-peek"
      persistKey="table"
      sideWeight={50}
      defaultMode="side"
      newTabHref={entryId ? peekHash(entryId, defKey) : undefined}
    >
      <RecordDetail
        table={table}
        columns={columns}
        rowIndex={recordIdx}
        colors={colors}
        mask={mask}
        onCell={onCell}
        onAddOption={onAddOption}
        onAddField={onAddField}
      />
    </Peek>
  );
}
