// settings 是**基础模块**：允许被其它模块单向只读依赖（见 eslint 互依禁列——它故意不在里面）。
// 设置的唯一读写入口在这里，别绕过去直接改 store.settings。
//
// v15：条目模板退役——defaultTemplate / navGroups / navHidden / navOrder 一并删除。
import { loadStore, mutateStore, pruneHistoryNow } from '../../core/store.ts';
import type { Store, StoreSettings } from '../../core/store.ts';
import { resolveEntry } from '../../core/locator.ts';
import { DEFAULT_SCOPE_LIMIT, MAX_SCOPE_LIMIT } from '../../core/default-entry.ts';
import { badInput, notFound } from '../../core/errors.ts';
import { dbFile, displayPath } from '../../core/paths.ts';

export const SETTING_KEYS = ['defaultEntry', 'defaultViewMode', 'entryScopeLimit', 'autoSaveFields', 'historyMode', 'historyCount', 'historyDays', 'routeBackend', 'routeBaseUrl', 'routeModel'];

interface SettingSchemaItem {
  type: string;
  hint: string;
  coerce?: (value: unknown, store: Store) => unknown;
  listed?: boolean;
  enum?: string[];
  min?: number;
  max?: number;
}

const SCHEMA: Record<string, SettingSchemaItem> = {
  defaultEntry: {
    type: 'string',
    hint: '默认条目 id（空 = 未设）：CLI 省略 <ref> 时作用在它上面，nx-sk status 带出它与子条目',
    coerce: coerceDefaultEntry,
    listed: true,
  },
  defaultViewMode: {
    type: 'string',
    hint: '新建条目默认呈现方式：card（卡片块）或 doc（整页文档）',
    enum: ['card', 'doc'],
    listed: true,
  },
  entryScopeLimit: {
    type: 'number',
    min: 1,
    max: MAX_SCOPE_LIMIT,
    hint: `status 一次最多带多少条条目（含默认条目与其子条目，默认 ${DEFAULT_SCOPE_LIMIT}；超过 8 条 agent 容易认错条目）`,
  },
  // 任务 #26：编辑字段后防抖自动保存（默认否）。面板与 CLI 读同一份值。
  autoSaveFields: { type: 'boolean', hint: '编辑字段后自动保存（800ms 防抖；否 = 只走手动保存）' },
  // 任务 #27：字段历史的保留方式（默认每个字段最近 50 版）。改完立即裁剪存量历史。
  historyMode: { type: 'string', enum: ['count', 'time'], hint: '字段历史保留方式：count = 只留最近 N 版；time = 只留最近 N 天' },
  historyCount: { type: 'number', min: 1, max: 1000, hint: '按条数保留：每个字段最多留多少版（默认 50）' },
  historyDays: { type: 'number', min: 1, max: 3650, hint: '按时间保留：留最近多少天（默认 90）' },
  // 任务 #96：按需求定位条目（entry route）的决策后端。
  // 这里**只放「开不开 / 用哪个后端 / 域名 / 模型」**；Jev 的 API key 存本机库密文
  // （core/secrets.ts → meta 表，命令 `nx-sk route key set`），不进 settings——
  // settings 会进 /api/bootstrap 与设置页，放进去等于把 token 渲染到界面上。
  routeBackend: {
    type: 'string',
    enum: ['off', 'heuristic', 'jev'],
    hint: 'entry route 的决策后端：off=关闭（默认）/ heuristic=本机关键词 / jev=Jev 决策模型',
    listed: true,
  },
  routeBaseUrl: {
    type: 'string',
    hint: 'Jev 的 API 根（默认 https://jevmodel.org；可指向自建代理）',
  },
  routeModel: {
    type: 'string',
    hint: 'Jev 模型名（默认 jev-latest；生产建议钉 jev-1.14.0 之类的具体版本）',
  },
};

export function settingsSchema() {
  return Object.entries(SCHEMA).map(([key, s]) => ({ key, ...s }));
}

export async function getSettings() {
  const store = await loadStore();
  return { settings: store.settings, schema: settingsSchema() };
}

/**
 * 默认条目必须指向**真实存在**的条目（空 = 不设）。
 * 存 id（不是标题）：标题会改，id 不会。
 */
function coerceDefaultEntry(value: unknown, store: Store) {
  const ref = String(value ?? '').trim();
  if (!ref) return '';
  try {
    return resolveEntry(store, ref).id;
  } catch (e) {
    const have = store.entries.slice(0, 12).map((x) => `${x.title || '（无名）'}（${x.id}）`).join('、') || '（还没有条目）';
    throw badInput(`默认条目不存在或标题有歧义: ${ref} —— ${(e as Error).message}；现有: ${have}`);
  }
}

function coerceSetting(key: string, value: unknown, store: Store) {
  const s = SCHEMA[key];
  if (!s) throw notFound(`未知设置项: ${key}（可用: ${SETTING_KEYS.join(', ')}）`);
  if (s.coerce) return s.coerce(value, store);
  if (s.type === 'boolean') {
    if (typeof value === 'boolean') return value;
    const v = String(value).trim().toLowerCase();
    if (['是', 'true', '1', 'yes'].includes(v)) return true;
    if (['否', 'false', '0', 'no', ''].includes(v)) return false;
    throw badInput(`设置项 ${key} 需要是/否，收到 ${JSON.stringify(value)}`);
  }
  const str = String(value);
  if (s.type === 'number') {
    const n = Number(value);
    if (value === '' || !Number.isFinite(n)) throw badInput(`设置项 ${key} 需要一个数字，收到 ${JSON.stringify(value)}`);
    const int = Math.trunc(n);
    if (s.min !== undefined && int < s.min) throw badInput(`设置项 ${key} 不能小于 ${s.min}（收到 ${int}）`);
    if (s.max !== undefined && int > s.max) throw badInput(`设置项 ${key} 不能大于 ${s.max}（收到 ${int}）`);
    return int;
  }
  if (s.enum && !s.enum.includes(str)) throw badInput(`设置项 ${key} 只能是 ${s.enum.join(' / ')}`);
  return str;
}

/** PATCH 语义：只改传入的项，未传的保持原值。 */
export async function updateSettings({ set, key, value, 'dry-run': dryRun }: { set?: Record<string, unknown>; key?: string; value?: unknown; 'dry-run'?: boolean } = {}) {
  let patch: Record<string, unknown> = {};
  if (set && typeof set === 'object') patch = { ...set };
  if (key !== undefined) patch[key] = value;

  const keys = Object.keys(patch);
  if (!keys.length) throw badInput('至少要给一项：setting set --key <名> --value <值>，或 --set k=v（可重复）');

  // 校验要拿 store 做参照（defaultEntry 必须是真实条目）。
  const store = await loadStore();
  const resolved: Record<string, unknown> = {};
  for (const k of keys) resolved[k] = coerceSetting(k, patch[k], store);

  if (dryRun) return { status: 'skipped', dryRun: true, wouldSet: resolved };

  const result = await mutateStore((s) => {
    const settings = s.settings as unknown as Record<string, unknown>;
    const before: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(resolved)) { before[k] = settings[k]; settings[k] = v; }
    return { before, after: { ...resolved } };
  }) as { before: Record<string, unknown>; after: Record<string, unknown> };
  // 任务 #27：保留策略改完立即对存量历史生效。
  let pruned = 0;
  if (Object.keys(resolved).some((k) => k.startsWith('history'))) pruned = await pruneHistoryNow();
  return { status: 'ok', set: result.after, before: result.before, pruned, path: displayPath(dbFile()) };
}

export function renderSettings(data: {
  schema: ReturnType<typeof settingsSchema>;
  settings: StoreSettings;
}) {
  const lines = ['当前设置（改：nx-sk setting set --set k=v）'];
  const settingsMap = data.settings as unknown as Record<string, unknown>;
  for (const s of data.schema) {
    const v = settingsMap[s.key];
    const shown = s.type === 'boolean' ? (v ? '是' : '否')
      : (v === '' || v === undefined ? '（空）' : String(v));
    lines.push(`  ${s.key.padEnd(22)} ${shown.padEnd(10)} ${s.hint}`);
  }
  return lines.join('\n');
}

export function renderSettingSet(d: {
  status: string;
  wouldSet: unknown;
  set: Record<string, unknown>;
  before: Record<string, unknown>;
}) {
  if (d.status === 'skipped') return `试运行：将设置 ${JSON.stringify(d.wouldSet)}（未落盘）`;
  const lines = ['已更新设置：'];
  for (const [k, v] of Object.entries(d.set)) lines.push(`  ${k}: ${JSON.stringify(d.before[k])} -> ${JSON.stringify(v)}`);
  return lines.join('\n');
}