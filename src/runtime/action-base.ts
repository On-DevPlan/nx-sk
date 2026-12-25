// action 的抽象基类：声明与实现写在一起，依赖经容器拿（IoC）。
//
// 形态对齐 nx-kv / server-cli-web 模板，但**契约仍是 nx-sk 的 flags 表**：
//   - `@action({ id, cli, http, args, flags, summary, render })` 标注 `run`；
//   - 元数据挂到方法函数上（WeakMap），不碰 `context.metadata`——tsx（esbuild）与
//     tsc 编译后交给 Node 的两条路径都不会丢；
//   - 收集结果直接是 `runtime/spec.ts` 的 `Action` 形状，Registry / CliApp / ApiRouter
//     对「装饰式 / 手写对象」两种通道无感，不需要改动任何一条现有链路。
//
// 与模板的差异（刻意的）：nx-sk 的入参契约是 flags 表（含 kv / json / array 的
// 逗号切分与 @file 展开），没有引入 zod——换契约是一次大迁移，不该混在「加一层」里。
import type { Action, ActionContext } from './spec.ts';
import type { Container } from './container.ts';

/** run 的第二参：传输通道标记（'cli' / 'http'）。 */
export interface ActionRunMeta {
  transport?: string;
}

/** render / serveRaw 的声明形状：方法双变（bivariance）让子类能声明具体 data / ctx 类型。 */
type BivariantRender = { bivarianceHack(data: unknown, ctx: ActionContext): unknown }['bivarianceHack'];
type BivariantServeRaw = {
  bivarianceHack(
    ctx: ActionContext,
    meta: { req: unknown; res: unknown; url: URL; transport: 'http' },
  ): unknown;
}['bivarianceHack'];

/** 装饰式 action 的声明（`run` 由被标注的方法本身提供）。 */
export type ActionDecl = Omit<Action, 'run' | 'module' | 'render' | 'serveRaw'> & {
  render?: BivariantRender;
  serveRaw?: BivariantServeRaw;
};

/**
 * 声明一个 action 规格并保留字面量类型，供 `@action(spec)` 与
 * `run(ctx: CtxOf<typeof spec>)` 共用（同一份 args/flags 既做运行时校验，也做编译期 ctx 推导）。
 */
export function actionSpec<const S extends ActionDecl>(spec: S): S {
  return spec;
}

/**
 * 全部 action 类的基类。
 *
 * 泛型 Deps 是**依赖表**（与装配方声明的 `Container<Deps>` 是同一份）：
 * `this.deps.get('settings')` 因此有精确类型，不需要在 handler 里手写泛型或断言。
 */
export abstract class ActionBase<Deps extends object = object> {
  protected readonly deps: Container<Deps>;

  constructor(deps: Container<Deps>) {
    this.deps = deps;
  }

  /** 唯一的执行入口；子类 override 并加 `@action(...)`，ctx 用 `CtxOf<typeof spec>` 精确推导。 */
  abstract run(ctx: ActionContext, meta?: ActionRunMeta): unknown;
}

/**
 * action 类的构造签名（模块清单 / 装配方用它建实例）。
 *
 * 泛型参数用 any 是**刻意的**：清单是跨模块的（每个模块的依赖表不同），
 * 而 `Container<Deps>` 在 `get` 上是协变的——用具体 Deps 反而会让「这份清单装得下
 * 任何模块的类」这一事实写不出来。依赖表的具体类型仍由各模块自己的 `Container<Deps>`
 * 钉住（`this.deps.get('settings')` 照样精确），这里只放宽**清单容器**这一层。
 */
export type ActionClass = new (deps: Container<any>) => ActionBase<any>;
