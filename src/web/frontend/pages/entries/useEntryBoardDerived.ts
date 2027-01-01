// 条目页的**派生数据**：结构树 → 可渲染树、字段定义、类型清单、已标不填。
//
// 抽出来的理由只有一条：这些 useMemo 全是「读 current / boot，算一份给渲染用」的纯派生，
// 与页面的草稿、保存、导航逻辑无关。留在页面里会把一个 800+ 行的文件再撑长一截，
// 而它们自己又完全可单测（结构拍平、能力表过滤）。
//
// 依赖方向：本文件 → components/fields 的能力表 + shared 的类型；页面 → 本文件。
import { useMemo } from 'react';
import { DEFAULT_FIELD_TYPE } from '../../../../shared/fields/types.ts';
import type { FieldType } from '../../../../shared/fields/types.ts';
import type { FieldDef } from '../../../../shared/fields/types.ts';
import type { SerializedEntry } from '../../../../shared/model.ts';
import type { BlockView } from '../../../../shared/structureTree.ts';
import { capsOf } from '../../components/fields/index.ts';
import { norm } from './viewTypes.ts';

export interface EntryBoardDerived {
  /** 条目自己的结构树（未拍平）。 */
  structure: BlockView[];
  /** 实际渲染用：doc 模式把容器子块提到正文（线性阅读，不画分组）。 */
  renderStructure: BlockView[];
  fieldDefs: FieldDef[];
  /** 列表行要显示计数的字段（目前是快捷键：N 组 · M 条）。 */
  listCountDefs: FieldDef[];
  groupOptions: Array<{ id: string; title: string }>;
  /** 「添加字段」可选的类型（能力表 addable）。 */
  addTypes: Array<{ type: string; label: string }>;
  /** 同上，只要类型名（「添加字段」弹窗的 <select> 用）。 */
  addableTypes: FieldType[];
  /** 空块可转成的类型（能力表 convertible）。 */
  convertTypes: Array<{ type: string; label: string }>;
  skippedExcluded: Array<{ key: string; label: string }>;
}

export function useEntryBoardDerived(
  current: SerializedEntry | null,
  boot: { fieldTypes?: string[]; fieldTypeLabels?: Record<string, string> } | null,
  /** 画面上的呈现（任务 #88：乐观态优先——切视图的那一瞬就要画出对的树）。 */
  viewMode?: 'card' | 'doc' | 'canvas',
): EntryBoardDerived {
  const effective = viewMode || current?.viewMode || 'card';
  const structure = useMemo<BlockView[]>(() => {
    const fromServer = current?.structure as unknown as BlockView[] | undefined;
    if (fromServer?.length) return fromServer;
    const defs = (current?.entryFields || []) as unknown as Array<Record<string, unknown>>;
    return defs
      .filter((f) => String(f.type) !== 'group' && String(f.type) !== 'container')
      .map((f, i) => ({
        key: String(f.key),
        kind: 'field' as const,
        type: String(f.type || DEFAULT_FIELD_TYPE),
        label: String(f.label ?? f.key),
        parent: null,
        sort: i,
        depth: 0,
      }));
  }, [current]);

  /** 文档视图是线性阅读：容器（group）只在卡片视图里承担编排，文档里把子块提到正文。 */
  const renderStructure = useMemo<BlockView[]>(() => {
    if (effective !== 'doc') return structure;
    const out: BlockView[] = [];
    const visit = (parent: string | null) => {
      structure.filter((n) => (n.parent ?? null) === parent).sort((a, b) => a.sort - b.sort)
        .forEach((n) => {
          if (n.kind === 'container') visit(n.key);
          else out.push({ ...n, parent: null, depth: 0 } as BlockView);
        });
    };
    visit(null);
    return out;
  }, [structure, effective]);

  const fieldDefs = useMemo<FieldDef[]>(() => current?.entryFields || [], [current]);
  const listCountDefs = useMemo(
    () => fieldDefs.filter((f) => capsOf(String(f.type)).listCount),
    [fieldDefs],
  );
  const groupOptions = useMemo(() => structure
    .filter((n) => n.kind === 'container')
    .map((n) => ({ id: n.key, title: String(n.props?.title || n.label || n.key) })), [structure]);

  // 能力表（components/fields/index.ts 的 FIELD_CAPS）是唯一真相：
  // 页面只问「这类字段能不能手动加 / 空块能不能转」，不再自己列类型名。
  const addTypes = useMemo(() => (boot?.fieldTypes || [])
    .filter((t) => capsOf(String(t)).addable)
    .map((t) => ({ type: String(t), label: boot?.fieldTypeLabels?.[t] || String(t) })), [boot]);
  const addableTypes = useMemo(() => addTypes.map((t) => t.type) as FieldType[], [addTypes]);
  const convertTypes = useMemo(
    () => addTypes.filter((t) => capsOf(t.type).convertible),
    [addTypes],
  );

  const skippedExcluded = useMemo(
    () => (current?.excluded || []).filter((m) => norm(current?.values?.[m.key]) === ''),
    [current],
  );

  return {
    structure, renderStructure, fieldDefs, listCountDefs, groupOptions,
    addTypes, addableTypes, convertTypes, skippedExcluded,
  };
}
