// quick（快速响应）的**历史区**：一个列表，带 filter、展开/收起、拖拽换序、每行的图标操作。
//
// 口径（任务 #111 的 UI 规范，逐条对着做）：
//   · 列表**必须有 filter** —— 关键词（输入/输出/模型）+ 状态（成功/失败）。
//   · 列表的**最后一个元素是「添加这个元素」**（＋ 新一轮），中间才是列表本体。
//   · 列表项的操作走 **SVG 图标**（复制 / 删除），悬浮有反馈、点击有动作；
//     图标全站只有一个出处：asset/icon（不在这里另画图标）。
//   · 可撤销的操作**不反复确认**：删除直接做，给一条带「撤回」的提示。
//   · 展示入口的列表**可拖拽**，并且给**拖拽手柄**（grip）。
//   · 区域只用**边框线条**体现，不做卡片立体效果、不铺色块。
//
// 换序落盘口径：拖拽换的是 `turns` 数组的顺序（值里的历史），经面板的 onTurnsChange
// 走同一条落盘链（与「完成一轮」同一入口），所以换完刷新还在。
import { useEffect, useMemo, useRef, useState } from 'react';
import type { QuickTurn } from '../../../../../../shared/fields/types.ts';
import { Icon } from '../../../../asset/icon/index.tsx';
import { useStore } from '../../../../store.tsx';

type StatusFilter = 'all' | 'done' | 'error';

const FILTERS: Array<{ id: StatusFilter; label: string }> = [
  { id: 'all', label: '全部' },
  { id: 'done', label: '成功' },
  { id: 'error', label: '失败' },
];

/** 复制一段文字：剪贴板不可用时不让整条列表崩掉。 */
async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export default function QuickHistory({
  turns,
  onLoad,
  onTurnsChange,
  onNewTurn,
  focus,
}: {
  turns: QuickTurn[];
  /** 点一条：把这一轮载回左栏。 */
  onLoad: (t: QuickTurn) => void;
  /** 删除 / 换序后把新的 turns 交上去（面板负责落盘）。 */
  onTurnsChange: (turns: QuickTurn[]) => void;
  /** 列表最后一个元素：加一轮新的。 */
  onNewTurn: () => void;
  /** 用户评审 N20：从「已存为第 N 轮 · 查看」跳过来时展开并滚到这一轮（tick 让同一条也能重复触发）。 */
  focus?: { id: string; tick: number } | null;
}) {
  const { toast } = useStore();
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<StatusFilter>('all');
  /** 展开的行（显示完整的输入 / 输出，不截断）。 */
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  /** 拖拽中：正在拖的行、正在落到的行（过滤后的下标）。 */
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const [dragOver, setDragOver] = useState<number | null>(null);
  /** 最新的 turns 镜像：撤回时按「当前」的状态还原，不按删除那一刻的快照。 */
  const turnsRef = useRef(turns);
  turnsRef.current = turns;

  useEffect(() => {
    if (!focus) return undefined;
    setExpanded((prev) => (prev[focus.id] ? prev : { ...prev, [focus.id]: true }));
    const timer = requestAnimationFrame(() => {
      document.querySelector(`.quick-turn[data-turn-id="${CSS.escape(focus.id)}"]`)
        ?.scrollIntoView({ block: 'nearest' });
    });
    return () => cancelAnimationFrame(timer);
  }, [focus]);

  // 过滤：关键词（输入 / 输出 / 错误 / 模型）+ 状态。
  const { filtered, filteredIdx } = useMemo(() => {
    const q = query.trim().toLowerCase();
    const idx: number[] = [];
    const list: QuickTurn[] = [];
    turns.forEach((t, i) => {
      if (status === 'error' && t.status !== 'error') return;
      if (status === 'done' && t.status === 'error') return;
      if (q) {
        const hay = `${t.input}\n${t.output}\n${t.error || ''}\n${t.model || ''}`.toLowerCase();
        if (!hay.includes(q)) return;
      }
      idx.push(i);
      list.push(t);
    });
    return { filtered: list, filteredIdx: idx };
  }, [turns, query, status]);

  /** 换序（在过滤后的坐标里换，再按原来的位置放回完整数组）。 */
  const move = (from: number, to: number) => {
    if (from === to || from < 0 || to < 0) return;
    const reordered = [...filtered];
    const [item] = reordered.splice(from, 1);
    reordered.splice(to, 0, item);
    const next = [...turns];
    filteredIdx.forEach((slot, i) => { next[slot] = reordered[i]; });
    onTurnsChange(next);
  };

  /** 删除一轮：可撤销 —— 不弹确认框，给一条带「撤回」的提示。 */
  const remove = (index: number) => {
    const at = filteredIdx[index];
    const turn = filtered[index];
    if (!turn || at < 0) return;
    onTurnsChange(turns.filter((_, i) => i !== at));
    toast('已删除这一轮', 'ok', {
      label: '撤回',
      run: () => {
        const back = [...turnsRef.current];
        const slot = Math.min(at, back.length);
        back.splice(slot, 0, turn);
        onTurnsChange(back);
      },
    });
  };

  const copyTurn = async (t: QuickTurn) => {
    const text = t.output || t.error || t.input;
    const ok = await copyText(text);
    toast(ok ? '已复制这一轮' : '复制失败：浏览器拒绝了剪贴板访问', ok ? 'ok' : 'bad');
  };

  const toggle = (id: string) => setExpanded((prev) => ({ ...prev, [id]: !prev[id] }));

  return (
    <div className="quick-history-body">
      {/* filter：关键词 + 状态。列表必备，不是装饰。 */}
      <div className="quick-filter">
        <span className="quick-filter-box">
          <Icon name="search" size="sm" />
          <input
            className="quick-filter-input"
            value={query}
            placeholder="过滤历史"
            onChange={(e) => setQuery(e.target.value)}
          />
          {query ? (
            <button type="button" className="quick-filter-clear" title="清空过滤" onClick={() => setQuery('')}>
              <Icon name="x" size="sm" />
            </button>
          ) : null}
        </span>
        <span className="quick-filter-chips">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              className={`quick-chip-btn${status === f.id ? ' on' : ''}`}
              onClick={() => setStatus(f.id)}
            >
              {f.label}
            </button>
          ))}
        </span>
        <span className="grow" />
        <span className="quick-count">
          {filtered.length === turns.length ? `${turns.length} 轮` : `${filtered.length} / ${turns.length} 轮`}
        </span>
      </div>

      <ol className="quick-turns">
        {filtered.map((t, i) => {
          const open = !!expanded[t.id];
          return (
            <li
              key={t.id}
              data-turn-id={t.id}
              className={[
                'quick-turn',
                t.status === 'error' ? 'bad' : '',
                t.pinned ? 'pinned' : '',
                dragFrom === i ? 'dragging' : '',
                dragOver === i && dragFrom !== null && dragFrom !== i ? 'drop' : '',
              ].filter(Boolean).join(' ')}
              draggable
              onDragStart={(e) => {
                setDragFrom(i);
                e.dataTransfer.effectAllowed = 'move';
                // Firefox 需要 setData 才会真的开始拖。
                e.dataTransfer.setData('text/plain', t.id);
              }}
              onDragOver={(e) => {
                if (dragFrom === null) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = 'move';
                setDragOver(i);
              }}
              onDragEnd={() => { setDragFrom(null); setDragOver(null); }}
              onDrop={(e) => {
                e.preventDefault();
                if (dragFrom !== null) move(dragFrom, i);
                setDragFrom(null);
                setDragOver(null);
              }}
            >
              <span className="quick-turn-grip" title="拖拽换序" aria-hidden>
                <Icon name="grip" size="sm" />
              </span>
              <button
                type="button"
                className={`quick-turn-caret${open ? ' open' : ''}`}
                title={open ? '收起' : '展开'}
                onClick={() => toggle(t.id)}
                aria-expanded={open}
              >
                <Icon name="chevron" size="sm" />
              </button>
              <button type="button" className="quick-turn-main" onClick={() => onLoad(t)} title="载回左栏">
                <span className="quick-turn-in">{t.input.trim().replace(/\s+/g, ' ') || '（空输入）'}</span>
                <span className="quick-turn-out">{t.output.trim().replace(/\s+/g, ' ') || t.error || '（无输出）'}</span>
              </button>
              {open ? (
                <div className="quick-turn-full">
                  <pre className="quick-turn-full-in">{t.input || '（空输入）'}</pre>
                  <pre className="quick-turn-full-out">{t.output || t.error || '（无输出）'}</pre>
                </div>
              ) : null}
              <span className="quick-turn-meta">
                {t.pinned ? <span className="quick-turn-pin" title="已固定为版本">已固定</span> : null}
                {t.model ? <span>{t.model}</span> : null}
                {t.finishedAt ? <span>{new Date(t.finishedAt).toLocaleTimeString('zh-CN', { hour12: false })}</span> : null}
              </span>
              <span className="quick-turn-ops">
                <button type="button" className="quick-op" title="复制这一轮" onClick={() => void copyTurn(t)}>
                  <Icon name="copy" size="sm" />
                </button>
                <button type="button" className="quick-op" title="删除这一轮（可撤回）" onClick={() => remove(i)}>
                  <Icon name="trash" size="sm" />
                </button>
              </span>
            </li>
          );
        })}
        {/* 列表的最后一个元素：添加这个元素。 */}
        <li className="quick-turn-add">
          <button type="button" className="quick-add-btn" onClick={onNewTurn}>
            <Icon name="plus" size="sm" />
            新一轮
          </button>
        </li>
      </ol>
      {turns.length && !filtered.length ? (
        <div className="quick-hint pad">没有匹配的历史轮次。</div>
      ) : null}
    </div>
  );
}
