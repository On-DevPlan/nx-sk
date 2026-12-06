// 并列容器（row）的列与**比例拽线**（设计 §三）。
//
// 一条竖向热区夹在相邻两列之间：按下拖动只改这两列的 ratios，**两者之和不变**；
// 双击 = 这两列等分。用**指针事件**（不是 HTML5 DnD），所以触屏也能拖；
// 拖动中只改本地预览，**松手才落盘**（`onCommit` → block-set --ratios）。
//
// 列宽用 flex-grow 表达（`flex: <ratio> 1 0%`），最小 12% 由这里夹住，
// 服务端 setBlock 还会再夹一次（两处同一口径）。
import { useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';

const MIN = 0.12;

export interface RowColumnItem {
  key: string;
  node: ReactNode;
}

export default function RowColumns({
  ratios, onCommit, items,
}: { ratios: number[]; onCommit: (next: number[]) => void; items: RowColumnItem[] }) {
  const wrap = useRef<HTMLDivElement>(null);
  const [preview, setPreview] = useState<number[] | null>(null);
  const drag = useRef<{ i: number; startX: number; base: number[]; width: number } | null>(null);

  // 比例表可能比列数短（老数据 / 刚加了一列）：缺的按等分补齐，避免 flex 拿到 undefined。
  const norm = ((): number[] => {
    const n = Math.max(1, items.length);
    const src = preview && preview.length === n ? preview : ratios;
    if (Array.isArray(src) && src.length === n) return src;
    return new Array(n).fill(1 / n);
  })();
  const shown = preview && preview.length === items.length ? preview : norm;

  const down = (i: number) => (e: ReactPointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const width = wrap.current?.getBoundingClientRect().width || 1;
    drag.current = { i, startX: e.clientX, base: [...shown], width };
  };
  const move = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    const delta = (e.clientX - d.startX) / d.width;
    const a = d.base[d.i];
    const b = d.base[d.i + 1];
    const total = a + b;
    const next = [...d.base];
    const na = Math.min(total - MIN, Math.max(MIN, a + delta));
    next[d.i] = Math.round(na * 10000) / 10000;
    next[d.i + 1] = Math.round((total - na) * 10000) / 10000;
    setPreview(next);
  };
  const up = () => {
    const d = drag.current;
    drag.current = null;
    const next = preview;
    setPreview(null);
    if (d && next) onCommit(next);
  };
  const equalize = (i: number) => {
    const a = shown[i];
    const b = shown[i + 1];
    if (!Number.isFinite(a) || !Number.isFinite(b)) return;
    const next = [...shown];
    next[i] = (a + b) / 2;
    next[i + 1] = (a + b) / 2;
    onCommit(next);
  };

  return (
    <div className="panel-cols-inner" ref={wrap}>
      {items.map((item, i) => (
        <div key={item.key} className="panel-col" style={{ flexGrow: String(shown[i] ?? 1 / items.length) }}>
          {item.node}
          {i < items.length - 1 ? (
            <div
              className="ratio-handle"
              role="separator"
              aria-orientation="vertical"
              aria-label="拖动调整两列宽度，双击等分"
              onPointerDown={down(i)}
              onPointerMove={move}
              onPointerUp={up}
              onPointerCancel={up}
              onDoubleClick={() => equalize(i)}
            />
          ) : null}
        </div>
      ))}
    </div>
  );
}
