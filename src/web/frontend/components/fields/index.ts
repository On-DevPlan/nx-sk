// 面板侧的**唯一控件注册表**。
//
// `Record<FieldType, Control>` 是编译期兜底：`FIELD_TYPES` 里加一项而这里没加，
// `tsc -b` 会报「缺少属性」；运行时另有 `controlOf()` 兜底到 TextControl —— 那是为了
// store.json 里出现历史脏类型时不至于整个面板白屏，不是漏实现的许可。
//
// 为什么要注册表而不是 if/else：重构前 `fieldEditor.jsx` 是一串 14 个 `if (type === …)`，
// 加一种类型要顺着读到底、漏一个只会静默退化成文本框，没有任何断言会红。
// 收成一张表之后，加类型只需要「加控件文件 + 加一行」。
import type { FieldType } from '../../../../shared/fields/types.ts';
import { FIELD_TYPES, canonicalFieldType } from '../../../../shared/fields/types.ts';
import type { Control } from './types.ts';
import { parseMindMap, mindMapNodeCount } from '../../../../shared/fields/mindmap/index.ts';
import { TextControl } from './text/index.tsx';
import { TextareaControl } from './textarea/index.tsx';
import { NumberControl } from './number/index.tsx';
import { DateControl } from './date/index.tsx';
import { MonthControl } from './month/index.tsx';
import { BoolControl } from './bool/index.tsx';
import { SelectControl } from './select/index.tsx';
import { TagsControl } from './tags/index.tsx';
import { EntryListControl } from './entrylist/index.tsx';
import { TableControl } from './table/index.tsx';
import { SourceControl } from './source/index.tsx';
import { ShortcutControl, shortcutCount } from './shortcut/index.tsx';
import { SecretControl } from './secret/index.tsx';
import { FileControl } from './file/index.tsx';
import { MdControl } from './md/index.tsx';
import { ReferenceControl } from './reference/index.tsx';
import { GrillControl } from './grill/index.tsx';
import { ArtifactControl } from './artifact/index.tsx';
import { QuickControl } from './quick/index.tsx';
import { DbDesignControl } from './dbdesign/index.tsx';
import { MindMapFieldControl } from './mindmap/index.tsx';
import { VisualizeControl } from './visualize/index.tsx';
import { SvgHubControl } from './svg-hub/index.tsx';
import { HtmlHubControl } from './html-hub/index.tsx';
import { hubCounts, parseHubDoc } from '../../../../shared/hub.ts';

export const FIELD_CONTROLS: Record<FieldType, Control> = {
  text: TextControl,
  textarea: TextareaControl,
  number: NumberControl,
  date: DateControl,
  month: MonthControl,
  bool: BoolControl,
  select: SelectControl,
  tags: TagsControl,
  entrylist: EntryListControl,
  table: TableControl,
  source: SourceControl,
  shortcut: ShortcutControl,
  secret: SecretControl,
  file: FileControl,
  md: MdControl,
  reference: ReferenceControl,
  grill: GrillControl,
  artifact: ArtifactControl,
  quick: QuickControl,
  dbdesign: DbDesignControl,
  mindmap: MindMapFieldControl,
  visualize: VisualizeControl,
  'svg-hub': SvgHubControl,
  'html-hub': HtmlHubControl,
};

/**
 * 字段类型的**能力表**：页面层（条目页 / 正文板 / 列表行）只读这张表，
 * 不再自己写 `type === 'source'` 这类分支。
 *
 * 为什么放在控件注册表旁边：能力是「这个控件长什么样、能怎么用」的一部分，
 * 与控件同生共死；拆到页面里就变成第二个真相，加类型时必漏一处。
 * `Record<FieldType, …>` 保证加类型时这里必须补一行（`tsc -b` 报缺属性）。
 */
export interface FieldCapability {
  /** 出现在「添加字段」的类型下拉里（`source` 是内置袋，不手动添加）。 */
  addable: boolean;
  /** 空块可就地转换：需要额外列/子字段配置的类型不给转，否则转出空壳。 */
  convertible: boolean;
  /** 控件自带标题：壳不再画块头文字（否则看起来套了两层）。 */
  selfHead: boolean;
  /** 新块默认标题用「文本」而不是类型标签（纯正文类字段）。 */
  plain: boolean;
  /** 条目列表行显示「N 组 · M 条」这类计数摘要。 */
  listCount: boolean;
  /**
   * 内置「乱入袋」：每个条目自带一块（任务 #114 的命令输入条挂在它上面）。
   * 页面据此找袋，不写 `type === 'source'` 这类分支。
   */
  builtinBag: boolean;
  /**
   * 字段有 **Peek 子页**（点开入口进入独立的 Peek 页面）。
   * 所有有 Peek 子页的类型都要在这里登记，并在控件里用 `useFieldPeek`
   * 接入 `?entry=<id>&peek=<fieldKey>` 深链（刷新后可直达同一字段的 Peek 子页）。
   */
  peek: boolean;
}

const CAP = (patch: Partial<FieldCapability> = {}): FieldCapability => ({
  addable: true, convertible: true, selfHead: false, plain: false, listCount: false, builtinBag: false, peek: false, ...patch,
});

export const FIELD_CAPS: Record<FieldType, FieldCapability> = {
  text: CAP({ plain: true }),
  textarea: CAP({ plain: true }),
  number: CAP(),
  date: CAP(),
  month: CAP(),
  bool: CAP(),
  select: CAP(),
  tags: CAP(),
  // 需要先配列 / 子字段，空块直接转只会得到空壳
  entrylist: CAP({ convertible: false }),
  table: CAP({ convertible: false }),
  // 内置资料袋：不是手动添加的类型，折叠条自带标题，且是全站唯一的「乱入袋」
  source: CAP({ addable: false, convertible: false, selfHead: true, builtinBag: true, peek: true }),
  secret: CAP(),
  file: CAP({ convertible: false }),
  md: CAP({ plain: true }),
  shortcut: CAP({ convertible: false, listCount: true, peek: true }),
  reference: CAP({ convertible: false }),
  grill: CAP({ convertible: false, peek: true }),
  artifact: CAP({ convertible: false, peek: true }),
  // 工作台自带标题与两栏版式；空块转过来也能用（提示词与输入都在值里），但先建块更清楚
  quick: CAP({ convertible: false, peek: true }),
  // 画布自带标题与整页版式；空块转过来只是个空画布，先建块再打开更清楚
  dbdesign: CAP({ convertible: false, peek: true }),
  mindmap: CAP({ convertible: false, peek: true }),
  // 可视化卡片：片段在沙箱里跑，空块转过来没有片段可跑，先建块再打开更清楚。
  visualize: CAP({ convertible: false, peek: true }),
  // svg-hub / html-hub：演示库工作台（画廊 ↔ 工作台）在 Peek 子页里；空块没有演示可编辑，先建块更清楚。
  'svg-hub': CAP({ convertible: false, peek: true, listCount: true }),
  'html-hub': CAP({ convertible: false, peek: true, listCount: true }),
};

/** 未知类型（历史脏数据）按 text 的能力处理，与 `controlOf` 的兜底同一口径。 */
export function capsOf(type: string): FieldCapability {
  return (FIELD_CAPS as Record<string, FieldCapability>)[canonicalFieldType(type)] ?? FIELD_CAPS.text;
}

/** 这个字段类型有没有 Peek 子页（能力表唯一真相）。 */
export function hasPeekOf(type: string): boolean {
  return capsOf(type).peek;
}

/**
 * 找一个字段定义里的**内置乱入袋**（source）。
 * 页面（命令输入条等「挂在袋上」的 UI）通过它找袋，不写 `type === 'source'`。
 */
export function bagDefOf<T extends { type: string }>(defs: T[] | null | undefined): T | undefined {
  return (defs || []).find((d) => capsOf(d.type).builtinBag);
}

/**
 * 列表行上的「计数摘要」：每个需要摘要的类型自己给一个纯读函数。
 *
 * 为什么不让列表页自己调 `shortcutCount`：那是页面在认识字段类型（同一类泄漏：
 * 再加一个要计数的类型，得回头改列表页）。这里一张表，`listCount` 能力只是它的
 * 派生标记，两边不会漂移（`tests/unit/field-self-contained.test.mjs` 钉住）。
 */
export interface FieldListCount {
  groups: number;
  items: number;
}

export const FIELD_LIST_COUNT: Partial<Record<FieldType, (value: unknown) => FieldListCount | null>> = {
  // 思维导图的节点规模：主页入口 / 列表摘要报「N 个节点」
  mindmap: (value) => {
    try {
      const n = mindMapNodeCount(parseMindMap(value));
      return n ? { groups: 0, items: n } : null;
    } catch { return null; }
  },
  // 与重构前一致：0 组 0 条也照样给一枚 tag（列表行的节奏不变）。
  shortcut: (value) => shortcutCount(value),
  // hub 演示库：N 演示 / M 套风格
  'svg-hub': (value) => {
    try {
      const c = hubCounts(parseHubDoc(value, 'svg-hub'));
      return c.demos ? { groups: c.styles, items: c.demos } : null;
    } catch { return null; }
  },
  'html-hub': (value) => {
    try {
      const c = hubCounts(parseHubDoc(value, 'html-hub'));
      return c.demos ? { groups: c.styles, items: c.demos } : null;
    } catch { return null; }
  },
};

/** 取某类型的计数摘要读法；没有的类型返回 null（列表行就不画那枚 tag）。 */
export function listCountOf(type: string): ((value: unknown) => FieldListCount | null) | null {
  return (FIELD_LIST_COUNT as Record<string, (value: unknown) => FieldListCount | null>)[type] ?? null;
}

/**
 * 自己已经画了字段名与说明的控件（壳里就不要再画一遍块头文字，
 * 也不该为它留一条空行 —— 那正是「看起来套了两层」的来源）。
 *
 * 从能力表派生，不再单独维护第二份名单：`selfHead` 只有一处声明。
 * 壳不认识任何字段类型（tests/unit/ui-modularity 钉住这条边界）。
 */
export const SELF_HEAD_TYPES: ReadonlySet<string> = new Set(
  FIELD_TYPES.filter((t) => FIELD_CAPS[t].selfHead),
);

/**
 * 取某类型的控件。类型不在清单里（历史脏数据）时退到单行文本 ——
 * 与重构前 `fieldEditor` 最后一支 `return <input type="text">` 的可见行为一致。
 * 旧名 `debug` 经 canonicalFieldType 收口到 `reference`（#124）。
 */
export function controlOf(type: string): Control {
  return (FIELD_CONTROLS as Record<string, Control>)[canonicalFieldType(type)] ?? TextControl;
}

