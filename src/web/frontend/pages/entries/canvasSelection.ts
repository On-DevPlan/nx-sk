// 任务 #90：画布的选中规则（照 NX-PG 的两个来源）。
//
// 来源一：core/service/controlService/controller/concrete/ControllerEntityClickSelectAndMove.tsx
//   · 普通点击 → 只留被点的那个（其余取消选中）
//   · Ctrl 点击（Win；Mac 是 Meta）→ **加选**，不清空别的
//   · Ctrl+Shift 点击 → **反选**（有的变没、没的变有）
//   · Shift 点击 → **加选**（NX-PG 还会按选区包围盒扩张范围，nx-sk 未实现，见报告偏差表）
// 来源二：core/service/controlService/controller/rectangleSelectEngine/rectangleSelectEngine.tsx
//   · 框选方向决定语义：向右拖 = intersect（碰到就算），向左拖 = contain（完全装下才算）
//   · 优先级 Entity > Edge：选中了节点就不再选连线
//   · Ctrl 框选 = 交叉选择；Shift 框选 = 只加不清；普通框选 = 先清空再选
import type { CanvasNode } from '../../../../shared/canvasLayout.ts';
import {
  rectBetween, rectSelectsRect, rectSelectsSegment, selectModeFor,
  type Rect,
} from '../../../../shared/canvasGestures.ts';
import { borderPoint } from './canvasRender.ts';

export interface CanvasSelection {
  nodes: string[];
  links: string[];
}

export interface SelectionModifiers {
  ctrl: boolean;
  shift: boolean;
}

/** 点节点：按修饰键改选中集合。 */
export function applyClickSelection(cur: CanvasSelection, key: string, mods: SelectionModifiers): CanvasSelection {
  if (mods.ctrl && mods.shift) {
    // NX-PG：ctrl+shift 点击 = 反选。
    return {
      nodes: cur.nodes.includes(key) ? cur.nodes.filter((k) => k !== key) : [...cur.nodes, key],
      links: cur.links,
    };
  }
  if (mods.ctrl || mods.shift) {
    // NX-PG：ctrl / shift 点击 = 加选（不清空别的）。
    return {
      nodes: cur.nodes.includes(key) ? cur.nodes : [...cur.nodes, key],
      links: cur.links,
    };
  }
  return { nodes: [key], links: [] };
}

/** 框选：算出命中的节点与连线（NX-PG 的 Entity > Edge 优先级）。 */
export function pickByRect(
  nodes: readonly CanvasNode[],
  links: readonly { id: string; from: string; to: string }[],
  box: Rect,
  mode: 'contain' | 'intersect',
): CanvasSelection {
  const hitNodes = nodes
    .filter((n) => rectSelectsRect({ x: n.x, y: n.y, width: n.width, height: n.height }, box, mode))
    .map((n) => n.key);
  const hitLinks: string[] = [];
  if (!hitNodes.length) {
    const byKey = new Map(nodes.map((n) => [n.key, n]));
    for (const l of links) {
      const a = byKey.get(l.from);
      const b = byKey.get(l.to);
      if (!a || !b) continue;
      const s = borderPoint(a, b);
      const t = borderPoint(b, a);
      if (rectSelectsSegment(s.x, s.y, t.x, t.y, box, mode)) hitLinks.push(l.id);
    }
  }
  return { nodes: hitNodes, links: hitLinks };
}

/** 把命中集合并进当前选中（NX-PG 的三种修饰键口径）。 */
export function mergeSelection(cur: CanvasSelection, hit: CanvasSelection, mods: SelectionModifiers): CanvasSelection {
  if (mods.ctrl) {
    // 交叉选择：有的变没、没的变有。
    const toggle = (list: string[], items: string[]) => {
      let out = [...list];
      for (const it of items) out = out.includes(it) ? out.filter((x) => x !== it) : [...out, it];
      return out;
    };
    return { nodes: toggle(cur.nodes, hit.nodes), links: toggle(cur.links, hit.links) };
  }
  if (mods.shift) {
    // 只加不清。
    return { nodes: [...new Set([...cur.nodes, ...hit.nodes])], links: [...new Set([...cur.links, ...hit.links])] };
  }
  return hit;
}

/** 框选的两点 → 矩形 + 语义（方向决定 contain / intersect）。 */
export function rectSelectionOf(startX: number, startY: number, endX: number, endY: number) {
  const box = rectBetween({ x: startX, y: startY }, { x: endX, y: endY });
  return { box, mode: selectModeFor(startX, endX) };
}
