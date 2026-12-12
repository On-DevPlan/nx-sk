// IoC 容器：action 类的依赖**注册与解析**都在这里（对齐 nx-kv / server-cli-web 模板）。
//
// 为什么需要它（而不是模块手工 new 每个 action 类）：
//   - 「我需要什么」写在**用点**（`this.deps.get('settings')`），新增依赖不必改构造函数；
//   - 测试可以换一整个容器（注册假的 service），而不是逐个改构造参数；
//   - gen-actions 收清单时只认一个形状：`new (deps: Container) => ActionBase`。
//
// 类型安全：容器对**依赖表**泛型化。模块自己声明 `Container<{ settings: typeof service }>`，
// 于是 `get('settings')` 的返回类型自动推导、key 拼错编译期红。
// runtime 层刻意不认识任何业务模块——依赖表由装配方（模块 index）给出。
export class Container<Deps extends object = object> {
  private readonly providers = new Map<string, unknown>();

  /** 注册一个依赖（后注册覆盖先注册）。链式返回自己，便于一行装配。 */
  register<K extends keyof Deps & string>(key: K, value: Deps[K]): this {
    this.providers.set(key, value);
    return this;
  }

  /** 取依赖；没注册就运行时报错并点名 key（key 拼错在类型层已经拦过一次）。 */
  get<K extends keyof Deps & string>(key: K): Deps[K] {
    if (!this.providers.has(key)) {
      throw new Error(`依赖未注册: ${key}（已注册: ${[...this.providers.keys()].join(', ') || '无'}）`);
    }
    return this.providers.get(key) as Deps[K];
  }

  /** 用容器建实例：action 类的构造函数统一只接容器本身。 */
  create<T>(cls: new (deps: Container<Deps>) => T): T {
    return new cls(this);
  }
}

/** 进程级默认容器：没有预注册依赖——业务依赖由各模块在装配时登记。 */
export const container = new Container();
