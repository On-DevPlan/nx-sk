// blender 的 service 门面：把 core/binary-asset-service 的算子绑定到 blender。
// action 声明在 actions/*.ts（ActionBase + @action 装饰器）；这里保留同名 service 供
// 库入口 / 测试直接调用（与 mindmap / html-hub 同一条约定）。
import * as asset from '../../core/binary-asset-service.ts';
import type { BinaryAssetCtx } from '../../core/binary-asset-service.ts';

export const KIND = 'blender' as const;

export const list = (ctx: BinaryAssetCtx = {}) => asset.list(KIND, ctx);
export const get = (ctx: BinaryAssetCtx = {}) => asset.get(KIND, ctx);
export const add = (ctx: BinaryAssetCtx = {}) => asset.add(KIND, ctx);
export const put = (ctx: BinaryAssetCtx = {}) => asset.put(KIND, ctx);
export const update = (ctx: BinaryAssetCtx = {}) => asset.update(KIND, ctx);
export const rm = (ctx: BinaryAssetCtx = {}) => asset.rm(KIND, ctx);
export const addStyle = (ctx: BinaryAssetCtx = {}) => asset.addStyle(KIND, ctx);
export const switchStyle = (ctx: BinaryAssetCtx = {}) => asset.switchStyle(KIND, ctx);
export const rmStyle = (ctx: BinaryAssetCtx = {}) => asset.rmStyle(KIND, ctx);
export const historyList = (ctx: BinaryAssetCtx = {}) => asset.historyList(KIND, ctx);
export const historyRestore = (ctx: BinaryAssetCtx = {}) => asset.historyRestore(KIND, ctx);

export {
  renderList, renderGet, renderAdd, renderPut, renderUpdate, renderRm,
  renderStyle, renderHistoryList, renderHistoryRestore,
} from '../../core/binary-asset-service.ts';
