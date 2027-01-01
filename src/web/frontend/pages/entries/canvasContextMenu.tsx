// 任务 #90：画布的右键菜单（最小可用组件，不引新依赖）。
//
// 为什么自己写：nx-sk 没有现成的菜单组件（components/ui 里只有 Dialog 一族），
// 任务也明确不许引新的顶层依赖。NX-PG 的右键菜单是 DOM 覆盖层
// （core/service/controlService/controller/concrete/ControllerContextMenu.tsx
//  → components/context-menu-content.tsx），键盘可达、Esc 关闭、方向键上下走、
// Enter 触发；这里照这套契约做一个够用的最小版本。
//
// 视觉走 nx-sk 既有 token：浅底（--paper）、圆角、柔和投影；
// 不用黑底、不用 emoji、不做侧边 border 高亮。
import { useEffect, useRef, useState } from 'react';

export interface CanvasMenuItem {
  id: string;
  label: string;
  /** 右侧的快捷键提示（可选）。 */
  hint?: string;
  /** 危险动作（比如删除）用 danger 色。 */
  danger?: boolean;
  onSelect: () => void;
}

export interface CanvasContextMenuProps {
  /** 相对画布容器的位置（CSS 像素）。 */
  x: number;
  y: number;
  items: CanvasMenuItem[];
  onClose: () => void;
}

export default function CanvasContextMenu({ x, y, items, onClose }: CanvasContextMenuProps) {
  const [active, setActive] = useState(0);
  const boxRef = useRef<HTMLDivElement | null>(null);

  // 打开就拿焦点：键盘用户能直接用方向键走。
  useEffect(() => {
    boxRef.current?.focus();
  }, []);

  // 键盘：Esc 关、上下走、Enter 触发（照 NX-PG 的 context-menu-content）。
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        return;
      }
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        e.stopPropagation();
        setActive((i) => (items.length ? (i + 1) % items.length : 0));
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        e.stopPropagation();
        setActive((i) => (items.length ? (i - 1 + items.length) % items.length : 0));
        return;
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        items[active]?.onSelect();
        onClose();
      }
    };
    // 捕获阶段：别让画布自己的快捷键（Delete / 方向键建节点）抢走。
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [active, items, onClose]);

  // 点菜单外面 = 关掉（capture：抢在画布的 pointerdown 之前）。
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) onClose();
    };
    document.addEventListener('mousedown', onDown, true);
    return () => document.removeEventListener('mousedown', onDown, true);
  }, [onClose]);

  return (
    <div
      className="canvas-menu"
      role="menu"
      ref={boxRef}
      tabIndex={-1}
      style={{ left: `${x}px`, top: `${y}px` }}
      data-testid="canvas-menu"
    >
      {items.map((it, i) => (
        <button
          key={it.id}
          type="button"
          role="menuitem"
          className={`canvas-menu-item${it.danger ? ' danger' : ''}${i === active ? ' active' : ''}`}
          onMouseEnter={() => setActive(i)}
          onClick={() => { it.onSelect(); onClose(); }}
        >
          <span className="canvas-menu-label">{it.label}</span>
          {it.hint ? <span className="canvas-menu-hint">{it.hint}</span> : null}
        </button>
      ))}
    </div>
  );
}
