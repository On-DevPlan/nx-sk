// #99：命名空间不再是条目的唯一归属——改成**成员关系**的增删。
// 加一个空间 = 让条目多一个身份；移出一个空间 = 只去掉那个身份（条目本身不删，
// 仍在默认空间可见）。默认空间移不出去——它是隐式全集。
import { api } from '../../api/client.ts';
import type { Boot } from '../../../../shared/model.ts';

export async function toggleEntryNamespace(
  id: string,
  nsId: string,
  member: boolean,
  boot: Boot | null,
): Promise<string> {
  await api(`/api/entries/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: member ? { 'add-namespace': [nsId] } : { 'remove-namespace': [nsId] },
  });
  return boot?.namespaces?.find((n) => n.id === nsId)?.name || nsId;
}

/** 成员列表的本地增删（落库前先算一份给界面用；服务端落库时会再算一次）。 */
export function withNamespaceId(ids: string[] | undefined, nsId: string, member: boolean): string[] {
  const cur = ids || [];
  return member ? [...new Set([...cur, nsId])] : cur.filter((x) => x !== nsId);
}
