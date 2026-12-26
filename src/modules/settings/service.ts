// settings 是**基础模块**：允许被其它模块单向只读依赖（见 eslint 互依禁列——它故意不在里面）。
// 设置的唯一读写入口在这里，别绕过去直接改 store.settings。
//
// v15：条目模板退役——defaultTemplate / navGroups / navHidden / navOrder 一并删除。
//
// 任务 #104：Jev 的 API key（`routeApiKey`）就是**明文设置项**——用户口径：
// 「token 在 db 里可以明文呀，就像配置 token 在 json 里」。它和 `routeBackend` 一样
// 存在设置表、一样随 `/api/settings` / `/api/bootstrap` 下发，`setting get` 直接看得见值。
// 老数据（任务 #102 的密文对象、任务 #96/#101 的 meta 表密文）在**读时一次性转成明文**。
// 凭据分工（用户口径）：条目里的「密钥」字段 / `key set` 清单是**给别的系统取用**的；
// nx-sk **自己**用的凭据（当前只有 Jev 的 API key）走设置表。
import { loadStore, mutateStore, pruneHistoryNow } from '../../core/store.ts';
import type { Store, StoreSettings } from '../../core/store.ts';
import { resolveEntry } from '../../core/locator.ts';
import { DEFAULT_SCOPE_LIMIT, MAX_SCOPE_LIMIT } from '../../core/default-entry.ts';
import { badInput, notFound } from '../../core/errors.ts';
import { dbFile, displayPath } from '../../core/paths.ts';
import { decryptValue, isCipherBlob } from '../../core/crypto.ts';
import { resolveVaultKey } from '../../core/vault.ts';
import { clearLegacySecret, readLegacySecret } from '../../core/secrets.ts';

export const SETTING_KEYS = ['defaultEntry', 'defaultViewMode', 'sidebarDefaultExpand', 'entryScopeLimit', 'autoSaveFields', 'fieldCopyIncludeJson', 'historyMode', 'historyCount', 'historyDays', 'routeBackend', 'routeBaseUrl', 'routeModel', 'routeApiKey', 'llmProvider', 'llmBaseUrl', 'llmModel', 'llmApiKey'];

/** 设置项类型。任务 #104 起没有 `secret` 型——Jev key 是普通明文字符串项。 */
type SettingType = 'string' | 'number' | 'boolean';

interface SettingSchemaItem {
  type: SettingType;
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
  // 任务 #66：侧边栏目录首次展示默认展开还是收起（默认是 = 展开现状不变）。
  // 手动展开/收起落盘 localStorage，这项只管「从没选过」的第一次。
  sidebarDefaultExpand: { type: 'boolean', hint: '侧边栏目录首次展示时父目录是否全部展开（否 = 首次全部收起；手动展开/收起始终被记住）' },
  entryScopeLimit: {
    type: 'number',
    min: 1,
    max: MAX_SCOPE_LIMIT,
    hint: `status 一次最多带多少条条目（含默认条目与其子条目，默认 ${DEFAULT_SCOPE_LIMIT}；超过 8 条 agent 容易认错条目）`,
  },
  // 任务 #26：编辑字段后防抖自动保存（默认否）。面板与 CLI 读同一份值。
  autoSaveFields: { type: 'boolean', hint: '编辑字段后自动保存（800ms 防抖；否 = 只走手动保存）' },
  // 任务 #139 / #141：块头「定位复制 / 业务场景复制」是否附带当前值的原文 JSON（默认否）。
  // 复制文本是给 AI / 终端的一次性消息，多数时候要的是「去哪读」；值一长就把命令淹了。
  // 密文字段无论这个开关怎么设都不附带原文（那条边界在 shared/fieldRef.ts）。
  fieldCopyIncludeJson: { type: 'boolean', hint: '复制字段（定位复制 / 业务场景复制）时附带当前值的原文 JSON（否 = 只给定位符与读命令；密文字段永远不附带）' },
  // 任务 #27：字段历史的保留方式（默认每个字段最近 50 版）。改完立即裁剪存量历史。
  historyMode: { type: 'string', enum: ['count', 'time'], hint: '字段历史保留方式：count = 只留最近 N 版；time = 只留最近 N 天' },
  historyCount: { type: 'number', min: 1, max: 1000, hint: '按条数保留：每个字段最多留多少版（默认 50）' },
  historyDays: { type: 'number', min: 1, max: 3650, hint: '按时间保留：留最近多少天（默认 90）' },
  // 任务 #96：按需求定位条目（entry route）的决策后端。
  // 任务 #102 / #104：Jev 的 API key 也进设置表（用户要「在 setting 表里看得见」）；
  // #104 起它是**普通明文字符串**项——用户口径「token 在 db 里可以明文呀」。
  // 凭据分工：条目里的「密钥」字段 / `key set` 清单是给**别的系统**取用的；
  // Jev 的 key 是 **nx-sk 自己**用的，所以在这里，不混进密钥条目。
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
  // 任务 #104：Jev 的 API key —— **nx-sk 自己**用的凭据，住在自己的设置表里
  // （条目里的「密钥」字段是给别的系统取用的，两者不混）。
  // 用户口径：**明文**，就像配置文件里的 token；`setting get` 直接看得见值。
  routeApiKey: {
    type: 'string',
    hint: 'Jev 的 API key（nx-sk 自己用；明文存在本机库设置表这一行；环境变量 JEVMODEL_API_KEY 优先；看值用 nx-sk route key get）',
  },
  // 任务 #105：quick 字段（左贴右答）用的大模型连接。和 Jev 的 key 同一条纪律——
  // 都是 nx-sk **自己**用的凭据，明文住在设置表；条目里的「密钥」字段仍是给别的系统取用的。
  llmProvider: {
    type: 'string',
    enum: ['openai-compatible', 'anthropic'],
    listed: true,
    hint: 'quick 字段用哪个平台：openai-compatible=OpenAI 官方或任何兼容网关 / anthropic=Anthropic 原生',
  },
  llmBaseUrl: {
    type: 'string',
    hint: '大模型的 API 根（默认按平台：OpenAI 兼容 https://api.openai.com/v1，Anthropic https://api.anthropic.com/v1；可指向自建代理）',
  },
  llmModel: {
    type: 'string',
    hint: '模型名（默认按平台给一个便宜的；不做白名单，网关上的任意模型名都认）',
  },
  llmApiKey: {
    type: 'string',
    hint: '大模型的 API key（nx-sk 自己用；明文存在设置表这一行；环境变量 NX_SK_LLM_API_KEY 优先）',
  },
};

export function settingsSchema() {
  return Object.entries(SCHEMA).map(([key, s]) => ({ key, ...s }));
}

// ── Jev API key（`routeApiKey`）：明文设置项 ──────────────────────────────
//
// 任务 #104：Jev key 是**明文**设置项（用户口径：「token 在 db 里可以明文呀」）。
// 读：直接给字符串；老数据（任务 #102 的密文对象、任务 #96/#101 的 meta 表密文）
//     在**读时一次性转成明文**并写回，搬完不留两份真相。
// 写：明文直接写设置表。没有第二个出口。

/** Jev API key 的设置项名。 */
export const ROUTE_API_KEY_SETTING = 'routeApiKey';

/** 任务 #105：大模型 API key 的设置项名（quick 字段用；与 Jev 的 key 分开两条）。 */
export const LLM_API_KEY_SETTING = 'llmApiKey';

/** 读 Jev API key（明文）；没配返回空串。 */
export async function readRouteApiKey(): Promise<string> {
  const store = await loadStore();
  return settleRouteApiKey(store);
}

/**
 * 设置表里 key 那一行 → 明文字符串（老数据就地迁移）。
 *
 * 三种老形态都在这里收口：
 *   · 字符串（当前形态）→ 原样返回；
 *   · 密文对象（任务 #102）→ 解密 → 明文写回设置表；
 *   · 空 + meta 表旧密文（任务 #96/#101）→ 解密 → 明文写进设置表 → 删旧行。
 * 解不开（换过口令 / 删过密钥文件）会抛 BLOCKED——不能装作「没配」。
 */
async function settleRouteApiKey(store: Store): Promise<string> {
  const raw = (store.settings as unknown as Record<string, unknown>)[ROUTE_API_KEY_SETTING];
  if (typeof raw === 'string' && raw !== '') return raw;
  if (isCipherBlob(raw)) {
    const { key } = await resolveVaultKey();
    const plain = decryptValue(key, raw);
    await writeRouteApiKey(plain);
    return plain;
  }
  if (raw !== null && raw !== undefined && raw !== '') {
    throw badInput(`设置项 ${ROUTE_API_KEY_SETTING} 的值形状不对（存储被改过？）——请重新设置一次`);
  }
  const legacy = await readLegacySecret(ROUTE_API_KEY_SETTING);
  if (!legacy) return '';
  try {
    await writeRouteApiKey(legacy);
    await clearLegacySecret(ROUTE_API_KEY_SETTING);
  } catch {
    // 搬迁失败（并发写冲突 / 库只读）：不阻断读——旧位置的值仍然可用。
  }
  return legacy;
}

/** 写 Jev API key（明文，覆盖语义）。空串 = 清除（行留着，值为空）。 */
export async function writeRouteApiKey(plaintext: unknown): Promise<void> {
  const text = String(plaintext ?? '').trim();
  // 打码值写回是真实事故（README「把打码值当成新值写回去」）：掩码串一律拒绝。
  if (text.includes('******')) {
    throw badInput('这看起来是打码后的值（含 ******），不是真的 key——请给原文');
  }
  await mutateStore((s) => {
    (s.settings as unknown as Record<string, unknown>)[ROUTE_API_KEY_SETTING] = text;
    return true;
  });
}

/** 清掉 Jev API key；返回清除前是否有值（老形态的密文也算有）。 */
export async function clearRouteApiKey(): Promise<boolean> {
  const had = await readRouteApiKey().then((v) => v !== '').catch(() => true);
  await mutateStore((s) => {
    (s.settings as unknown as Record<string, unknown>)[ROUTE_API_KEY_SETTING] = '';
    return true;
  });
  return had;
}

/**
 * 对外的设置快照（`/api/bootstrap`、面板、`--json`）。
 *
 * 任务 #104：key 是普通明文设置项，随 settings 原样下发——和配置文件里的 token 一样。
 * 唯一的例外是**老数据**：读之前先把密文对象 / meta 表密文搬成明文，
 * 免得 bootstrap 把密文 blob 当「值」渲染出来。
 */
export async function publicSettings(): Promise<StoreSettings> {
  const store = await loadStore();
  const out = { ...(store.settings as unknown as Record<string, unknown>) };
  out[ROUTE_API_KEY_SETTING] = await settleRouteApiKey(store);
  return out as unknown as StoreSettings;
}

export async function getSettings() {
  const store = await loadStore();
  const settings = { ...(store.settings as unknown as Record<string, unknown>) };
  // 任务 #104：key 明文可见（`setting get` 直接显示值）；老数据先迁移成明文。
  settings[ROUTE_API_KEY_SETTING] = await settleRouteApiKey(store);
  return { settings: settings as unknown as StoreSettings, schema: settingsSchema() };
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
  for (const k of keys) {
    const spec = SCHEMA[k];
    if (!spec) throw notFound(`未知设置项: ${k}（可用: ${SETTING_KEYS.join(', ')}）`);
    if (k === ROUTE_API_KEY_SETTING || k === LLM_API_KEY_SETTING) {
      // 任务 #104 / #105：key 明文落盘；空 = 清除；打码值（含 ******）拒绝写回。
      const text = String(patch[k] ?? '').trim();
      if (text.includes('******')) throw badInput('这看起来是打码后的值（含 ******），不是真的 key——请给原文');
      resolved[k] = text;
      continue;
    }
    resolved[k] = coerceSetting(k, patch[k], store);
  }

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
    let shown: string;
    if (s.type === 'boolean') {
      shown = v ? '是' : '否';
    } else {
      shown = (v === '' || v === undefined || v === null) ? '（空）' : String(v);
    }
    lines.push(`  ${s.key.padEnd(22)} ${shown.padEnd(22)} ${s.hint}`);
  }
  return lines.join('\n');
}

export function renderSettingSet(d: {
  status: string;
  wouldSet: unknown;
  set: Record<string, unknown>;
  before: Record<string, unknown>;
}) {
  const show = (v: unknown): string => JSON.stringify(v);
  if (d.status === 'skipped') {
    const would = (d.wouldSet && typeof d.wouldSet === 'object' ? d.wouldSet : {}) as Record<string, unknown>;
    const parts = Object.entries(would).map(([k, v]) => `${k}=${show(v)}`);
    return `试运行：将设置 ${parts.join(' ')}（未落盘）`;
  }
  const lines = ['已更新设置：'];
  for (const [k, v] of Object.entries(d.set)) lines.push(`  ${k}: ${show(d.before[k])} -> ${show(v)}`);
  return lines.join('\n');
}