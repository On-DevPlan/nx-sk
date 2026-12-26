// rive（Rive 动画）的业务场景：告诉 agent 怎么存 .riv、怎么读元信息 / 导出原件。
// 写法口径见 assets/nx-sk/references/B20-Rive动画.md；零依赖（浏览器与 CLI 共用）。
import type { FieldScenarioContext, FieldScenarioParts } from '../../fieldScenario.ts';
import { BINARY_ASSET_META, binaryAssetSummary, parseBinaryAsset } from '../../binary-asset.ts';
import { RIVE_SCHEMA } from './index.ts';

export function scenario(ctx: FieldScenarioContext): FieldScenarioParts {
  const fieldArg = `--entry ${ctx.entryId} --field ${ctx.key}`;
  const meta = BINARY_ASSET_META.rive;
  let summary = '';
  try {
    const doc = parseBinaryAsset(ctx.value, 'rive');
    if (doc.schema === RIVE_SCHEMA && doc.items.length) summary = `当前库：${binaryAssetSummary(doc)}。`;
  } catch { /* 脏值不抛 */ }

  const info: string[] = [
    '这是 Rive 动画字段（rive）：一个字段管理多个 .riv 动画资产，每项可并存多套风格横向对比，每套风格持有一份 base64 资产引用，替换资产会把改动前推入编辑历史（最近 5 条）。',
  ];
  if (summary) info.push(summary);
  info.push(
    '值与相邻字段的分工：',
    '· rive = .riv 交互动画资产库（面板在沙箱 iframe 里用 @rive-app/canvas 自动播放）；',
    '· blender = .glb / .blend 三维模型库（B21）；',
    '· file = 普通二进制原件归档（附件中心，不做动画预览）；',
    '· 值 = JSON {v:1, schema:"nx-sk/rive@1", title, summary, items:[{id,name,label,desc,tags,activeStyle,styles:[{name,ref:{format:"base64",filename,mime,size,dataBase64},history}]}]}。',
    '',
    '操作 SOP（CLI 与面板同源）：',
    `1. 看库里有什么（只列元信息，不打印 base64）：nx-sk rive list ${fieldArg} --json。`,
    `2. 读某套风格的元信息：nx-sk rive get ${fieldArg} --item <资产名>`,
    `3. 写资产（CLI 从本地 .riv 文件编码，面板走「载入资产…」）：nx-sk rive put ${fieldArg} --item <资产名> --style default --file @spinner.riv。`,
    `4. 导出原始 .riv：nx-sk rive get ${fieldArg} --item <资产名> --out spinner.riv。`,
    `5. 回滚：nx-sk rive history list ${fieldArg} --item <资产名> → nx-sk rive history restore ${fieldArg} --item <资产名> --snapshot <历史id>。`,
    '',
    `纪律：${meta.label}只收 .riv 文件，base64 上限 16M 字符（约 12MB 原始字节）；超大文件请只存路径引用（reference 字段），不要把整份 base64 贴进对话或 --set。`,
    '预览的 Rive runtime 从 CDN 加载，离线时仍可存取 / 导出原件，但预览会提示运行时不可用。',
  );

  return {
    locator: `nx-sk rive get ${fieldArg} --json`,
    info,
  };
}
