// 拖拽载荷协议：**谁在被拖、从哪来、是什么类型**——载荷自己说清楚。
//
// 为什么要有协议：落点要判断「我接不接这个东西」，靠的就是载荷。
// 之前跨组拖拽只带「字段 key + 来源组」，落点没法按**字段类型**过滤，
// 于是「不同字段之间的拖拽关系」没法表达（md 能不能拖进只收标量的面板？）。
//
// 两条载荷，对应两种语义（落点的动作由 kind 决定）：
//   field —— 一个字段块：在组内换序 / 挪进另一个组 / 移出所有组（落到平铺区）
//   group —— 一个分组面板：换两个面板的先后
//
// 形状借鉴 dnd-kit 的 `data`（拖起时挂任意载荷），但 ours 更窄：只有这两种。
export type DragKind = 'field' | 'group';

/** 字段块被拖起时的载荷。 */
export interface FieldDragPayload {
  kind: 'field';
  /** 字段 key。 */
  key: string;
  /** 字段类型（text / md / table / …）：落点据此过滤，**不同字段类型的关系由此表达**。 */
  type: string;
  /** 来源分组 id；null = 本来就没有组（平铺区）。 */
  from: string | null;
}

/** 分组面板被拖起时的载荷。 */
export interface GroupDragPayload {
  kind: 'group';
  /** 分组 id（组字段的 key）。 */
  id: string;
  /** 拖起时它在面板序列里的位置。 */
  index: number;
}

export type DragPayload = FieldDragPayload | GroupDragPayload;

/** 落点的接受条件：不传 = 全收；可以是静态条件，也可以是**按载荷判断的函数** 。 */
export type DropAccept =
  | {
    /** 只接这种载荷。 */
    kind?: DragKind;
    /** 只接这些字段类型（仅对 kind='field' 生效）。 */
    types?: readonly string[];
  }
  | ((payload: DragPayload) => boolean);

/** 判断某个落点接不接这个载荷。 */
export function accepts(accept: DropAccept | undefined, payload: DragPayload): boolean {
  if (!accept) return true;
  if (typeof accept === 'function') return !!accept(payload);
  if (accept.kind && accept.kind !== payload.kind) return false;
  if (accept.types && payload.kind === 'field' && !accept.types.includes(payload.type)) return false;
  return true;
}

/** 载荷的稳定标识（拖拽期间的唯一键）。 */
export function payloadId(payload: DragPayload): string {
  return payload.kind === 'field' ? `field:${payload.key}` : `group:${payload.id}`;
}
