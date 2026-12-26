// blender（Blender 建模）的业务场景：告诉 agent 怎么存 .glb / .blend、怎么预览与导出。
// 写法口径见 assets/nx-sk/references/B21-Blender建模.md；零依赖（浏览器与 CLI 共用）。
import type { FieldScenarioContext, FieldScenarioParts } from '../../fieldScenario.ts';
import { BINARY_ASSET_META, binaryAssetSummary, parseBinaryAsset } from '../../binary-asset.ts';
import { BLENDER_SCHEMA } from './index.ts';

export function scenario(ctx: FieldScenarioContext): FieldScenarioParts {
  const fieldArg = `--entry ${ctx.entryId} --field ${ctx.key}`;
  const meta = BINARY_ASSET_META.blender;
  let summary = '';
  try {
    const doc = parseBinaryAsset(ctx.value, 'blender');
    if (doc.schema === BLENDER_SCHEMA && doc.items.length) summary = `当前库：${binaryAssetSummary(doc)}。`;
  } catch { /* 脏值不抛 */ }

  const info: string[] = [
    '这是 Blender 建模字段（blender）：一个字段管理多个 .glb / .blend 模型资产，每项可并存多套风格横向对比，每套风格持有一份 base64 资产引用，替换资产会把改动前推入编辑历史（最近 5 条）。',
  ];
  if (summary) info.push(summary);
  info.push(
    '值与相邻字段的分工：',
    '· blender = .glb（three.js GLTFLoader 真 3D 预览）/ .blend（仅存档与元信息，浏览器无法渲染）模型库；',
    '· rive = .riv 交互动画库（B20）；',
    '· file = 普通二进制原件归档（附件中心，不做 3D 预览）；',
    '· 值 = JSON {v:1, schema:"nx-sk/blender@1", title, summary, items:[{id,name,label,desc,tags,activeStyle,styles:[{name,ref:{format:"base64",filename,mime,size,dataBase64},history}]}]}。',
    '',
    '操作 SOP（CLI 与面板同源）：',
    `1. 看库里有什么（只列元信息，不打印 base64）：nx-sk blender list ${fieldArg} --json。`,
    `2. 读某套风格的元信息：nx-sk blender get ${fieldArg} --item <资产名>`,
    `3. 写资产（CLI 从本地 .glb / .blend 文件编码，面板走「载入资产…」）：nx-sk blender put ${fieldArg} --item <资产名> --style lowpoly --file @crate.glb。`,
    `4. 导出原始模型：nx-sk blender get ${fieldArg} --item <资产名> --out crate.glb。`,
    `5. 回滚：nx-sk blender history list ${fieldArg} --item <资产名> → nx-sk blender history restore ${fieldArg} --item <资产名> --snapshot <历史id>。`,
    '',
    `纪律：${meta.label}收 .glb / .blend，base64 上限 16M 字符（约 12MB 原始字节）；大模型请只存路径引用（reference 字段），不要把整份 base64 贴进对话或 --set。`,
    '.blend 是 Blender 私有格式，浏览器无法直接渲染——如实展示元信息与导出指引；需要面板内 3D 预览时从 Blender 导出 .glb 存成新风格。预览的 three.js 从 CDN 加载，离线仍可存取原件。',
  );

  return {
    locator: `nx-sk blender get ${fieldArg} --json`,
    info,
  };
}
