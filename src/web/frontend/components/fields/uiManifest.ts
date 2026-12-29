// 面板字段 UI manifest 的**自动装配**（#203）：每个类型的 UI 知识住在
// `components/fields/<type>/manifest.tsx`，并用 `type` 自己声明所属类型；
// 本文件用 Vite 的 `import.meta.glob` 在构建/开发期自动发现，不再维护中央 import 清单。
//
// 同时自动发现 `shared/fields/<type>/manifest.ts`：每个 manifest 在模块求值时
// 自己调用 `registerFieldManifest`，浏览器端才有 FIELD_TYPE_LABELS / fieldSpecOf
// （复制定位、业务场景等共享纯函数读的是这张自注册表）。长描述由 Node 端 core 发现层补。
import type { FieldManifest, FieldType } from '../../../../shared/fields/types.ts';
import type { FieldUiManifest } from './manifest.ts';

/** 所有 shared 字段 manifest（eager：启动时全部自注册；spec 内部按 manifest.order 重排）。 */
const SHARED_MANIFESTS = import.meta.glob<{ manifest?: FieldManifest }>('../../../../shared/fields/*/manifest.ts', { eager: true });

for (const [path, mod] of Object.entries(SHARED_MANIFESTS)) {
  const dir = path.split('/').at(-2);
  if (!mod.manifest) throw new Error(`shared/fields/${dir}/manifest.ts 缺 manifest 导出`);
  if (mod.manifest.type !== dir) {
    throw new Error(`shared/fields/${dir}/manifest.ts 的 manifest.type=${JSON.stringify(mod.manifest.type)} 与目录名不一致`);
  }
}

/** 所有字段类型的 UI manifest（Vite 自动发现）。 */
const UI_MODULES = import.meta.glob<{ ui?: FieldUiManifest }>('./*/manifest.tsx', { eager: true });

const uiEntries = Object.entries(UI_MODULES).map(([path, mod]): [FieldType, FieldUiManifest] => {
  const dir = path.split('/').at(-2) as FieldType;
  const ui = mod.ui;
  if (!ui) throw new Error(`components/fields/${dir}/manifest.tsx 缺 ui 导出`);
  if (ui.type !== dir) {
    throw new Error(`components/fields/${dir}/manifest.tsx 的 ui.type=${JSON.stringify(ui.type)} 与目录名不一致`);
  }
  return [dir, ui];
});

/** 面板已发现的字段类型（与目录一一对应；展示顺序由后端 FIELD_TYPES / 各 manifest.order 决定）。 */
export const FIELD_UI_TYPES: FieldType[] = uiEntries.map(([type]) => type);

/** 类型 → UI manifest（从每个目录的 manifest.tsx 自动装配）。 */
export const FIELD_UI: Record<FieldType, FieldUiManifest> = Object.fromEntries(uiEntries) as Record<FieldType, FieldUiManifest>;
