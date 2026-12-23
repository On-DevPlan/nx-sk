// mind-elixir@6.0.4 的导出映射只把 `index.d.ts` 绑在包根，而类型声明里
// `export type * from './types/index'` 没被 TS 的 nodenext 解析出来；这里显式补一份
// 包装声明，让画布拿到 MindElixir 实例与 MindElixirData / NodeObj 的类型（运行时用普通
// 静态 import，与 @xyflow/react 一样是 package.json 里的普通依赖）。
declare module 'mind-elixir' {
  import type { MindElixirData as Data, NodeObj as Node } from 'mind-elixir/dist/types/types/index';
  export type MindElixirData<M = any> = Data<M>;
  export type NodeObj<M = any> = Node<M>;
  export interface MindElixirInstance {
    el: HTMLElement;
    nodeData: NodeObj;
    direction: 0 | 1 | 2 | 3;
    currentNodes: NodeObj[] | null;
    bus: {
      addListener: (type: string, handler: (...args: any[]) => void) => void;
      removeListener: (type: string, handler: (...args: any[]) => void) => void;
    };
    init: (data: MindElixirData) => Promise<Error | undefined>;
    destroy: () => void;
    getData: () => MindElixirData;
    refresh: (data?: MindElixirData) => void;
    findEle: (id: string, el?: HTMLElement) => NodeObj;
    addChild: (el?: NodeObj, node?: NodeObj) => Promise<void | undefined>;
    insertSibling: (type: 'before' | 'after', el?: NodeObj, node?: NodeObj) => Promise<void | undefined>;
    removeNodes: (tpcs: NodeObj[]) => Promise<void | undefined>;
    scaleFit: () => void;
  }
  const MindElixir: {
    new (options: Record<string, unknown>): MindElixirInstance;
  };
  export default MindElixir;
}
