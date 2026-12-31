// 画布渲染：把「这一帧画成什么样」从交互代码里剥出来。
//
// 分家的理由：CanvasStage.tsx 里一半是「怎么响应指针」，一半是「怎么画」，
// 混在一起两边都不好读也不好改。这里收走所有 Canvas 2D 的活：
// 色彩、坐标换算、命中测试、点阵背景、连线与节点的绘制。
//
// 坐标约定：世界坐标（单位是画布布局单位）↔ 视野坐标（设备像素）。
// 摄像机（camera）是世界 → 视野的仿射变换：x' = (x - cam.x) * scale + w/2。
import type { CanvasLink } from '../../../../shared/model.ts';
import { NODE_HEIGHT, NODE_WIDTH, type CanvasNode } from '../../../../shared/canvasLayout.ts';

export interface CameraState { x: number; y: number; scale: number }

export interface DragState {
  mode: 'node' | 'pan' | 'link' | 'link-pick';
  startX: number;
  startY: number;
  key?: string;
  originX?: number;
  originY?: number;
  camX?: number;
  camY?: number;
  from?: string;
  to?: string;
  linkId?: string;
  moved: boolean;
}

/** nx-sk 的既有色板（--paper / --soft / --ink / --accent / --line），不用黑底。 */
export const COLORS = {
  paper: '#ffffff',
  soft: '#f9f8f7',
  soft2: '#eeeceb',
  ink: '#14161a',
  mid: '#635f59',
  accent: '#4b6b8a',
  accentSoft: '#eef2f6',
  line: 'rgba(55, 53, 47, .09)',
  lineStrong: 'rgba(55, 53, 47, .16)',
  /** 点阵背景的点：比普通分隔线略重一点，才看得见（nx-sk 浅底）。 */
  dot: 'rgba(55, 53, 47, .18)',
  danger: '#b3261e',
};

export const DOT_STEP = 28;
export const PORT_RADIUS = 5;
/** 命中连线的世界坐标半径（随缩放换算，见 CanvasStage 的 pickLink）。 */
export const LINK_PICK_PX = 10;

/** 视野对应的世界矩形（视锥裁剪用）。 */
export function rectOf(cam: CameraState, w: number, h: number) {
  const scale = cam.scale;
  return {
    x: cam.x - w / (2 * scale),
    y: cam.y - h / (2 * scale),
    width: w / scale,
    height: h / scale,
  };
}

export function worldToView(cam: CameraState, w: number, h: number, x: number, y: number) {
  return { x: (x - cam.x) * cam.scale + w / 2, y: (y - cam.y) * cam.scale + h / 2 };
}

export function viewToWorld(cam: CameraState, w: number, h: number, x: number, y: number) {
  return { x: (x - w / 2) / cam.scale + cam.x, y: (y - h / 2) / cam.scale + cam.y };
}

export function hitNode(nodes: readonly CanvasNode[], x: number, y: number): CanvasNode | null {
  // 逆序命中：后画的在上层。
  for (let i = nodes.length - 1; i >= 0; i -= 1) {
    const n = nodes[i];
    if (x >= n.x && x <= n.x + n.width && y >= n.y && y <= n.y + n.height) return n;
  }
  return null;
}

/** 射线与矩形边界的交点（NX-PG ConnectPoint 的最小等价：连线停在节点边界）。 */
export function borderPoint(from: CanvasNode, to: CanvasNode): { x: number; y: number } {
  const cx1 = from.x + from.width / 2;
  const cy1 = from.y + from.height / 2;
  const cx2 = to.x + to.width / 2;
  const cy2 = to.y + to.height / 2;
  const dx = cx2 - cx1;
  const dy = cy2 - cy1;
  if (dx === 0 && dy === 0) return { x: cx1, y: cy1 };
  const scaleX = dx === 0 ? Infinity : (from.width / 2) / Math.abs(dx);
  const scaleY = dy === 0 ? Infinity : (from.height / 2) / Math.abs(dy);
  const t = Math.min(scaleX, scaleY);
  return { x: cx1 + dx * t, y: cy1 + dy * t };
}

/** 连线与指针的距离（世界坐标），用来判断「点到了哪条线」。 */
export function distanceToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const vx = bx - ax;
  const vy = by - ay;
  const len2 = vx * vx + vy * vy || 1;
  const u = Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / len2));
  return Math.hypot(px - (ax + vx * u), py - (ay + vy * u));
}

function trimText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let out = text;
  while (out.length > 1 && ctx.measureText(`${out}…`).width > maxWidth) out = out.slice(0, -1);
  return `${out}…`;
}

/**
 * 点阵背景瓦片：一块 DOT_STEP × DOT_STEP 的小画布，左上角点一个小点。
 * 用 createPattern 重复铺开，一帧只 fill 一次。
 *
 * 为什么不逐点画：视野里几百个点就是几百次 fillRect，一帧成本直接翻十倍
 * （实测每帧 1665 次绘制调用 → 改图案后 2 次，见 .tool/87/measure/bench-dot-background.json）。
 *
 * 锚点是**世界原点**：平移时点阵跟着内容走，不会「贴在屏幕上不动」。
 * 缩放时点距在世界里变，跟 NX-PG 的 getCurrentGap 一样是自适应的。
 */
const DOT_TILE = DOT_STEP;
/** 瓦片按缩放级别缓存：点的大小要反比缩放，才能在屏幕上始终是 1px。 */
const dotTiles = new Map<string, HTMLCanvasElement>();
let dotPatternCtx: CanvasRenderingContext2D | null = null;
let dotPatternKey = '';
let dotPattern: CanvasPattern | null = null;

export function dotBackground(ctx: CanvasRenderingContext2D, scale: number): CanvasPattern | null {
  const key = scale.toFixed(2);
  let tile = dotTiles.get(key);
  if (!tile) {
    tile = document.createElement('canvas');
    tile.width = DOT_TILE;
    tile.height = DOT_TILE;
    const tctx = tile.getContext('2d');
    if (!tctx) return null;
    tctx.fillStyle = COLORS.dot;
    // 点画在瓦片左上角：图案原点即世界网格原点。
    // 瓦片随 CTM 一起缩放，所以这里按 1/scale 画，落到屏幕上正好 1px。
    const d = 1 / Math.max(0.05, scale);
    tctx.fillRect(0, 0, d, d);
    dotTiles.set(key, tile);
  }
  // 图案跟 ctx 绑：换画布就重建一次，其余帧复用同一个图案对象。
  if (dotPatternCtx !== ctx || dotPatternKey !== key) {
    dotPattern = ctx.createPattern(tile, 'repeat');
    dotPatternCtx = ctx;
    dotPatternKey = key;
  }
  return dotPattern;
}

/** 一帧要画什么：全部来自 ref 快照，绘制过程不碰 React state。 */
export interface FrameInput {
  ctx: CanvasRenderingContext2D;
  cam: CameraState;
  w: number;
  h: number;
  dpr: number;
  nodes: readonly CanvasNode[];
  links: readonly CanvasLink[];
  selectedKey: string;
  hoverKey: string;
  mode: 'select' | 'link';
  drag: DragState | null;
  /** 指针的世界坐标（拖连线时用）。 */
  pointer: { x: number; y: number };
}

export function drawFrame(input: FrameInput): void {
  const { ctx, cam, w, h, dpr, nodes, links, drag } = input;
  const byKey = new Map(nodes.map((n) => [n.key, n]));
  const view = rectOf(cam, w, h);
  const isOverView = (x: number, y: number, width: number, height: number) =>
    x + width < view.x || x > view.x + view.width || y + height < view.y || y > view.y + view.height;

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = COLORS.paper;
  ctx.fillRect(0, 0, w, h);

  // 点阵背景（NX-PG showBackgroundDots 的等价物）。
  //
  // 锚点是**世界原点**：平移时点阵跟着内容走，不会「贴在屏幕上不动」。
  // 瓦片在世界坐标系里按 28 个单位重复（缩放后就是 28*scale 屏幕像素），
  // 一次 fill 铺满——逐点画的话一帧几百次绘制调用，成本直接翻十倍。
  const bg = dotBackground(ctx, cam.scale);
  if (bg) {
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // 切到世界坐标系：填一块「视野对应的世界矩形」即可。
    ctx.translate(w / 2 - cam.x * cam.scale, h / 2 - cam.y * cam.scale);
    ctx.scale(cam.scale, cam.scale);
    ctx.fillStyle = bg;
    ctx.fillRect(view.x, view.y, view.width, view.height);
    ctx.restore();
  }

  // 先连线后节点（nx-sk 浅色主题：连线在节点下方，避免穿过标题）。
  const drawArrow = (p1: { x: number; y: number }, p2: { x: number; y: number }, color: string, dashed: boolean) => {
    const a = worldToView(cam, w, h, p1.x, p1.y);
    const b = worldToView(cam, w, h, p2.x, p2.y);
    const angle = Math.atan2(b.y - a.y, b.x - a.x);
    const len = 7;
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 1.5;
    ctx.setLineDash(dashed ? [5, 4] : []);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.moveTo(b.x, b.y);
    ctx.lineTo(b.x - len * Math.cos(angle - 0.45), b.y - len * Math.sin(angle - 0.45));
    ctx.lineTo(b.x - len * Math.cos(angle + 0.45), b.y - len * Math.sin(angle + 0.45));
    ctx.closePath();
    ctx.fill();
  };

  for (const link of links) {
    const from = byKey.get(link.from);
    const to = byKey.get(link.to);
    if (!from || !to) continue;
    if (isOverView(Math.min(from.x, to.x), Math.min(from.y, to.y),
      Math.abs(from.x - to.x) + NODE_WIDTH, Math.abs(from.y - to.y) + NODE_HEIGHT)) continue;
    const start = borderPoint(from, to);
    const end = borderPoint(to, from);
    const hovered = drag?.mode === 'link-pick' && drag.linkId === link.id;
    drawArrow(start, end, hovered ? COLORS.danger : COLORS.accent, hovered);
  }

  // 正在拖出的连线（预览态）。
  if (drag?.mode === 'link' && drag.from) {
    const from = byKey.get(drag.from);
    if (from) {
      const target = hitNode(nodes, input.pointer.x, input.pointer.y);
      const to = target && target.key !== drag.from
        ? { x: target.x + target.width / 2, y: target.y + target.height / 2 }
        : input.pointer;
      drawArrow({ x: from.x + from.width / 2, y: from.y + from.height / 2 }, to, COLORS.accent, true);
    }
  }

  // 节点绘制（视锥裁剪）。
  for (const n of nodes) {
    if (isOverView(n.x, n.y, n.width, n.height)) continue;
    const p = worldToView(cam, w, h, n.x, n.y);
    const scale = cam.scale;
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.scale(scale, scale);
    const isSel = input.selectedKey === n.key;
    const isHover = input.hoverKey === n.key;
    ctx.fillStyle = isSel ? COLORS.accentSoft : isHover ? COLORS.soft2 : COLORS.soft;
    ctx.strokeStyle = isSel ? COLORS.accent : COLORS.lineStrong;
    ctx.lineWidth = isSel ? 1.5 : 1;
    ctx.beginPath();
    ctx.roundRect(0, 0, NODE_WIDTH, NODE_HEIGHT, 6);
    ctx.fill();
    ctx.stroke();
    // 块类型小标签（nx-sk 既有 muted 语气，不做侧边高亮条）。
    ctx.fillStyle = COLORS.mid;
    ctx.font = '10px system-ui, sans-serif';
    ctx.textBaseline = 'top';
    ctx.fillText(n.kind === 'container' ? '分组' : n.type, 12, 8);
    // 块标题（一一对应 data-block / displayTitle）。
    ctx.fillStyle = COLORS.ink;
    ctx.font = '13px system-ui, sans-serif';
    ctx.fillText(trimText(ctx, n.label, NODE_WIDTH - 24), 12, 25);
    // 左右连接点（link 模式显眼，select 模式淡显）。
    ctx.fillStyle = input.mode === 'link' ? COLORS.accent : COLORS.lineStrong;
    for (const cx of [0, NODE_WIDTH]) {
      ctx.beginPath();
      ctx.arc(cx, NODE_HEIGHT / 2, PORT_RADIUS, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}
