// fields 模块：字段自描述（任务 #169）的**唯一**查询入口。
//
// 每个字段实现类在代码层面自带 `behavior.describe`（短描述 / 长描述 / 专属子命令）；
// 这里把它们收成一条 CLI 命令 `nx-sk field describe [类型]`：
//   · 不带类型：字段系统总览（是什么 / Peek / 通用 CLI）+ 所有字段的短描述（帮助 agent 确认「该用哪个字段」）；
//   · 带类型：该字段的短描述 + 长描述（完整字段手册）+ 专属子命令。
//
// 输出只讲用户/agent 用得上的业务概念与用法，**不讲源码知识**（目录落点、注册表、钩子名等实现细节
// 留在 docs/field-architecture.md，不塞进 CLI 输出）。
//
// 为什么单独成模块而不是塞进 entries：描述是「字段类型」这一层的元信息，不读写任何条目；
// 模块之间不许互相 import，这里只依赖 shared 词汇表 + core 字段注册表。
import { badInput } from '../../core/errors.ts';
import { describeOf } from '../../core/fields/registry.ts';
import { canonicalFieldType, FIELD_TYPES } from '../../shared/fields/types.ts';
import { FIELD_TYPE_LABELS } from '../../shared/fields/spec.ts';
import type { FieldSubcommand, FieldType } from '../../shared/fields/types.ts';

/** 字段系统的整体总览（`field list` 与 `field describe` 不带类型时给出一份）。 */
export interface FieldArchitecture {
  model: string;
  peek: string;
  cli: string;
}

export function fieldArchitecture(): FieldArchitecture {
  return {
    model: `条目 = 结构树 + 字段值；字段 = 条目里的一格（字段名 + 类型 + 值）。字段类型共 ${FIELD_TYPES.length} 种，`
      + '面板下拉与下面的列表顺序一致。',
    peek: '主页面（卡片 / 文档视图）只做呈现；多内容字段（grill / shortcut / source / artifact / quick / dbdesign / mindmap / visualize / svg-hub / html-hub）点开进入 Peek 子页，形态有侧边预览 / 居中预览 / 整页。',
    cli: '读写通用值：nx-sk entry fields 看台账 → nx-sk entry get <条目> --json 读值 → nx-sk entry update <条目> --set 字段=值（或 --data @file.json）写回；特殊字段另有自己的子命令（见各字段子命令表）。',
  };
}

function assertFieldType(raw: unknown): FieldType {
  const type = canonicalFieldType(raw);
  if (!(FIELD_TYPES as readonly string[]).includes(type)) {
    throw badInput(`未知字段类型「${String(raw ?? '').trim()}」——可用类型：${FIELD_TYPES.join('、')}；先看 nx-sk field list`);
  }
  return type;
}

/** 列出全部字段类型（短描述 + 子命令 + 整体架构）。 */
export function listFields() {
  return {
    count: FIELD_TYPES.length,
    architecture: fieldArchitecture(),
    fields: FIELD_TYPES.map((type) => {
      const describe = describeOf(type);
      return {
        type,
        label: FIELD_TYPE_LABELS[type],
        short: describe.short,
        subcommands: describe.subcommands,
      };
    }),
  };
}

/** 读一个字段类型的完整自描述（短描述 + 长描述 + 子命令）。 */
export function describeField(raw: unknown) {
  const type = assertFieldType(raw);
  const describe = describeOf(type);
  return {
    type,
    label: FIELD_TYPE_LABELS[type],
    short: describe.short,
    long: describe.long,
    subcommands: describe.subcommands,
  };
}

function renderSubcommands(list: FieldSubcommand[]): string[] {
  if (!list.length) return ['子命令：（无专属子命令，用 entry get / entry update 读写）'];
  return ['子命令：', ...list.map((s) => `  nx-sk ${s.cli}  —  ${s.summary}`)];
}

function renderArchitecture(a: FieldArchitecture): string[] {
  return [
    '字段系统总览',
    `  ${a.model}`,
    '',
    `Peek 子页：${a.peek}`,
    `通用 CLI：${a.cli}`,
  ];
}

export function renderFieldList(d: ReturnType<typeof listFields>) {
  const lines = renderArchitecture(d.architecture);
  lines.push('', `字段类型（${d.count} 种，短描述）：`);
  // 短描述是一段话定位（不是一两个词）——每种字段占两行：类型 + 显示名一行，短描述另起一行缩进，
  // 避免 24 条长句挤成一行读不完。
  for (const f of d.fields) {
    lines.push(`  ${f.type.padEnd(11)} ${f.label}`);
    lines.push(`      ${f.short}`);
  }
  lines.push('', '看某一类的长描述与子命令：nx-sk field describe <类型>（如 nx-sk field describe visualize）');
  return lines.join('\n');
}

export function renderFieldDescribe(d: ReturnType<typeof describeField>) {
  const lines = [
    `字段类型：${d.type}（${d.label}）`,
    `短描述：${d.short}`,
    ...renderSubcommands(d.subcommands),
    '',
    '—— 长描述（完整字段手册）——',
    d.long.trim(),
  ];
  return lines.join('\n');
}
