import { registerFieldManifest } from '../spec.ts';
import type { FieldManifest } from '../types.ts';
import { scenario } from './scenario.ts';
import { BINARY_ASSET_SCHEMAS, binaryAssetSubcommands } from '../../binary-asset.ts';
import { jsonObject } from '../detect.ts';

// blender 的共享规格 manifest：标签 / 描述 / 业务场景 / 专用读命令 / 推断 detector。
// 目录内自声明并在模块求值时自注册；中央不再维护 import 表与类型清单。
export const manifest: FieldManifest = {
  type: 'blender',
  label: 'Blender 建模（.glb / .blend 模型库）',
  short: 'Blender 建模：一个字段管理多个 .glb / .blend 模型资产，每项可并存多套风格（单资产引用槽位），替换时把改动前推入编辑历史（最近 5 条）。data 槽存 base64 资产引用，.glb 在沙箱里用 three.js 3D 预览、.blend 如实降级为元信息；动画用 rive，普通原件用 file。',
  subcommands: binaryAssetSubcommands().filter((s) => s.cli.startsWith('blender ')),
  scenario,
  getCommand: (c) => `nx-sk blender get --entry ${c.entryId} --field ${c.key} --json`,
  detect: (raw) => jsonObject(raw)?.schema === BINARY_ASSET_SCHEMAS.blender,
  detectRank: 10,
  order: 270,
  reference: "B21-Blender建模",
};

registerFieldManifest(manifest);
