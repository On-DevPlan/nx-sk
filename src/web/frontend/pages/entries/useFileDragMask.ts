// 条目页的「拖文件进来」遮罩：只提示，不导入。
//
// 导出导入已随模板一起退役，所以拖入文件不再有意义；但用户仍会习惯性往页面上拖。
// 与其静默吞掉，不如给一句「拖放文件请到对应条目的附件字段」——这个 hook 就是那层
// 计数器（dragenter/dragleave 会在子元素间反复触发，必须按深度计数才不闪）。
import { useCallback } from 'react';
import type { DragEvent as ReactDragEvent } from 'react';

const hasFiles = (e: ReactDragEvent<HTMLElement>) => [...(e.dataTransfer?.types || [])].includes('Files');

export function useFileDragMask(setDepth: (fn: (d: number) => number) => void) {
  const onDragEnter = useCallback((e: ReactDragEvent<HTMLDivElement>) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    setDepth((d) => d + 1);
  }, [setDepth]);
  const onDragOver = useCallback((e: ReactDragEvent<HTMLDivElement>) => {
    if (hasFiles(e)) e.preventDefault();
  }, []);
  const onDragLeave = useCallback(() => setDepth((d) => Math.max(0, d - 1)), [setDepth]);
  const onDrop = useCallback((e: ReactDragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDepth(() => 0);
  }, [setDepth]);
  return { onDragEnter, onDragOver, onDragLeave, onDrop };
}
