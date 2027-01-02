// 命名空间表单弹窗（任务 #96，参照 nx-kv NsFormModal）：新建 / 重命名共用一份表单。
// 收进页内 .mask/.dialog（与 DialogHost 同规格），不调用浏览器原生 prompt。
import { useState } from 'react';

export interface NsFormState {
  /** 空 = 新建；否则为要重命名的空间 id */
  id: string;
  name: string;
}

export interface NsFormProps {
  form: NsFormState;
  onClose: () => void;
  onSave: (id: string, name: string) => Promise<void> | void;
}

export default function NsForm({ form, onClose, onSave }: NsFormProps) {
  const [name, setName] = useState(form.name);
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    const clean = name.trim();
    if (!clean || busy) return;
    setBusy(true);
    try { await onSave(form.id, clean); } finally { setBusy(false); }
  };
  return (
    <div className="mask" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="dialog ns-form" role="dialog" aria-modal="true" aria-label={form.id ? '重命名命名空间' : '新建命名空间'}>
        <div className="dialog-title">
          <span className="grow nowrap">{form.id ? '重命名命名空间' : '新建命名空间'}</span>
          <button type="button" className="btn small ghost" onClick={onClose}>关闭</button>
        </div>
        <div className="dialog-body">
          <div className="form-field">
            <label htmlFor="ns-form-name">名称</label>
            <input
              id="ns-form-name"
              value={name}
              maxLength={60}
              spellCheck={false}
              placeholder="如 工作 / 自研 / 临时"
              autoFocus
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') onClose();
                else if (e.key === 'Enter') void submit();
              }}
            />
          </div>
        </div>
        <div className="dialog-foot">
          <button type="button" className="btn ghost" onClick={onClose}>取消</button>
          <button type="button" className="btn" disabled={!name.trim() || busy} onClick={() => void submit()}>
            {form.id ? '保存' : '新建空间'}
          </button>
        </div>
      </div>
    </div>
  );
}
