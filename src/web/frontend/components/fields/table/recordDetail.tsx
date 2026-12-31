// 记录详情（I 节）：一条记录按字段纵向列出的「列视图」——与主表同一份数据（I6 双向同步），
// 控件复用主表的 CellInput（值可编辑，即时保存，同 I8 的「行内编辑即时保存」口径）。
// 版式照飞书记录详情（任务 #210）：每个字段 = 一行「类型图标 + 列名」小标签，值在下方单列排开。
import { Icon } from '../../../asset/icon/index.tsx';
import { CellInput, ColumnIcon, fillClassOf } from './ui.tsx';
import { formatCellValue } from '../../../../../shared/fields/table/index.ts';
const uiText = (col: any, value: unknown) => formatCellValue(col && col.unit ? { ...col, unit: '' } : col, value);

export interface RecordDetailProps {
  table: any;
  columns: any[];
  rowIndex: number | null;
  colors: Record<string, Record<string, string>>;
  mask: boolean;
  onCell: (rowIndex: number, key: string, value: any) => void;
  onAddOption: (rowIndex: number, key: string, option: string) => void;
  onAddField: () => void;
  onClose?: () => void;
}

function emptyHintOf(col: any): string {
  if (col.type === 'select' || col.type === 'tags') return '请选择选项';
  if (col.type === 'date' || col.type === 'month') return '年-月-日';
  if (col.type === 'number') return '请输入数字';
  return '请输入内容';
}

export function RecordDetail({ table, columns, rowIndex, colors, mask, onCell, onAddOption, onAddField }: RecordDetailProps) {
  const row = rowIndex !== null && rowIndex >= 0 && rowIndex < table.rows.length ? table.rows[rowIndex] : null;
  if (!row) {
    return (
      <div className="tbl-rec" data-tbl-record="">
        <div className="tbl-empty hint">还没有记录。先在最下面的「新建一行」或工具条的「＋ 添加记录」加一条。</div>
        <div className="tbl-rec-foot">
          <button type="button" className="tbl-row tbl-addrow-btn" onClick={onAddField}>
            <Icon name="plus" size="sm" /><span className="tbl-rowlabel">新增字段</span>
          </button>
        </div>
      </div>
    );
  }
  return (
    <div className="tbl-rec" data-tbl-record="">
      <div className="tbl-recrows" role="list" aria-label="记录字段">
        {columns.map((c) => {
          const err = row.errors?.[c.key];
          const fill = fillClassOf(c, row.values?.[c.key], colors);
          return (
            <div key={c.key} className={`tbl-recrow${fill}`} data-tbl-recfield={c.key}>
              <div className="tbl-reclabel">
                <ColumnIcon col={c} />
                <span className="nowrap" title={c.hint || (c.computed ? `计算列：${c.formula}` : c.label)}>{c.label}</span>
                {c.sensitive ? <span className="tf-badge bad" title="这一列的值密文落盘">密</span> : null}
              </div>
              <div className={`tbl-recval${err ? ' has-err' : ''}`} title={err || ''}>
                {c.computed ? (
                  <span className={err ? 'tf-err' : 'tbl-reccalc'}>{err ? '#错误' : (uiText(c, row.values?.[c.key]) || '—')}</span>
                ) : (
                  <CellInput
                    col={c}
                    value={row.raw?.[c.key]}
                    mask={mask}
                    cellRef={`rec:${c.key}`}
                    onPatch={(v) => onCell(row.index, c.key, v)}
                    colorMap={colors?.[c.key]}
                    onCreateOption={(label) => onAddOption(row.index, c.key, label)}
                    emptyText={emptyHintOf(c)}
                    placeholder={emptyHintOf(c)}
                  />
                )}
              </div>
            </div>
          );
        })}
      </div>
      <div className="tbl-rec-foot">
        <button type="button" className="tbl-row tbl-addrow-btn" data-tbl-rec-addfield="" onClick={onAddField}>
          <Icon name="plus" size="sm" /><span className="tbl-rowlabel">新增字段</span>
        </button>
      </div>
    </div>
  );
}
