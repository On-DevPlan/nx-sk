import { useEffect, useMemo, useState } from 'react';
import { Modal } from '../../components/ui/index.tsx';

/** 一个可选的字段：key + 显示名 + 现在所属的分组（用于在列表里说明它从哪来）。 */
export interface GroupFieldOption {
  key: string;
  label: string;
  hint: string;
  /** 现在在哪个分组里（null = 根上）；用来提示「勾了会从那儿挪过来」。 */
  fromTitle: string | null;
}

/**
 * 「新建分组 / 往分组里加字段」弹窗。
 *
 * 分组只是范围标记，不装内容——所以这里不做「把剩下字段全包进去」，
 * 只给一份可搜索的字段清单，勾哪几个就挪哪几个进来；一个都不勾就是一个空分组。
 * 纯展示：勾选结果由容器持有。
 */
export default function GroupFieldsModal({
  open,
  groupTitle,
  options,
  busy,
  onClose,
  onSubmit,
}: {
  open: boolean;
  groupTitle: string;
  options: GroupFieldOption[];
  busy: boolean;
  onClose: () => void;
  /** 把勾中的字段挪进这个分组。 */
  onSubmit: (keys: string[]) => void;
}) {
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  // 每次打开都从零开始：否则上一次的勾选会留在列表里，用户以为「没选」其实选过了。
  useEffect(() => {
    if (open) { setQuery(''); setPicked([]); }
  }, [open]);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter((o) => `${o.label} ${o.key} ${o.hint}`.toLowerCase().includes(q));
  }, [options, query]);
  if (!open) return null;
  const toggle = (key: string) => {
    setPicked((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]));
  };
  return (
    <Modal
      title={`${groupTitle} · 选字段`}
      onClose={onClose}
      footer={(
        <>
          <span className="hint grow">{picked.length ? `已选 ${picked.length} 个` : '一个都不选 = 空分组'}</span>
          <button className="btn ghost" onClick={onClose} disabled={busy}>取消</button>
          <button className="btn" onClick={() => onSubmit(picked)} disabled={busy}>
            {busy ? '处理中…' : (picked.length ? `移入 ${picked.length} 个字段` : '建空分组')}
          </button>
        </>
      )}
    >
      <div className="stack">
        <div className="hint">勾中的字段会移进这个分组（从原来位置挪走，值不动）；不勾就是空分组，之后随时能再往里加。</div>
        <input
          value={query}
          autoFocus
          onChange={(e) => setQuery(e.target.value)}
          placeholder="搜索字段（名字 / key / 描述）"
          aria-label="搜索字段"
        />
        <div className="group-field-list">
          {shown.length ? shown.map((o) => (
            <label key={o.key} className={`group-field-row${picked.includes(o.key) ? ' on' : ''}`}>
              <input type="checkbox" checked={picked.includes(o.key)} onChange={() => toggle(o.key)} />
              <span className="group-field-name nowrap">{o.label}</span>
              {o.hint ? <span className="group-field-hint nowrap">{o.hint}</span> : null}
              {o.fromTitle ? <span className="tag">从「{o.fromTitle}」挪来</span> : null}
            </label>
          )) : <div className="hint pad">没有匹配的字段</div>}
        </div>
      </div>
    </Modal>
  );
}
