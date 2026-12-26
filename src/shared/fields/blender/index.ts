// blender（Blender 建模）的值规格：前后端共用的纯函数，零依赖。
// 一个字段管理多个 .glb / .blend 模型资产；每项可并存多套风格（单 ref 槽位），
// 每次替换把改动前推入该风格的编辑历史（最近 5 条）。值模型见 ../../binary-asset.ts。
import type { BinaryAssetDoc } from '../../binary-asset.ts';
import {
  BINARY_ASSET_META, BINARY_ASSET_SCHEMAS, binaryAssetHasContent,
  binaryAssetSummary, formatBinaryAsset, parseBinaryAsset,
} from '../../binary-asset.ts';

export const BLENDER_KIND = 'blender' as const;
export const BLENDER_SCHEMA = BINARY_ASSET_SCHEMAS.blender;
export const BLENDER_META = BINARY_ASSET_META.blender;

export function parseBlender(raw: unknown): BinaryAssetDoc {
  return parseBinaryAsset(raw, BLENDER_KIND);
}

export function blenderHasContent(doc: BinaryAssetDoc): boolean {
  return binaryAssetHasContent(doc);
}

export function blenderSummary(doc: BinaryAssetDoc): string {
  return binaryAssetSummary(doc);
}

export function formatBlender(doc: BinaryAssetDoc): string[] {
  return formatBinaryAsset(doc);
}
