import { InfoDot, Modal } from '../../components/ui/index.tsx';
import FilterPicker from '../../components/filterPicker/index.tsx';
import type { PickerItem } from '../../components/filterPicker/index.tsx';
import { FieldTypeIcon } from '../../asset/icon/fieldType/index.tsx';
import type { FieldType } from '../../../../shared/fields/types.ts';

/** 归属容器的选项（平铺区不是组，不在其中）。 */
export interface FieldGroupOption {
  id: string;
  title: string;
}

/**
 * 「添加扩展字段」弹窗（条目内字段扩展正门）。纯展示，表单值由容器持有。
 *
 * v16：用户只给**名称**（这一格是什么意思）；字段 id 是系统生成的哈希，这里不出现。
 *
 * 任务 #156（用户原话「没filter」）：类型原先是一枚原生 `<select>`，20 多种类型挤在
 * 一条系统下拉里，既没有 filter、也看不出类型之间长什么样。现在：
 *   · 类型走 `FilterPicker`——顶部 filter、中间一列带 SVG 字形的类型、最后一行是「添加」；
 *   · 分组同一个组件（组一多同样找不着），「正文（不归组）」是列表第一项；
 *   · 两块上下叠、各自的内层列表有上限高度（取行高的整数倍，不会切断半行）——
 *     弹窗不会被两条长列表撑到屏幕外。
 *   · 名称 / 初值补上 aria-label：测试与读屏都按名字定位，不再数第几个 input。
 *   · 常驻小字说明收进 InfoDot（全站口径：解释不进主界面）。
 */
export default function AddFieldModal({
  af,
  afBusy,
  entryTitle,
  groups,
  fieldTypes,
  fieldTypeLabels,
  onChange,
  onClose,
  onCancel,
  onSubmit,
}: {
  af: { name: string; type: string; group: string; value: string } | null;
  afBusy: boolean;
  entryTitle: string;
  /** 可选的归属容器（组；含嵌套组）。平铺区不是组，不在选项里。 */
  groups: FieldGroupOption[];
  /** 可添加的类型（已按能力表 addable 过滤；内置资料袋不在其中）。 */
  fieldTypes: FieldType[] | undefined;
  fieldTypeLabels: Record<FieldType, string> | undefined;
  onChange: (next: { name: string; type: string; group: string; value: string }) => void;
  onClose: () => void;
  onCancel: () => void;
  onSubmit: () => void;
}) {
  if (!af) return null;

  const typeItems: PickerItem[] = (fieldTypes || []).map((t) => ({
    key: t,
    label: fieldTypeLabels?.[t] || t,
    icon: <FieldTypeIcon type={t} size="sm" />,
    // 英文 id 也能搜到：排查 / 写脚本的人按 `md`、`table` 找得快。
    keywords: t,
  }));
  const groupItems: PickerItem[] = [
    { key: '', label: '正文（不归组）' },
    ...groups.map((g) => ({ key: g.id, label: g.title })),
  ];
  const pickedTypeLabel = fieldTypeLabels?.[af.type as FieldType] || af.type;
  const canSubmit = !afBusy && !!af.name.trim();

  return (
    <Modal
      title={`添加扩展字段 · ${entryTitle}`}
      className="dialog--add-field"
      onClose={onClose}
      footer={(
        <>
          <button className="btn ghost" onClick={onCancel} disabled={afBusy}>取消</button>
          <button className="btn" onClick={onSubmit} disabled={!canSubmit}>
            {afBusy ? '添加中…' : '添加'}
          </button>
        </>
      )}
    >
      <div className="stack">
        <div className="grid add-field-grid">
          <div className="field">
            <div className="flabel">
              <span>名称</span>
              <InfoDot text="这一格是什么意思。字段只加在当前这一条条目上；凭据样的字段（密码 / 令牌 / 密钥）落盘即密文。" />
            </div>
            <div className="fctrl">
              <input
                value={af.name}
                autoFocus
                aria-label="名称"
                onChange={(e) => onChange({ ...af, name: e.target.value })}
                onKeyDown={(e) => { if (e.key === 'Enter' && canSubmit) onSubmit(); }}
                placeholder="例如 预算（万元）"
              />
            </div>
          </div>
          <div className="field">
            <div className="flabel"><span>初值</span></div>
            <div className="fctrl">
              <input
                value={af.value}
                aria-label="初值"
                onChange={(e) => onChange({ ...af, value: e.target.value })}
                onKeyDown={(e) => { if (e.key === 'Enter' && canSubmit) onSubmit(); }}
                placeholder="可留空，建完再填"
              />
            </div>
          </div>
        </div>

        <div className="add-field-pickers">
          {/* 类型：filter + 带字形的列表 + 最后一行「添加」。当前类型同时标在标题上，
              列表里那一行再打勾——两处说的是同一件事，不靠占位文字解释。 */}
          <div className="field add-field-block add-field-block--type">
            <div className="flabel">
              <span>类型</span>
              <span className="fkey" title="当前选中的类型">{pickedTypeLabel}</span>
            </div>
            <div className="fctrl">
              <FilterPicker
                items={typeItems}
                value={af.type}
                ariaLabel="筛选字段类型"
                placeholder="筛选字段类型…"
                emptyText="没有匹配的类型"
                onPick={(key) => onChange({ ...af, type: key })}
                action={{
                  label: afBusy ? '添加中…' : `添加「${af.name.trim() || '未命名'}」`,
                  disabled: !canSubmit,
                  title: canSubmit ? '用选中的类型创建字段' : '先填名称',
                  onClick: onSubmit,
                }}
              />
            </div>
          </div>

          {/* 分组：与类型同一个列表组件（组一多也要能搜）。组少时不显示 filter。 */}
          <div className="field add-field-block add-field-block--group">
            <div className="flabel"><span>分组</span></div>
            <div className="fctrl">
              <FilterPicker
                items={groupItems}
                value={af.group}
                ariaLabel="筛选分组"
                placeholder="筛选分组…"
                emptyText="还没有分组"
                filterMin={6}
                onPick={(key) => onChange({ ...af, group: key })}
              />
            </div>
          </div>
        </div>
      </div>
    </Modal>
  );
}
