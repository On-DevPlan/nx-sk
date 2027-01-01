// 画布渲染：把「这一帧画成什么样」从交互代码里剥出来。
//
// 分家的理由：CanvasStage.tsx 里一半是「怎么响应指针」，一半是「怎么画」，
// 混在一起两边都不好读也不好改。这里收走所有 Canvas 2D 的活：
// 色彩、坐标换算、命中测试、点阵背景、连线与节点的绘制。
//
// 坐标约定：世界坐标（单位是画布布局单位）↔ 视野坐标（设备像素）。
// 摄像机（camera）是世界 → 视野的仿射变换：x' = (x - cam.x) * scale + w/2。
import type { CanvasLink } from '../../../../shared/model.ts';
import { NODE_HEIGHT, NODE_RADIUS, NODE_WIDTH, type CanvasNode } from '../../../../shared/canvasLayout.ts';
import { rectBetween, selectModeFor, type Rect } from '../../../../shared/canvasGestures.ts';

export interface CameraState { x: number; y: number; scale: number }

export interface DragState {
  mode: 'node' | 'pan' | 'link' | 'cut' | 'rect';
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
  /** 按下的是哪个键（0 左 / 1 中 / 2 右）：松手时按它分派。 */
  button?: number;
  /** 任务 #90：Shift 单轴锁（NX-PG ControllerEntityClickSelectAndMove 的 shiftAxisLock）。 */
  axisLock?: '' | 'x' | 'y';
  /** 单轴锁判定用的累计位移（世界单位）。 */
  accX?: number;
  accY?: number;
  /** 任务 #90：多选拖动——一起动的节点 key 与各自的起点。 */
  moveKeys?: string[];
  moveOrigins?: Record<string, { x: number; y: number }>;
  /**
   * 任务 #92：节点拖拽期间复用的 positions 工作副本。
   * 此前每个 pointermove 都 `{...positions}` 整份拷贝（节点数 = 拷贝量）；
   * 现在本手势开始时拷一份、拖动中原地更新，手势结束后随 commit 一次性写回。
   */
  positions?: Record<string, { x: number; y: number }>;
}

/**
 * 任务 #90：切线状态（NX-PG `ControllerCutting` 的 cuttingLine + warning 集合）。
 * 起点 = 按下点，终点 = 当前指针位置（世界坐标）。
 */
export interface CutState {
  startX: number;
  startY: number;
  curX: number;
  curY: number;
  /** 被切线穿过的节点 key（拖动过程中就标红）。 */
  nodeKeys: string[];
  /** 被切线穿过的连线 id。 */
  linkIds: string[];
}

/** 任务 #90：框选矩形（世界坐标的两点）。 */
export interface RectState {
  startX: number;
  startY: number;
  curX: number;
  curY: number;
}

/**
 * 任务 #90：切线余晖（NX-PG `LineCuttingEffect` 的等价物）。
 * 从起点到终点「扫过」的一道刃，宽度随进度收窄，15 帧走完。
 */
export interface CutFlash {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  width: number;
  t: number;
}

/** 任务 #90：框选矩形的淡出（NX-PG `RectangleFadeEffect`，20 帧）。 */
export interface RectFade {
  x: number;
  y: number;
  width: number;
  height: number;
  /** intersect 模式只填不描边，contain 模式只描边不填（照 NX-PG）。 */
  mode: 'contain' | 'intersect';
  t: number;
}

/** 切线余晖的帧数（NX-PG 的 LineCuttingEffect 是 ProgressNumber(0, 15)）。 */
export const CUT_FLASH_FRAMES = 15;
/** 框选淡出的帧数（NX-PG 的 RectangleFadeEffect 是 ProgressNumber(0, 20)）。 */
export const RECT_FADE_FRAMES = 20;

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
  /** 任务 #90：切线预警的浅底（danger 的低透明度版本，浅色主题下要看得见又不刺眼）。 */
  dangerSoft: 'rgba(179, 38, 30, .08)',
  /**
   * 创建闪光的颜色（任务 #89）。
   * NX-PG 用「白闪 + 绿扩散」（flash=White / successShadow=Green）；
   * nx-sk 是浅色主题，白闪看不见，就统一改成 accent 蓝的两档：
   * 主闪光实一点，扩散层淡一点。形状、时序、半径、模糊曲线照 NX-PG。
   */
  flash: '#4b6b8a',
  flashGlow: 'rgba(75, 107, 138, .55)',
};

export const DOT_STEP = 28;
export const PORT_RADIUS = 5;
/** 命中连线的世界坐标半径（随缩放换算，见 CanvasStage 的 pickLink）。 */
export const LINK_PICK_PX = 10;

/**
 * 任务 #89：创建闪光（NX-PG `EntityCreateFlashEffect` 的等价物）。
 *
 * NX-PG 的特效进度单位是「帧」：主特效 ProgressNumber(0, 15)，
 * 两层 successShadow 扩散是 (0, 30) 与 (0, 45)，但整个特效活 15 帧就结束
 * （父特效一满就不再 render，子特效也就跟着停在半路）。
 * 这里照抄这套时序：t 是帧数，1..14 会被画出来。
 */
export const FLASH_FRAMES = 15;

export interface FlashEffect {
  /** 节点的世界矩形（左上角）。 */
  x: number;
  y: number;
  width: number;
  height: number;
  /** 已经过的帧数。 */
  t: number;
}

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

/**
 * 任务 #92：节点 key → 节点对象的索引，按**数组身份**缓存。
 *
 * 此前切线（updateCut）、连线拾取（pickLink）、绘制（drawFrame）都在自己的热路径里
 * 每事件 / 每帧重建整个 Map，节点拖拽还用 `find` 逐 key 线性扫（多选拖动 = O(n²)）。
 * 手势中途节点数组身份不变，按身份缓存一次建立、之后 O(1) 命中；
 * 后台 reload 换了数组身份就自动重建（WeakMap 随旧数组回收）。
 */
const nodeIndexCache = new WeakMap<object, Map<string, CanvasNode>>();
export function nodeIndex(nodes: readonly CanvasNode[]): Map<string, CanvasNode> {
  let m = nodeIndexCache.get(nodes);
  if (!m) {
    m = new Map();
    for (const n of nodes) m.set(n.key, n);
    nodeIndexCache.set(nodes, m);
  }
  return m;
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
  // 任务 #92：测宽结果按「宽度|文本」缓存——measureText 是逐帧热路径里最贵的调用之一，
  // 而标签与宽度在拖拽/缩放期间根本不变；缓存命中直接返回，省掉每节点每帧的测宽。
  const cacheKey = `${maxWidth}|${text}`;
  const hit = trimCache.get(cacheKey);
  if (hit !== undefined) return hit;
  if (ctx.measureText(text).width <= maxWidth) {
    trimCache.set(cacheKey, text);
    return text;
  }
  let out = text;
  while (out.length > 1 && ctx.measureText(`${out}…`).width > maxWidth) out = out.slice(0, -1);
  const trimmed = `${out}…`;
  if (trimCache.size > 4096) trimCache.clear();
  trimCache.set(cacheKey, trimmed);
  return trimmed;
}
const trimCache = new Map<string, string>();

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
  /** 正在就地改名的节点：它的标题交给浮层编辑器画，画布上不再叠字。 */
  editingKey?: string;
  /** 正在跑的创建闪光（任务 #89）。 */
  flashes?: readonly FlashEffect[];
  /** 任务 #90：当前选中的节点 key 集合（多选）。 */
  selectedKeys?: readonly string[];
  /** 任务 #90：当前选中的连线 id 集合。 */
  selectedLinkIds?: readonly string[];
  /** 任务 #90：正在画的切线（空白处右键拖）。 */
  cut?: CutState | null;
  /** 任务 #90：正在画的框选矩形。 */
  selectRect?: RectState | null;
  /** 任务 #90：切线余晖。 */
  cutFlashes?: readonly CutFlash[];
  /** 任务 #90：框选矩形的淡出。 */
  rectFades?: readonly RectFade[];
}

export function drawFrame(input: FrameInput): void {
  const { ctx, cam, w, h, dpr, nodes, links, drag } = input;
  // 任务 #92：按数组身份缓存的索引（此前每帧重建整个 Map）。
  const byKey = nodeIndex(nodes);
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
  const drawArrow = (p1: { x: number; y: number }, p2: { x: number; y: number }, color: string, dashed: boolean, width = 1.5) => {
    const a = worldToView(cam, w, h, p1.x, p1.y);
    const b = worldToView(cam, w, h, p2.x, p2.y);
    const angle = Math.atan2(b.y - a.y, b.x - a.x);
    const len = 7;
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = width;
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
    // 任务 #90：被切线穿过的连线标红（NX-PG 的 warningShadow）；选中的连线加粗。
    const warned = !!input.cut && input.cut.linkIds.includes(link.id);
    const picked = !!input.selectedLinkIds && input.selectedLinkIds.includes(link.id);
    drawArrow(start, end, warned ? COLORS.danger : COLORS.accent, warned, picked ? 2.5 : 1.5);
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
    const isSel = input.selectedKey === n.key || (!!input.selectedKeys && input.selectedKeys.includes(n.key));
    const isHover = input.hoverKey === n.key;
    // 任务 #90：被切线穿过的节点标红预警（NX-PG 的 warningShadow，Red）。
    const warned = !!input.cut && input.cut.nodeKeys.includes(n.key);
    ctx.fillStyle = warned ? COLORS.dangerSoft : isSel ? COLORS.accentSoft : isHover ? COLORS.soft2 : COLORS.soft;
    ctx.strokeStyle = warned ? COLORS.danger : isSel ? COLORS.accent : COLORS.lineStrong;
    ctx.lineWidth = warned ? 2 : isSel ? 1.5 : 1;
    if (warned) {
      ctx.shadowColor = COLORS.danger;
      ctx.shadowBlur = 10;
    }
    ctx.beginPath();
    ctx.roundRect(0, 0, NODE_WIDTH, NODE_HEIGHT, NODE_RADIUS);
    ctx.fill();
    ctx.stroke();
    // 块类型小标签（nx-sk 既有 muted 语气，不做侧边高亮条）。
    ctx.fillStyle = COLORS.mid;
    ctx.font = '10px system-ui, sans-serif';
    ctx.textBaseline = 'top';
    ctx.fillText(n.kind === 'container' ? '分组' : n.type, 12, 8);
    // 块标题（一一对应 data-block / displayTitle）。
    // 正在就地改名时**不画标题**：那行字由 body 上的浮层编辑器接管，
    // 两边都画就是叠字（任务 #89）。
    if (input.editingKey !== n.key) {
      ctx.fillStyle = COLORS.ink;
      ctx.font = '13px system-ui, sans-serif';
      ctx.fillText(trimText(ctx, n.label, NODE_WIDTH - 24), 12, 25);
    } else {
      // 正在编辑：画一条下划线当「这行正在被改」的提示。
      ctx.strokeStyle = COLORS.accent;
      ctx.lineWidth = 1 / scale;
      ctx.beginPath();
      ctx.moveTo(12, 44);
      ctx.lineTo(NODE_WIDTH - 12, 44);
      ctx.stroke();
    }
    // 左右连接点（link 模式显眼，select 模式淡显）。
    ctx.fillStyle = input.mode === 'link' ? COLORS.accent : COLORS.lineStrong;
    for (const cx of [0, NODE_WIDTH]) {
      ctx.beginPath();
      ctx.arc(cx, NODE_HEIGHT / 2, PORT_RADIUS, 0, Math.PI * 2);
      ctx.fill();
    }
    if (warned) ctx.shadowBlur = 0;
    ctx.restore();
  }

  // 创建闪光（任务 #89）：画在节点之上，纯视觉。
  // NX-PG 的 renderRectangleFlash 是「圆角矩形 + 同色描边 + 同色投影」，
  // 投影模糊 = startBlurSize * scale * (1 - 进度)，进度满了就不画。
  for (const f of input.flashes || []) {
    if (f.t < 1 || f.t >= FLASH_FRAMES) continue;
    const p = worldToView(cam, w, h, f.x, f.y);
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.scale(cam.scale, cam.scale);
    ctx.lineWidth = 1 / cam.scale;
    const ring = (color: string, blur: number, fill: string) => {
      ctx.shadowColor = color;
      ctx.shadowBlur = blur;
      ctx.beginPath();
      ctx.roundRect(0, 0, f.width, f.height, NODE_RADIUS);
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.strokeStyle = color;
      ctx.stroke();
      ctx.shadowBlur = 0;
    };
    // 主闪光：0→15 帧。
    ring(COLORS.flash, 100 * cam.scale * (1 - f.t / FLASH_FRAMES), 'rgba(75, 107, 138, .08)');
    // 两层 successShadow 扩散：0→30 与 0→45（跟着主特效的 15 帧走，实际到一半/三分之一）。
    ring(COLORS.flashGlow, 50 * cam.scale * (1 - f.t / 30), 'rgba(75, 107, 138, .05)');
    ring(COLORS.flashGlow, 25 * cam.scale * (1 - f.t / 45), 'rgba(75, 107, 138, .04)');
    ctx.restore();
  }

  // —— 任务 #90：框选矩形 ——
  // NX-PG 的 rectangleSelectEngine：intersect 模式**只填不描边**，contain 模式**只描边不填**。
  // 描边用强调色（--accent 的实色），填充用它的低透明度版本（浅色主题下别糊成一片）。
  const drawSelectRect = (r: Rect, mode: 'contain' | 'intersect', alpha: number) => {
    if (r.width <= 0 || r.height <= 0) return;
    const a = worldToView(cam, w, h, r.x, r.y);
    const bw = r.width * cam.scale;
    const bh = r.height * cam.scale;
    if (mode === 'intersect') {
      ctx.fillStyle = `rgba(75, 107, 138, ${(0.12 * alpha).toFixed(3)})`;
      ctx.fillRect(a.x, a.y, bw, bh);
    } else {
      ctx.strokeStyle = `rgba(75, 107, 138, ${(0.9 * alpha).toFixed(3)})`;
      ctx.lineWidth = 1;
      ctx.strokeRect(a.x + 0.5, a.y + 0.5, bw, bh);
    }
  };
  if (input.selectRect) {
    const mode = selectModeFor(input.selectRect.startX, input.selectRect.curX);
    drawSelectRect(rectBetween(
      { x: input.selectRect.startX, y: input.selectRect.startY },
      { x: input.selectRect.curX, y: input.selectRect.curY },
    ), mode, 1);
  }
  for (const f of input.rectFades || []) {
    if (f.t < 0 || f.t >= RECT_FADE_FRAMES) continue;
    drawSelectRect({ x: f.x, y: f.y, width: f.width, height: f.height }, f.mode, 1 - f.t / RECT_FADE_FRAMES);
  }

  // —— 任务 #90：切线 ——
  // NX-PG 的 renderCuttingLine 用 renderLaser（白闪 + 红影）；nx-sk 是浅色主题，
  // 白闪看不见，就统一改成 danger 红（--danger 就是切线预警色）。
  if (input.cut) {
    const a = worldToView(cam, w, h, input.cut.startX, input.cut.startY);
    const b = worldToView(cam, w, h, input.cut.curX, input.cut.curY);
    ctx.save();
    ctx.strokeStyle = COLORS.danger;
    ctx.lineWidth = 2;
    ctx.shadowColor = COLORS.danger;
    ctx.shadowBlur = 8;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
    ctx.restore();
  }

  // —— 任务 #90：切线余晖（NX-PG 的 LineCuttingEffect）——
  // 一道从起点扫到终点的刃，宽度随进度收窄；15 帧走完。
  for (const f of input.cutFlashes || []) {
    if (f.t < 0 || f.t >= CUT_FLASH_FRAMES) continue;
    const rate = f.t / CUT_FLASH_FRAMES;
    const from = { x: f.x1 + (f.x2 - f.x1) * rate, y: f.y1 + (f.y2 - f.y1) * rate };
    renderCuttingFlash(ctx, cam, w, h, from, { x: f.x2, y: f.y2 }, f.width * (1 - rate));
  }
}

/**
 * NX-PG `WorldRenderUtils.renderCuttingFlash` 的等价物：一把从 from 铺到 to 的刃。
 * NX-PG 用白闪（浅色主题看不见），这里用 danger 红 + 同色投影。
 */
function renderCuttingFlash(
  ctx: CanvasRenderingContext2D,
  cam: CameraState, w: number, h: number,
  from: { x: number; y: number },
  to: { x: number; y: number },
  width: number,
): void {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const len = Math.hypot(dx, dy);
  if (len < 1e-6) return;
  const ux = dx / len;
  const uy = dy / len;
  const blade = Math.min(width, 20);
  // 刃的根部比终点往回缩 20 个单位（照 NX-PG 的 headShiftBack）。
  const back = Math.min(20, len);
  const headX = to.x - ux * back;
  const headY = to.y - uy * back;
  const leftX = headX + -uy * (blade / 2);
  const leftY = headY + ux * (blade / 2);
  const rightX = headX + uy * (blade / 2);
  const rightY = headY + -ux * (blade / 2);
  const p0 = worldToView(cam, w, h, from.x, from.y);
  const p1 = worldToView(cam, w, h, leftX, leftY);
  const p2 = worldToView(cam, w, h, to.x, to.y);
  const p3 = worldToView(cam, w, h, rightX, rightY);
  ctx.save();
  ctx.shadowColor = COLORS.danger;
  ctx.shadowBlur = 15;
  ctx.fillStyle = 'rgba(179, 38, 30, .18)';
  ctx.beginPath();
  ctx.moveTo(p0.x, p0.y);
  ctx.lineTo(p1.x, p1.y);
  ctx.lineTo(p2.x, p2.y);
  ctx.lineTo(p3.x, p3.y);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}
