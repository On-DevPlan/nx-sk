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
//   可变步骤（类型自己实现）：FIELD_SCENARIOS[type] —— null = 这个类型没有专属场景，走通用写回口径。
//   表是 Record<FieldType, …>：加字段类型时必须显式填一行（null 也是一行），漏了由 tsc 拦住。
//
// 为什么用模板方法而不是每个类型各写一份全文：抬头 / 定位符 / 读命令 / 密文纪律 / JSON 附带
// 这些口径只能有一份——类型只回答「我这个字段有什么特殊含义」（source 的领取 SOP、
// dbdesign 的评论优先级），其余由骨架统一拼。
//
// 密文字段不给业务场景：类型实现可能引用专用读口（如 source get 会直接打印明文），
// 骨架退回定位复制的安全口径（通用解析 + 打码提示），也不附带原文 JSON。
//
// 本文件零依赖（浏览器与 CLI 共用）：只做字符串拼接，不做 IO。
import { fieldRefHeadLines, fieldRefJsonLines } from './fieldRef.ts';
import type { FieldRefContext, FieldRefOptions } from './fieldRef.ts';
import { canonicalFieldType } from './fields/types.ts';
import type { FieldType } from './fields/types.ts';
import { scenario as sourceScenario } from './fields/source/scenario.ts';
import { scenario as dbdesignScenario } from './fields/dbdesign/scenario.ts';
import { scenario as mindmapScenario } from './fields/mindmap/scenario.ts';
import { scenario as visualizeScenario } from './fields/visualize/scenario.ts';
import { scenario as svgHubScenario } from './fields/svg-hub/scenario.ts';
import { scenario as htmlHubScenario } from './fields/html-hub/scenario.ts';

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

/**
 * 类型 → 业务场景实现。null = 没有专属场景（走通用写回口径）。
 * 只登记真有特殊含义的类型（当前：source / dbdesign）；其余类型不硬凑。
 */
const FIELD_SCENARIOS: Record<FieldType, FieldScenarioBuilder | null> = {
  text: null,
  textarea: null,
  number: null,
  date: null,
  month: null,
  bool: null,
  select: null,
  tags: null,
  entrylist: null,
  table: null,
  source: sourceScenario,
  shortcut: null,
  secret: null,
  file: null,
  md: null,
  reference: null,
  grill: null,
  artifact: null,
  quick: null,
  dbdesign: dbdesignScenario,
  mindmap: mindmapScenario,
  // visualize：模型写卡片片段的写法契约与沙箱纪律（写错格式 = 卡片白屏）。
  visualize: visualizeScenario,
  // svg-hub / html-hub：多演示 × 多风格的资源库，操作 SOP 走各自的 hub 命令。
  'svg-hub': svgHubScenario,
  'html-hub': htmlHubScenario,
};

/** 取某类型的业务场景实现（未知类型 / 历史脏值 → null）。 */
export function fieldScenarioOf(type: string): FieldScenarioBuilder | null {
  return (FIELD_SCENARIOS as Record<string, FieldScenarioBuilder | null>)[canonicalFieldType(type)] ?? null;
}

/** 这个类型有没有专属业务场景（壳 / 按钮问它，不写类型字面量）。 */
export function hasFieldScenario(type: string): boolean {
  return fieldScenarioOf(type) !== null;
}

/**
 * 字段 → 「业务场景复制」文本（模板方法）。
 *
 * 骨架固定：抬头 → 定位符 → 读命令 →（类型的业务场景段 | 通用写回口径）→ 可选 JSON。
 * 类型实现只填「业务场景段」——它的定位字符串（覆盖「读字段」那一行）与内部处理信息。
 */
export function fieldScenarioText(ctx: FieldRefContext, opts: FieldRefOptions = {}): string {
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
