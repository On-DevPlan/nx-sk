// 命名空间管理弹窗（任务 #96，参照 nx-kv NsManageModal）：
// 搜索过滤、重命名、删除（条目迁回默认空间）、新建、切换聚焦；内置默认空间受保护。
import { useState } from 'react';
import type { Namespace } from '../../../../shared/model.ts';

export interface NsManageProps {
  namespaces: Array<Namespace & { count?: number }>;
  focusNs: string;
  onClose: () => void;
  onFocus: (id: string) => void;
  onEditName: (ns: Namespace) => void;
  onRemove: (ns: Namespace & { count?: number }) => void;
  onNew: () => void;
}

export default function NsManage({ namespaces, focusNs, onClose, onFocus, onEditName, onRemove, onNew }: NsManageProps) {
  const [filter, setFilter] = useState('');
  const q = filter.trim().toLowerCase();
  const list = Array.isArray(namespaces) ? namespaces : [];
  const shown = q ? list.filter((n) => n.name.toLowerCase().includes(q) || n.id.toLowerCase().includes(q)) : list;

  return (
    <div className="mask" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="dialog ns-manage" role="dialog" aria-modal="true" aria-label="管理命名空间">
        <div className="dialog-title">
          <span className="grow nowrap">管理命名空间</span>
          <button type="button" className="btn small ghost" onClick={onClose}>关闭</button>
        </div>
        <div className="dialog-body">
          <label className="ns-manage-search">
            <input
              value={filter}
              placeholder="搜索命名空间…"
              aria-label="搜索命名空间"
              autoFocus
              onChange={(e) => setFilter(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Escape') setFilter(''); }}
            />
          </label>
          <div className="ns-manage-list">
            {shown.length ? shown.map((n) => (
              <div key={n.id} className={'ns-manage-row' + (n.id === focusNs ? ' is-on' : '')} data-ns-id={n.id}>
                <button
                  type="button"
                  className="ns-manage-name"
                  title="切换到这个命名空间"
                  onClick={() => { onFocus(n.id); onClose(); }}
                >
                  {n.name}
                  <span className="ns-manage-count">{n.count ?? 0} 项</span>
                </button>
                <span className="ns-manage-acts">
                  {n.builtin ? (
                    <span className="ns-manage-builtin-tag" title="内置默认空间，不可重命名或删除">内置</span>
                  ) : (
                    <>
                      <button type="button" className="ns-manage-act" title="重命名" aria-label={`重命名「${n.name}」`}
                        onClick={() => { onClose(); onEditName(n); }}>改名</button>
                      <button type="button" className="ns-manage-act is-danger" title="删除（条目迁回默认空间）"
                        aria-label={`删除「${n.name}」`}
                        onClick={() => { onClose(); onRemove(n); }}>删除</button>
                    </>
                  )}
                </span>
              </div>
            )) : <div className="hint pad">{q ? '没有匹配的命名空间' : '还没有命名空间'}</div>}
          </div>
        </div>
        <div className="dialog-foot">
          <button type="button" className="btn ghost" onClick={onClose}>关闭</button>
          <button type="button" className="btn" onClick={() => { onClose(); onNew(); }}>＋ 新建命名空间</button>
        </div>
      </div>
    </div>
  );
}
