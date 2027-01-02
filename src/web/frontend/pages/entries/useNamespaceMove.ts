// #96：把当前条目移入另一个命名空间（PATCH 立即落库，随后刷新侧栏树）。
import { api } from '../../api/client.ts';
import type { Boot } from '../../../../shared/model.ts';

export async function moveEntryNamespace(
  id: string,
  nsId: string,
  currentNsId: string | undefined,
  boot: Boot | null,
): Promise<string> {
  if (nsId === (currentNsId || 'ns_default')) return '';
  await api(`/api/entries/${encodeURIComponent(id)}`, { method: 'PATCH', body: { namespace: nsId } });
  return boot?.namespaces?.find((n) => n.id === nsId)?.name || nsId;
}
