// `@action` 装饰器：把一条 action 的**声明**挂到类的 `run` 方法上。
//
// 单一形状：装饰式与手写对象产出同一个 `runtime/spec.ts` 的 `Action`——Registry /
// CliApp / ApiRouter / help / 一致性测试对通道无感。模块 index 统一写成
// `actions: createActions(ACTIONS, xxxContainer)`：清单 `ACTIONS` 来自 pnpm gen 扫出的
// `actions/_manifest.generated.ts`，容器按构造签名 `deps.create(Cls)` 建实例。
// （所有业务模块的 action 已统一为「actions/<name>.ts 类 + @action 装饰器 + 容器注入」。）
//
// 三条实测结论（改前先读）：
//
// (a) 元数据挂在**方法函数**上（WeakMap），不碰 `context.metadata`。
//     `Symbol.metadata` 在 tsx（esbuild）与 tsc 编译后交给 Node 的两条路径上行为不同，
//     挂函数上与运行时无关，最稳。
//
// (b) 装饰器**不改方法签名**（TC39 要求返回值与原方法兼容）：value 用泛型透传 `T`，
//     不写具体函数签名——否则每个应用点都会报「装饰器签名无法解析」。
//
// (c) Node 原生**不做装饰器转换**（`--experimental-strip-types` 直接 SyntaxError），
//     所以「直接跑 .ts」的入口（单测 / scripts）必须带 `--import tsx`；
//     发布产物走 tsc emit，装饰器由 TS 自己降级，不需要 tsx。
import type { Action, ActionContext } from './spec.ts';
import { ActionBase, type ActionClass, type ActionDecl, type ActionRunMeta } from './action-base.ts';
import type { Container } from './container.ts';

/** 装饰器元数据表：方法函数 → 声明。WeakMap 不阻止方法被 GC。 */
const META = new WeakMap<object, ActionDecl>();

/**
 * 标注一个 action 方法。用法：
 *
 * ```ts
 * const spec = actionSpec({
 *   id: 'setting.get', cli: ['setting', 'get'], http: ['GET', '/api/settings'],
 *   summary: '读取全部设置项',
 * });
 * export class SettingsGet extends ActionBase<SettingsDeps> {
 *   @action(spec)
 *   override run(_ctx: CtxOf<typeof spec>) { return this.deps.get('settings').getSettings(); }
 * }
 * ```
 */
export function action(decl: ActionDecl) {
  // 泛型 T 透传：TC39 装饰器要求返回值与原方法类型兼容；写成具体签名会让应用点全红。
  return function <T>(value: T, context: { kind: string }): T {
    if (context.kind !== 'method') {
      throw new Error(`@action 只能标注方法（收到 kind=${context.kind}）`);
    }
    META.set(value as unknown as object, decl);
    return value;
  };
}

/** 取某个方法上的 action 声明；没标注过返回 undefined。 */
export function metaOf(method: unknown): ActionDecl | undefined {
  if (typeof method !== 'function') return undefined;
  return META.get(method as object);
}

/**
 * 把一个 action 类的实例收成 `Action[]`。
 *
 * - 只扫**原型上的自有方法**（`getOwnPropertyDescriptor` 取值，不触发 getter）；
 * - 装载期自检与手写对象同口径（重复 id / 路由 :param 未在 args 声明由 registry 兜底），
 *   这里只补一条装饰式特有的检查：**同一个类里 id 重复**没有意义，直接抛。
 * - 每个 Action 的 run 以**实例**为 this 调用——类可以持有依赖（经构造注入）。
 */
export function bindActions(instance: ActionBase<object> | ActionBase<never>): Action[] {
  const proto = Object.getPrototypeOf(instance);
  const out: Action[] = [];
  for (const name of Object.getOwnPropertyNames(proto)) {
    if (name === 'constructor') continue;
    const method = Object.getOwnPropertyDescriptor(proto, name)?.value;
    const decl = metaOf(method);
    if (!decl) continue;
    const bound = method as (this: object, ctx: ActionContext, meta?: ActionRunMeta) => unknown;
    out.push({
      ...decl,
      run: (ctx: ActionContext, meta?: ActionRunMeta) => bound.call(instance, ctx, meta),
    });
  }
  const seen = new Set<string>();
  for (const a of out) {
    if (seen.has(a.id)) throw new Error(`action id 在同一个类里重复: ${a.id}（${instance.constructor.name}）`);
    seen.add(a.id);
  }
  return out;
}

/**
 * 按清单建实例并收集：模块 index 的唯一装配入口。
 * `createActions(ACTIONS, container)` 把「清单 + 容器」一步收成 actions 数组。
 */
export function createActions<D extends object>(classes: readonly ActionClass[], deps: Container<D>): Action[] {
  return classes.flatMap((Cls) => bindActions(deps.create(Cls)));
}

/** 便捷工厂：`actionsOf(Cls, container)` = `bindActions(container.create(Cls))`。 */
export function actionsOf<D extends object>(
  cls: new (deps: Container<D>) => ActionBase<D>,
  deps: Container<D>,
): Action[] {
  return bindActions(deps.create(cls));
}
