// 按需求定位条目的门面（任务 #96）：读设置 → 选后端 → 走 router → 组装结果。
//
// 只读：不写 store、不改条目、不建条目。外发开关默认关。
// Jev 的 key 存**本机库设置表**的密文行（settings.routeApiKey，任务 #102），
// 环境变量 JEVMODEL_API_KEY 可临时覆盖。
//
// 凭据分工（用户口径）：条目里的「密钥」字段 / `key set` 清单是**给别的系统取用**的；
// Jev 的 key 是 **nx-sk 自己**用的，所以它不走密钥条目，走设置表自己的那一行。
import { badInput } from '../../core/errors.ts';
import { maskValue } from '../../core/crypto.ts';
import { loadStore } from '../../core/store.ts';
import { resolveEntry } from '../../core/locator.ts';
import { clearSecretSetting, publicSettings, readSecretSetting, writeSecretSetting } from '../settings/service.ts';
import { createHeuristicJudge } from './backends/heuristic.ts';
import {
  DEFAULT_BASE_URL, DEFAULT_TIMEOUT_MS, ENV_KEY, SECRET_NAME,
  createJevJudge, envApiKey, missingKeyError, resolveApiKey,
} from './backends/jev.ts';
import { toPayload } from './prompt.ts';
import { DEFAULT_OPTIONS, firstLayerAsks, walkWithFallback } from './router.ts';
import type { RouteOptions } from './router.ts';
import type { Judge, RouteResult } from './types.ts';

export type RouteBackend = 'off' | 'heuristic' | 'jev';

export interface RouteCtx {
  q?: string;
  from?: string;
  backend?: string;
  'max-depth'?: number;
  beam?: number;
  'min-prob'?: number;
  margin?: number;
  'max-calls'?: number;
  'desc-max'?: number;
  'dry-run'?: boolean;
}

/** 夹住数值 flag：越界直接报用法错，而不是悄悄改成边界值。 */
function clampInt(name: string, value: unknown, def: number, min: number, max: number): number {
  if (value === undefined || value === null || value === '') return def;
  const n = Math.trunc(Number(value));
  if (!Number.isFinite(n)) throw badInput(`--${name} 需要数字，收到 ${JSON.stringify(value)}`);
  if (n < min || n > max) throw badInput(`--${name} 必须在 ${min}–${max} 之间，收到 ${n}`);
  return n;
}

function clampNum(name: string, value: unknown, def: number, min: number, max: number): number {
  if (value === undefined || value === null || value === '') return def;
  const n = Number(value);
  if (!Number.isFinite(n)) throw badInput(`--${name} 需要数字，收到 ${JSON.stringify(value)}`);
  if (n < min || n > max) throw badInput(`--${name} 必须在 ${min}–${max} 之间，收到 ${n}`);
  return n;
}

function backendOf(raw: unknown, fromSettings: unknown): RouteBackend {
  const v = String(raw ?? fromSettings ?? 'off').trim();
  if (v === 'off' || v === 'heuristic' || v === 'jev') return v;
  throw badInput(`routeBackend 只能是 off / heuristic / jev，收到 ${JSON.stringify(v)}`);
}

/** 路由所需的设置（只读；key 不在这里——它要解密，见 resolveApiKey）。 */
export async function routeConfig() {
  // publicSettings：密文项抹成 null，不触发解密——路由只需要后端 / 域名 / 模型三项。
  const s = (await publicSettings()) as unknown as Record<string, unknown>;
  return {
    backend: backendOf(undefined, s.routeBackend),
    baseUrl: String(s.routeBaseUrl || DEFAULT_BASE_URL),
    model: String(s.routeModel || 'jev-latest'),
  };
}

// ── Jev API key（密文进本机库**设置表**这一行）──────────────────────────
//
// 任务 #102：key 现在**在设置表里看得见**（一行 settings.routeApiKey，值是密文对象）。
// 三个口的行为：
//   set    → 存（覆盖）；只回「存好了 + 存在哪」。
//   status → 只回「配没配、生效来源、存在哪」+ 打码预览。
//   get    → **唯一一个会回显明文的口**：CLI 显式调用才给；HTTP 出口只给打码值。

export interface KeySetCtx { value?: string; 'dry-run'?: boolean }
export interface KeyClearCtx { 'dry-run'?: boolean }
export interface KeyGetCtx { mask?: boolean; transport?: 'cli' | 'http' }

/** key 存在哪（回答「你配置到什么地方去了」）。 */
export const KEY_STORAGE = { where: 'settings', key: SECRET_NAME, label: `本机库设置表（settings.${SECRET_NAME}，AES-256-GCM 密文）` };

/**
 * 存放位置文案。**必须容错**：面板在跑时 CLI 走代理，可能拿到旧版面板返回的数据
 * （没有 storage 字段）——渲染层不能因此崩掉，退回一句通用说明。
 */
function storageLabel(storage?: { label?: string } | null): string {
  return storage?.label || KEY_STORAGE.label;
}

export async function routeKeySet(ctx: KeySetCtx = {}) {
  // stdin 通道（`route key set -`）会带结尾换行，writeSecretSetting 里统一 trim。
  const value = String(ctx.value ?? '');
  if (!value.trim()) throw badInput('用法: nx-sk route key set <key>（值写 - 则从 stdin 读）');
  if (ctx['dry-run']) {
    return { status: 'skipped', dryRun: true, secret: SECRET_NAME, source: 'db', envOverride: !!envApiKey(), storage: KEY_STORAGE };
  }
  await writeSecretSetting(SECRET_NAME, value);
  return {
    status: 'ok',
    secret: SECRET_NAME,
    source: 'db',
    // 环境变量优先：设了它的话，刚存进库的 key 不会生效——如实说出来，别让人以为白存。
    envOverride: !!envApiKey(),
    storage: KEY_STORAGE,
  };
}

export async function routeKeyClear(ctx: KeyClearCtx = {}) {
  if (ctx['dry-run']) {
    return { status: 'skipped', dryRun: true, secret: SECRET_NAME, removed: false, envOverride: !!envApiKey(), storage: KEY_STORAGE };
  }
  const removed = await clearSecretSetting(SECRET_NAME);
  return {
    status: removed ? 'ok' : 'skipped',
    secret: SECRET_NAME,
    removed,
    envOverride: !!envApiKey(),
    storage: KEY_STORAGE,
  };
}

export async function routeKeyStatus() {
  const env = !!envApiKey();
  const db = await readSecretSetting(SECRET_NAME);
  return {
    status: 'ok',
    secret: SECRET_NAME,
    configured: env || !!db,
    // env 覆盖 db：两个都配了时真正生效的是环境变量。
    source: env ? 'env' : db ? 'db' : 'none',
    envConfigured: env,
    dbConfigured: !!db,
    envName: ENV_KEY,
    // 打码预览（`sk-1****cdef`）：确认「是我那个 key」用，不泄露原文。
    preview: db ? maskValue(db) : null,
    storage: KEY_STORAGE,
  };
}

/**
 * 回显 key。**默认给明文**——用户要的就是「看得见自己的 token」；
 * 投屏/截图时加 `--mask`。
 * HTTP 出口只给打码值：明文不通过网络回传（本机面板也不需要它）。
 */
export async function routeKeyGet(ctx: KeyGetCtx = {}) {
  const plain = await readSecretSetting(SECRET_NAME);
  if (!plain) throw badInput('库里没有存 Jev API key（存：nx-sk route key set <key>）');
  const mask = !!ctx.mask || ctx.transport === 'http';
  return {
    status: 'ok',
    secret: SECRET_NAME,
    value: mask ? maskValue(plain) : plain,
    mask,
    storage: KEY_STORAGE,
  };
}

export function renderRouteKeySet(d: Awaited<ReturnType<typeof routeKeySet>>) {
  if (d.status === 'skipped') return '试运行：将保存 Jev API key（未落盘）';
  return [
    `已保存 Jev API key（${storageLabel(d.storage)}）。`,
    d.envOverride
      ? `注意：环境变量 ${ENV_KEY} 已设置，它优先于库里的值——想让库里这份生效，先去掉环境变量。`
      : '现在 routeBackend=jev 就能直接用了。',
  ].join('\n');
}

export function renderRouteKeyClear(d: Awaited<ReturnType<typeof routeKeyClear>>) {
  if (d.status === 'skipped' && d.dryRun) return '试运行：将清除 Jev API key（未落盘）';
  const lines = [d.removed ? '已清除设置表里的 Jev API key。' : '设置表里本来就没有存 Jev API key（什么都没做）。'];
  if (d.envOverride) lines.push(`环境变量 ${ENV_KEY} 仍然设置着，jev 后端照旧可用。`);
  return lines.join('\n');
}

export function renderRouteKeyStatus(d: Awaited<ReturnType<typeof routeKeyStatus>>) {
  const src = d.source === 'env' ? `环境变量 ${d.envName}（优先）`
    : d.source === 'db' ? `本机库设置表（密文）${d.preview || ''}`
      : '未配置';
  return [
    `Jev API key：${src}`,
    `存放位置：${storageLabel(d.storage)}`,
    d.envConfigured && d.dbConfigured ? '库和环境变量都配了，实际生效的是环境变量。' : '',
    d.configured ? '' : '存：nx-sk route key set <key>（值写 - 从 stdin 读）',
  ].filter(Boolean).join('\n');
}

export function renderRouteKeyGet(d: Awaited<ReturnType<typeof routeKeyGet>>) {
  const head = `Jev API key（${storageLabel(d.storage)}）= ${d.value}`;
  return d.mask
    ? `${head}\n（已打码显示；去掉 --mask 即原文）`
    : `${head}\n（这是明文——投屏/截图前请确认，或改用 --mask）`;
}

export async function routeEntry(ctx: RouteCtx = {}): Promise<RouteResult> {
  const q = String(ctx.q ?? '').trim();
  if (!q) throw badInput('用法: nx-sk entry route "<要找什么>" —— q 不能为空');

  const cfg = await routeConfig();
  const backend = backendOf(ctx.backend, cfg.backend);
  if (backend === 'off') {
    throw badInput(
      '按需求定位条目还没开（routeBackend=off）。'
      + '\n  用 Jev 决策模型：nx-sk setting set --set routeBackend=jev，再 nx-sk route key set <key>'
      + '\n  只在本机跑：    nx-sk setting set --set routeBackend=heuristic'
      + '\n  （当前入口：nx-sk entry route "<需求>"）',
    );
  }

  const store = await loadStore();
  // `--from root` 与 entry tree / entry move 同口径：root = 根，不是一条叫 root 的条目。
  const fromRef = String(ctx.from ?? '').trim();
  const from = fromRef && fromRef !== 'root' ? resolveEntry(store, fromRef) : null;

  const opts: RouteOptions = {
    q,
    from,
    maxDepth: clampInt('max-depth', ctx['max-depth'], DEFAULT_OPTIONS.maxDepth, 1, 32),
    beam: clampInt('beam', ctx.beam, DEFAULT_OPTIONS.beam, 1, 8),
    minProb: clampNum('min-prob', ctx['min-prob'], DEFAULT_OPTIONS.minProb, 0, 1),
    margin: clampNum('margin', ctx.margin, DEFAULT_OPTIONS.margin, 0, 1),
    maxCalls: clampInt('max-calls', ctx['max-calls'], DEFAULT_OPTIONS.maxCalls, 1, 32),
    descMax: clampInt('desc-max', ctx['desc-max'], DEFAULT_OPTIONS.descMax, 20, 2000),
  };

  const heuristic = () => createHeuristicJudge(q);

  // --dry-run：不发请求，打印真实会出站的那份 payload（payload 只由 prompt.ts 生成）
  if (ctx['dry-run']) {
    const { asks, prefiltered } = firstLayerAsks(store, opts);
    const payload = toPayload(q, cfg.model, asks.map((a) => ({
      question: a.question,
      instructions: a.instructions,
      criteria: Object.fromEntries(a.candidates.map((c) => [c.id, c.text])),
    })));
    return {
      status: 'ok',
      q,
      backend,
      from: from ? { id: from.id, title: from.title || '（无名）' } : null,
      hits: [],
      cost: { depth: 0, calls: 0, ms: 0, inputTokens: 0 },
      lowConfidence: false,
      missingDesc: [],
      prefiltered,
      truncated: false,
      dryRun: {
        baseUrl: cfg.baseUrl,
        model: cfg.model,
        payload,
        note: [
          '只发第一层（当前起点这一层的候选）；后续层取决于这一层选了什么，无法预先完整展开。',
          backend === 'jev'
            ? `真跑时会 POST ${cfg.baseUrl}/v1/systemone（model=${cfg.model}，timeout=${DEFAULT_TIMEOUT_MS}ms）`
            : '当前后端是 heuristic：不会联网，这份 payload 只是「若切到 jev 会发什么」的预览',
        ].join('\n'),
      },
    };
  }

  const primary: Judge = backend === 'jev'
    ? createJevJudge(q, { baseUrl: cfg.baseUrl, model: cfg.model })
    : heuristic();

  // jev 缺 key 要在**入口**就报，而不是等 router 走到第一层才发现：
  // 目录为空 / --from 指到叶子时 router 根本不会调 judge，那样会静默返回「没找到」，
  // 让人以为是搜索没命中，而不是配置没配好。
  if (backend === 'jev' && !(await resolveApiKey()).key) throw missingKeyError();

  // jev 失败 → 降级 heuristic（结果里带 fallback，明确标出「这次不是 Jev 的答案」）。
  // heuristic 自己当主后端时，fallback 只是同一实现的第二遍（它不抛 JudgeError，实际不会走到）。
  return walkWithFallback(store, opts, primary, heuristic);
}

/** CLI 文本渲染。 */
export function renderRoute(d: RouteResult): string {
  const dry = d.dryRun;
  if (dry) {
    return [
      `试运行（未发请求）：backend=${d.backend} baseURL=${dry.baseUrl} model=${dry.model}`,
      dry.note || '',
      '出站 payload（就是真跑时会发的那份）：',
      JSON.stringify(dry.payload, null, 2),
    ].filter(Boolean).join('\n');
  }
  const lines: string[] = [];
  const head = `按需求定位：${d.q}`;
  lines.push(head);
  lines.push(`后端: ${d.backend}${d.fallback ? `（已降级：${d.fallback.reason}${d.fallback.detail ? ` · ${d.fallback.detail}` : ''}）` : ''}`
    + `　深度 ${d.cost.depth} · 请求 ${d.cost.calls} · ${d.cost.ms}ms`
    + (d.cost.inputTokens ? ` · ${d.cost.inputTokens} input tokens` : ''));
  if (d.from) lines.push(`起点: ${d.from.title}（${d.from.id}）`);
  if (!d.hits.length) {
    lines.push('没有找到匹配的条目（所有分支都判「都不合适」）。');
  } else {
    lines.push(`${d.hits.length} 条候选（按路径累计概率）：`);
    for (const h of d.hits) {
      const pct = (n: number) => `${Math.round(n * 100)}%`;
      lines.push(`  ${h.title}　${h.id}　score=${pct(h.score)}　置信=${pct(h.confidence)}　[${h.reason}]`);
      lines.push(`      路径: ${h.path.join(' / ')}`);
      if (h.desc) lines.push(`      说明: ${h.desc}`);
      for (const s of h.steps) {
        if (!s.question) continue;
        const extra = s.runnerUp ? `（次选 ${s.runnerUpP !== undefined ? pct(s.runnerUpP) : '?'}）` : '';
        lines.push(`      · ${s.pickedTitle} ${pct(s.p)}${extra}`);
      }
    }
  }
  if (d.prefiltered.length) {
    lines.push(`扇出预筛: ${d.prefiltered.map((x) => `${x.node} 丢掉 ${x.dropped} 个`).join('；')}`);
  }
  if (d.missingDesc.length) {
    lines.push(`低置信：沿途有 ${d.missingDesc.length} 个候选没写 desc（补上能让判断更准）：`);
    for (const m of d.missingDesc.slice(0, 10)) lines.push(`  ${m.title}　${m.id}`);
  }
  if (d.truncated) lines.push('已截断：层数或请求数到上限，结果是当前最优（可调 --max-depth / --max-calls）。');
  return lines.join('\n');
}
