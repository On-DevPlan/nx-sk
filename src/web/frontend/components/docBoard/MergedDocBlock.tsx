// 卡片视图的**只读文档合并块**（任务 #216）：连续的文档块（text/图片/附件/链接/列表/代码…）
// 在卡片视图里收拢成一段只读 markdown；遇到特殊字段就切开（投影在 shared/docBlocks.ts）。
// 合并块不落盘、不可编辑——给「去文档视图编辑」的出口，避免只读变成死路。
import { useEffect, useMemo, useState } from 'react';
import { listAttachments } from '../../api/files.ts';
import { MdView } from '../mdView/index.tsx';
import { Lightbox } from '../lightbox/index.tsx';

export interface MergedDocBlockProps {
  markdown: string;
  sourceKeys: string[];
  onEditDoc?: () => void;
}

export default function MergedDocBlock({ markdown, sourceKeys, onEditDoc }: MergedDocBlockProps) {
  const [lib, setLib] = useState<any[]>([]);
  const [zoom, setZoom] = useState<any>(null);
  useEffect(() => {
    let alive = true;
    listAttachments().then((d) => { if (alive) setLib(d?.files || []); }).catch(() => { /* 图渲染成缺失提示 */ });
    return () => { alive = false; };
  }, []);
  const byId = useMemo(
    () => new Map(lib.map((f: any) => [String(f.id), { id: String(f.id), name: f.name, url: f.url }])),
    [lib],
  );
  const count = sourceKeys.length;
  return (
    <div className="doc-merged" data-merged-keys={sourceKeys.join(' ')}>
      <div className="doc-merged-bar">
        <span className="doc-merged-tag">只读</span>
        <span className="doc-merged-hint">由文档视图的 {count} 个块合并为 md；要改内容请回文档视图</span>
        {onEditDoc ? (
          <button type="button" className="btn small doc-merged-edit" onClick={onEditDoc}>去文档视图编辑</button>
        ) : null}
      </div>
      {String(markdown || '').trim()
        ? <MdView text={markdown} byId={byId} onOpenImage={setZoom} className="doc-merged-body" />
        : <div className="hint doc-merged-empty">（空文档块）</div>}
      {zoom ? <Lightbox item={zoom} onClose={() => setZoom(null)} /> : null}
    </div>
  );
}
