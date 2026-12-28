// 块头「⋯ → 定位复制 / 业务场景复制」（任务 #139 / #141）：把面板里的一个字段变成一段能直接粘给 AI / 终端的文本。
//
// 为什么单独一个文件：条目页已经贴着行数预算，而「拼什么文本」与草稿/保存/导航无关，
// 只依赖 shared/fieldRef.ts（定位复制）与 shared/fieldScenario.ts（业务场景复制）的纯函数。
// 页面只提供上下文（条目 id / 标题 / 草稿值 / 偏好）。
//
// 口径：
//   · 定位复制 = 定位符 + `entry get` + 按类型选的「读字段」命令（shared/fieldRef.ts 唯一来源）；
//   · 业务场景复制 = 同一骨架 + 字段类型自己的操作 SOP / 内部处理口径（shared/fieldScenario.ts 模板方法）；
//   · 偏好 `fieldCopyIncludeJson`（设置页「默认行为」）决定是否附带当前值的原文 JSON，默认关；
//   · 密文字段无论偏好如何都不附带原文，也不给 `--reveal`——剪贴板内容可能被贴进聊天窗口；
//   · 值可能还没保存：草稿与服务端不一样时，在附带 JSON 的分支里标一句「草稿尚未保存」，
//     免得 AI 读到库里旧值以为复制错了。
import { fieldRefText } from '../../../../shared/fieldRef.ts';
import { fieldScenarioText } from '../../../../shared/fieldScenario.ts';
import type { FieldRefContext, FieldRefOptions } from '../../../../shared/fieldRef.ts';
import type { FieldDef } from '../../../../shared/fields/types.ts';
import type { Settings } from '../../../../shared/model.ts';
import { stableStringify } from '../../../../shared/json.ts';

/** 脏值判据与保存链同一口径（键序无关；null / undefined 视作同一份）。 */
const norm = (x: unknown): string => (x === null || x === undefined ? '' : (typeof x === 'object' ? stableStringify(x) : String(x)));

export interface CopyFieldRefDeps {
  entryId: string;
  entryTitle: string;
  /** 草稿值（面板上此刻看到的那份）。 */
  draftValues?: Record<string, unknown>;
  /** 服务端已保存的值（判「草稿未保存」用）。 */
  savedValues?: Record<string, unknown>;
  settings?: Settings | null;
}

/** 草稿与服务端不一样吗（没有两边都给值时不判脏）。 */
function draftUnsaved(def: FieldDef, deps: CopyFieldRefDeps): boolean {
  const key = String(def.key);
  return deps.draftValues !== undefined && deps.savedValues !== undefined
    && norm(deps.draftValues[key]) !== norm(deps.savedValues[key]);
}

/** 一个字段 → 定位复制文本（纯函数，便于单测与页面复用）。 */
export function fieldRefClipboard(def: FieldDef, deps: CopyFieldRefDeps): string {
  const key = String(def.key);
  return fieldRefText(
    {
      entryId: deps.entryId,
      entryTitle: deps.entryTitle,
      key,
      label: def.label,
      type: def.type,
      sensitive: def.sensitive === true || def.type === 'secret',
    },
    {
      value: deps.draftValues?.[key],
      includeJson: deps.settings?.fieldCopyIncludeJson === true,
      unsaved: draftUnsaved(def, deps),
    },
  );
}

/** 一个字段 → 业务场景的参数（定位上下文 + 附带偏好/草稿脏标记）；复制与「交给 DSH」共用一份。 */
export function fieldScenarioArgs(def: FieldDef, deps: CopyFieldRefDeps): { ctx: FieldRefContext; opts: FieldRefOptions } {
  const key = String(def.key);
  return {
    ctx: {
      entryId: deps.entryId,
      entryTitle: deps.entryTitle,
      key,
      label: def.label,
      type: def.type,
      sensitive: def.sensitive === true || def.type === 'secret',
    },
    opts: {
      value: deps.draftValues?.[key],
      includeJson: deps.settings?.fieldCopyIncludeJson === true,
      unsaved: draftUnsaved(def, deps),
    },
  };
}

/** 一个字段 → 业务场景复制文本（纯函数；模板方法在 shared/fieldScenario.ts）。 */
export function fieldScenarioClipboard(def: FieldDef, deps: CopyFieldRefDeps): string {
  const { ctx, opts } = fieldScenarioArgs(def, deps);
  return fieldScenarioText(ctx, opts);
}
