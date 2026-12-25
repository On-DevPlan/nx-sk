// 条目页的「移除字段」流程（任务 #107 抽出）。
//
// 为什么要单独一个文件：条目页已经接近 800 行登记档，这段逻辑又有清晰边界——
// 「可撤销的移除 vs 不可撤销的删除」两条路，各自 toast / 确认 / 撤回行为都不同。
//
// 口径（任务 #107 → 用户评审 N34 修订）：
//   · **普通字段**（只是从条目移除，结构不删、可撤回）→ 先弹确认说明
//     「字段结构不会被删除，只从这条条目移除」，确认后移除并给带「撤回」的 toast；
//     评审 N34：危险项不能只有红字就一步到位——说明 + 确认 + 可撤销三件套都要有；
//   · **扩展字段**（连值一起删，不可恢复）→ 走危险确认框。
import { api } from '../../api/client.ts';
import type { FieldDef } from '../../../../shared/fields/types.ts';
import type { ToastUndo } from '../../store.tsx';

type Toast = (message: string, kind?: string, undo?: ToastUndo) => void;
type Confirm = (opts: { message: string; detail?: string; danger?: boolean; confirmText?: string }) => Promise<unknown>;

const fieldUrl = (entryId: string, key: string) => `/api/entries/${encodeURIComponent(entryId)}/fields/${encodeURIComponent(key)}`;

/**
 * 移除 / 删除一个字段。
 *
 * `after` 在每次改动后调用（重读条目 + 刷新全局）——把它传进来而不是在 hook 里
 * 直接依赖页面状态，保证这个文件不认识页面。
 */
export async function removeFieldWithUndo({
  entryId,
  key,
  def,
  toast,
  dialog,
  after,
}: {
  entryId: string;
  key: string;
  def: FieldDef;
  toast: Toast;
  dialog: Confirm;
  after: () => Promise<void>;
}): Promise<void> {
  const label = def.label || key;
  if (def.extension !== true) {
    const ok = await dialog({
      message: `从本条目移除字段「${label}」？`,
      detail: '字段结构不会被删除，只从这条条目移除它的值和显示。\n移除后可以点提示里的「撤回」恢复。',
      confirmText: '移除',
    });
    if (!ok) return;
    await api(fieldUrl(entryId, key), { method: 'DELETE' });
    toast(`已移除「${label}」`, 'ok', {
      label: '撤回',
      run: async () => {
        await api(fieldUrl(entryId, key), { method: 'DELETE', body: { restore: true } });
        toast(`已恢复「${label}」`);
        await after();
      },
    });
    await after();
    return;
  }
  const ok = await dialog({
    message: `删除扩展字段「${label}」？值会一并删除，不可恢复`,
    detail: '扩展字段只属于这条条目；确认后字段结构、值一起删除，不能撤回。',
    danger: true,
    confirmText: '删除字段',
  });
  if (!ok) return;
  await api(fieldUrl(entryId, key), { method: 'DELETE' });
  toast(`已删除扩展字段「${label}」`);
  await after();
}