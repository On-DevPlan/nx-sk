// action 入参的 zod 契约层：声明（args / flags）→ zod schema → 归一化 + 校验一次完成。
//
// 为什么要有这一层：此前 spec.ts 里的 applySpec + coerce 是「手写 if/else 逐 type 解析」——
// 校之在哪里：缺参数、类型错、枚举错各写一遍，CLI 与 HTTP 两入口只能靠人保持同步。
// 现在声明只描述形状（必需/可选、type、enum、default），真正的校验交给 zod：
//   - 归一化（token → 值）以 transform 表达：number / boolean / array 逗号切分 /
//     kv 的 k=v / json 的 @file —— 同一份 schema 里做，不再和校验分家；
//   - 一处 safeParse，错误统一按 issue 格式化（spec.ts 的 applySpec），
//     对外文案仍是 `用法: ... —— --x 需要数字，收到 ...`，退出码与错误码不变。
//
// 声明了 `schema` 的 action：先按声明归一化（上面那份），再 pipe 给 action 自己的
// zod 契约收口——于是渐进迁移：新 action 直接写 zod，旧 action 不改也走 zod 校验。
import { readFileSync } from 'node:fs';
import { z, type ZodIssue, type ZodTypeAny } from 'zod';
import { badInput } from '../core/errors.ts';
import { BOOL_FALSE, BOOL_TRUE } from '../core/fields.ts';
import { argSpecsOf, flagSpecsOf, type Action, type ArgDecl, type ResolvedFlag } from './spec.ts';

/** 声明 → zod schema 的缓存：schema 只依赖声明，按 action 对象缓一份。 */
const CACHE = new WeakMap<Action, ZodTypeAny>();

/** 缺必填项的错误文案：`<ref>` / `--summary`（与 help 的标法一致）。 */
export function argLabelOf(spec: ArgDecl): string {
  return spec.rest ? `<${spec.name}...>` : `<${spec.name}>`;
}

export function flagLabelOf(name: string): string {
  return `--${name}`;
}

/** 同步读文件（`@file` 展开）。applySpec 在 CLI 与 HTTP 两端都是同步契约的一部分。 */
function readJsonFile(p: string, flagName: string): unknown {
  try {
    return JSON.parse(readFileSync(p, 'utf8'));
  } catch (e) {
    throw badInput(`--${flagName} 读取文件失败: ${p}（${(e as Error).message}）`);
  }
}

/**
 * 单个 flag 的归一化（token → 值）。
 *
 * 错误文案是**对外契约**（agent 按「用法:」/「需要数字」判定是参数错），所以逐个保留：
 * 旧 coerce 写什么这里就还写什么，只把「校验」搬到 zod 的 issue 通道。
 */
function coerceFlag(name: string, spec: ResolvedFlag, value: unknown): unknown {
  const type = spec.type || 'string';
  if (type === 'string') return String(value);
  if (type === 'number') {
    const n = typeof value === 'number' ? value : Number(String(value).trim());
    if (!Number.isFinite(n)) throw badInput(`--${name} 需要数字，收到 ${JSON.stringify(value)}`);
    return n;
  }
  if (type === 'boolean') {
    if (typeof value === 'boolean') return value;
    if (typeof value === 'number') return value !== 0;
    const s = String(value).trim().toLowerCase();
    if (BOOL_TRUE.includes(s)) return true;
    if (BOOL_FALSE.includes(s) || s === '') return false;
    throw badInput(`--${name} 需要是/否，收到 ${JSON.stringify(value)}`);
  }
  if (type === 'array') {
    // **每个元素都要再按逗号切一次**：CLI 解析层会把 array 型 flag 收成数组
    // （`--tags a --tags b` → ['a','b']），若只看「是不是数组」就跳过切分，
    // `--tags a,b` 会变成**一个**叫 "a,b" 的元素——文档写的「逗号分隔」就形同虚设。
    const raw = Array.isArray(value) ? value : [value];
    const out: string[] = [];
    for (const v of raw) {
      for (const piece of String(v ?? '').split(',')) {
        const s = piece.trim();
        if (s !== '') out.push(s);
      }
    }
    return out;
  }
  if (type === 'json') {
    if (typeof value === 'object' && value !== null) return value;
    const s = String(value).trim();
    // 命令行塞不下大 JSON 时用 `--data @file.json`——agent 的常用姿势
    if (s.startsWith('@')) return readJsonFile(s.slice(1), name);
    try {
      return JSON.parse(s);
    } catch (e) {
      throw badInput(`--${name} 不是合法 JSON: ${(e as Error).message}`);
    }
  }
  if (type === 'kv') {
    // CLI: `--set name=值`（可重复）；HTTP: `{set: {name: '值'}}` 或 `{set: ['name=值']}`
    if (value && typeof value === 'object' && !Array.isArray(value)) return { ...value };
    const list = Array.isArray(value) ? value : [value];
    const out: Record<string, string> = {};
    for (const item of list) {
      const s = String(item);
      const eq = s.indexOf('=');
      if (eq <= 0) throw badInput(`--${name} 需要 key=value 形式，收到 ${JSON.stringify(item)}`);
      out[s.slice(0, eq).trim()] = s.slice(eq + 1);
    }
    return out;
  }
  return value;
}

/** 空串 / null 等同于「没给」——与旧 applySpec 的口径一致（否则 `--depth ''` 会变 0）。 */
function isEmptyToken(v: unknown): boolean {
  return v === undefined || v === null || v === '';
}

/** 一个 flag 字段：transform 归一化（失败进 issue），再查 enum，最后按声明补 optional / default。 */
function flagField(name: string, spec: ResolvedFlag): ZodTypeAny {
  let s: ZodTypeAny = z.any().transform((v, ctx) => {
    if (isEmptyToken(v)) return undefined;
    try {
      return coerceFlag(name, spec, v);
    } catch (err) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: (err as Error).message });
      return z.NEVER;
    }
  });
  if (spec.enum?.length) {
    const allowed = spec.enum;
    s = s.superRefine((v, ctx) => {
      if (v === undefined || allowed.includes(v)) return;
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `--${name} 只能是 ${allowed.join(' / ')}，收到 ${JSON.stringify(v)}`,
      });
    });
  }
  if (spec.default !== undefined) return s.default(spec.default);
  return spec.required ? s : s.optional();
}

/** 一个位置参数字段：rest 收数组，其余转字符串。 */
function argField(spec: ArgDecl): ZodTypeAny {
  const s: ZodTypeAny = z.any().transform((v) => {
    if (v === undefined || v === null || v === '') return undefined;
    if (!spec.rest) return String(v);
    return Array.isArray(v) ? v.map(String) : [String(v)];
  });
  return spec.required ? s : s.optional();
}

/**
 * 声明 → zod schema。
 *
 * - 没有 `schema` 的 action：args + flags 逐字段建 schema，未知键被 strip（与旧
 *   applySpec 「严格过滤」一致：HTTP body 里的多余字段不往 service 漏）；
 * - 声明了 `schema` 的 action：上面那份改成 passthrough 再 pipe 给声明的 schema，
 *   于是 schema 自己声明的字段也能收到值。
 */
export function zodSchemaOf(action: Action): ZodTypeAny {
  const cached = CACHE.get(action);
  if (cached) return cached;

  const shape: Record<string, ZodTypeAny> = {};
  for (const a of argSpecsOf(action)) shape[a.name] = argField(a);
  for (const f of flagSpecsOf(action)) shape[f.name] = flagField(f.name, f);
  const derived: ZodTypeAny = action.schema ? z.object(shape).passthrough() : z.object(shape);
  const schema: ZodTypeAny = action.schema ? derived.pipe(action.schema) : derived;

  CACHE.set(action, schema);
  return schema;
}

/** zod issue → 一行一条：自带 `--x` / `<x>` 前缀的照旧，其余补上字段路径。 */
export function formatIssues(issues: readonly ZodIssue[]): string {
  return issues
    .map((i) => {
      const msg = i.message;
      if (/^(--|<)/.test(msg)) return msg;
      const path = i.path.join('.');
      return path ? `${path}: ${msg}` : msg;
    })
    .join('；');
}
