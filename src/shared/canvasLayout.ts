// 画布视图的纯数据层（任务 #87）：布局归一化、自动排版、块间链接增删。
//
// 与 NX-PG 的 .prg 对齐的地方：节点有世界坐标、连线是 (from, to) 的关联、
// 摄像机有 (x, y, scale)、视野外节点/连线跳过绘制。这里不碰 DOM / React / node，
// 后端与面板共用一份，保证「块 → 节点」的映射与持久化口径只有一处。
import type { CanvasLayout, CanvasLink } from './model.ts';

export interface CanvasNode {
  key: string;
  label: string;
  kind: 'field' | 'container';
  type: string;
  depth: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface CanvasBlockInput {
  key: string;
  label?: string;
  kind?: string;
  type?: string;
  depth?: number;
}

export const NODE_WIDTH = 200;
export const NODE_HEIGHT = 52;
/** 节点圆角（世界单位）：绘制节点与画创建闪光都用它，别写第二份。 */
export const NODE_RADIUS = 6;
export const COL_GAP = 84;
export const ROW_GAP = 28;
/** 坐标系原点留白，给平移时的负方向留余量。 */
export const PAD_X = 80;
export const PAD_Y = 64;

export const EMPTY_LAYOUT: CanvasLayout = { positions: {}, links: [] };
export const MIN_SCALE = 0.35;
export const MAX_SCALE = 2.2;

/** 一次标准鼠标滚轮（deltaY = ±100，deltaMode = 0）对应的缩放系数。 */
export const WHEEL_ZOOM_PER_100 = 1.1;
/** 把归一后的滚轮格数换成缩放系数：连续函数，微小 delta 不再被放大成一整格。 */
export function wheelZoomFactor(steps: number): number {
  return Math.exp(steps * Math.log(WHEEL_ZOOM_PER_100));
}
/**
 * 把浏览器的 WheelEvent.deltaY 归一成「标准滚轮格数」（**正值 = 放大**，
 * 与滚轮向上放大、工具条 ＋ 号同向）：
 *   · deltaMode = 1（行）：一行按 16px 折算，与 CSS 像素同量纲；
 *   · deltaMode = 2（页）：一页按视口高度折算（调用方传入 pageSize）；
 *   · 高分辨率触控板 / 惯性滚动的微小 delta 不再被当成一整格 10% 缩放。
 * 单格上限 3 格，防止某些浏览器一次甩出几百像素导致画面瞬间跳飞。
 */
export function wheelZoomSteps(deltaY: number, deltaMode = 0, pageSize = 800): number {
  if (!Number.isFinite(deltaY) || deltaY === 0) return 0;
  // 浏览器里 deltaMode 恒为 0/1/2；Playwright 合成事件可能给 undefined，按像素处理。
  const mode = deltaMode === 1 || deltaMode === 2 ? deltaMode : 0;
  const px = mode === 1 ? deltaY * 16 : mode === 2 ? deltaY * pageSize : deltaY;
  return Math.max(-3, Math.min(3, -px / 100));
}

function finiteNumber(v: unknown, fallback: number): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

export function clampScale(v: unknown): number {
  return Math.min(MAX_SCALE, Math.max(MIN_SCALE, finiteNumber(v, 1)));
}

/** 从 ext 里的自由 JSON 归一出画布布局；任何脏数据都退化成空布局，不崩。 */
export function parseCanvasLayout(raw: unknown): CanvasLayout {
  const obj = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as Record<string, unknown> : null;
  const positions: Record<string, { x: number; y: number }> = {};
  const srcPos = obj && typeof obj.positions === 'object' && obj.positions
    ? obj.positions as Record<string, unknown> : {};
  for (const [k, v] of Object.entries(srcPos)) {
    const p = v && typeof v === 'object' ? v as Record<string, unknown> : null;
    if (!p || !k) continue;
    positions[k] = { x: finiteNumber(p.x, 0), y: finiteNumber(p.y, 0) };
  }
  const links: CanvasLink[] = [];
  const srcLinks = Array.isArray(obj?.links) ? obj.links : [];
  const seenPairs = new Set<string>();
  for (const item of srcLinks) {
    const l = item && typeof item === 'object' ? item as Record<string, unknown> : null;
    const from = String(l?.from || '');
    const to = String(l?.to || '');
    if (!from || !to || from === to || seenPairs.has(`${from}>${to}`)) continue;
    seenPairs.add(`${from}>${to}`);
    links.push({ id: String(l?.id || `${from}>${to}`), from, to });
  }
  const cam = obj && typeof obj.camera === 'object' && obj.camera ? obj.camera as Record<string, unknown> : null;
  const camera = cam
    ? { x: finiteNumber(cam.x, 0), y: finiteNumber(cam.y, 0), scale: clampScale(cam.scale) }
    : undefined;
  return { positions, links, ...(camera ? { camera } : {}) };
}

/** 从 ext 中取画布布局（ext.canvas 是唯一落点）。 */
export function canvasLayoutOf(ext: unknown): CanvasLayout {
  if (!ext || typeof ext !== 'object' || Array.isArray(ext)) return EMPTY_LAYOUT;
  return parseCanvasLayout((ext as Record<string, unknown>).canvas);
}

/** 按结构树顺序自动排版：逐层按 depth 分列，同列按阅读顺序纵向排。 */
export function autoPositions(blocks: readonly CanvasBlockInput[]): Record<string, { x: number; y: number }> {
  const counts = new Map<number, number>();
  const out: Record<string, { x: number; y: number }> = {};
  for (const b of blocks) {
    const depth = Math.max(0, Math.trunc(finiteNumber(b.depth, 0)));
    const row = counts.get(depth) || 0;
    counts.set(depth, row + 1);
    out[b.key] = {
      x: PAD_X + depth * (NODE_WIDTH + COL_GAP),
      y: PAD_Y + row * (NODE_HEIGHT + ROW_GAP),
    };
  }
  return out;
}

/** 自动排版后的内容包围盒（世界坐标）。 */
export function contentBounds(nodes: readonly CanvasNode[]): { x: number; y: number; width: number; height: number } | null {
  if (!nodes.length) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const n of nodes) {
    if (n.x < minX) minX = n.x;
    if (n.y < minY) minY = n.y;
    if (n.x + n.width > maxX) maxX = n.x + n.width;
    if (n.y + n.height > maxY) maxY = n.y + n.height;
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

/**
 * 初次打开时的摄像机：把内容包围盒摆在视野正中（NX-PG 打开文件后的 fit 行为）。
 * 视野中心就是摄像机位置，所以取包围盒中心即可。
 */
export function fitCamera(nodes: readonly CanvasNode[]): { x: number; y: number; scale: number } {
  const box = contentBounds(nodes);
  if (!box) return { x: 0, y: 0, scale: 1 };
  return {
    x: Math.round(box.x + box.width / 2),
    y: Math.round(box.y + box.height / 2),
    scale: 1,
  };
}

/** 结构树 → 画布节点：已保存的位置优先，其余按自动排版；节点与块一一对应。 */
export function buildCanvasNodes(
  blocks: readonly CanvasBlockInput[],
  layout: CanvasLayout,
): CanvasNode[] {
  const auto = autoPositions(blocks);
  return blocks.map((b) => {
    const pos = layout.positions[b.key] || auto[b.key];
    return {
      key: b.key,
      label: String(b.label || b.key),
      kind: b.kind === 'container' ? 'container' : 'field',
      type: String(b.type || 'text'),
      depth: Math.max(0, Math.trunc(finiteNumber(b.depth, 0))),
      x: pos.x,
      y: pos.y,
      width: NODE_WIDTH,
      height: NODE_HEIGHT,
    };
  });
}

/** 新增一条链接（去重、禁自环、两端必须是活块），返回新布局。 */
export function addCanvasLink(layout: CanvasLayout, from: string, to: string, keys: ReadonlySet<string>): CanvasLayout {
  if (!from || !to || from === to || !keys.has(from) || !keys.has(to)) return layout;
  if (layout.links.some((l) => l.from === from && l.to === to)) return layout;
  const id = `lk_${(globalThis.crypto?.randomUUID?.() || Date.now().toString(36)).slice(0, 12)}`;
  const links = [...layout.links, { id, from, to }];
  return { ...layout, links };
}

/** 按 id 删除一条链接（id 缺失时也可按 from/to 兜底）。 */
export function removeCanvasLink(layout: CanvasLayout, id: string, from?: string, to?: string): CanvasLayout {
  const links = layout.links.filter((l) => l.id !== id && !(from && to && l.from === from && l.to === to));
  if (links.length === layout.links.length) return layout;
  return { ...layout, links };
}

/** 只保留两端仍存在的链接（块被移除后用；不删除块、只清理悬空线）。 */
export function pruneCanvasLinks(layout: CanvasLayout, keys: ReadonlySet<string>): CanvasLayout {
  const links = layout.links.filter((l) => keys.has(l.from) && keys.has(l.to));
  const positions: Record<string, { x: number; y: number }> = {};
  for (const [k, p] of Object.entries(layout.positions)) if (keys.has(k)) positions[k] = p;
  return { ...layout, positions, links };
}
