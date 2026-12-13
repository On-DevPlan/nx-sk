// settings 是**基础模块**：允许被其它模块单向只读依赖（见 eslint 互依禁列——它故意不在里面）。
// 设置的唯一读写入口在这里，别绕过去直接改 store.settings。
//
// v15：条目模板退役——defaultTemplate / navGroups / navHidden / navOrder 一并删除。
//
// 任务 #102：设置项多了一种类型——`secret`。值以 **AES-256-GCM 密文对象**存在设置表里
// （不是明文）：设置表会随面板启动原样下发，明文进不来。
// 凭据分工（用户口径）：条目里的「密钥」字段 / `key set` 清单是**给别的系统取用**的；
// nx-sk **自己**用的凭据（当前只有 Jev 的 API key）走设置表。
import { loadStore, mutateStore, pruneHistoryNow } from '../../core/store.ts';
import type { Store, StoreSettings } from '../../core/store.ts';
import { resolveEntry } from '../../core/locator.ts';
import { DEFAULT_SCOPE_LIMIT, MAX_SCOPE_LIMIT } from '../../core/default-entry.ts';
import { badInput, notFound } from '../../core/errors.ts';
import { dbFile, displayPath } from '../../core/paths.ts';
import { maskValue } from '../../core/crypto.ts';
import {
  clearLegacySecret, decryptSecretValue, encryptSecretValue, isSecretValue, readLegacySecret,
} from '../../core/secrets.ts';

export const SETTING_KEYS = ['defaultEntry', 'defaultViewMode', 'entryScopeLimit', 'autoSaveFields', 'historyMode', 'historyCount', 'historyDays', 'routeBackend', 'routeBaseUrl', 'routeModel', 'routeApiKey'];

/** 设置项类型：`secret` = 值以密文对象存（明文不进设置表、不进 bootstrap）。 */
type SettingType = 'string' | 'number' | 'boolean' | 'secret';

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
  // 任务 #102：Jev 的 API key 也进设置表（用户要「在 setting 表里看得见」），
  // 但它是 `type: 'secret'` 的一项——值是密文对象，明文不进设置表 / bootstrap。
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
  // 任务 #102：Jev 的 API key —— **nx-sk 自己**用的凭据，所以住在自己的设置表里
  // （条目里的「密钥」字段是给别的系统取用的，两者不混）。
  // 值是 AES-256-GCM 密文对象：设置表会原样下发到面板，明文不能躺在这儿。
  routeApiKey: {
    type: 'secret',
    hint: 'Jev 的 API key（nx-sk 自己用；AES-256-GCM 密文存在本机库设置表这一行；环境变量 JEVMODEL_API_KEY 优先；看值用 nx-sk route key get）',
  },
};

export function settingsSchema() {
  return Object.entries(SCHEMA).map(([key, s]) => ({ key, ...s }));
}

// ── 密文型设置项（`type: 'secret'`）────────────────────────────────────
//
// 读：设置表那一行是密文 → 解密 → 明文。旧位置（meta 表 `secret:<name>`）读时一次性搬过来。
// 写：明文 → 加密 → 存回设置表。设置表之外没有第二个出口存它。

/**
 * 读密文型设置项的明文；没配返回 null。
 *
 * 兼容旧位置：设置表这一行空着、而 meta 表还有旧密文（任务 #96/#101 的口径）时，
 * 把值搬进设置表再删旧行——搬完只剩设置表这一处真相。搬不动就继续用旧位置的值。
 */
export async function readSecretSetting(key: string): Promise<string | null> {
  const store = await loadStore();
  const raw = (store.settings as unknown as Record<string, unknown>)[key];
  if (isSecretValue(raw)) return decryptSecretValue(raw);
  if (raw !== undefined && raw !== null && raw !== '') {
    throw badInput(`设置项 ${key} 的值不是密文对象（存储被改过？）——请重新设置一次`);
  }
  const legacy = await readLegacySecret(key);
  if (!legacy) return null;
  try {
    await writeSecretSetting(key, legacy);
    await clearLegacySecret(key);
  } catch {
    // 搬迁失败（并发写冲突 / 库只读）：不阻断读——旧位置的值仍然可用。
  }
  return legacy;
}

/** 写密文型设置项（覆盖）。空串 = 清除。 */
export async function writeSecretSetting(key: string, plaintext: unknown): Promise<void> {
  if (!SCHEMA[key] || SCHEMA[key].type !== 'secret') {
    throw badInput(`设置项 ${key} 不是密文型设置项（可用: ${SETTING_KEYS.join(', ')}）`);
  }
  const text = String(plaintext ?? '').trim();
  if (!text) {
    await clearSecretSetting(key);
    return;
  }
  const blob = await encryptSecretValue(text);
  await mutateStore((s) => {
    const settings = s.settings as unknown as Record<string, unknown>;
    settings[key] = blob;
    return true;
  });
}

/** 清掉密文型设置项（值置空，行留着 = 「这一项存在但没配」）。 */
export async function clearSecretSetting(key: string): Promise<boolean> {
  const store = await loadStore();
  const had = isSecretValue((store.settings as unknown as Record<string, unknown>)[key]);
  await mutateStore((s) => {
    const settings = s.settings as unknown as Record<string, unknown>;
    settings[key] = null;
    return true;
  });
  return had;
}

/** 密文型设置项的展示摘要（配没配 + 打码预览；解不开只报状态，不报错）。 */
export async function secretSettingSummary(key: string): Promise<{ configured: boolean; preview: string | null }> {
  let plain: string | null = null;
  try {
    plain = await readSecretSetting(key);
  } catch {
    return { configured: true, preview: null }; // 解不开 = 配过但读不出，别装作没配
  }
  return { configured: plain !== null, preview: plain ? maskValue(plain) : null };
}

/**
 * 对外的设置快照：密文型设置项一律抹成 null。
 *
 * `/api/bootstrap`、面板、`--json` 都可能整份转发 settings——密文对象不该跟着走
 * （它不是明文，但也没必要离开本机；而且面板拿到 blob 只会误以为是「值」）。
 * 要「配没配 / 打码预览」用 getSettings() 的 `secrets` 字段。
 */
export async function publicSettings(): Promise<StoreSettings> {
  const store = await loadStore();
  const out = { ...(store.settings as unknown as Record<string, unknown>) };
  for (const [key, s] of Object.entries(SCHEMA)) if (s.type === 'secret') out[key] = null;
  return out as unknown as StoreSettings;
}

export async function getSettings() {
  const store = await loadStore();
  const settings = { ...(store.settings as unknown as Record<string, unknown>) };
  const secrets: Record<string, { configured: boolean; preview: string | null }> = {};
  for (const [key, s] of Object.entries(SCHEMA)) {
    if (s.type !== 'secret') continue;
    // 密文对象**不随 settings 下发**：值只走 `secrets` 的摘要（配没配 + 打码预览），
    // 免得某个通用 JSON 视图把密文对象原样渲染出来。明文更不可能在这里。
    settings[key] = null;
    secrets[key] = await secretSettingSummary(key);
  }
  return { settings: settings as unknown as StoreSettings, schema: settingsSchema(), secrets };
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
  if (s.type === 'secret') {
    // 密文型走另一条路（要异步加密），这里只挡住明显不合法输入。
    const text = String(value ?? '').trim();
    if (value !== undefined && value !== null && value !== '' && !text) {
      throw badInput(`设置项 ${key} 需要一个非空的值`);
    }
    return text;
  }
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
    if (spec.type !== 'secret') { resolved[k] = coerceSetting(k, patch[k], store); continue; }
    // 密文型：明文进 → 密文出（空 = 清除）。落盘的是密文对象，明文不进设置表。
    const text = String(patch[k] ?? '').trim();
    resolved[k] = text ? await encryptSecretValue(text) : null;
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
  secrets?: Record<string, { configured: boolean; preview: string | null }>;
}) {
  const lines = ['当前设置（改：nx-sk setting set --set k=v）'];
  const settingsMap = data.settings as unknown as Record<string, unknown>;
  for (const s of data.schema) {
    const v = settingsMap[s.key];
    let shown: string;
    if (s.type === 'secret') {
      // 密文型：显示「配没配 + 打码预览」，**不显示密文对象，也不显示明文**。
      const st = data.secrets?.[s.key];
      shown = !st ? '（未配置）'
        : st.configured ? `已配置 ${st.preview || '[已加密]'}`.trim() : '（未配置）';
    } else if (s.type === 'boolean') {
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
  // 密文型设置项：只报「已加密」，绝不把密文对象或明文打进输出。
  const show = (k: string, v: unknown): string => {
    if (SCHEMA[k]?.type === 'secret') return v ? '（已加密）' : '（清空）';
    return JSON.stringify(v);
  };
  if (d.status === 'skipped') {
    const would = (d.wouldSet && typeof d.wouldSet === 'object' ? d.wouldSet : {}) as Record<string, unknown>;
    const parts = Object.entries(would).map(([k, v]) => `${k}=${show(k, v)}`);
    return `试运行：将设置 ${parts.join(' ')}（未落盘）`;
  }
  const lines = ['已更新设置：'];
  for (const [k, v] of Object.entries(d.set)) lines.push(`  ${k}: ${show(k, d.before[k])} -> ${show(k, v)}`);
  return lines.join('\n');
}