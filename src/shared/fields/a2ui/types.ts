// a2ui 字段的值模型（零依赖，前后端共用）。
//
// 值 = A2UI v1.0 的一份 surface 快照：
//   · components：官方 updateComponents 的**邻接表**（每项 {id, component, ...props}，
//     必有一个 id='root' 的根组件；children 用 id 引用别的组件，形成组件树）；
//   · dataModel：surface 的数据模型（组件属性用 `{"@path": "/user/name"}` 绑定，
//     输入类组件改值也回写到它）；
//   · catalogId：缺省 = 官方 basic v1 catalog（18 个组件 + 14 个函数）。
//
// 与 artifact / visualize 的分工：
//   · artifact  = 固定 30 种 block 的平铺列表（没有子组件、没有数据模型、没有 action）；
//   · a2ui      = 官方 @a2ui/react 渲染的组件树：有嵌套、有绑定、有 action；
//   · visualize = 模型写的一段 HTML/CSS/JS 在沙箱里跑（能自由画，但不受组件约束）。
//
// 后端只做形状归一（不校验组件 schema；校验与渲染都在面板里）。

/** A2UI 组件节点：官方 updateComponents.components 的一项（未知 props 原样保留）。 */
export interface A2uiComponentNode {
  /** 组件 id（邻接表的键；根组件必须是 root）。 */
  id: string;
  /** 组件名（basic catalog 里的 Text / Row / Card / Button …）。 */
  component: string;
  /** 各组件自己的 props（text / children / child / action / value …）。 */
  [k: string]: unknown;
}

/** a2ui 字段的完整值。 */
export interface A2uiDoc {
  v: 1;
  schema: 'nx-sk/a2ui@1';
  title?: string;
  summary?: string;
  /** A2UI surface id（缺省 main）。 */
  surfaceId?: string;
  /** catalog id（缺省 = 官方 basic v1 catalog）。 */
  catalogId?: string;
  /** 组件邻接表（必须含 root）。 */
  components: A2uiComponentNode[];
  /** surface 数据模型（根对象）。 */
  dataModel?: Record<string, unknown>;
  updatedAt?: string;
}