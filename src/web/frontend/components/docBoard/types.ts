// 文档块编辑器的 props 契约（任务 #216）。
import type { FieldDef } from '../../../../shared/fields/types.ts';
import type { BlockView } from '../../../../shared/structureTree.ts';
import type { DocStyle } from '../../../../shared/docBlocks.ts';
import type { BlockMove, FieldActions } from '../blockBoard/index.tsx';

/** 在某个块后面加一个块：可指定字段类型 / 文档块样式 / 初值 / 名称。 */
export interface DocAddOptions {
  type?: string;
  docStyle?: DocStyle;
  /** 初值（文字块是字符串；页面链接块是 reference 字段的 { v, refs } 文档）。 */
  value?: unknown;
  label?: string;
  /** 待办块初始勾选态（多行粘贴 `- [x] ` 时用）。 */
  docChecked?: boolean;
  /** 列表 / 待办块的缩进层级（多行粘贴带缩进时用）。 */
  docIndent?: number;
  /** 随本次结构操作一起落盘的既有字段值（拆块/粘贴时把当前块的新值带过去，保持原子）。 */
  set?: Record<string, unknown>;
  /**
   * 建完是否让页面层把焦点放到新块（默认 true）。
   * 文档编辑器自己有 pendingFocus（带 caret 位置、不滚页），传 false 避开两份焦点机制打架。
   */
  focus?: boolean;
}

export interface DocBoardProps {
  /** 拍平后的结构（renderStructure：容器已展开）。 */
  structure: BlockView[];
  fieldDefs: FieldDef[];
  draft: Record<string, unknown>;
  onPatch: (key: string, value: unknown) => void;
  /** 在 key 后面（null = 文档末尾）加一块；**同步返回**新块 key（乐观插入，落库在后台）。 */
  onAddAfter: (key: string | null, opts?: DocAddOptions) => string | void | Promise<string | void>;
  /** 改块属性：文档块样式 / 待办勾选 / 名称 / 容器属性。 */
  onSetBlock: (key: string, patch: {
    docStyle?: DocStyle; docChecked?: boolean; docIndent?: number; name?: string;
    title?: string; collapsed?: boolean; ratios?: number[];
  }) => Promise<void> | void;
  onRemoveBlock: (key: string, opts?: { set?: Record<string, unknown> }) => Promise<void> | void;
  onMove: (key: string, target: BlockMove) => Promise<void> | void;
  /** 空块换字段类型（可同时给文档块样式与名称，一次 PATCH 落盘）。 */
  onConvertBlock: (key: string, patch: { type?: string; docStyle?: DocStyle; name?: string }) => Promise<void> | void;
  addTypes: Array<{ type: string; label: string }>;
  convertTypes: Array<{ type: string; label: string }>;
  fieldActions?: FieldActions;
  entryTitle?: string;
  entryId?: string;
  onCommitField?: (key: string, value: unknown) => Promise<boolean | undefined>;
  onlyEmpty?: boolean;
  notice?: string;
}
