// 任务 #90：画布手势的纯几何与选择口径（照 NX-PG 的 CollisionBox / RectangleSelect）。
//
// 为什么放 shared：这段是纯算术（不碰 DOM / React / 网络），
// 前端命中判定与单测断言共用一份，口径只有一处。
//
// 口径以 NX-PG 为准（读过的源文件）：
//   · core/stage/stageObject/collisionBox/collisionBox.tsx
//     —— isIntersectsWithLine / isContainedByRectangle / isIntersectsWithRectangle；
//   · core/service/controlService/controller/rectangleSelectEngine/rectangleSelectEngine.tsx
//     —— 框选方向决定语义：向右拖 = intersect（碰到就算），向左拖 = contain（完全装下才算）；
//   · core/service/controlService/controller/concrete/ControllerContextMenu.tsx
//     —— 右键位移小于 5px 才算「点」（出菜单），否则算「拖」（切线 / 连线）。
export interface Point {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** NX-PG 的右键位移阈值：按下到松开的位移小于它就算「点」而不是「拖」。 */
export const CLICK_THRESHOLD_PX = 5;

/** NX-PG 的 Shift 单轴锁阈值（世界单位）：位移超过它才决定锁哪根轴。 */
export const AXIS_LOCK_THRESHOLD = 3;

/** 两点围出的矩形（左上角 + 宽高）。 */
export function rectBetween(a: Point, b: Point): Rect {
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    width: Math.abs(a.x - b.x),
    height: Math.abs(a.y - b.y),
  };
}

/** 点是否落在矩形里（含边界）。 */
export function pointInRect(p: Point, r: Rect): boolean {
  return p.x >= r.x && p.x <= r.x + r.width && p.y >= r.y && p.y <= r.y + r.height;
}

/** 线段与线段是否相交（叉积判据，端点相接也算）。 */
export function segmentsIntersect(
  ax: number, ay: number, bx: number, by: number,
  cx: number, cy: number, dx: number, dy: number,
): boolean {
  const d1 = cross(cx, cy, dx, dy, ax, ay);
  const d2 = cross(cx, cy, dx, dy, bx, by);
  const d3 = cross(ax, ay, bx, by, cx, cy);
  const d4 = cross(ax, ay, bx, by, dx, dy);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return true;
  return pointOnSegment(ax, ay, cx, cy, dx, dy) || pointOnSegment(bx, by, cx, cy, dx, dy)
    || pointOnSegment(cx, cy, ax, ay, bx, by) || pointOnSegment(dx, dy, ax, ay, bx, by);
}

function cross(ox: number, oy: number, ax: number, ay: number, bx: number, by: number): number {
  return (ax - ox) * (by - oy) - (ay - oy) * (bx - ox);
}

function pointOnSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): boolean {
  const minX = Math.min(ax, bx);
  const maxX = Math.max(ax, bx);
  const minY = Math.min(ay, by);
  const maxY = Math.max(ay, by);
  if (px < minX || px > maxX || py < minY || py > maxY) return false;
  return Math.abs(cross(ax, ay, bx, by, px, py)) < 1e-9;
}

/**
 * 线段与矩形是否相交（NX-PG `CollisionBox.isIntersectsWithLine` 的矩形版）。
 * 线段只要碰到矩形的边、或有一端落在矩形里，就算被穿过。
 */
export function segmentHitsRect(ax: number, ay: number, bx: number, by: number, r: Rect): boolean {
  if (pointInRect({ x: ax, y: ay }, r) || pointInRect({ x: bx, y: by }, r)) return true;
  const edges: Array<[number, number, number, number]> = [
    [r.x, r.y, r.x + r.width, r.y],
    [r.x + r.width, r.y, r.x + r.width, r.y + r.height],
    [r.x + r.width, r.y + r.height, r.x, r.y + r.height],
    [r.x, r.y + r.height, r.x, r.y],
  ];
  for (const [x1, y1, x2, y2] of edges) {
    if (segmentsIntersect(ax, ay, bx, by, x1, y1, x2, y2)) return true;
  }
  return false;
}

/** 矩形 a 是否完全装在矩形 b 里（NX-PG `isContainedByRectangle`）。 */
export function rectContainsRect(outer: Rect, inner: Rect): boolean {
  return inner.x >= outer.x && inner.y >= outer.y
    && inner.x + inner.width <= outer.x + outer.width
    && inner.y + inner.height <= outer.y + outer.height;
}

/** 两个矩形是否有重叠（NX-PG `isIntersectsWithRectangle`）。 */
export function rectsOverlap(a: Rect, b: Rect): boolean {
  return !(a.x + a.width < b.x || b.x + b.width < a.x || a.y + a.height < b.y || b.y + b.height < a.y);
}

export type SelectMode = 'contain' | 'intersect';

/**
 * 框选方向决定语义（照 NX-PG 的 `Settings.rectangleSelectWhenRight/WhenLeft` 默认值）：
 *   向右拖（终点 x > 起点 x）→ intersect：与框**有重叠**就算选中；
 *   向左拖 → contain：必须**完全装进**框里才算选中。
 */
export function selectModeFor(startX: number, endX: number): SelectMode {
  return endX > startX ? 'intersect' : 'contain';
}

/** 目标矩形在框选里的命中判定。 */
export function rectSelectsRect(target: Rect, sel: Rect, mode: SelectMode): boolean {
  return mode === 'intersect' ? rectsOverlap(target, sel) : rectContainsRect(sel, target);
}

/** 线段在框选里的命中判定（连线两端落在框内，或线段穿过框，都算）。 */
export function rectSelectsSegment(
  ax: number, ay: number, bx: number, by: number,
  sel: Rect,
  mode: SelectMode,
): boolean {
  if (mode === 'contain') {
    return pointInRect({ x: ax, y: ay }, sel) && pointInRect({ x: bx, y: by }, sel);
  }
  if (pointInRect({ x: ax, y: ay }, sel) || pointInRect({ x: bx, y: by }, sel)) return true;
  const edges: Array<[number, number, number, number]> = [
    [sel.x, sel.y, sel.x + sel.width, sel.y],
    [sel.x + sel.width, sel.y, sel.x + sel.width, sel.y + sel.height],
    [sel.x + sel.width, sel.y + sel.height, sel.x, sel.y + sel.height],
    [sel.x, sel.y + sel.height, sel.x, sel.y],
  ];
  for (const [x1, y1, x2, y2] of edges) {
    if (segmentsIntersect(ax, ay, bx, by, x1, y1, x2, y2)) return true;
  }
  return false;
}
