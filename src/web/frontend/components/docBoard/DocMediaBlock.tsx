// 文档视图的媒体块（任务 #216）：图片块 / 附件块。
// 值仍是 file 字段的附件 id 数组（与卡片视图同一个值）；这里按 docStyle 渲染成
// 文档里的内联图片（点击放大）或附件胶囊，支持点击 / 拖入上传与移除。
import { useEffect, useMemo, useRef, useState } from 'react';
import type { DragEvent as ReactDragEvent } from 'react';
import { api } from '../../api/client.ts';
import { fileToDataUrl, listAttachments, mergeFiles, refreshAttachments } from '../../api/files.ts';
import { useStore } from '../../store.tsx';
import { Lightbox } from '../lightbox/index.tsx';
import { toFileIds } from '../../../../shared/docBlocks.ts';
import type { ControlProps } from '../fields/types.ts';

function fileLabel(name: string | undefined, id: string): string {
  return name || id;
}

export default function DocMediaBlock({ def, value, onChange, ctx }: ControlProps) {
  const style = String(def?.docStyle || 'image');
  const { toast } = useStore() as any;
  const [lib, setLib] = useState<any[]>([]);
  const [zoom, setZoom] = useState<any>(null);
  const [dragOver, setDragOver] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const dragDepth = useRef(0);
  const ids = useMemo(() => toFileIds(value), [value]);

  useEffect(() => {
    let alive = true;
    // 挂载强制刷新：附件可能是 CLI / 另一个标签页刚导入的（缓存会显示「缺失」）。
    listAttachments(true).then((d) => { if (alive) setLib(d?.files || []); }).catch(() => { /* 读不到库时仍可上传 */ });
    return () => { alive = false; };
  }, []);

  const byId = useMemo(() => new Map(lib.map((f: any) => [f.id, f])), [lib]);

  const upload = async (fileList: FileList | File[] | null) => {
    const picked = [...(fileList || [])];
    if (!picked.length) return;
    const wantImage = style === 'image';
    const usable = wantImage ? picked.filter((f) => String(f.type || '').startsWith('image/')) : picked;
    if (!usable.length) { toast?.('只能上传图片到图片块（可先添加附件块）', 'bad'); return; }
    try {
      const fresh: any[] = [];
      const next = [...ids];
      for (const file of usable) {
        const content = await fileToDataUrl(file);
        const r = await api<any>('/api/files', { method: 'POST', body: { content, name: file.name || '未命名文件' } });
        fresh.push({ id: r.id, name: r.name || file.name, url: r.url, isImage: String(file.type || '').startsWith('image/') });
        if (!next.includes(r.id)) next.push(r.id);
      }
      setLib((prev) => mergeFiles(prev, fresh));
      onChange(next);
      refreshAttachments().then((d) => setLib(d?.files || [])).catch(() => {});
      toast?.(wantImage ? `已添加 ${fresh.length} 张图片` : `已添加 ${fresh.length} 个附件`);
    } catch (e) {
      toast?.(`上传失败：${(e as Error).message || '未知错误'}`, 'bad');
    }
  };

  const removeId = (id: string) => onChange(ids.filter((x) => x !== id));

  const onDrop = (e: ReactDragEvent) => {
    e.preventDefault();
    dragDepth.current = 0;
    setDragOver(false);
    void upload(e.dataTransfer?.files || null);
  };

  const entryId = typeof ctx?.entryId === 'string' ? ctx.entryId : '';

  return (
    <div
      className={`doc-media doc-media--${style}${dragOver ? ' is-dragover' : ''}`}
      data-entry={entryId || undefined}
      onDragEnter={(e) => { e.preventDefault(); dragDepth.current += 1; setDragOver(true); }}
      onDragOver={(e) => e.preventDefault()}
      onDragLeave={() => { dragDepth.current -= 1; if (dragDepth.current <= 0) { dragDepth.current = 0; setDragOver(false); } }}
      onDrop={onDrop}
    >
      {style === 'image' ? (
        <div className="doc-images">
          {ids.map((id) => {
            const rec = byId.get(id);
            const name = fileLabel(rec?.name, id);
            if (!rec || !rec.url) {
              return (
                <span className="doc-image-missing" key={id} title="附件库里找不到这张图（可能已被删除）">[图片缺失: {name}]</span>
              );
            }
            return (
              <figure className="doc-image" key={id}>
                <img src={rec.url} alt={name} title={`${name}（点击放大）`} onClick={() => setZoom(rec)} />
                <button
                  type="button"
                  className="doc-media-remove"
                  title="移除这张图片"
                  aria-label={`移除图片 ${name}`}
                  onClick={() => removeId(id)}
                >×</button>
              </figure>
            );
          })}
          {!ids.length ? (
            <button type="button" className="doc-media-drop" onClick={() => inputRef.current?.click()}>
              + 添加图片（点击选择，或把图片拖到这里）
            </button>
          ) : (
            <button type="button" className="doc-media-add" onClick={() => inputRef.current?.click()}>+ 图片</button>
          )}
        </div>
      ) : (
        <div className="doc-attachments">
          {ids.map((id) => {
            const rec = byId.get(id);
            const name = fileLabel(rec?.name, id);
            return (
              <span className="doc-attachment-chip" key={id}>
                {rec?.url ? (
                  <a href={rec.url} target="_blank" rel="noopener noreferrer" title={`打开附件：${name}`}>{name}</a>
                ) : <span title="附件库里找不到这个文件">{name}</span>}
                <button
                  type="button"
                  className="doc-media-remove"
                  title="移除这个附件"
                  aria-label={`移除附件 ${name}`}
                  onClick={() => removeId(id)}
                >×</button>
              </span>
            );
          })}
          <button type="button" className="doc-media-add" onClick={() => inputRef.current?.click()}>
            {ids.length ? '+ 附件' : '+ 添加附件（点击选择，或把文件拖到这里）'}
          </button>
        </div>
      )}
      <input
        ref={inputRef}
        type="file"
        className="doc-media-input"
        accept={style === 'image' ? 'image/*' : undefined}
        multiple
        onChange={(e) => {
          const picked = [...(e.target.files || [])];
          e.target.value = '';
          void upload(picked);
        }}
      />
      {zoom ? <Lightbox item={zoom} onClose={() => setZoom(null)} /> : null}
    </div>
  );
}
