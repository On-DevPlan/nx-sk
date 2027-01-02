// 命名空间管理弹窗（任务 #96，参照 nx-kv NsManageModal；#99 改口径）：
// 搜索过滤、重命名、删除、新建、切换聚焦；内置默认空间受保护。
//
// #99：命名空间是**成员关系**而不是唯一归属，所以这个弹窗多了一件事——
// **成员管理**：对某个空间能把一条条目加进来（从默认空间的全集里挑），
// 也能把一条条目移出去。两种操作都只改「成员身份」，**条目本身绝不因此消失**
// （移出后它仍在默认空间里可见）。默认空间收纳全部条目，没有可减的成员。
import { useState } from 'react';
import type { Namespace } from '../../../../shared/model.ts';

export interface NsEntryLite {
  id: string;
  title: string;
  /** 条目所属的空间成员列表（默认空间恒含）。 */
  namespaceIds: string[];
}

export interface NsManageProps {
  namespaces: Array<Namespace & { count?: number }>;
  focusNs: string;
  /** 全库条目——成员清单与「加入条目」的候选来源。 */
  entries: NsEntryLite[];
  onClose: () => void;
  onFocus: (id: string) => void;
  onEditName: (ns: Namespace) => void;
  onRemove: (ns: Namespace & { count?: number }) => void;
  onNew: () => void;
  /** 把一条条目加入某个空间。 */
  onAddMember: (nsId: string, entryId: string, nsName: string) => void;
  /** 把一条条目移出某个空间（条目本身不删）。 */
  onRemoveMember: (nsId: string, entryId: string, nsName: string) => void;
}

export default function NsManage({
  namespaces, focusNs, entries, onClose, onFocus, onEditName, onRemove, onNew, onAddMember, onRemoveMember,
}: NsManageProps) {
  const [filter, setFilter] = useState('');
  const [openRow, setOpenRow] = useState<string | null>(null);
  const [adding, setAdding] = useState<string | null>(null);
  const [entryQ, setEntryQ] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const q = filter.trim().toLowerCase();
  const list = Array.isArray(namespaces) ? namespaces : [];
  const shown = q ? list.filter((n) => n.name.toLowerCase().includes(q) || n.id.toLowerCase().includes(q)) : list;
  const all = Array.isArray(entries) ? entries : [];

  const membersOf = (nsId: string) => all.filter((e) => (e.namespaceIds || []).includes(nsId));
  const candidatesOf = (nsId: string) => {
    const eq = entryQ.trim().toLowerCase();
    const pool = all.filter((e) => !(e.namespaceIds || []).includes(nsId));
    return eq ? pool.filter((e) => (e.title || '').toLowerCase().includes(eq)) : pool;
  };
  const togglePick = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));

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
            {shown.length ? shown.map((n) => {
              const members = membersOf(n.id);
              return (
                <div className="ns-manage-block" key={n.id} data-ns-block={n.id}>
                  <div className={'ns-manage-row' + (n.id === focusNs ? ' is-on' : '')} data-ns-id={n.id}>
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
                      <button
                        type="button"
                        className="ns-manage-act"
                        data-testid="ns-manage-members-toggle"
                        title={n.builtin ? '默认空间收纳全部条目' : '查看 / 管理这个空间的成员条目'}
                        aria-label={`成员「${n.name}」`}
                        onClick={() => { setOpenRow(openRow === n.id ? null : n.id); setAdding(null); setPicked([]); }}
                      >成员</button>
                      {n.builtin ? (
                        <span className="ns-manage-builtin-tag" title="内置默认空间，不可重命名或删除">内置</span>
                      ) : (
                        <>
                          <button type="button" className="ns-manage-act" title="重命名" aria-label={`重命名「${n.name}」`}
                            onClick={() => { onClose(); onEditName(n); }}>改名</button>
                          <button type="button" className="ns-manage-act is-danger" title="删除（只删成员行，条目本身不删）"
                            aria-label={`删除「${n.name}」`}
                            onClick={() => { onClose(); onRemove(n); }}>删除</button>
                        </>
                      )}
                    </span>
                  </div>
                  {openRow === n.id ? (
                    <div className="ns-manage-members" data-testid="ns-manage-members" data-ns-id={n.id}>
                      {n.builtin ? (
                        <div className="hint pad">默认空间收纳全部条目（{n.count ?? 0} 条）——它是全集视图，没有可移出的成员。</div>
                      ) : (
                        <>
                          {members.length ? members.map((e) => (
                            <div className="ns-manage-member" key={e.id} data-testid="ns-manage-member" data-entry-id={e.id}>
                              <span className="ns-manage-member-title">{e.title || '（无名）'}</span>
                              <button
                                type="button"
                                className="ns-manage-act is-danger"
                                data-testid="ns-manage-member-remove"
                                title="移出这个空间（条目本身不删，仍在默认空间）"
                                aria-label={`把「${e.title || e.id}」移出「${n.name}」`}
                                onClick={() => onRemoveMember(n.id, e.id, n.name)}
                              >移出</button>
                            </div>
                          )) : <div className="hint pad">这个空间还没有成员条目。</div>}
                          {adding === n.id ? (
                            <div className="ns-manage-add">
                              <input
                                value={entryQ}
                                placeholder="筛选条目…"
                                aria-label="筛选待加入的条目"
                                onChange={(e) => setEntryQ(e.target.value)}
                              />
                              <div className="ns-manage-add-list">
                                {candidatesOf(n.id).map((e) => (
                                  <label className="ns-manage-add-item" key={e.id} data-testid="ns-manage-add-item" data-entry-id={e.id}>
                                    <input
                                      type="checkbox"
                                      checked={picked.includes(e.id)}
                                      onChange={() => togglePick(e.id)}
                                    />
                                    <span>{e.title || '（无名）'}</span>
                                  </label>
                                ))}
                                {!candidatesOf(n.id).length ? <div className="hint pad">没有可加入的条目。</div> : null}
                              </div>
                              <div className="ns-manage-add-foot">
                                <button
                                  type="button"
                                  className="ns-manage-act"
                                  data-testid="ns-manage-add-confirm"
                                  disabled={!picked.length}
                                  onClick={() => {
                                    picked.forEach((id) => onAddMember(n.id, id, n.name));
                                    setPicked([]);
                                    setAdding(null);
                                  }}
                                >加入 {picked.length} 条</button>
                                <button type="button" className="ns-manage-act" onClick={() => { setPicked([]); setAdding(null); }}>取消</button>
                              </div>
                            </div>
                          ) : (
                            <button
                              type="button"
                              className="ns-manage-act ns-manage-add-open"
                              data-testid="ns-manage-add-open"
                              title="从默认空间的全集里挑条目加进这个空间"
                              onClick={() => { setAdding(n.id); setPicked([]); setEntryQ(''); }}
                            >＋ 加入条目</button>
                          )}
                        </>
                      )}
                    </div>
                  ) : null}
                </div>
              );
            }) : <div className="hint pad">{q ? '没有匹配的命名空间' : '还没有命名空间'}</div>}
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
