// 任务 #89：画布上「新建节点」的几何口径——照 NX-PG 的 StageNodeAdder。
//
// 为什么单独一个文件：这段是纯算术（不碰 DOM / React / 网络），
// 它决定「双击落点」「方向键落点」的手感，必须能被单测直接断言。
// 口径以 NX-PG（`core/stage/stageManager/concreteMethods/StageNodeAdder.tsx`）为准。
import { NODE_HEIGHT, NODE_WIDTH } from './canvasLayout.ts';

export type CanvasDirection = 'up' | 'down' | 'left' | 'right';

/**
 * NX-PG `addTextNodeFromCurrentSelectedNode` 里的距离常量（世界单位）：照抄，不改。
 */
export const CREATE_DISTANCE = 100;

/**
 * 新建节点的占位标题。
 * NX-PG 的 `Settings.autoNamerTemplate` 默认值就是 "..."（见 core/service/Settings.tsx），
 * nx-sk 不做自动命名（标题来自块、命名靠人输入），所以沿用同一个占位符。
 */
export const NEW_NODE_PLACEHOLDER = '...';

export interface CanvasPoint {
  x: number;
  y: number;
}

export interface AnchorRect extends CanvasPoint {
  width: number;
  height: number;
}

/**
 * 双击空白处建节点：新节点**以点击点为中心**。
 * 对应 NX-PG 的 `node.moveTo(node.rectangle.location.subtract(node.rectangle.size.divide(2)))`。
 */
export function centeredNodePosition(wx: number, wy: number): CanvasPoint {
  return {
    x: Math.round(wx - NODE_WIDTH / 2),
    y: Math.round(wy - NODE_HEIGHT / 2),
  };
}

/**
 * 从选中的节点按方向建节点：落点与对齐规则照 NX-PG 的
 * `addTextNodeFromCurrentSelectedNode`（含它那套「先算落点、再对齐修正」的先后顺序）。
 *
 * NX-PG 的两步：
 *   1. 落点 = 锚点某条边中点 ± CREATE_DISTANCE，新节点**居中**在落点上；
 *   2. 对齐修正：up/down 对齐左边，left 对齐上边；
 *      之后 right / up / down 再各自 moveTo 到绝对位置（覆盖前面的对齐）。
 */
export function directionNodePosition(anchor: AnchorRect, dir: CanvasDirection): CanvasPoint {
  let cx = 0;
  let cy = 0;
  if (dir === 'up') {
    cx = anchor.x + anchor.width / 2;
    cy = anchor.y - CREATE_DISTANCE;
  } else if (dir === 'down') {
    cx = anchor.x + anchor.width / 2;
    cy = anchor.y + anchor.height + CREATE_DISTANCE;
  } else if (dir === 'left') {
    cx = anchor.x - CREATE_DISTANCE;
    cy = anchor.y + anchor.height / 2;
  } else {
    cx = anchor.x + anchor.width + CREATE_DISTANCE;
    cy = anchor.y + anchor.height / 2;
  }
  let x = cx - NODE_WIDTH / 2;
  let y = cy - NODE_HEIGHT / 2;
  if (dir === 'up' || dir === 'down') x = anchor.x;
  if (dir === 'left') y = anchor.y;
  if (dir === 'right') {
    x = anchor.x + anchor.width;
    y = anchor.y;
  }
  if (dir === 'up') {
    x = anchor.x;
    y = anchor.y - NODE_HEIGHT;
  }
  if (dir === 'down') {
    x = anchor.x;
    y = anchor.y + anchor.height;
  }
  return { x: Math.round(x), y: Math.round(y) };
}
