// action 规格：校验 / 强转 / 路由编译 / 用法串。
//
// 为什么 flag 要随 action 声明、而不是用全局白名单：
// `entry update --mask x` 里 `--mask` 是布尔型（不取值），全局白名单猜不出来；
// 只有 action 自己知道。同理 `type:'number'` 让两端都得到数字，不必各写一遍 parseInt。
//
// 校验机制：声明 → zod schema（见 action-schema.ts）→ 一处 safeParse。
// 本文件只负责「形状 + 用法串 + 路由」，不再手写逐 type 的 if/else 解析。
import { APP_NAME } from '../core/paths.ts';
import { badInput } from '../core/errors.ts';
import { zodSchemaOf, argLabelOf, flagLabelOf, formatIssues } from './action-schema.ts';
import type { ZodTypeAny, z } from 'zod';

/**
 * action 运行期上下文：键由各 action 的 args/flags 声明，经 `applySpec` 强转后注入。
 *
 * 边界层用 `unknown` 的键值表（不再用 `Record<string, any>`）；每条 action 的
 * 业务处理器用 `CtxOf<typeof spec>` 从自己的声明推导出精确键类型（见 actionSpec）。
 */
export type ActionContext = Record<string, unknown>;

export type FlagType = 'string' | 'number' | 'boolean' | 'array' | 'json' | 'kv';

export interface FlagDecl {
  type?: FlagType;
  required?: boolean;
  default?: unknown;
  enum?: unknown[];
  hint?: string;
  /**
   * 这个 string flag 的值可以从文件读：CLI 里写 `--sql @dump.sql` 或 `--sql -`（stdin）。
   * 只在 CLI 适配层展开（见 cli.ts 的 expandSafeArgs）——HTTP body 不做文件读取，
   * 否则本机任意页面都能借服务端读盘。
   */
  file?: boolean;
}

export interface ResolvedFlag {
  name: string;
  type: FlagType;
  required: boolean;
  default?: unknown;
  enum?: unknown[];
  hint?: string;
  /** 见 FlagDecl.file：CLI 层把 `@文件` / `-` 展开成文件内容。 */
  file?: boolean;
}

export interface ArgDecl {
  name: string;
  required?: boolean;
  /** 尾部收参：剩余全部位置参数收进这个字段（数组，zod 通道的 restArg 同义） */
  rest?: boolean;
}

export interface Action {
  id: string;
  module?: string;
  cli?: string[] | string[][];
  http?: string[] | null;
  args?: readonly (string | ArgDecl)[];
  flags?: Record<string, FlagDecl>;
  summary?: string;
  binaryBody?: boolean;
  maxBody?: number;
  raw?: boolean;
  /** 只读聚合出口却走 POST（批量入参塞不进 query）：豁免「写命令必须声明 --dry-run」的一致性检查。 */
  readOnly?: boolean;
  /**
   * 可选的 zod 入参契约：在 args/flags 归一化之后 pipe 进来收口。
   *
   * 声明了就由它做业务级校验（跨字段约束、范围、正则）；不声明则由声明本身派生的
   * zod schema（action-schema.ts）负责形状校验，两者走同一条 safeParse 通道。
   */
  schema?: ZodTypeAny;
  serveRaw?: (ctx: ActionContext, meta: { req: unknown; res: unknown; url: URL; transport: 'http' }) => unknown;
  run: (ctx: ActionContext, meta: { transport: 'cli' | 'http' }) => unknown;
  render?: (data: unknown, ctx: ActionContext) => unknown;
}

/** 一个 flag 声明在 run(ctx) 里对应的值类型。 */
export type FlagValue<F> =
  F extends { type: 'number' } ? number :
  F extends { type: 'boolean' } ? boolean :
  F extends { type: 'array' } ? string[] :
  F extends { type: 'kv' } ? Record<string, string> :
  F extends { type: 'json' } ? unknown :
  string;

type FlagProps<F extends Record<string, FlagDecl>> = {
  [K in keyof F as F[K] extends { required: true } ? K : never]: FlagValue<F[K]>;
} & {
  [K in keyof F as F[K] extends { required: true } ? never : K]?: FlagValue<F[K]>;
};

type ArgOne<A> =
  A extends string ? { [K in A]: string } :
  A extends { name: infer N extends string; required?: infer R }
    ? (R extends false ? { [K in N]?: string } : { [K in N]: string })
    : {};

type ArgProps<A extends readonly (string | ArgDecl)[]> =
  A extends readonly [infer H, ...infer R]
    ? ArgOne<H> & ArgProps<Extract<R, readonly (string | ArgDecl)[]>>
    : {};

/**
 * 从 action 声明推导 run(ctx) 的精确入参类型：
 *   - 位置参数（args）按名字必填 / 可选（required:false 才可选）；
 *   - flags 按 type 映射值类型（number → number / boolean → boolean / array → string[] /
 *     kv → Record<string,string> / json → unknown / 缺省 → string），required:true 的键必填。
 *
 * 有了它，action 处理器不必再手写 `ctx: {...}`，也不会退化成 `Record<string, any>`。
 */
export type CtxOf<S extends { args?: readonly (string | ArgDecl)[]; flags?: Record<string, FlagDecl>; schema?: ZodTypeAny }> =
  S extends { schema: infer Sc extends ZodTypeAny }
    ? z.output<Sc>
    : (S extends { args: infer A extends readonly (string | ArgDecl)[] } ? ArgProps<A> : {}) &
      (S extends { flags: infer F extends Record<string, FlagDecl> } ? FlagProps<F> : {});

export interface RouteShape {
  method: string;
  path: string;
  segs: string[];
  keys: string[];
  regex: RegExp;
}

export function cliPathsOf(action: Action): string[][] {
  const c = action.cli;
  // `cli: []` 也要算「没有 CLI 命令」——否则会得到一个空路径，装载期自检形同虚设
  if (!c || !c.length) return [];
  return Array.isArray(c[0]) ? (c as string[][]) : [c as string[]];
}

export function argSpecsOf(action: Action): ArgDecl[] {
  return (action.args || []).map((a) => (typeof a === 'string'
    ? { name: a, required: true }
    : { ...a, name: a.name, required: a.required !== false }));
}

export function flagSpecsOf(action: Action): ResolvedFlag[] {
  return Object.entries(action.flags || {}).map(([name, spec]) => ({ name, type: 'string', required: false, ...spec }) as ResolvedFlag);
}

/** 用法串：`nx-sk entry update <id> [--template <template>] [--mask]` */
export function usageOf(action: Action) {
  const paths = cliPathsOf(action);
  const parts = [APP_NAME, ...(paths[0] || [action.id])];
  for (const a of argSpecsOf(action)) {
    const label = a.rest ? `${a.name}...` : a.name;
    parts.push(a.required ? `<${label}>` : `[${label}]`);
  }
  for (const f of flagSpecsOf(action)) {
    if (f.type === 'boolean') { parts.push(f.required ? `--${f.name}` : `[--${f.name}]`); continue; }
    // 值的占位符优先用 enum 展开，其次显式 hint，最后才退回 flag 名——
    // `--side <side>` 这种读起来没有信息量
    const hint = f.enum ? f.enum.join('|') : f.hint || f.name;
    const token = `--${f.name} <${hint}>`;
    parts.push(f.required ? token : `[${token}]`);
  }
  return parts.join(' ');
}

/**
 * 把「两端拼出来的扁平对象」交给 zod 契约：声明派生 schema（先归一化）→ 可选的 action.schema 收口。
 *
 * 两条口径保持不变：
 *   1. 缺必填项聚合点名（`缺少必填参数: <ref> --summary`）并带 details.missing；
 *   2. 未声明的键被 strip——严格过滤是有意的，HTTP body 里的多余字段不该悄悄流进 service。
 */
export function applySpec(action: Action, raw: Record<string, unknown> = {}): ActionContext {
  const usage = usageOf(action);

  // 缺必填项先聚合（与 zod 的类型错误同一出口）：一次说清缺什么，而不是让调用方挨个补。
  const missing = [
    ...argSpecsOf(action).filter((a) => a.required && isEmptyValue(raw[a.name])).map(argLabelOf),
    ...flagSpecsOf(action)
      .filter((s) => s.required && s.default === undefined && isEmptyValue(raw[s.name]))
      .map((s) => flagLabelOf(s.name)),
  ];
  if (missing.length) {
    throw badInput(`用法: ${usage} —— 缺少必填参数: ${missing.join(' ')}`, {
      action: action.id,
      missing,
    });
  }

  const parsed = zodSchemaOf(action).safeParse(raw);
  if (!parsed.success) {
    throw badInput(`用法: ${usage} —— ${formatIssues(parsed.error.issues)}`, {
      action: action.id,
      issues: parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
    });
  }

  // 归一化后为 undefined 的键不落进 ctx（与旧 applySpec 一致：可选 flag 没给 = 没有这个键）
  const ctx = { ...(parsed.data as ActionContext) };
  for (const k of Object.keys(ctx)) if (ctx[k] === undefined) delete ctx[k];
  return ctx;
}

/** 「没给」的统一口径：undefined / null / 空串 / 空数组。 */
function isEmptyValue(v: unknown): boolean {
  return v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length);
}

export function compileRoute(http: string[]): RouteShape {
  const [method, path] = http;
  const segs = String(path).split('/').filter(Boolean);
  const keys: string[] = [];
  const parts = segs.map((s) => {
    if (s.startsWith(':')) {
      // `:name*` = 末尾通配（可跨段，捕获剩余整段）：html-hub 文件链接预览要按相对路径
      // 加载 html/css/js 与同级资源；普通 `:name` 仍只匹配单段。
      const splat = s.endsWith('*');
      keys.push(s.slice(1, splat ? -1 : undefined));
      return splat ? '(.+)' : '([^/]+)';
    }
    return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  });
  return { method: String(method).toUpperCase(), path, segs, keys, regex: new RegExp(`^/${parts.join('/')}/?$`) };
}

/**
 * 路由按「字面量段优先」排序，让**声明顺序不影响匹配**。
 * 否则 `GET /api/templates/presets` 会被 `GET /api/templates/:id` 遮蔽，
 * 而命中哪条取决于 actions 数组的顺序——有人调整顺序就静默错乱。
 */
export function compareRoutes(a: RouteShape, b: RouteShape): number {
  const n = Math.max(a.segs.length, b.segs.length);
  for (let i = 0; i < n; i++) {
    const x = a.segs[i];
    const y = b.segs[i];
    if (x === undefined) return 1; // 段数少的排后面（更笼统）
    if (y === undefined) return -1;
    const xp = x.startsWith(':') ? 1 : 0;
    const yp = y.startsWith(':') ? 1 : 0;
    if (xp !== yp) return xp - yp; // 字面量优先
  }
  return 0;
}




