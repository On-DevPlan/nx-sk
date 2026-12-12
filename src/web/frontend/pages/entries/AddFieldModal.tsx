import { InfoDot, Modal } from '../../components/ui/index.tsx';
import type { FieldType } from '../../../../shared/fields/types.ts';

/**
 * 「添加扩展字段」弹窗（条目内字段扩展正门）。纯展示，表单值由容器持有。
 *
 * v16：用户只给**名称**（这一格是什么意思）；字段 id 是系统生成的哈希，这里不出现。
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
  groups: Array<{ id: string; title: string }>;
  /** 可添加的类型（已按能力表 addable 过滤；内置资料袋不在其中）。 */
  fieldTypes: FieldType[] | undefined;
  fieldTypeLabels: Record<FieldType, string> | undefined;
  onChange: (next: { name: string; type: string; group: string; value: string }) => void;
  onClose: () => void;
  onCancel: () => void;
  onSubmit: () => void;
}) {
  return (
    <>
      {af ? (
        <Modal
          title={`添加扩展字段 · ${entryTitle}`}
          onClose={onClose}
          footer={(
            <>
              <button className="btn ghost" onClick={onCancel} disabled={afBusy}>取消</button>
              <button className="btn" onClick={onSubmit} disabled={afBusy || !af.name.trim()}>
                {afBusy ? '添加中…' : '添加'}
              </button>
            </>
          )}
        >
          <div className="stack">
            <div className="rowgap">
              <span>字段只加在<b>这一条条目</b>上</span>
              <InfoDot text="凭据样的字段（密码 / 令牌 / 密钥）落盘即密文。" />
            </div>
            <div className="grid">
              <div className="field">
                <div className="flabel"><span>名称</span><span className="fkey" title="这一格是什么意思">这一格是什么意思</span></div>
                <div className="fctrl">
                  <input
                    value={af.name}
                    autoFocus
                    onChange={(e) => onChange({ ...af, name: e.target.value })}
                    onKeyDown={(e) => { if (e.key === 'Enter') onSubmit(); }}
                    placeholder="例如 预算（万元）"
                  />
                </div>
              </div>
              <div className="field">
                <div className="flabel"><span>类型</span></div>
                <div className="fctrl">
                  <select value={af.type} onChange={(e) => onChange({ ...af, type: e.target.value })}>
                    {(fieldTypes || []).map((t) => (
                      <option key={t} value={t}>{fieldTypeLabels?.[t] || t}</option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="field">
                <div className="flabel"><span>分组</span><span className="fkey" title="块在页面里的位置">块在页面里的位置</span></div>
                <div className="fctrl">
                  <select value={af.group} onChange={(e) => onChange({ ...af, group: e.target.value })}>
                    <option value="">正文（不归组）</option>
                    {groups.map((g) => <option key={g.id} value={g.id}>{g.title}</option>)}
                  </select>
                </div>
              </div>
              <div className="field">
                <div className="flabel"><span>初值</span><span className="fkey" title="可留空，建完再填">可留空，建完再填</span></div>
                <div className="fctrl">
                  <input
                    value={af.value}
                    onChange={(e) => onChange({ ...af, value: e.target.value })}
                    onKeyDown={(e) => { if (e.key === 'Enter') onSubmit(); }}
                    placeholder="顺手给个值（选填）"
                  />
                </div>
              </div>
            </div>
          </div>
        </Modal>
      ) : null}
    </>
  );
}
