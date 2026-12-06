// 条目定位（core）：id 优先，其次唯一标题；重名时报 CONFLICT 让调用方用 id 指定。
//
// 0.43 从 modules/entries/shared.ts 下沉到这里：tree / settings 等模块也要按 ref 找条目，
// 模块之间不能互相 import，定位规则必须只有一份。
// v15：没有模板作用域——标题只在全库唯一时才能按标题定位。
import { badInput, conflict, notFound } from './errors.ts';
import type { Store, StoreEntry } from './store-shape.ts';

export function resolveEntry(store: Store, ref: unknown): StoreEntry {
  const key = String(ref ?? '').trim();
  if (!key) throw badInput('缺少条目定位：给条目 id（e_...）或条目名');
  const byId = store.entries.find((e) => e.id === key);
  if (byId) return byId;
  const byTitle = store.entries.filter((e) => e.title === key);
  if (byTitle.length === 1) return byTitle[0];
  if (byTitle.length > 1) {
    throw conflict(`有 ${byTitle.length} 条同名条目「${key}」，请用 id 指定: ${byTitle.map((e) => e.id).join(' / ')}`);
  }
  throw notFound(`找不到条目: ${ref}`);
}