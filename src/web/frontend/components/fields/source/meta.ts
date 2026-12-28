// 资料条目的「人读」小工具：种类标签、时间、标题。
//
// 抽屉（SourceDrawer.tsx）与就地展开的清单（InlineList.tsx）共用这一份——
// 两处各写一遍的话，同一条资料在折叠条下面和抽屉里迟早长成两个名字、两套时间格式。
//
// 任务 #192：source 只有两种区块——任务（task）与附件（file）。
export const KIND_LABEL: Record<string, string> = { task: '任务', file: '附件' };
export const KIND_TAG: Record<string, string> = { task: '', file: 'bad' };

/** 历史脏 kind（老 text / url 归一前）也按「任务」读。 */
export function kindOf(item: any): 'task' | 'file' {
  return item?.kind === 'file' ? 'file' : 'task';
}

export function fmtTime(iso: any) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** 一条资料的人读标题（没名字时按内容推断）。 */
export function titleOf(item: any) {
  if (!item) return '';
  if (item.name) return item.name;
  if (kindOf(item) === 'file') return '附件';
  // 与 core/fields/source/normalize.ts 的 firstLineTitle 同口径：逐行压掉图片语法
  for (const line of String(item.text || '').split('\n')) {
    if (!line.trim()) continue;
    const stripped = line.replace(/!\[([^\]]*)\]\(\s*[^)\s]+\s*\)/g, '').trim();
    if (stripped) return stripped.slice(0, 40);
  }
  return '任务';
}
