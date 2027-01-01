// 条目页的结构块操作（任务 #216 从 index.tsx 拆出）：move / block-set / block-remove /
// block-convert / block-add。全部归一到服务端 action，面板不维护第二份结构。
//
// 文档视图（DocBoard）与卡片视图（BlockBoard）共用这一套：block-add 支持文档块样式
// （doc-style）与初值（拆块 / 多行粘贴时把后半句带过去），block-set 支持 docStyle /
// docChecked / name。
import type { Dispatch, SetStateAction } from 'react';
import { api } from '../../api/client.ts';
import { DEFAULT_FIELD_TYPE } from '../../../../shared/fields/types.ts';
import type { DocStyle } from '../../../../shared/docBlocks.ts';
import type { BlockView } from '../../../../shared/structureTree.ts';
import type { BlockMove } from '../../components/blockBoard/index.tsx';
import { capsOf } from '../../components/fields/index.ts';
import type { DocAddOptions } from '../../components/docBoard/types.ts';
import type { Draft } from './viewTypes.ts';

export interface EntryBlockOpsOptions {
  entryIdOf: () => string;
  load: (keepId?: string) => Promise<unknown>;
  guard: <A extends unknown[], R>(fn: (...args: A) => R) => (...args: A) => Promise<Awaited<R> | undefined>;
  boot: { fieldTypeLabels?: Record<string, string> } | null;
  structure: BlockView[];
  setDraft: Dispatch<SetStateAction<Draft | null>>;
  patchUi: (patch: Record<string, unknown>) => void;
  toast: (message: string, kind?: string) => void;
}

export interface BlockPatch {
  collapsed?: boolean; title?: string; ratios?: number[];
  docStyle?: DocStyle; docChecked?: boolean; name?: string;
}

export interface BlockConvertPatch {
  type?: string; docStyle?: DocStyle; name?: string;
}

export function useEntryBlockOps({
  entryIdOf, load, guard, boot, structure, setDraft, patchUi, toast,
}: EntryBlockOpsOptions) {
  const moveBlock = guard(async (key: string, target: BlockMove) => {
    const id = entryIdOf();
    if (!id) return;
    await api(`/api/entries/${encodeURIComponent(id)}/blocks/move`, {
      method: 'POST',
      body: { key, to: target.to ?? 'root', before: target.before ?? '', side: target.side },
    });
    await load(id);
  });

  const setBlock = guard(async (key: string, patch: BlockPatch) => {
    const id = entryIdOf();
    if (!id) return;
    const body: Record<string, unknown> = { ...patch };
    if (patch.docStyle !== undefined) { body['doc-style'] = patch.docStyle; delete body.docStyle; }
    if (patch.docChecked !== undefined) { body['doc-checked'] = patch.docChecked; delete body.docChecked; }
    await api(`/api/entries/${encodeURIComponent(id)}/blocks/${encodeURIComponent(key)}`, { method: 'PATCH', body });
    await load(id);
  });

  const removeBlock = guard(async (key: string, opts: { set?: Record<string, unknown> } = {}) => {
    const id = entryIdOf();
    if (!id) return;
    // 并块 / 删除前先把「合并后的值」落盘（set），再删行：刷新不会出现文字丢失或重复。
    if (opts.set && Object.keys(opts.set).length) {
      await api(`/api/entries/${encodeURIComponent(id)}`, { method: 'PATCH', body: { set: opts.set } });
    }
    await api(`/api/entries/${encodeURIComponent(id)}/blocks/${encodeURIComponent(key)}`, { method: 'DELETE' });
    await load(id);
  });

  /** 把空块转成另一种字段类型 / 文档块样式（只换 type/spec，不动 key 与值）。 */
  const convertBlock = guard(async (key: string, patch: BlockConvertPatch) => {
    const id = entryIdOf();
    if (!id) return;
    const body: Record<string, unknown> = {};
    if (patch.type) body.type = patch.type;
    if (patch.docStyle) body['doc-style'] = patch.docStyle;
    if (patch.name) body.name = patch.name;
    await api(`/api/entries/${encodeURIComponent(id)}/blocks/${encodeURIComponent(key)}`, {
      method: 'PATCH', body,
    });
    await load(id);
    toast('已转换块类型');
  });

  /**
   * 在 key 后面（null = 文档末尾）加一个块。返回新块 key；
   * 带初值（拆块 / 粘贴）时把值同时写进草稿，避免新块第一帧是空的。
   */
  const addBlockAfter = guard(async (key: string | null, opts: DocAddOptions = {}) => {
    const id = entryIdOf();
    if (!id) return '';
    const type = opts.type || DEFAULT_FIELD_TYPE;
    const node = key ? structure.find((n) => n.key === key) : null;
    const parent = node?.parent ?? null;
    const siblings = structure.filter((n) => n.parent === parent).sort((a, b) => a.sort - b.sort);
    const at = key ? siblings.findIndex((n) => n.key === key) : -1;
    const before = at >= 0 ? siblings[at + 1]?.key : undefined;
    const label = opts.label
      || (capsOf(type).plain ? '文本' : (boot?.fieldTypeLabels?.[type] || type));
    const body: Record<string, unknown> = { name: label, type, parent: parent ?? undefined, before };
    if (opts.docStyle) body['doc-style'] = opts.docStyle;
    if (opts.docChecked === true) body['doc-checked'] = true;
    const hasValue = opts.value !== undefined && opts.value !== '';
    if (hasValue) body.value = opts.value;
    // v16：字段 key 由服务端生成（哈希），面板不自己造；focus 用响应里的 added.key。
    const res = await api<{ added?: { key?: string } }>(`/api/entries/${encodeURIComponent(id)}/blocks`, {
      method: 'POST', body,
    });
    const addedKey = String(res?.added?.key || '');
    // 拆块 / 多行粘贴：把当前块的新值随本次操作一起落盘（原子，刷新不重复、不丢字）。
    if (opts.set && Object.keys(opts.set).length) {
      await api(`/api/entries/${encodeURIComponent(id)}`, { method: 'PATCH', body: { set: opts.set } });
    }
    await load(id);
    if (addedKey && opts.value !== undefined) {
      setDraft((prev) => (prev && prev.id === id
        ? { ...prev, values: { ...prev.values, [addedKey]: opts.value } }
        : prev));
    }
    if (addedKey) patchUi({ focus: addedKey });
    return addedKey;
  });

  return { moveBlock, setBlock, removeBlock, convertBlock, addBlockAfter };
}
