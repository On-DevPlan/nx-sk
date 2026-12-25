// hub 模块的 action 工厂：html-hub / svg-hub 的命令面完全同构，只有命令前缀与槽位名不同。
//
// 一个功能域一条声明，同时给出 cli 与 http——「面板能做的 CLI 都能做」由此成为结构事实。
// 读写只走 hub-service 的同名函数；写命令全部带 --dry-run。
import * as service from './hub-service.ts';
import type { HubCtx } from './hub-service.ts';
import { HUB_SLOTS, type HubKind } from '../shared/hub.ts';
import type { FieldSubcommand } from '../shared/fields/types.ts';

/** action 的 flag 声明（与 runtime/spec.ts 的 FlagDecl 同构；core 不向上依赖 runtime，故本地声明）。 */
export interface HubActionFlag {
  type?: 'string' | 'number' | 'boolean' | 'array' | 'json' | 'kv';
  required?: boolean;
  default?: unknown;
  enum?: unknown[];
  hint?: string;
  file?: boolean;
}

/** action 声明形状（与 runtime/spec.ts 的 Action 结构兼容；装配方按同一套 cli/http/flags/run 读取）。 */
export interface HubAction {
  id: string;
  cli: string[];
  http: [string, string];
  summary: string;
  flags?: Record<string, HubActionFlag>;
  run: (ctx: HubCtx, meta?: unknown) => unknown;
  render?: (d: unknown, ctx?: unknown) => unknown;
}

function codeFlags(kind: HubKind): Record<string, HubActionFlag> {
  const flags: Record<string, HubActionFlag> = {};
  for (const slot of HUB_SLOTS[kind]) {
    flags[`code-${slot}`] = {
      type: 'string',
      file: true,
      hint: `${slot.toUpperCase()} 源码（长内容写 @文件，或 - 读标准输入）`,
    };
  }
  return flags;
}

const DRY: HubActionFlag = { type: 'boolean', hint: '试运行：只报告将发生什么，不落盘' };

function targetFlags(): Record<string, HubActionFlag> {
  return {
    entry: { type: 'string', hint: '条目（省略 = 默认条目）' },
    field: { type: 'string', hint: 'hub 字段的 id 或名称（条目里只有一个时可省略）' },
    demo: { type: 'string', hint: '演示名（name 或 label）' },
    style: { type: 'string', hint: '风格名（可省略 = 当前风格）' },
  };
}

export function makeHubActions(kind: HubKind): HubAction[] {
  const label = kind === 'svg-hub' ? 'SVG 演示库' : 'HTML 原型库';
  const path = `/api/${kind}`;
  return [
    {
      id: `${kind}.list`,
      cli: [kind, 'list'],
      http: ['GET', path],
      summary: `列出${label}里的演示（名称 / 标签 / 风格数；可按 --search / --tag 筛选）`,
      flags: {
        entry: { type: 'string', hint: '条目（省略 = 默认条目）' },
        field: { type: 'string', hint: 'hub 字段的 id 或名称' },
        search: { type: 'string', hint: '关键词（名称 / 展示名 / 描述 / 标签）' },
        tag: { type: 'array', hint: '按标签筛选（全部命中），可重复' },
      },
      run: (ctx: HubCtx = {}) => service.listDemos(kind, ctx),
      render: (d: unknown) => service.renderList(d as Parameters<typeof service.renderList>[0]),
    },
    {
      id: `${kind}.get`,
      cli: [kind, 'get'],
      http: ['GET', `${path}/demo`],
      summary: `读${label}：整份字段 / 一个演示（--demo）/ 一套风格的源码（--demo + --style）`,
      flags: targetFlags(),
      run: (ctx: HubCtx = {}) => service.getHub(kind, ctx),
      render: (d: unknown) => service.renderGet(d as Parameters<typeof service.renderGet>[0]),
    },
    {
      id: `${kind}.add`,
      cli: [kind, 'add'],
      http: ['POST', `${path}/demos`],
      summary: `新建${label}的演示（带第一套风格与源码；--dry-run 先演练）`,
      flags: {
        ...targetFlags(),
        label: { type: 'string', hint: '展示名（不给则用 --demo）' },
        desc: { type: 'string', hint: '演示描述（一句话）' },
        tags: { type: 'array', hint: '标签，逗号分隔或重复给' },
        'style-desc': { type: 'string', hint: '首套风格的描述' },
        ...codeFlags(kind),
        'dry-run': DRY,
      },
      run: (ctx: HubCtx = {}) => service.addDemo(kind, ctx),
      render: (d: unknown) => service.renderAdd(d as Parameters<typeof service.renderAdd>[0]),
    },
    {
      id: `${kind}.put`,
      cli: [kind, 'put'],
      http: ['POST', `${path}/code`],
      summary: `保存${label}某套风格的源码（风格不存在会自动新建；每次保存把改动前推入编辑历史）`,
      flags: {
        ...targetFlags(),
        ...codeFlags(kind),
        'dry-run': DRY,
      },
      run: (ctx: HubCtx = {}) => service.putSlots(kind, ctx),
      render: (d: unknown) => service.renderPut(d as Parameters<typeof service.renderPut>[0]),
    },
    {
      id: `${kind}.rm`,
      cli: [kind, 'rm'],
      http: ['POST', `${path}/remove`],
      summary: `删除${label}的一个演示（连同它的全部风格与编辑历史）`,
      flags: { ...targetFlags(), 'dry-run': DRY },
      run: (ctx: HubCtx = {}) => service.rmDemo(kind, ctx),
      render: (d: unknown) => service.renderRm(d as Parameters<typeof service.renderRm>[0]),
    },
    {
      id: `${kind}.update`,
      cli: [kind, 'update'],
      http: ['POST', `${path}/update`],
      summary: `改${label}的演示信息：--to 改演示名，--label / --desc / --tags 改展示信息`,
      flags: {
        ...targetFlags(),
        to: { type: 'string', hint: '新的演示名' },
        label: { type: 'string', hint: '新的展示名（空串 = 清除）' },
        desc: { type: 'string', hint: '新的描述（空串 = 清除）' },
        tags: { type: 'array', hint: '新的标签（整体替换）' },
        'dry-run': DRY,
      },
      run: (ctx: HubCtx = {}) => service.updateDemo(kind, ctx),
      render: (d: unknown) => service.renderUpdate(d as Parameters<typeof service.renderUpdate>[0]),
    },
    {
      id: `${kind}.style.add`,
      cli: [kind, 'style', 'add'],
      http: ['POST', `${path}/styles`],
      summary: `给演示新增一套风格（--copy-from 复制现有风格，或直接给源码；用于多套原型风格对比）`,
      flags: {
        ...targetFlags(),
        'copy-from': { type: 'string', hint: '复制哪套现有风格的源码' },
        desc: { type: 'string', hint: '风格描述（特征一句话）' },
        ...codeFlags(kind),
        'dry-run': DRY,
      },
      run: (ctx: HubCtx = {}) => service.addStyle(kind, ctx),
      render: (d: unknown) => service.renderAddStyle(d as Parameters<typeof service.renderAddStyle>[0]),
    },
    {
      id: `${kind}.style.switch`,
      cli: [kind, 'style', 'switch'],
      http: ['POST', `${path}/style-active`],
      summary: '切换演示的当前风格（面板默认预览它）',
      flags: { ...targetFlags(), 'dry-run': DRY },
      run: (ctx: HubCtx = {}) => service.switchStyle(kind, ctx),
      render: (d: unknown) => service.renderSwitchStyle(d as Parameters<typeof service.renderSwitchStyle>[0]),
    },
    {
      id: `${kind}.style.rm`,
      cli: [kind, 'style', 'rm'],
      http: ['POST', `${path}/style-remove`],
      summary: '删除一套风格（演示至少要保留一套）',
      flags: { ...targetFlags(), 'dry-run': DRY },
      run: (ctx: HubCtx = {}) => service.rmStyle(kind, ctx),
      render: (d: unknown) => service.renderRmStyle(d as Parameters<typeof service.renderRmStyle>[0]),
    },
    {
      id: `${kind}.history.list`,
      cli: [kind, 'history', 'list'],
      http: ['GET', `${path}/history`],
      summary: '列出某套风格的编辑历史（最近 5 条快照）',
      flags: targetFlags(),
      run: (ctx: HubCtx = {}) => service.historyList(kind, ctx),
      render: (d: unknown) => service.renderHistoryList(d as Parameters<typeof service.renderHistoryList>[0]),
    },
    {
      id: `${kind}.history.read`,
      cli: [kind, 'history', 'read'],
      http: ['GET', `${path}/history-entry`],
      summary: '读取某条历史快照的源码（--snapshot 给快照 id）',
      flags: { ...targetFlags(), snapshot: { type: 'string', required: true, hint: '历史快照 id' } },
      run: (ctx: HubCtx = {}) => service.historyRead(kind, ctx),
      render: (d: unknown) => service.renderHistoryRead(d as Parameters<typeof service.renderHistoryRead>[0]),
    },
    {
      id: `${kind}.history.restore`,
      cli: [kind, 'history', 'restore'],
      http: ['POST', `${path}/history-restore`],
      summary: '把历史快照恢复到当前（先把当前状态推入历史，可再回滚）',
      flags: {
        ...targetFlags(),
        snapshot: { type: 'string', required: true, hint: '历史快照 id' },
        'dry-run': DRY,
      },
      run: (ctx: HubCtx = {}) => service.historyRestore(kind, ctx),
      render: (d: unknown) => service.renderHistoryRestore(d as Parameters<typeof service.renderHistoryRestore>[0]),
    },
  ];
}

/** 字段自描述里登记的子命令（与 makeHubActions 的命令面一致，供测试对账）。 */
export function hubFieldSubcommands(kind: HubKind): FieldSubcommand[] {
  return makeHubActions(kind).map((a) => ({
    cli: a.cli.join(' '),
    summary: a.summary || '',
  }));
}
