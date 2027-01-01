// 面板侧字段 UI manifest 的契约（字段架构评审 N01）。
//
// 每个字段类型的面板知识（控件 / 文档适配 / 能力 / 字形 / 列表计数 / 菜单附加动作）
// 住在自己的 `components/fields/<type>/manifest.tsx`；中央 index.ts / doc.ts 只做机械聚合，
// 不再维护 `CAP(...)` 表 / `GLYPHS` 表 / `FIELD_LIST_COUNT` 表 / `DOC_*` 名单。
import { Suspense, createElement, lazy } from 'react';
import type { ComponentType, ReactNode } from 'react';
import type { IconName } from '../../asset/icon/index.tsx';
import type { FieldType } from '../../../../shared/fields/types.ts';
import type { Control, ControlProps } from './types.ts';

/**
 * 把按需加载的控件实现包成同步可渲染的 `Control`（任务 #204）。
 *
 * UI manifest 仍在启动时 eager 自注册（类型 / 能力 / 字形 / 列表计数都可同步读），
 * 但控件与文档组件本体经动态 import 拆成按类型独立的 chunk，首次渲染到该类型时才加载：
 * a2ui / 图表 / 脑图 / 代码编辑器这类大依赖不再全部压进入口 chunk，构建也不再报超大 chunk 警告。
 */
export function lazyControl(load: () => Promise<Control>): Control {
  const Lazy = lazy(() => load().then((Component) => ({ default: Component as ComponentType<ControlProps> })));
  const LazyComponent = Lazy as ComponentType<ControlProps>;
  return function LazyLoadedControl(props: ControlProps): ReactNode {
    return createElement(Suspense, { fallback: null }, createElement(LazyComponent, props));
  };
}

/**
 * 字段类型的**能力表**：页面层（条目页 / 正文板 / 列表行）只读这张表，
 * 不再自己写 `type === 'source'` 这类分支。默认值见 DEFAULT_CAPABILITY。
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

export const DEFAULT_CAPABILITY: FieldCapability = {
  addable: true, convertible: true, selfHead: false, plain: false, listCount: false, builtinBag: false, peek: false,
};

export interface FieldListCount {
  groups: number;
  items: number;
}

export interface FieldMenuExtra {
  key: string;
  icon: IconName;
  label: string;
  keywords?: string;
  onClick: () => void;
}

/** 文档模式里这个字段怎么排：正文段落 / 属性行内 / 小节整宽。 */
export type FieldDocKind = 'body' | 'inline' | 'section';

/**
 * 任务 #216：文档视图的**字段角色**（文档块编辑器据此分派，不按字段类型名写分支）。
 *   · text  —— 单行文本块（文档视图里按「一个句子一个块」渲染，无 docStyle 的旧字段也能直接编辑）；
 *   · media —— 媒体块（图片 / 附件；无 docStyle 的旧 file 字段仍走自己的 doc 适配）；
 *   · peek  —— 重字段：文档视图里收成一个按钮，点开 Peek 编辑/查看（md / textarea）；
 *   · inline—— 其余字段（控件自己的 doc 适配负责呈现，行内可编辑）。
 */
export type FieldDocRole = 'text' | 'media' | 'peek' | 'inline';

export interface FieldDocManifest {
  /** 该类型的文档适配组件（components/fields/<type>/doc.ts）。 */
  Component: Control;
  kind: FieldDocKind;
  /** 文档视图里的角色（缺省 inline；见 FieldDocRole）。 */
  role?: FieldDocRole;
  /** 文档里 Enter 续块（纯文本类）。 */
  enter: boolean;
  /** 不允许「空块转类型」（内置 source 袋）。 */
  convertExcluded: boolean;
}

/** 一个字段类型的面板 manifest（每类型一份，声明在各自目录的 manifest.tsx）。 */
export interface FieldUiManifest {
  /** 自己声明的字段类型 id；必须与所在目录名一致（uiManifest.ts 自动发现时校验）。 */
  type: FieldType;
  Control: Control;
  doc: FieldDocManifest;
  /** 相对 DEFAULT_CAPABILITY 的差异项；空对象 = 全默认。 */
  caps: Partial<FieldCapability>;
  /** 字段类型的 SVG 字形（16×16，currentColor 线性）。 */
  glyph: ReactNode;
  /** 列表行计数摘要的纯读函数；不需要计数则省略。 */
  listCount?: (value: unknown) => FieldListCount | null;
  /** 字段头「⋯」菜单的专属动作（如 file 的「换一个文件」「打开附件中心」）。 */
  menuExtras?: (key: string) => FieldMenuExtra[];
}