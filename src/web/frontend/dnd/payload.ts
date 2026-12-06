// 拖拽载荷协议：**谁在被拖、从哪来、是不是容器**。
//
// v12 起结构只有一种东西：**块**（字段块或容器块）。所以载荷只有一种 kind='block'，
// 用 `container` 布尔区分「这块有孩子吗」——落点据此决定「能不能装下它」。
//
// 形状借鉴 dnd-kit 的 `data`（拖起时挂任意载荷）与 pragmatic-drag-and-drop 的 `source.payload`。
export interface BlockDragPayload {
  kind: 'block';
  /** 块 key（同一条目内唯一；既可能是字段 key，也可能是容器 key）。 */
  key: string;
  /** 有 children = 容器（可以接子块）；没有 = 字段块（叶子）。 */
  container: boolean;
  /** 来源容器 key；null = 根（正文）。 */
  from: string | null;
}

export type DragPayload = BlockDragPayload;

/** 落点的接受条件：不传 = 全收；可以是静态条件，也可以是**按载荷判断的函数**。 */
export type DropAccept =
  | {
    /** 只接容器块 / 只接字段块（不传 = 都接）。 */
    container?: boolean;
  }
  | ((payload: DragPayload) => boolean);

/** 判断某个落点接不接这个载荷。 */
export function accepts(accept: DropAccept | undefined, payload: DragPayload): boolean {
  if (!accept) return true;
  if (typeof accept === 'function') return !!accept(payload);
  if (accept.container !== undefined && accept.container !== payload.container) return false;
  return true;
}

/** 载荷的稳定标识（拖拽期间的唯一键）。 */
export function payloadId(payload: DragPayload): string {
  return `block:${payload.key}`;
}

/** 载荷自己（被拖的那个块）的 key。 */
export function payloadKey(payload: DragPayload): string {
  return payload.key;
}
