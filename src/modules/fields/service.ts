// fields 模块：字段自描述（任务 #169）的**唯一**查询入口。
//
// 每个字段实现类在代码层面自带 `behavior.describe`（短描述 / 长描述 / 专属子命令）；
// 这里把它们收成一条 CLI 命令 `nx-sk field describe [类型]`：
//   · 不带类型：字段系统的整体架构 + 所有字段的短描述（帮助 agent 确认「该用哪个字段」）；
//   · 带类型：该字段的短描述 + 长描述（完整字段手册）+ 专属子命令 + 三层落点。
//
// 为什么单独成模块而不是塞进 entries：描述是「字段类型」这一层的元信息，不读写任何条目；
// 模块之间不许互相 import，这里只依赖 shared 词汇表 + core 字段注册表。
import { badInput } from '../../core/errors.ts';
import { describeOf, FIELD_BEHAVIOR_HOOKS } from '../../core/fields/registry.ts';
import { canonicalFieldType, FIELD_TYPES } from '../../shared/fields/types.ts';
import { FIELD_TYPE_LABELS } from '../../shared/fields/spec.ts';
import type { FieldSubcommand, FieldType } from '../../shared/fields/types.ts';

/** 字段系统的整体架构（`field describe` 不带类型时与带类型时都会给出一份）。 */
export interface FieldArchitecture {
  model: string;
  layers: Array<{ layer: string; path: string; what: string }>;
  registries: string[];
  peek: string;
  cli: string;
}

export function fieldArchitecture(): FieldArchitecture {
  return {
    model: '条目 = 结构树 + 字段值；字段 = 条目里的一格（字段定义 FieldDef + 值）。字段类型是封闭枚举 FIELD_TYPES（'
      + `${FIELD_TYPES.length} 种），顺序即面板下拉顺序；未知脏类型读时兜底到 text，不崩。`,
    layers: [
      { layer: '规格 shared', path: 'src/shared/fields/<type>/manifest.ts + description.generated.ts', what: '每类型 manifest：标签 / 短长描述 / 业务场景 / 专用读命令 / detector（零依赖，前后端共用）' },
      { layer: '行为 core', path: 'src/core/fields/<type>/index.ts', what: 'defineBehavior 导出 behavior + seal：8 个钩子；describe 来自 shared manifest' },
      { layer: '控件 web', path: 'src/web/frontend/components/fields/<type>/（控件 + UI manifest）', what: '面板控件 + UI manifest（控件 / 文档 / 能力 / 字形）；内容多的字段通过 Peek 子页承载' },
    ],
    registries: [
      'FIELD_MANIFESTS（shared/fields/spec.ts）：每类型规格，机械聚合；FIELD_TYPE_LABELS / FIELD_DETECTORS 由它派生',
      'FIELD_BEHAVIOR（core/fields/registry.ts）：每类型 behavior 机械聚合，8 钩子，带启动期自检',
      'FIELD_SEAL（core/fields/registry.ts）：每类型 defineBehavior 里的 seal（null = 无类型级封装）',
      'FIELD_UI（web/components/fields/uiManifest.ts）：每类型 UI manifest；FIELD_CONTROLS / FIELD_CAPS / FIELD_GLYPHS / 文档适配均由它机械派生',
    ],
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

/** 读一个字段类型的完整自描述（短描述 + 长描述 + 子命令 + 三层落点）。 */
export function describeField(raw: unknown) {
  const type = assertFieldType(raw);
  const describe = describeOf(type);
  return {
    type,
    label: FIELD_TYPE_LABELS[type],
    short: describe.short,
    long: describe.long,
    subcommands: describe.subcommands,
    layers: {
      spec: `src/shared/fields/${type}/`,
      behavior: `src/core/fields/${type}/index.ts`,
      control: `src/web/frontend/components/fields/${type}/`,
      snapshot: '#/entries?entry=<条目id>&peek=<字段key>',
    },
    architecture: fieldArchitecture(),
    hooks: [...FIELD_BEHAVIOR_HOOKS],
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
    '三层结构（一个字段类型 = 三层同名目录）：',
    ...a.layers.map((l) => `  ${l.layer.padEnd(10)} ${l.path}  —  ${l.what}`),
    '',
    '注册表（Record<FieldType, …> 穷举，加类型漏一处编译期就红）：',
    ...a.registries.map((r) => `  - ${r}`),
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
    '三层落点：',
    `  shared 规格  ${d.layers.spec}`,
    `  core   行为  ${d.layers.behavior}`,
    `  web    控件  ${d.layers.control}`,
    `  面板入口     ${d.layers.snapshot}`,
    '',
    '—— 长描述（完整字段手册）——',
    d.long.trim(),
  ];
  return lines.join('\n');
}
