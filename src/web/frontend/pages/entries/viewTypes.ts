import type { ReactNode } from 'react';
import type { FieldDef } from '../../../../shared/fields/types.ts';
import { stableStringify } from '../../../../shared/json.ts';
import type { SerializedEntry } from '../../../../shared/model.ts';
import type { BlockView } from '../../../../shared/structureTree.ts';
import { entryHash, ENTRY_VIEW_ID } from '../../util/entryRef.ts';

/** `/api/entries/:id` 的响应（外部 JSON 边界）：序列化条目 + 结构/渲染辅助。 */
export interface EntryDetail extends SerializedEntry {
  parent?: string | null;
  sort?: number;
  fields: FieldDef[];
  entryFields: FieldDef[];
  groups: Array<{ id: string; title: string; parent?: string | null }>;
  structure: BlockView[];
  mask: boolean;
  files: Record<string, { id: string; name: string; ext: string; isImage: boolean; path: string; url: string; downloadUrl: string }>;
  fieldTypes: Record<string, string>;
  entrylistFields: Record<string, Array<{ key: string; label: string; sensitive: boolean }>>;
  tables: Record<string, unknown>;
}

/** 正在编辑的草稿：id + 标题 + 一句话说明 + 值（与 `current` 对比算脏值）。 */
export interface Draft {
  id: string;
  title: string;
  /** 任务 #63：条目 desc（给 agent / 人认条目用，不是字段）。 */
  desc: string;
  values: Record<string, unknown>;
}

export type Conflict = 'skip' | 'copy' | 'overwrite';

export interface ModalState { title: string; body: ReactNode }

// 脏值比较用：对象/数组（tags、entrylist 的行）必须走 JSON 序列化——
// String(obj) 恒为 '[object Object]'，会把「没改」误判成「每处都改了」。
// 走**稳定序列化**（键序无关）：服务端归一后会重排对象的键，
// 逐字比较会把「同一份」判成「有改动」，自动保存就停不下来（任务 #110）。
export const norm = (x: unknown) => (x === null || x === undefined ? '' : (typeof x === 'object' ? stableStringify(x) : String(x)));

/**
 * 选中条目后把 `?entry=<id>` 同步进地址栏，让当前地址本身就能分享/新开标签。
 * 只在地址栏已经指向条目视图时替换。
 */
export function syncEntryHash(entryId: string): void {
  const hash = window.location.hash || '';
  const base = `#/${ENTRY_VIEW_ID}`;
  if (hash !== base && !hash.startsWith(`${base}?`)) return;
  const next = entryHash(entryId);
  if (hash !== next) window.history.replaceState(null, '', next);
}