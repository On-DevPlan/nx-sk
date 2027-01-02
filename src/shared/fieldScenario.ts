// 「业务场景复制」（任务 #141）：在「定位复制」的骨架之上，按字段类型追加业务操作说明。
//
// 与「定位复制」（./fieldRef.ts）的分工：
//   · 定位复制：只说「这个字段在哪、怎么读」——定位符 + 读条目 + 读字段；
//   · 业务场景复制（本文件）：说「这个字段怎么干活」——同一个骨架上，由字段类型自己实现
//     一个函数（FieldScenarioBuilder）返回：这个字段的**定位字符串** + **内部处理信息**
//     （操作 SOP / 优先级 / 纪律）。
//
// 模板方法：
//   骨架（固定，本文件）：抬头「字段业务场景」→ 条目 → 定位符 → 读条目 / 读字段 →
//                         [类型自己的业务场景段] → 通用写回口径 → 可选的当前值 JSON。
//   可变步骤（类型自己实现）：各类型 shared/fields/<type>/manifest.ts 的 `scenario` —— null = 这个类型没有专属场景，走通用写回口径。
//   外围装配是各类型 manifest 自注册进 shared/fields/spec.ts 的 FIELD_MANIFESTS（FieldSpec 表）：加字段类型时在自己目录的 manifest 写 `scenario`（null 也要写），漏了由 tsc 拦住；发现层自动加载，无需改中央清单。
//
// 为什么用模板方法而不是每个类型各写一份全文：抬头 / 定位符 / 读命令 / 密文纪律 / JSON 附带
// 这些口径只能有一份——类型只回答「我这个字段有什么特殊含义」（source 的领取 SOP、
// dbdesign 的评论优先级），其余由骨架统一拼。
//
// 密文字段不给业务场景：类型实现可能引用专用读口（如 source get 会直接打印明文），
// 骨架退回定位复制的安全口径（通用解析 + 打码提示），也不附带原文 JSON。
//
// ✅ 字段扩展的**正确样板**（评审 N24 点名）：模板方法 + 每类型可变零件 + 自注册表。
//    · 本文件只保留**固定骨架**（`fieldScenarioText`）：抬头 → 定位符 → 读命令 →
//      [类型自己的业务场景段] → 通用写回口径 → 可选 JSON；
//    · **每类型可变零件**：各类型的 `shared/fields/<type>/scenario.ts` 只回答
//      「这个字段怎么干活」，并在自己的 `manifest.ts` 里登记为 `scenario`；
//    · **自注册表**：中央只有 `shared/fields/spec.ts` 的 `FIELD_MANIFESTS: Record<FieldType, FieldSpec>`（各类型 manifest
//      自己 `registerFieldManifest` 注册；Node 与浏览器发现层扫描目录加载），本文件不再维护
//      `FIELD_SCENARIOS` 这类按类型分支的中央表。
//    · 测试口径（tests/unit/field-scenario.test.mjs）钉住模板输出不变；
//      以后新增字段扩展优先照抄这套「固定骨架 + 每类型 manifest 零件」。
//
// 以后新增字段类型时，scenario 组件在 manifest 里显式写 `scenario: null`（有专属场景就写 builder）；
// 骨架与类型知识分开，避免每加一个类型就改模板方法。
//
// 本文件零依赖（浏览器与 CLI 共用）：只做字符串拼接，不做 IO。
import { fieldRefHeadLines, fieldRefJsonLines } from './fieldRef.ts';
import type { FieldRefContext, FieldRefOptions } from './fieldRef.ts';
import { canonicalFieldType } from './fields/types.ts';
import { fieldSpecOf } from './fields/spec.ts';
import { wrapSystemContext } from './docLinks.ts';

/** 字段类型实现业务场景时拿到的上下文（定位信息 + 当前值）。 */
export interface FieldScenarioContext extends FieldRefContext {
  /** 当前值（草稿优先）。只用来从值里读摘要（条数等）——不把原值直接拼进文本。 */
  value?: unknown;
}

/** 业务场景的「可变步骤」：字段类型自己返回的东西。 */
export interface FieldScenarioParts {
  /** 这个字段的定位字符串：读它的精确命令（模板把它放进「读字段」那一行）。 */
  locator: string;
  /** 特殊的内部处理信息：操作 SOP / 优先级 / 纪律（按行给，原样拼进「业务场景」段）。 */
  info: string[];
}

export type FieldScenarioBuilder = (ctx: FieldScenarioContext) => FieldScenarioParts | null;

/** 取某类型的业务场景实现（未知类型 / 历史脏值 → null）。
 *  实现住在各类型目录（source / dbdesign / mindmap / visualize / svg-hub / html-hub），
 *  并由该类型的 manifest 声明；本函数只查聚合后的规格表。 */
export function fieldScenarioOf(type: string): FieldScenarioBuilder | null {
  return (fieldSpecOf(canonicalFieldType(type)).scenario as FieldScenarioBuilder | null) ?? null;
}

/** 这个类型有没有专属业务场景（壳 / 按钮问它，不写类型字面量）。 */
export function hasFieldScenario(type: string): boolean {
  return fieldScenarioOf(type) !== null;
}

/**
 * 这个字段有没有「业务场景提示词」可发给 AI / DSH。
 *
 * 非密文字段都有（有专属 scenario 用专属，没有走的通用写回口径也在 fieldScenarioText 里）；
 * 密文字段按设计不给业务场景（见文件头）。面板侧按钮与「交给 DSH」槽位统一用它判断，
 * 不写 `type === 'secret'` 这类分支。
 */
export function fieldScenarioAvailable(def: { type?: unknown; sensitive?: boolean }): boolean {
  return def.sensitive !== true && canonicalFieldType(String(def.type ?? '')) !== 'secret';
}

/**
 * 「业务场景」正文（模板方法，不包 `<nx-sk>`）：抬头 → 定位符 → 读命令 →
 * （类型的业务场景段 | 通用写回口径）→ 可选 JSON。
 * 类型实现只填「业务场景段」——它的定位字符串（覆盖「读字段」那一行）与内部处理信息。
 */
export function fieldScenarioBodyText(ctx: FieldRefContext, opts: FieldRefOptions = {}): string {
  // 密文字段不给业务场景（见文件头）；脏实现（抛错）也不该把复制动作弄崩。
  const builder = ctx.sensitive ? null : fieldScenarioOf(String(ctx.type ?? ''));
  let parts: FieldScenarioParts | null = null;
  if (builder) {
    try {
      parts = builder({ ...ctx, value: opts.value });
    } catch {
      parts = null;
    }
  }
  const lines = fieldRefHeadLines(ctx, '字段业务场景', parts?.locator);

  if (!ctx.sensitive) {
    if (parts && parts.info.length) {
      lines.push('');
      lines.push('—— 业务场景（这个字段怎么用）——');
      lines.push(...parts.info);
    } else {
      // 没有专属实现的类型：给通用写回口径（定位复制只管「读」，这里补上「怎么改」）。
      lines.push('');
      lines.push('—— 怎么改这个字段 ——');
      lines.push(`写回：nx-sk entry update ${ctx.entryId} --set "${ctx.key}=<新值>" --dry-run（演练 OK 后去掉 --dry-run；整份 JSON 用 --data @file.json）`);
      lines.push('改完用上面「读字段」那条命令确认；没登记过的键会自动登记（类型按值推断）。');
    }
  }
  lines.push(...fieldRefJsonLines(ctx, opts));
  return lines.join('\n');
}

/** 系统上下文要包 `<nx-sk>...</nx-sk>` 的类型：source 的业务场景（任务 #218）。 */
export function isWrappedSystemContext(ctx: Pick<FieldRefContext, 'type' | 'sensitive'>): boolean {
  return ctx.sensitive !== true && canonicalFieldType(String(ctx.type ?? '')) === 'source';
}

/**
 * 字段 → 「业务场景复制」文本（模板方法）。
 *
 * 骨架固定：抬头 → 定位符 → 读命令 →（类型的业务场景段 | 通用写回口径）→ 可选 JSON。
 * source 的场景是给 agent 的系统上下文：整份包进 `<nx-sk>...</nx-sk>` 方便与用户要求分层
 * （用户要求永远大于系统上下文，见 shared/docLinks.ts 的 wrapSystemContext / dshBridge）。
 */
export function fieldScenarioText(ctx: FieldRefContext, opts: FieldRefOptions = {}): string {
  const body = fieldScenarioBodyText(ctx, opts);
  return isWrappedSystemContext(ctx) ? wrapSystemContext(body) : body;
}
