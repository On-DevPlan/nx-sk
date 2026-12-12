// 按需求定位条目的门面（任务 #96）：读设置 → 选后端 → 走 router → 组装结果。
//
// 只读：不写 store、不改条目、不建条目。外发开关默认关。
// Jev 的 key 存本机库的密文（core/secrets.ts，meta 表，不进 settings / bootstrap），
// 环境变量 JEVMODEL_API_KEY 可临时覆盖。
import { badInput } from '../../core/errors.ts';
import { clearSecret, secretConfigured, writeSecret } from '../../core/secrets.ts';
import { loadStore } from '../../core/store.ts';
import { resolveEntry } from '../../core/locator.ts';
import { getSettings } from '../settings/service.ts';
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

/** 路由所需的设置（只读；key 不在这里）。 */
export async function routeConfig() {
  const { settings } = await getSettings();
  const s = settings as unknown as Record<string, unknown>;
  return {
    backend: backendOf(undefined, s.routeBackend),
    baseUrl: String(s.routeBaseUrl || DEFAULT_BASE_URL),
    model: String(s.routeModel || 'jev-latest'),
  };
}

// ── Jev API key（密文进本机库，不进 settings）─────────────────────────────
//
// 三个口都**不回显值**：set 只回「存好了」，status 只回「配没配、生效来源」。
// 这样面板、CLI、--json、日志里都不会出现明文。

export interface KeySetCtx { value?: string; 'dry-run'?: boolean }
export interface KeyClearCtx { 'dry-run'?: boolean }

export async function routeKeySet(ctx: KeySetCtx = {}) {
  // stdin 通道（`route key set -`）会带结尾换行，writeSecret 里统一 trim。
  const value = String(ctx.value ?? '');
  if (!value.trim()) throw badInput('用法: nx-sk route key set <key>（值写 - 则从 stdin 读）');
  if (ctx['dry-run']) {
    return { status: 'skipped', dryRun: true, secret: SECRET_NAME, source: 'db', envOverride: !!envApiKey() };
  }
  await writeSecret(SECRET_NAME, value);
  return {
    status: 'ok',
    secret: SECRET_NAME,
    source: 'db',
    // 环境变量优先：设了它的话，刚存进库的 key 不会生效——如实说出来，别让人以为白存。
    envOverride: !!envApiKey(),
  };
}

export async function routeKeyClear(ctx: KeyClearCtx = {}) {
  if (ctx['dry-run']) {
    return { status: 'skipped', dryRun: true, secret: SECRET_NAME, removed: false, envOverride: !!envApiKey() };
  }
  const removed = await clearSecret(SECRET_NAME);
  return {
    status: removed ? 'ok' : 'skipped',
    secret: SECRET_NAME,
    removed,
    envOverride: !!envApiKey(),
  };
}

export async function routeKeyStatus() {
  const env = !!envApiKey();
  const db = await secretConfigured(SECRET_NAME);
  return {
    status: 'ok',
    secret: SECRET_NAME,
    configured: env || db,
    // env 覆盖 db：两个都配了时真正生效的是环境变量。
    source: env ? 'env' : db ? 'db' : 'none',
    envConfigured: env,
    dbConfigured: db,
    envName: ENV_KEY,
  };
}

export function renderRouteKeySet(d: Awaited<ReturnType<typeof routeKeySet>>) {
  if (d.status === 'skipped') return '试运行：将保存 Jev API key（未落盘）';
  return [
    '已保存 Jev API key（AES-256-GCM 密文，存本机库 meta 表，不进设置 / 不进 bootstrap）。',
    d.envOverride
      ? `注意：环境变量 ${ENV_KEY} 已设置，它优先于库里的值——想让库里这份生效，先去掉环境变量。`
      : '现在 routeBackend=jev 就能直接用了。',
  ].join('\n');
}

export function renderRouteKeyClear(d: Awaited<ReturnType<typeof routeKeyClear>>) {
  if (d.status === 'skipped' && d.dryRun) return '试运行：将清除 Jev API key（未落盘）';
  const lines = [d.removed ? '已清除库里的 Jev API key。' : '库里本来就没有存 Jev API key（什么都没做）。'];
  if (d.envOverride) lines.push(`环境变量 ${ENV_KEY} 仍然设置着，jev 后端照旧可用。`);
  return lines.join('\n');
}

export function renderRouteKeyStatus(d: Awaited<ReturnType<typeof routeKeyStatus>>) {
  const src = d.source === 'env' ? `环境变量 ${d.envName}（优先）`
    : d.source === 'db' ? '本机库（密文）'
      : '未配置';
  return [
    `Jev API key：${src}`,
    d.envConfigured && d.dbConfigured ? '库和环变量都配了，实际生效的是环境变量。' : '',
    d.configured ? '' : '存：nx-sk route key set <key>（值写 - 从 stdin 读）',
  ].filter(Boolean).join('\n');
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
