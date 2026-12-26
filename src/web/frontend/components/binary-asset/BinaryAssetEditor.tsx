// 二进制资产工作台：左上返回、右上载入/删除；顶部风格切换 + 编辑历史；主体是预览帧与元信息。
// base64 资产本体不进可编辑文本域（大文件会卡死编辑器），替换走文件选择器；导出走 CLI。
import { useState } from 'react';
import { BINARY_ASSET_META, assetRefMeta, formatSize } from '../../../../shared/binary-asset.ts';
import type { BinaryAssetItem, BinaryAssetKind, BinaryAssetStyle } from '../../../../shared/binary-asset.ts';

export function BinaryAssetEditor({
  kind,
  item,
  style,
  message,
  previewSrc,
  previewMeta,
  timeLabel,
  onPickFile,
  onBack,
  onSwitchStyle,
  onAddStyle,
  onRemoveStyle,
  onRestore,
  onRemoveItem,
  onUpdateItem,
}: {
  kind: BinaryAssetKind;
  item: BinaryAssetItem;
  style: BinaryAssetStyle;
  message: string;
  previewSrc: string;
  previewMeta: { filename: string; mime: string; size: number };
  timeLabel: (iso: string) => string;
  onPickFile: () => void;
  onBack: () => void;
  onSwitchStyle: (name: string) => void;
  onAddStyle: (name: string, copyFrom: string, desc: string) => void;
  onRemoveStyle: (name: string) => void;
  onRestore: (snapshotId: string) => void;
  onRemoveItem: () => void;
  onUpdateItem: (patch: { label?: string; desc?: string; tags?: string[] }) => void;
}) {
  const meta = BINARY_ASSET_META[kind];
  const history = style.history || [];

  return (
    <div className="hub-root ba-root ba-editor">
      <div className="hub-editor-bar">
        <button type="button" className="btn small ghost" onClick={onBack}>← 全部{meta.noun}</button>
        <div className="hub-editor-title">
          <strong>{item.label || item.name}</strong>
          <span className="hub-card-name">{item.name}</span>
        </div>
        <div className="hub-editor-actions">
          <button type="button" className="btn small" onClick={onPickFile} title={`替换当前风格的 ${meta.ext} 资产`}>
            替换资产
          </button>
          <button type="button" className="btn small ghost" onClick={onRemoveItem}>删除{meta.noun}</button>
        </div>
      </div>

      <div className="hub-style-bar">
        <span className="hub-bar-label">风格</span>
        {item.styles.map((s) => (
          <button
            key={s.name}
            type="button"
            className={`hub-pill${s.name === style.name ? ' on' : ''}`}
            title={s.desc || s.name}
            onClick={() => onSwitchStyle(s.name)}
          >
            {s.name}
          </button>
        ))}
        <BinaryAssetAddStyle onAdd={onAddStyle} currentStyle={style.name} />
        {style.desc ? <span className="hub-style-desc">{style.desc}</span> : null}
        <button
          type="button"
          className="btn small ghost hub-style-rm"
          onClick={() => onRemoveStyle(style.name)}
          disabled={item.styles.length <= 1}
          title={item.styles.length <= 1 ? '至少保留一套风格' : '删除这套风格'}
        >
          删除风格
        </button>
      </div>

      <div className="ba-editor-body">
        <div className="ba-preview-col">
          <div className="hub-preview-bar">
            <span className="hub-bar-label">预览</span>
            <span className="hub-card-name">{previewMeta.filename || '空资产'}{previewMeta.size ? ` · ${formatSize(previewMeta.size)}` : ''}</span>
            {message ? <span className="hub-message" aria-live="polite">{message}</span> : null}
          </div>
          <div className="hub-preview ba-preview">
            <iframe
              className="hub-preview-frame"
              title={`${item.label || item.name} 预览`}
              sandbox="allow-scripts"
              referrerPolicy="no-referrer"
              srcDoc={previewSrc}
            />
          </div>
        </div>

        <div className="ba-meta-col">
          <div className="ba-meta-head">资产信息</div>
          <dl className="ba-meta-list">
            <dt>文件</dt><dd>{previewMeta.filename || '—'}</dd>
            <dt>类型</dt><dd>{previewMeta.mime || '—'}</dd>
            <dt>大小</dt><dd>{previewMeta.size ? formatSize(previewMeta.size) : '—'}</dd>
            <dt>风格</dt><dd>{style.name}</dd>
            <dt>标签</dt><dd>{item.tags.length ? item.tags.map((t) => `#${t}`).join(' ') : '—'}</dd>
          </dl>
          <BinaryAssetMetaForm item={item} onUpdate={onUpdateItem} />
          <div className="hub-history">
            <div className="hub-history-toggle">编辑历史（{history.length}）</div>
            {history.length ? (
              <ul className="hub-history-list">
                {history.map((h) => (
                  <li key={h.id} className="hub-history-item">
                    <span className="hub-history-at">{timeLabel(h.at)}</span>
                    <span className="hub-history-id">{assetRefMeta(h.ref).filename || h.id}</span>
                    <button type="button" className="btn small ghost" onClick={() => onRestore(h.id)}>恢复</button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="hub-history-empty">暂无历史：替换资产时会把改动前自动推入这里（最多留 5 条）。</p>
            )}
          </div>
          <p className="ba-export-hint">
            导出原件：<code>nx-sk {kind} get --item {item.name} --style {style.name} --out 文件名{meta.ext.split(' ')[0]}</code>
          </p>
        </div>
      </div>
    </div>
  );
}

function BinaryAssetAddStyle({ currentStyle, onAdd }: {
  currentStyle: string;
  onAdd: (name: string, copyFrom: string, desc: string) => void;
}) {
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [desc, setDesc] = useState('');
  const [copyFrom, setCopyFrom] = useState(currentStyle);
  if (!adding) {
    return <button type="button" className="hub-pill hub-pill-add" onClick={() => setAdding(true)}>+ 风格</button>;
  }
  return (
    <span className="ba-add-style">
      <input className="hub-input hub-input-sm" placeholder="新风格名" value={name} onChange={(e) => setName(e.target.value)} aria-label="新风格名" />
      <input className="hub-input hub-input-sm" placeholder="描述" value={desc} onChange={(e) => setDesc(e.target.value)} aria-label="风格描述" />
      <label className="hub-copy-label">
        <input type="checkbox" checked={copyFrom === currentStyle} onChange={(e) => setCopyFrom(e.target.checked ? currentStyle : '')} />
        复制当前
      </label>
      <button type="button" className="btn small" onClick={() => {
        const n = name.trim();
        if (!n) return;
        onAdd(n, copyFrom, desc.trim());
        setName(''); setDesc(''); setAdding(false);
      }}>添加</button>
      <button type="button" className="btn small ghost" onClick={() => setAdding(false)}>取消</button>
    </span>
  );
}

function BinaryAssetMetaForm({ item, onUpdate }: {
  item: BinaryAssetItem;
  onUpdate: (patch: { label?: string; desc?: string; tags?: string[] }) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [label, setLabel] = useState(item.label || '');
  const [desc, setDesc] = useState(item.desc || '');
  const [tags, setTags] = useState(item.tags.join(', '));
  if (!editing) {
    return <button type="button" className="btn small ghost ba-meta-edit" onClick={() => setEditing(true)}>编辑名称 / 描述 / 标签</button>;
  }
  return (
    <div className="ba-meta-form">
      <input className="hub-input" placeholder="展示名" value={label} onChange={(e) => setLabel(e.target.value)} aria-label="展示名" />
      <input className="hub-input" placeholder="描述" value={desc} onChange={(e) => setDesc(e.target.value)} aria-label="描述" />
      <input className="hub-input" placeholder="标签（a,b）" value={tags} onChange={(e) => setTags(e.target.value)} aria-label="标签" />
      <button type="button" className="btn small" onClick={() => {
        onUpdate({
          label: label.trim(),
          desc: desc.trim(),
          tags: tags.split(/[,，、;；\s]+/).map((t) => t.trim().replace(/^#+/, '')).filter(Boolean),
        });
        setEditing(false);
      }}>保存信息</button>
      <button type="button" className="btn small ghost" onClick={() => setEditing(false)}>取消</button>
    </div>
  );
}
