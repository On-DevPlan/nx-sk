// 条目页的结构块操作（任务 #216 从 index.tsx 拆出）：move / block-set / block-remove /
// block-convert / block-add。全部归一到服务端 action，面板不维护第二份结构。
//
// 文档视图（DocBoard）与卡片视图（BlockBoard）共用这一套：block-add 支持文档块样式
// （doc-style）与初值（拆块 / 多行粘贴时把后半句带过去），block-set 支持 docStyle /
// docChecked / name。
//
// 任务 #217（性能）：
//   · 这些接口的响应本来就带**整条条目**（服务端 persist 返回 getEntry 结果）——直接拿它
//     更新 detail，不再 POST 完再 GET 列表 + GET 条目（省两次往返 + 整页重读）。
//   · block-add 走**乐观加块**（见 optimisticBlocks.ts）：预分配 f_ 哈希 key 随请求下发，
//     新块立刻出现在界面上并聚焦，打字不等往返；请求回来以响应为准，失败则移除并把字留着。
import { useCallback, useRef, useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import { api } from '../../api/client.ts';
import { DEFAULT_FIELD_TYPE } from '../../../../shared/fields/types.ts';
import type { FieldDef } from '../../../../shared/fields/types.ts';
import type { DocStyle } from '../../../../shared/docBlocks.ts';
import type { BlockView } from '../../../../shared/structureTree.ts';
import type { BlockMove } from '../../components/blockBoard/index.tsx';
import { capsOf } from '../../components/fields/index.ts';
import type { DocAddOptions } from '../../components/docBoard/types.ts';
import type { Draft, EntryDetail } from './viewTypes.ts';
import { genFieldKey, mergeStructure, type PendingAdd } from './optimisticBlocks.ts';

export interface EntryBlockOpsOptions {
  entryIdOf: () => string;
  load: (keepId?: string) => Promise<unknown>;
  guard: <A extends unknown[], R>(fn: (...args: A) => R) => (...args: A) => Promise<Awaited<R> | undefined>;
  boot: { fieldTypeLabels?: Record<string, string> } | null;
  /** 服务端确认过的条目（乐观块叠在它上面，见 optimisticBlocks.ts）。 */
  getBase: () => EntryDetail | null;
  setDraft: Dispatch<SetStateAction<Draft | null>>;
  setDetail: Dispatch<SetStateAction<EntryDetail | null>>;
  patchUi: (patch: Record<string, unknown>) => void;
  /** 与 store 的 toast 同一签名：第三参是可撤销入口（删除块的「撤回」用）。 */
  toast: (message: string, kind?: string, undo?: { label?: string; run: () => void | Promise<void> }) => void;
  /** 打码态：响应是明文，不能直接进 detail → 回退整条重读（GET 带 mask=1）。 */
  mask?: boolean;
}

export interface BlockPatch {
  collapsed?: boolean; title?: string; ratios?: number[];
  docStyle?: DocStyle; docChecked?: boolean; docIndent?: number; name?: string;
}

export interface BlockConvertPatch {
  type?: string; docStyle?: DocStyle; name?: string;
}

export function useEntryBlockOps({
  entryIdOf, load, guard, boot, getBase, setDraft, setDetail, patchUi, toast, mask,
}: EntryBlockOpsOptions) {
  // 还没被服务端确认的新块（渲染时叠在确认条目上；见 optimisticBlocks.ts）。
  const [pending, setPending] = useState<PendingAdd[]>([]);
  const pendingRef = useRef<PendingAdd[]>([]);
  // 加块请求串行队列：保证「后一个块以前一个块为 before 锚点」时服务端先见到锚点。
  const queueRef = useRef<Promise<void>>(Promise.resolve());
  const awaitPending = useCallback(() => queueRef.current, []);

  /** 用块接口响应里带的整条条目更新 detail（打码态回退重读；skipped 无变化就不动）。 */
  const applyResponse = async (id: string, res: unknown) => {
    if (mask) { await load(id); return; }
    const entry = res as Partial<EntryDetail> | null;
    if (entry && entry.id === id && Array.isArray(entry.structure)) {
      // 期间若已切到别的条目：别把旧条目的响应盖到新条目上。
      setDetail((prev) => (prev && prev.id !== id ? prev : (entry as EntryDetail)));
      return;
    }
    // skipped（没有变化）不带条目体：什么都不用做。
    if (entry && (entry as { status?: string }).status === 'skipped') return;
    await load(id);
  };

  const moveBlock = guard(async (key: string, target: BlockMove) => {
    const id = entryIdOf();
    if (!id) return;
    // 任务 #217：乐观加块还在路上时先等它落库，避免对「服务端还没有的 key」发结构操作。
    await queueRef.current;
    const res = await api(`/api/entries/${encodeURIComponent(id)}/blocks/move`, {
      method: 'POST',
      body: { key, to: target.to ?? 'root', before: target.before ?? '', side: target.side },
    });
    await applyResponse(id, res);
  });

  const setBlock = guard(async (key: string, patch: BlockPatch) => {
    const id = entryIdOf();
    if (!id) return;
    await queueRef.current;
    const body: Record<string, unknown> = { ...patch };
    if (patch.docStyle !== undefined) { body['doc-style'] = patch.docStyle; delete body.docStyle; }
    if (patch.docChecked !== undefined) { body['doc-checked'] = patch.docChecked; delete body.docChecked; }
    if (patch.docIndent !== undefined) { body['doc-indent'] = patch.docIndent; delete body.docIndent; }
    const res = await api(`/api/entries/${encodeURIComponent(id)}/blocks/${encodeURIComponent(key)}`, { method: 'PATCH', body });
    await applyResponse(id, res);
  });

  const removeBlock = guard(async (key: string, opts: { set?: Record<string, unknown> } = {}) => {
    const id = entryIdOf();
    if (!id) return;
    await queueRef.current;
    const known = getBase()?.structure?.find((n) => n.key === key) || pendingRef.current.find((p) => p.key === key)?.row;
    const label = String(known?.label || key);
    // 并块：合并后的值随 DELETE 一起交给服务端（一次请求内「先写值、后归档」），
    // 面板不再发第二个 PATCH——两次请求之间刷新会把两段文字重复成一遍。
    const hasSet = !!opts.set && Object.keys(opts.set).length > 0;
    const res = await api(`/api/entries/${encodeURIComponent(id)}/blocks/${encodeURIComponent(key)}`, {
      method: 'DELETE',
      body: hasSet ? { set: opts.set } : undefined,
    });
    await applyResponse(id, res);
    // 纯删除给「撤回」：block-remove 是**归档**（行与值都留着），block-restore 能原样找回。
    // 并块（hasSet）不给撤回——只恢复块会把合并后的文字重复成两段，这里交给「放弃改动」。
    if (!hasSet) {
      toast(`已删除「${label}」`, 'ok', {
        label: '撤回',
        run: async () => {
          const restored = await api<{ values?: Record<string, unknown>; restored?: boolean }>(
            `/api/entries/${encodeURIComponent(id)}/blocks/${encodeURIComponent(key)}/restore`,
            { method: 'POST' },
          );
          await applyResponse(id, restored);
          // 草稿里这一格可能停在「删之前那一眼」（比如先清空再删）：撤回要把服务端归档的
          // 值写回草稿，否则块回来了、内容却是空的（用户看到「撤回没生效」）。
          const value = restored?.values?.[key];
          if (value !== undefined) {
            setDraft((prev) => (prev && prev.id === id
              ? { ...prev, values: { ...prev.values, [key]: value } }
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
    await queueRef.current;
    const body: Record<string, unknown> = {};
    if (patch.type) body.type = patch.type;
    if (patch.docStyle) body['doc-style'] = patch.docStyle;
    if (patch.name) body.name = patch.name;
    const res = await api(`/api/entries/${encodeURIComponent(id)}/blocks/${encodeURIComponent(key)}`, {
      method: 'PATCH', body,
    });
    await applyResponse(id, res);
    toast('已转换块类型');
  });

  /**
   * 在 key 后面（null = 文档末尾）加一个块。**同步返回新块 key**：新块已乐观放进界面，
   * 调用方可以立刻把光标放进去（不等网络）；落库在后台按调用顺序逐条发。
   */
  const addBlockAfter = (key: string | null, opts: DocAddOptions = {}): string => {
    const id = entryIdOf();
    if (!id) return '';
    const type = opts.type || DEFAULT_FIELD_TYPE;
    // 锚点/父级/落点都按「确认结构 + 还没回来的乐观块」算，连发时后一块接在前一块之后。
    const eff = mergeStructure(getBase()?.structure || [], pendingRef.current.filter((p) => p.entryId === id));
    let parent: string | null = null;
    let before: string | undefined;
    let anchor: string | null = null;
    if (key) {
      anchor = key;
      const node = eff.find((n) => n.key === key);
      parent = node ? (node.parent ?? null) : null;
      if (node) {
        const sibs = eff.filter((n) => (n.parent ?? null) === parent).sort((a, b) => a.sort - b.sort);
        const at = sibs.findIndex((n) => n.key === key);
        before = at >= 0 ? sibs[at + 1]?.key : undefined;
      }
    }
    const label = opts.label
      || (capsOf(type).plain ? '文本' : (boot?.fieldTypeLabels?.[type] || type));
    const newKey = genFieldKey();
    const row: BlockView = {
      key: newKey, kind: 'field', type, label, parent, sort: 0, depth: parent ? 1 : 0,
    };
    const def: FieldDef = {
      key: newKey, label, type,
      ...(opts.docStyle ? { docStyle: opts.docStyle } : {}),
      ...(opts.docChecked === true ? { docChecked: true } : {}),
      ...(opts.docIndent !== undefined && opts.docIndent > 0 ? { docIndent: opts.docIndent } : {}),
    };
    const hasValue = opts.value !== undefined && opts.value !== '';
    const entry: PendingAdd = {
      entryId: id, key: newKey, parent, anchor, before, row, def,
      ...(hasValue ? { value: opts.value } : {}), hasValue,
      ...(opts.set && Object.keys(opts.set).length ? { set: opts.set } : {}),
    };
    pendingRef.current = [...pendingRef.current, entry];
    setPending(pendingRef.current);
    if (hasValue) {
      setDraft((prev) => (prev && prev.id === id
        ? { ...prev, values: { ...prev.values, [newKey]: opts.value } }
        : prev));
    }

    const body: Record<string, unknown> = {
      name: label, type, parent: parent ?? undefined, before, 'field-key': newKey,
    };
    if (opts.docStyle) body['doc-style'] = opts.docStyle;
    if (opts.docChecked === true) body['doc-checked'] = true;
    if (opts.docIndent !== undefined && opts.docIndent > 0) body['doc-indent'] = opts.docIndent;
    if (hasValue) body.value = opts.value;
    if (opts.set && Object.keys(opts.set).length) body.set = opts.set;

    const dropPending = () => {
      pendingRef.current = pendingRef.current.filter((p) => p.key !== newKey);
      setPending(pendingRef.current);
    };
    queueRef.current = queueRef.current.then(async () => {
      try {
        const res = await api<{ added?: { key?: string } }>(`/api/entries/${encodeURIComponent(id)}/blocks`, {
          method: 'POST', body,
        });
        const finalKey = String(res?.added?.key || newKey);
        dropPending();
        await applyResponse(id, res);
        if (finalKey !== newKey) {
          // 服务端没采纳预分配 key（撞车等）：草稿值挪到真 key，并补一次聚焦。
          setDraft((prev) => {
            if (!prev || prev.id !== id) return prev;
            if (!(newKey in prev.values)) return prev;
            const values = { ...prev.values, [finalKey]: prev.values[newKey] };
            delete values[newKey];
            return { ...prev, values };
          });
          patchUi({ focus: finalKey });
        } else if (opts.focus !== false) {
          patchUi({ focus: finalKey });
        }
      } catch (e) {
        dropPending();
        setDraft((prev) => {
          if (!prev || prev.id !== id || !(newKey in prev.values)) return prev;
          const values = { ...prev.values };
          delete values[newKey];
          return { ...prev, values };
        });
        toast((e as Error)?.message || String(e), 'bad');
        if (key) patchUi({ focus: key });
      }
    });
    return newKey;
  };

  return { moveBlock, setBlock, removeBlock, convertBlock, addBlockAfter, pending, awaitPending };
}
