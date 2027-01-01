// 条目页的结构块操作（任务 #216 从 index.tsx 拆出）：move / block-set / block-remove /
// block-convert / block-add。全部归一到服务端 action，面板不维护第二份结构。
//
// 文档视图（DocBoard）与卡片视图（BlockBoard）共用这一套：block-add 支持文档块样式
// （doc-style）与初值（拆块 / 多行粘贴时把后半句带过去），block-set 支持 docStyle /
// docChecked / name。
import { useRef } from 'react';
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
  /** 与 store 的 toast 同一签名：第三参是可撤销入口（删除块的「撤回」用）。 */
  toast: (message: string, kind?: string, undo?: { label?: string; run: () => void | Promise<void> }) => void;
}

export interface BlockPatch {
  collapsed?: boolean; title?: string; ratios?: number[];
  docStyle?: DocStyle; docChecked?: boolean; docIndent?: number; name?: string;
}

export interface BlockConvertPatch {
  type?: string; docStyle?: DocStyle; name?: string;
}

export function useEntryBlockOps({
  entryIdOf, load, guard, boot, structure, setDraft, patchUi, toast,
}: EntryBlockOpsOptions) {
  // 本轮（页面重读回来之前）新建的块：key → 父级。多行粘贴是循环里连发 block-add，
  // 闭包里的 structure 是旧快照，没有上一轮刚建的块 —— 认不出锚点就会把 parent 兜底成 null，
  // 块掉到根上（评审实测：容器里粘 3 行，第 3 行 parent=root）。
  const created = useRef(new Map<string, { parent: string | null; before?: string }>());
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
    if (patch.docIndent !== undefined) { body['doc-indent'] = patch.docIndent; delete body.docIndent; }
    await api(`/api/entries/${encodeURIComponent(id)}/blocks/${encodeURIComponent(key)}`, { method: 'PATCH', body });
    await load(id);
  });

  const removeBlock = guard(async (key: string, opts: { set?: Record<string, unknown> } = {}) => {
    const id = entryIdOf();
    if (!id) return;
    const label = String(structure.find((n) => n.key === key)?.label || key);
    // 并块：合并后的值随 DELETE 一起交给服务端（一次请求内「先写值、后归档」），
    // 面板不再发第二个 PATCH——两次请求之间刷新会把两段文字重复成一遍。
    const hasSet = !!opts.set && Object.keys(opts.set).length > 0;
    await api(`/api/entries/${encodeURIComponent(id)}/blocks/${encodeURIComponent(key)}`, {
      method: 'DELETE',
      body: hasSet ? { set: opts.set } : undefined,
    });
    await load(id);
    // 纯删除给「撤回」：block-remove 是**归档**（行与值都留着），block-restore 能原样找回。
    // 并块（hasSet）不给撤回——只恢复块会把合并后的文字重复成两段，这里交给「放弃改动」。
    if (!hasSet) {
      toast(`已删除「${label}」`, 'ok', {
        label: '撤回',
        run: async () => {
          const res = await api<{ values?: Record<string, unknown> }>(
            `/api/entries/${encodeURIComponent(id)}/blocks/${encodeURIComponent(key)}/restore`,
            { method: 'POST' },
          );
          await load(id);
          // 草稿里这一格可能停在「删之前那一眼」（比如先清空再删）：撤回要把服务端归档的
          // 值写回草稿，否则块回来了、内容却是空的（用户看到「撤回没生效」）。
          const restored = res?.values?.[key];
          if (restored !== undefined) {
            setDraft((prev) => (prev && prev.id === id
              ? { ...prev, values: { ...prev.values, [key]: restored } }
              : prev));
          }
          toast(`已恢复「${label}」`);
        },
      });
    }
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
    const known = key ? structure.find((n) => n.key === key) ?? null : null;
    if (known) created.current.delete(known.key);
    const memo = key ? created.current.get(key) : undefined;
    const parent = known ? (known.parent ?? null) : (memo?.parent ?? null);
    // 锚点是本轮刚建的块时（旧快照里没有它），沿用建它时的 before：它插在哪，后续块就接在哪，
    // 容器中间粘贴也不会跑到容器末尾。
    const siblings = known ? structure.filter((n) => n.parent === parent).sort((a, b) => a.sort - b.sort) : [];
    const at = known ? siblings.findIndex((n) => n.key === known.key) : -1;
    const before = at >= 0 ? siblings[at + 1]?.key : memo?.before;
    const label = opts.label
      || (capsOf(type).plain ? '文本' : (boot?.fieldTypeLabels?.[type] || type));
    const body: Record<string, unknown> = { name: label, type, parent: parent ?? undefined, before };
    if (opts.docStyle) body['doc-style'] = opts.docStyle;
    if (opts.docChecked === true) body['doc-checked'] = true;
    if (opts.docIndent !== undefined && opts.docIndent > 0) body['doc-indent'] = opts.docIndent;
    const hasValue = opts.value !== undefined && opts.value !== '';
    if (hasValue) body.value = opts.value;
    // 拆块 / 多行粘贴：当前块的新值随同一次 POST 落盘（服务端在写结构之后写值），
    // 不是第二个 PATCH——两次请求之间刷新会看到「原块整句 + 新块后半句」的重复。
    if (opts.set && Object.keys(opts.set).length) body.set = opts.set;
    // v16：字段 key 由服务端生成（哈希），面板不自己造；focus 用响应里的 added.key。
    const res = await api<{ added?: { key?: string } }>(`/api/entries/${encodeURIComponent(id)}/blocks`, {
      method: 'POST', body,
    });
    const addedKey = String(res?.added?.key || '');
    if (addedKey) {
      created.current.set(addedKey, { parent: parent ?? null, before });
      // 只用于「本轮循环里的锚点」：上限 64，超出时丢最早的（Map 保持插入序），长会话不无限增。
      if (created.current.size > 64) {
        const oldest = created.current.keys().next().value;
        if (oldest) created.current.delete(oldest);
      }
    }
    await load(id);
    if (addedKey && opts.value !== undefined) {
      setDraft((prev) => (prev && prev.id === id
        ? { ...prev, values: { ...prev.values, [addedKey]: opts.value } }
        : prev));
    }
    // 文档编辑器自己用 pendingFocus 聚焦（带 caret、不滚页）：它传 focus:false，
    // 避免页面层 160ms 后再聚焦一次、把光标从拆分点抢回块首。
    if (addedKey && opts.focus !== false) patchUi({ focus: addedKey });
    return addedKey;
  });

  return { moveBlock, setBlock, removeBlock, convertBlock, addBlockAfter };
}
