// 二进制资产画廊：搜索 + 标签筛选 + 资产卡片网格 + 内联「新建资产」与「载入文件」。
//
// 卡片预览 iframe 用 sandbox="allow-scripts"（与工作台编辑器一致）：rive / blender 的预览
// 文档 100% 依赖 JS（CDN runtime + blob 喂渲染），sandbox="" 会让卡片恒黑屏——
// 这与 svg-hub / html-hub 的静态卡（无脚本也能渲染 DOM）不同，不能照搬 interactive=false 口径。
// opaque origin + 无 allow-same-origin 依旧拿不到宿主 cookie/DOM，脚本风险与编辑器同一条线。
import { useState } from 'react';
import { useStore } from '../../store.tsx';
import { BINARY_ASSET_META, assetRefMeta, binaryAssetStyleOf, formatSize } from '../../../../shared/binary-asset.ts';
import type { BinaryAssetDoc, BinaryAssetItem, BinaryAssetKind } from '../../../../shared/binary-asset.ts';

export function BinaryAssetGallery({
  kind,
  doc,
  search,
  onSearch,
  activeTags,
  onToggleTag,
  onOpen,
  onRemove,
  onCreate,
  onPickFile,
  previewOf,
}: {
  kind: BinaryAssetKind;
  doc: BinaryAssetDoc;
  search: string;
  onSearch: (v: string) => void;
  activeTags: string[];
  onToggleTag: (tag: string) => void;
  onOpen: (name: string) => void;
  onRemove: (item: BinaryAssetItem) => void;
  onCreate: (input: { name: string; label: string; style: string; desc: string; tags: string[] }) => void;
  onPickFile: () => void;
  previewOf: (item: BinaryAssetItem) => string;
}) {
  const meta = BINARY_ASSET_META[kind];
  const { toast } = useStore();
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [newLabel, setNewLabel] = useState('');
  const [newStyle, setNewStyle] = useState('default');
  const [newDesc, setNewDesc] = useState('');
  const [newTags, setNewTags] = useState('');

  const allTags = [...new Set(doc.items.flatMap((d) => d.tags))].sort();
  const q = search.trim().toLowerCase();
  const items = doc.items.filter((it) => {
    if (!activeTags.every((t) => it.tags.includes(t))) return false;
    if (!q) return true;
    return [it.name, it.label || '', it.desc || '', ...it.tags].some((x) => String(x).toLowerCase().includes(q));
  });

  const submit = () => {
    const name = newName.trim();
    if (!name) { toast(`先给${meta.noun}起个名字`, 'bad'); return; }
    onCreate({
      name,
      label: newLabel.trim(),
      style: newStyle.trim() || 'default',
      desc: newDesc.trim(),
      tags: newTags.split(/[,，、;；\s]+/).map((t) => t.trim().replace(/^#+/, '')).filter(Boolean),
    });
    setNewName(''); setNewLabel(''); setNewDesc(''); setNewTags(''); setCreating(false);
  };

  return (
    <div className="hub-gallery ba-gallery">
      <div className="hub-gallery-bar">
        <input
          className="hub-search"
          type="search"
          placeholder={`搜索${meta.noun}（名称 / 描述 / 标签）`}
          value={search}
          onChange={(e) => onSearch(e.target.value)}
          aria-label={`搜索${meta.noun}`}
        />
        {allTags.length ? (
          <div className="hub-tag-filter" role="group" aria-label="按标签筛选">
            {allTags.map((tag) => (
              <button
                key={tag}
                type="button"
                className={`hub-tag${activeTags.includes(tag) ? ' on' : ''}`}
                aria-pressed={activeTags.includes(tag)}
                onClick={() => onToggleTag(tag)}
              >
                #{tag}
              </button>
            ))}
          </div>
        ) : null}
        <button type="button" className="btn small" onClick={onPickFile} title={`直接载入 ${meta.ext} 文件`}>
          + 载入{meta.ext}
        </button>
        <button type="button" className="btn small" onClick={() => setCreating((v) => !v)}>
          {creating ? '收起' : `+ 新建${meta.noun}`}
        </button>
      </div>

      {creating ? (
        <div className="hub-create">
          <input className="hub-input" placeholder="资产名（英文/短词，唯一）" value={newName} onChange={(e) => setNewName(e.target.value)} aria-label="资产名" />
          <input className="hub-input" placeholder="展示名（如 主按钮动效）" value={newLabel} onChange={(e) => setNewLabel(e.target.value)} aria-label="展示名" />
          <input className="hub-input hub-input-sm" placeholder="首套风格名" value={newStyle} onChange={(e) => setNewStyle(e.target.value)} aria-label="首套风格名" />
          <input className="hub-input" placeholder="描述（一句话）" value={newDesc} onChange={(e) => setNewDesc(e.target.value)} aria-label="描述" />
          <input className="hub-input" placeholder="标签（a,b）" value={newTags} onChange={(e) => setNewTags(e.target.value)} aria-label="标签" />
          <button type="button" className="btn small" onClick={submit}>创建并打开</button>
        </div>
      ) : null}

      {doc.items.length && !items.length ? (
        <div className="hub-empty">没有匹配的{meta.noun}（清掉搜索词或标签筛选看看）</div>
      ) : null}

      {items.length ? (
        <div className="hub-cards">
          {items.map((it) => {
            const st = binaryAssetStyleOf(it);
            const m = assetRefMeta(st?.ref || null);
            return (
              <article key={it.id} className="hub-card">
                <button type="button" className="hub-card-preview" onClick={() => onOpen(it.name)} title={`打开「${it.label || it.name}」`}>
                  <div className="hub-preview hub-preview-static ba-card-preview">
                    <iframe
                      className="hub-preview-frame"
                      title={`${it.label || it.name} 预览`}
                      sandbox="allow-scripts"
                      referrerPolicy="no-referrer"
                      srcDoc={previewOf(it)}
                    />
                  </div>
                </button>
                <div className="hub-card-body">
                  <div className="hub-card-head">
                    <button type="button" className="hub-card-title" onClick={() => onOpen(it.name)}>
                      {it.label || it.name}
                    </button>
                    <span className="hub-card-name">{it.name}</span>
                  </div>
                  {it.desc ? <p className="hub-card-desc">{it.desc}</p> : null}
                  <div className="hub-card-meta">
                    <span>{it.styles.length} 套风格</span>
                    <span>当前 {it.activeStyle || st?.name || '无'}</span>
                    {m.filename ? <span>{m.filename} ({formatSize(m.size)})</span> : <span>空资产</span>}
                    {it.tags.map((t) => <span key={t} className="hub-tag-mini">#{t}</span>)}
                  </div>
                  <div className="hub-card-actions">
                    <button type="button" className="btn small" onClick={() => onOpen(it.name)}>打开工作台</button>
                    <button type="button" className="btn small ghost" onClick={() => onRemove(it)}>删除</button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      ) : null}

      {!doc.items.length ? (
        <div className="hub-empty">
          <p>还没有{meta.noun}。点「+ 载入{meta.ext}」直接导入文件，或点「+ 新建{meta.noun}」建条目后再载入。</p>
          <p className="hub-empty-hint">
            每项资产可并存多套「风格」横向对比，替换资产自动进编辑历史（最近 5 条）。
            CLI 也能建：<code>nx-sk {kind} add --item 名称 --file @资产{meta.ext.split(' ')[0]}</code>
          </p>
        </div>
      ) : null}
    </div>
  );
}
