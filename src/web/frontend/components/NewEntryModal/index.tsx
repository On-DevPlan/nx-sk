// 新建条目的统一入口：名称 + 父级上下文 + 可选「从现有条目复制结构」。
//
// v15 起没有条目模板：新条目可以空白，也可以复制某个现有条目的结构（不复制值）。
import { Modal } from '../ui/index.tsx';
import type { TreeNode } from '../../../../shared/tree.ts';

export interface NewEntryForm {
  /** null = 根目录；否则是父条目 id。 */
  parent: string | null;
  /** 从哪个条目复制结构；空串 = 空白条目。 */
  from: string;
  /** 条目名称。 */
  title: string;
  /** v14：创建后的呈现方式——card 卡片块 / doc 整页文档。 */
  viewMode: 'card' | 'doc';
}

export default function NewEntryModal({
  form,
  parentTitle,
  entries,
  busy,
  onChange,
  onClose,
  onSubmit,
}: {
  form: NewEntryForm | null;
  parentTitle?: string;
  entries: TreeNode[];
  busy: boolean;
  onChange: (next: NewEntryForm) => void;
  onClose: () => void;
  onSubmit: () => void;
}) {
  if (!form) return null;

  const trimmed = form.title.trim();
  const selected = form.from ? entries.find((e) => e.id === form.from) : null;

  return (
    <Modal
      title="新建条目"
      onClose={onClose}
      footer={(
        <>
          <button className="btn ghost" onClick={onClose} disabled={busy}>取消</button>
          <button className="btn" onClick={onSubmit} disabled={busy || !trimmed}>
            {busy ? '创建中…' : '创建条目'}
          </button>
        </>
      )}
    >
      <div className="stack">
        <div className="hint">
          {parentTitle
            ? <>建在「<b>{parentTitle}</b>」下：父条目只决定目录位置。</>
            : '建在根目录。默认空白；需要现成结构时，从下面选一条现有条目复制。'}
        </div>
        <div className="grid">
          <div className="field">
            <div className="flabel"><span>从现有条目复制结构</span><span className="fkey">只复制结构，不复制值</span></div>
            <div className="fctrl">
              <select
                value={form.from}
                onChange={(e) => onChange({ ...form, from: e.target.value })}
                disabled={busy}
              >
                <option value="">空白条目（不复制结构）</option>
                {entries.map((e) => (
                  <option key={e.id} value={e.id}>{e.title || '（无标题）'}（{e.id}）</option>
                ))}
              </select>
            </div>
          </div>
          <div className="field">
            <div className="flabel"><span>呈现方式</span><span className="fkey">建完也能切换</span></div>
            <div className="fctrl">
              <select
                value={form.viewMode}
                onChange={(e) => onChange({ ...form, viewMode: e.target.value === 'doc' ? 'doc' : 'card' })}
                disabled={busy}
              >
                <option value="card">卡片块（字段各自一块，带标题）</option>
                <option value="doc">整页文档（像一篇文档，无字段名与边框）</option>
              </select>
            </div>
          </div>
          <div className="field">
            <div className="flabel"><span>名称</span><span className="fkey">条目名称</span></div>
            <div className="fctrl">
              <input
                value={form.title}
                onChange={(e) => onChange({ ...form, title: e.target.value })}
                onKeyDown={(e) => { if (e.key === 'Enter') onSubmit(); }}
                placeholder="例如 我的条目"
                autoFocus
                disabled={busy}
              />
            </div>
          </div>
        </div>
        <div className="hint">
          {selected
            ? <>将复制「<b>{selected.title}</b>」的全部结构行（字段/容器与顺序），值保持空白。</>
            : '空白条目只带一个内置「原始资料」袋，建完可以在条目里按需添加字段。'}
          {' '}文档模式不显示字段名与边框，适合把一条内容当成连续的一篇来写。
        </div>
      </div>
    </Modal>
  );
}