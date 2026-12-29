// reference（资源引用）的写入封装（任务 #21 验收反馈：「不要引用结构」「结果至少是条目/条目-字段」）。
//
// v15：没有条目模板了——字段定位的 head 只能是条目 id；不是条目的 head 按坏链保留
// （#18 的「坏链留证」原则不因这条改动而变）。
// 旧类型名 debug 在写入点已由 canonicalFieldType 收口为 reference（#124）。
import { behaviorOf } from '../behavior-state.ts';
import type { RefDoc, SealContext, SealHook } from '../../../shared/fields/types.ts';

export const seal: SealHook = async ({ def, raw }: SealContext) => {
  const doc = raw === null || raw === undefined
    ? null
    : behaviorOf('reference').coerce(def, raw) as RefDoc | null;
  if (!doc || !doc.refs.length) return doc;
  return doc;
};
