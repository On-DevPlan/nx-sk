// rive（Rive 动画）的值规格：前后端共用的纯函数，零依赖。
// 一个字段管理多个 .riv 动画资产；每项可并存多套风格（单 ref 槽位），
// 每次替换把改动前推入该风格的编辑历史（最近 5 条）。值模型见 ../../binary-asset.ts。
import type { BinaryAssetDoc } from '../../binary-asset.ts';
import {
  BINARY_ASSET_META, BINARY_ASSET_SCHEMAS, binaryAssetHasContent,
  binaryAssetSummary, formatBinaryAsset, parseBinaryAsset,
} from '../../binary-asset.ts';

export const RIVE_KIND = 'rive' as const;
export const RIVE_SCHEMA = BINARY_ASSET_SCHEMAS.rive;
export const RIVE_META = BINARY_ASSET_META.rive;

export function parseRive(raw: unknown): BinaryAssetDoc {
  return parseBinaryAsset(raw, RIVE_KIND);
}

export function riveHasContent(doc: BinaryAssetDoc): boolean {
  return binaryAssetHasContent(doc);
}

export function riveSummary(doc: BinaryAssetDoc): string {
  return binaryAssetSummary(doc);
}

export function formatRive(doc: BinaryAssetDoc): string[] {
  return formatBinaryAsset(doc);
}
