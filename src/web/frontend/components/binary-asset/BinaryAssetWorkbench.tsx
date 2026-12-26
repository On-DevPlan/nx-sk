// rive / blender 字段的面板工作台：画廊 ↔ 工作台两态，所有变更走 shared/binary-asset-ops 的纯算子，
// 通过受控的 onChange 写回字段草稿（与 html-hub / svg-hub 同一条保存链）。
//
// 两种字段共用这一份 UI：差异只在 kind（允许的扩展名与预览拼法）。
// 资产本体是 base64，绝不放进可编辑文本域；载入走文件选择器，预览在 sandbox iframe 里跑。
import { useRef, useState } from 'react';
import { useStore } from '../../store.tsx';
import {
  BINARY_ASSET_META,
  assetRefMeta, binaryAssetItemOf, binaryAssetStyleOf, binaryAssetSummary, formatSize,
} from '../../../../shared/binary-asset.ts';
import { binaryAssetPreviewDocument } from '../../../../shared/binary-asset-preview.ts';
import {
  assetAddItem, assetAddStyle, assetPutRef, assetRemoveItem, assetRemoveStyle,
  assetRestoreHistory, assetSwitchStyle, assetUpdateItem,
} from '../../../../shared/binary-asset-ops.ts';
import type { BinaryAssetDoc, BinaryAssetItem, BinaryAssetKind, BinaryAssetRef } from '../../../../shared/binary-asset.ts';
import { BinaryAssetGallery } from './BinaryAssetGallery.tsx';
import { BinaryAssetEditor } from './BinaryAssetEditor.tsx';

function timeLabel(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${d.getMonth() + 1}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
}

function fileToRef(file: File, kind: BinaryAssetKind): Promise<BinaryAssetRef> {
  const meta = BINARY_ASSET_META[kind];
  const filename = file.name || `asset${kind === 'rive' ? '.riv' : '.glb'}`;
  if (kind === 'rive' && !/\.riv$/i.test(filename)) {
    return Promise.reject(new Error(`rive 只接受 .riv 文件，收到 ${filename}`));
  }
  if (kind === 'blender' && !/\.(glb|blend)$/i.test(filename)) {
    return Promise.reject(new Error(`blender 只接受 .glb / .blend 文件，收到 ${filename}`));
  }
  const mime = kind === 'rive' ? meta.mime
    : /\.glb$/i.test(filename) ? 'model/gltf-binary' : 'application/octet-stream';
  return file.arrayBuffer().then((buf) => {
    const bytes = new Uint8Array(buf);
    let bin = '';
    const CHUNK = 0x8000;
    for (let i = 0; i < bytes.length; i += CHUNK) {
      bin += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
    }
    const dataBase64 = btoa(bin);
    const max = 16 * 1024 * 1024;
    if (dataBase64.length > max) throw new Error(`资产过大（base64 ${dataBase64.length} 字符，上限 ${max}）`);
    return { format: 'base64', filename, mime, size: bytes.length, dataBase64 };
  });
}

export function BinaryAssetWorkbench({
  kind,
  doc,
  onChange,
}: {
  kind: BinaryAssetKind;
  doc: BinaryAssetDoc;
  onChange: (next: BinaryAssetDoc) => void;
}) {
  const meta = BINARY_ASSET_META[kind];
  const { toast, dialog } = useStore();
  const [view, setView] = useState<'gallery' | 'edit'>('gallery');
  const [itemName, setItemName] = useState('');
  const [styleName, setStyleName] = useState('');
  const [message, setMessage] = useState('');
  const [search, setSearch] = useState('');
  const [activeTags, setActiveTags] = useState<string[]>([]);
  const fileInput = useRef<HTMLInputElement>(null);

  const item = itemName ? binaryAssetItemOf(doc, itemName) : undefined;
  const style = item ? (binaryAssetStyleOf(item, styleName) || binaryAssetStyleOf(item)) : undefined;

  const flash = (text: string) => {
    setMessage(text);
    window.setTimeout(() => setMessage((cur) => (cur === text ? '' : cur)), 2400);
  };

  const commit = (next: BinaryAssetDoc, text: string) => {
    onChange(next);
    flash(text);
  };

  const openItem = (name: string, styleOverride?: string) => {
    const target = binaryAssetItemOf(doc, name);
    if (!target) { toast(`${meta.noun}不存在：${name}`, 'bad'); return; }
    const st = (styleOverride && target.styles.find((s) => s.name === styleOverride))
      || binaryAssetStyleOf(target);
    setItemName(target.name);
    setStyleName(st?.name || '');
    setMessage('');
    setView('edit');
  };

  const loadFile = async (file: File | undefined, replace: boolean) => {
    if (!file) return;
    if (!item || !style) return;
    try {
      const ref = await fileToRef(file, kind);
      const res = replace
        ? assetPutRef(doc, { item: item.name, style: style.name, ref }, kind)
        : { status: 'ok' as const, doc };
      if (res.status === 'blocked') { toast(res.reason || '载入失败', 'bad'); return; }
      if (replace && res.status === 'ok') {
        commit(res.doc!, `已载入 ${ref.filename} · 历史 ${res.historyCount} 条`);
        return;
      }
      const added = assetAddItem(doc, {
        name: file.name.replace(/\.[^.]+$/, '').replace(/[^\w一-龥-]+/g, '_').slice(0, 40) || meta.noun,
        label: file.name,
        style: 'default',
        ref,
      }, kind);
      if (added.status !== 'ok') { toast(added.reason || '载入失败', 'bad'); return; }
      setItemName(added.item!.name);
      setStyleName(added.item!.activeStyle || 'default');
      onChange(added.doc!);
      setView('edit');
      flash(`已载入 ${ref.filename}`);
    } catch (e) {
      toast((e as Error).message, 'bad');
    }
  };

  const switchStyle = (name: string) => {
    if (!item) return;
    const res = assetSwitchStyle(doc, { item: item.name, style: name });
    if (res.status === 'blocked' || res.status === 'notFound') { toast(res.reason || '切换失败', 'bad'); return; }
    setStyleName(name);
    if (res.status === 'ok') commit(res.doc!, `当前风格：${name}`);
    else flash('已是当前风格');
  };

  const addStyle = (name: string, copyFrom: string, desc: string) => {
    if (!item) return;
    const res = assetAddStyle(doc, { item: item.name, style: name, copyFrom: copyFrom || undefined, desc });
    if (res.status === 'blocked' || res.status === 'notFound') { toast(res.reason || '新增风格失败', 'bad'); return; }
    if (res.status === 'skipped') { toast(res.reason || '风格已存在', 'bad'); return; }
    setStyleName(name);
    commit(res.doc!, `已新增风格 ${name}`);
  };

  const removeStyle = async (name: string) => {
    if (!item) return;
    const ok = await dialog({
      title: `删除风格「${name}」？`,
      message: '这套风格的资产与编辑历史会一起删除（其他风格不受影响）。',
      confirmText: '删除风格',
      danger: true,
    });
    if (!ok) return;
    const res = assetRemoveStyle(doc, { item: item.name, style: name });
    if (res.status !== 'ok') { toast(res.reason || '删除风格失败', 'bad'); return; }
    setStyleName(res.item?.activeStyle || res.item?.styles[0]?.name || '');
    commit(res.doc!, `已删除风格 ${name}`);
  };

  const restoreHistory = async (snapshotId: string) => {
    if (!item || !style) return;
    const ok = await dialog({
      title: '恢复历史快照？',
      message: '当前资产会先推入编辑历史，再把这份快照写回当前（可再次回滚）。',
      confirmText: '恢复',
    });
    if (!ok) return;
    const res = assetRestoreHistory(doc, { item: item.name, style: style.name, snapshot: snapshotId });
    if (res.status !== 'ok') { toast(res.reason || '恢复失败', 'bad'); return; }
    commit(res.doc!, `已恢复快照 ${snapshotId}`);
  };

  const removeItem = async (target: BinaryAssetItem) => {
    const ok = await dialog({
      title: `删除${meta.noun}「${target.label || target.name}」？`,
      message: `它的 ${target.styles.length} 套风格与编辑历史会一起删除。`,
      confirmText: `删除${meta.noun}`,
      danger: true,
    });
    if (!ok) return;
    const res = assetRemoveItem(doc, target.name);
    if (res.status !== 'ok') { toast(res.reason || '删除失败', 'bad'); return; }
    if (itemName === target.name) {
      setItemName(''); setStyleName(''); setView('gallery');
    }
    commit(res.doc!, `已删除「${target.label || target.name}」`);
  };

  const createItem = (input: { name: string; label: string; style: string; desc: string; tags: string[] }) => {
    const res = assetAddItem(doc, { ...input, style: input.style || 'default' }, kind);
    if (res.status === 'blocked') { toast(res.reason || '新建失败', 'bad'); return; }
    if (res.status === 'skipped') { toast(res.reason || '已存在', 'bad'); return; }
    onChange(res.doc!);
    setItemName(res.item!.name);
    setStyleName(res.item!.activeStyle || 'default');
    setView('edit');
    flash(`已新建「${res.item!.label || res.item!.name}」`);
  };

  const updateItem = (patch: { label?: string; desc?: string; tags?: string[] }) => {
    if (!item) return;
    const res = assetUpdateItem(doc, { item: item.name, ...patch });
    if (res.status !== 'ok') { toast(res.reason || '更新失败', 'bad'); return; }
    commit(res.doc!, '已更新信息');
  };

  const previewSrc = style ? binaryAssetPreviewDocument(kind, style.ref) : '';
  const previewMeta = assetRefMeta(style?.ref || null);

  if (view === 'edit' && item && style) {
    return (
      <>
        <input
          ref={fileInput}
          className="ba-hidden-file"
          type="file"
          accept={meta.accept}
          aria-label={`选择${meta.ext} 文件`}
          onChange={(e) => {
            const target = e.currentTarget;
            void loadFile(target.files?.[0], view === 'edit');
            target.value = '';
          }}
        />
        <BinaryAssetEditor
          kind={kind}
          item={item}
          style={style}
          message={message}
          previewSrc={previewSrc}
          previewMeta={previewMeta}
          timeLabel={timeLabel}
          onPickFile={() => fileInput.current?.click()}
          onBack={() => setView('gallery')}
          onSwitchStyle={switchStyle}
          onAddStyle={addStyle}
          onRemoveStyle={(n) => void removeStyle(n)}
          onRestore={(id) => void restoreHistory(id)}
          onRemoveItem={() => void removeItem(item)}
          onUpdateItem={updateItem}
        />
      </>
    );
  }

  return (
    <>
      <input
        ref={fileInput}
        className="ba-hidden-file"
        type="file"
        accept={meta.accept}
        aria-label={`选择${meta.ext} 文件`}
        onChange={(e) => {
          const target = e.currentTarget;
          void loadFile(target.files?.[0], false);
          target.value = '';
        }}
      />
      <div className="hub-root ba-root">
        <div className="hub-summary-bar">
          <strong>{doc.title?.trim() || meta.label}</strong>
          <span className="hub-card-name">{binaryAssetSummary(doc)}</span>
          <span className="hub-summary-hint">每项资产可并存多套风格，替换资产自动记历史（最近 5 条）</span>
        </div>
        <BinaryAssetGallery
          kind={kind}
          doc={doc}
          search={search}
          onSearch={setSearch}
          activeTags={activeTags}
          onToggleTag={(tag) => setActiveTags((prev) => (prev.includes(tag) ? prev.filter((x) => x !== tag) : [...prev, tag]))}
          onOpen={openItem}
          onRemove={(target) => void removeItem(target)}
          onCreate={createItem}
          onPickFile={() => fileInput.current?.click()}
          previewOf={(item) => binaryAssetPreviewDocument(kind, binaryAssetStyleOf(item)?.ref || null)}
        />
        {message ? <div className="hub-toast-line" aria-live="polite">{message}</div> : null}
      </div>
    </>
  );
}

export { formatSize };
