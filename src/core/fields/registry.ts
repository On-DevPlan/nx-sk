// 字段行为的**唯一注册表**。
//
// `Record<FieldType, FieldBehavior>` 是编译期兜底：`FIELD_TYPES` 里加一项而这里没加，
// `tsc -b` 会报「缺少属性」。运行时另有 `behaviorOf()` 兜底到 text —— 那是为了
// store.json 里出现历史脏类型时不至于整个面板/CLI 崩掉，不是漏实现的许可。
//
// 为什么要注册表而不是 if/else：同一件事（怎么强转、哪些子值是密文、引用哪些附件）
// 以前散在 entries / render / vault / attachments / transfer / templates 六个文件里，
// 加一种类型要改六处、漏一处不会报错。收成一张表之后，加类型只需要「加行为文件 + 加一行」，
// 漏了由类型系统当场拦住。
import { FIELD_TYPES, canonicalFieldType } from '../../shared/fields/types.ts';
import type { FieldBehavior, FieldDescribe, FieldType, SealHook } from '../../shared/fields/types.ts';
// 一个字段类型一个目录（src/core/fields/<type>/index.ts），每个目录导出 behavior 与 seal；
// 本文件只做机械聚合（不再有按类型的中央分支）。
import { behavior as textBehavior, seal as textSeal } from './text/index.ts';
import { behavior as textareaBehavior, seal as textareaSeal } from './textarea/index.ts';
import { behavior as numberBehavior, seal as numberSeal } from './number/index.ts';
import { behavior as dateBehavior, seal as dateSeal } from './date/index.ts';
import { behavior as monthBehavior, seal as monthSeal } from './month/index.ts';
import { behavior as boolBehavior, seal as boolSeal } from './bool/index.ts';
import { behavior as selectBehavior, seal as selectSeal } from './select/index.ts';
import { behavior as tagsBehavior, seal as tagsSeal } from './tags/index.ts';
import { behavior as entrylistBehavior, seal as entrylistSeal } from './entrylist/index.ts';
import { behavior as tableBehavior, seal as tableSeal } from './table/index.ts';
import { behavior as sourceBehavior, seal as sourceSeal } from './source/index.ts';
import { behavior as secretBehavior, seal as secretSeal } from './secret/index.ts';
import { behavior as fileBehavior, seal as fileSeal } from './file/index.ts';
import { behavior as mdBehavior, seal as mdSeal } from './md/index.ts';
import { behavior as shortcutBehavior, seal as shortcutSeal } from './shortcut/index.ts';
import { behavior as referenceBehavior, seal as referenceSeal } from './reference/index.ts';
import { behavior as grillBehavior, seal as grillSeal } from './grill/index.ts';
import { behavior as artifactBehavior, seal as artifactSeal } from './artifact/index.ts';
import { behavior as quickBehavior, seal as quickSeal } from './quick/index.ts';
import { behavior as dbdesignBehavior, seal as dbdesignSeal } from './dbdesign/index.ts';
import { behavior as mindmapBehavior, seal as mindmapSeal } from './mindmap/index.ts';
import { behavior as visualizeBehavior, seal as visualizeSeal } from './visualize/index.ts';
import { behavior as svgHubBehavior, seal as svgHubSeal } from './svg-hub/index.ts';
import { behavior as htmlHubBehavior, seal as htmlHubSeal } from './html-hub/index.ts';
import { behavior as riveBehavior, seal as riveSeal } from './rive/index.ts';
import { behavior as blenderBehavior, seal as blenderSeal } from './blender/index.ts';

export const FIELD_BEHAVIOR: Record<FieldType, FieldBehavior> = {
  text: textBehavior,
  textarea: textareaBehavior,
  number: numberBehavior,
  date: dateBehavior,
  month: monthBehavior,
  bool: boolBehavior,
  select: selectBehavior,
  tags: tagsBehavior,
  entrylist: entrylistBehavior,
  table: tableBehavior,
  source: sourceBehavior,
  secret: secretBehavior,
  file: fileBehavior,
  md: mdBehavior,
  shortcut: shortcutBehavior,
  reference: referenceBehavior,
  grill: grillBehavior,
  artifact: artifactBehavior,
  quick: quickBehavior,
  dbdesign: dbdesignBehavior,
  mindmap: mindmapBehavior,
  visualize: visualizeBehavior,
  'svg-hub': svgHubBehavior,
  'html-hub': htmlHubBehavior,
  rive: riveBehavior,
  blender: blenderBehavior,
};

/** 写入封装的机械聚合（每类型在 defineBehavior 里声明 seal；不再有中央手写表）。 */
export const FIELD_SEAL: Record<FieldType, SealHook | null> = {
  text: textSeal,
  textarea: textareaSeal,
  number: numberSeal,
  date: dateSeal,
  month: monthSeal,
  bool: boolSeal,
  select: selectSeal,
  tags: tagsSeal,
  entrylist: entrylistSeal,
  table: tableSeal,
  source: sourceSeal,
  secret: secretSeal,
  file: fileSeal,
  md: mdSeal,
  shortcut: shortcutSeal,
  reference: referenceSeal,
  grill: grillSeal,
  artifact: artifactSeal,
  quick: quickSeal,
  dbdesign: dbdesignSeal,
  mindmap: mindmapSeal,
  visualize: visualizeSeal,
  'svg-hub': svgHubSeal,
  'html-hub': htmlHubSeal,
  rive: riveSeal,
  blender: blenderSeal,
};

/** 取某类型的写入封装；没有类型级逻辑时返回 null（调用方再走敏感标量分支）。
 *  旧名 `debug` 经 canonicalFieldType 收口到 `reference`（#124）。 */
export function sealOf(type: string): SealHook | null {
  const key = canonicalFieldType(type);
  return (FIELD_SEAL as Record<string, SealHook | null>)[key] ?? null;
}

/**
 * 字段自描述的最低门槛（任务 #170 反馈：短描述不能是一个词、长描述不能是一句话）。
 * - short ≥ 40 字：一段话定位（放什么 / 值形状 / 与相邻字段的边界）；
 * - long ≥ 300 字 + 至少一个 `##` 小节：完整手册（值形状 / 写入 / 读取 / 面板 / 常见错）。
 * 单测与启动自检共用这一份数字，不各写各的。
 */
export const DESCRIBE_MIN = { short: 40, long: 300 } as const;

/** 取某类型的自描述（短描述 / 长描述 / 专属子命令）；未知类型退到 text。 */
export function describeOf(type: string): FieldDescribe {
  const key = canonicalFieldType(type);
  const behavior = (FIELD_BEHAVIOR as Record<string, FieldBehavior>)[key] ?? FIELD_BEHAVIOR.text;
  return behavior.describe;
}

/** 八个钩子 + `cell` —— 断言用的权威清单。 */
export const FIELD_BEHAVIOR_HOOKS = [
  'normalizeDef', 'coerce', 'reveal', 'refs', 'remap', 'format', 'sensitive', 'subFields',
] as const;

/**
 * 取某类型的行为。类型不在清单里（历史脏数据）时退到 text ——
 * 与 P2 之前「未知类型走通用文本分支」的可见行为一致。
 * 旧名 `debug` 经 canonicalFieldType 收口到 `reference`（#124），老 store 照常工作。
 */
export function behaviorOf(type: string): FieldBehavior {
  const key = canonicalFieldType(type);
  return (FIELD_BEHAVIOR as Record<string, FieldBehavior>)[key] ?? FIELD_BEHAVIOR.text;
}

/**
 * 启动期自检：键集双向、钩子齐全、探针不抛。
 *
 * 编译期已经保证了键集，这里再查一遍是因为 `FIELD_BEHAVIOR` 可能被 `as` 断言或
 * 运行时拼装绕过；启动即报错比「某个类型默默走 text 兜底」容易查得多。
 */
export function assertFieldRegistry(): true {
  const keys = Object.keys(FIELD_BEHAVIOR).sort();
  const expected = [...FIELD_TYPES].sort();
  if (JSON.stringify(keys) !== JSON.stringify(expected)) {
    throw new Error(`字段注册表与 FIELD_TYPES 不一致：注册表 [${keys.join(', ')}]，清单 [${expected.join(', ')}]`);
  }
  for (const type of FIELD_TYPES) {
    const behavior: any = FIELD_BEHAVIOR[type];
    for (const hook of FIELD_BEHAVIOR_HOOKS) {
      if (typeof behavior[hook] !== 'function') {
        throw new Error(`字段类型 ${type} 缺钩子 ${hook}`);
      }
    }
    if (typeof behavior.cell !== 'boolean') {
      throw new Error(`字段类型 ${type} 的 cell 必须是布尔值`);
    }
    // 字段自描述（任务 #169 / 反馈 #170）：短描述要能定位字段（不是一两个词的标签），
    // 长描述要是完整手册（分小节，不是一句话）——长度与结构在启动期就兜住，
    // 再也不能靠「非空字符串」混过关。
    const describe = behavior.describe;
    if (!describe || typeof describe !== 'object') {
      throw new Error(`字段类型 ${type} 缺 describe（短描述 / 长描述 / 子命令）`);
    }
    if (typeof describe.short !== 'string' || describe.short.trim().length < DESCRIBE_MIN.short) {
      throw new Error(`字段类型 ${type} 的 describe.short 太短（至少 ${DESCRIBE_MIN.short} 字：要讲清放什么、值形状与相邻字段边界）`);
    }
    if (typeof describe.long !== 'string' || describe.long.trim().length < DESCRIBE_MIN.long) {
      throw new Error(`字段类型 ${type} 的 describe.long 太短（至少 ${DESCRIBE_MIN.long} 字：应是分小节的完整手册）——检查 B 篇映射或 scripts/field-long-descriptions.mjs`);
    }
    if (!/\n##\s/.test(describe.long)) {
      throw new Error(`字段类型 ${type} 的 describe.long 缺少 \`##\` 小节（应像 B 序列手册那样分节：值形状 / 写入 / 读取 / 常见错）`);
    }
    if (!Array.isArray(describe.subcommands)) {
      throw new Error(`字段类型 ${type} 的 describe.subcommands 必须是数组`);
    }
    // 探针：纯查询钩子对空值也必须给出结果，不允许「读到空值就炸」
    const probe = { key: 'probe', label: '探针', type, group: 'other' } as any;
    behavior.sensitive(probe);
    behavior.subFields(probe);
    behavior.refs(probe, null);
    behavior.format(probe, null, {});
    behavior.reveal(probe, null, {});
  }
  return true;
}

assertFieldRegistry();

