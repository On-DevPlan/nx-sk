import { registerFieldManifest } from '../spec.ts';
import type { FieldManifest } from '../types.ts';
import { scenario } from './scenario.ts';
import { BINARY_ASSET_SCHEMAS, binaryAssetSubcommands } from '../../binary-asset.ts';
import { jsonObject } from '../detect.ts';

// rive 的共享规格 manifest：标签 / 描述 / 业务场景 / 专用读命令 / 推断 detector。
// 目录内自声明并在模块求值时自注册；中央不再维护 import 表与类型清单。
export const manifest: FieldManifest = {
  type: 'rive',
  label: 'Rive 动画（.riv 资产库）',
  short: 'Rive 动画：一个字段管理多个 .riv 动画资产，每项可并存多套风格（单资产引用槽位），替换时把改动前推入编辑历史（最近 5 条）。data 槽存 base64 资产引用，面板在沙箱 iframe 里用 @rive-app/canvas 自动播放；普通原件归档用 file，三维模型用 blender。',
  subcommands: binaryAssetSubcommands().filter((s) => s.cli.startsWith('rive ')),
  scenario,
  getCommand: (c) => `nx-sk rive get --entry ${c.entryId} --field ${c.key} --json`,
  detect: (raw) => jsonObject(raw)?.schema === BINARY_ASSET_SCHEMAS.rive,
  detectRank: 10,
  order: 260,
  reference: "B20-Rive动画",
};

registerFieldManifest(manifest);
