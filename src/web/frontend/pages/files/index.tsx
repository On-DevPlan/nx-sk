import { useCallback, useEffect, useRef, useState } from 'react';
import type { DragEvent as ReactDragEvent } from 'react';
import { Popover } from 'antd';
import { api } from '../../api/client.ts';
import { fileToDataUrl, refreshAttachments } from '../../api/files.ts';
import { useStore } from '../../store.tsx';
import { MoreMenu } from '../../components/menu/index.tsx';
import type { MoreMenuEntry } from '../../components/menu/index.tsx';
import { Copyable, Empty, InfoDot, Modal, copyText } from '../../components/ui/index.tsx';
import type { Attachment } from '../../../../shared/model.ts';

/** 反向引用的一条（`describeFile` 的 usedBy）。 */
interface FileRefRow {
  entryId: string;
  entryTitle?: string;
  fieldKey: string;
  fieldLabel?: string;
}

/** 附件卡片：台账记录 + `describeFile` 附带的展示字段（外部 API 边界）。 */
type FileRow = Attachment & {
  isImage: boolean;
  path: string;
  displayPath: string;
  sourceDisplay: string;
  usedBy: FileRefRow[];
  url: string;
  downloadUrl: string;
};

/** `/api/files` 的条目筛选片。 */
interface FilesEntryRow {
  id: string;
  title?: string;
  count: number;
}

/** `/api/files` 的响应（外部 JSON 边界）。 */
interface FilesData {
  count: number;
  total: number;
  totalBytes: number;
  unlinked: number;
  root: string;
  rootRaw: string;
  entries: FilesEntryRow[];
  page: { limit: number; offset: number; count: number; total: number; hasMore: boolean };
  files: FileRow[];
}

interface PathForm { path: string; copy: boolean }
interface EditFormData { name: string; tags: string; note?: string }

type ModalState =
  | { kind: 'path'; form: PathForm }
  | { kind: 'edit'; id: string; form: EditFormData };

function fmtBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

function fmtTime(v?: unknown): string {
  if (!v) return '';
  const d = new Date(String(v));
  if (Number.isNaN(d.getTime())) return '';
  const p = (x: number) => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/**
 * 用户评审 N50：引用状态做成缩略图左上角的小 chip，不再在卡片正文里写 18 字灰字说明。
 *   · 未引用 = 灰点「未引用」（title 里保留怎么链接的提示）；
 *   · 已引用 = 「被引用 N 处」，点开列出引用了它的条目 / 字段，点一条跳到对应条目。
 */
function FileRefChip({ file }: { file: FileRow }) {
  const [open, setOpen] = useState(false);
  const usedBy = file.usedBy || [];
  if (!usedBy.length) {
    return (
      <span className="file-ref-chip none" title="未被任何条目引用：到条目里选它即可链接">
        <span className="file-ref-dot" aria-hidden />
        未引用
      </span>
    );
  }
  const content = (
    <div className="file-refs-pop">
      <div className="file-refs-head">被引用 {usedBy.length} 处</div>
      <div className="file-refs-list">
        {usedBy.map((u, i) => (
          <a
            key={`${u.entryId}-${u.fieldKey}-${i}`}
            className="file-refs-item"
            href={`#/entries?entry=${encodeURIComponent(u.entryId)}`}
            onClick={() => setOpen(false)}
            title={`打开条目「${u.entryTitle || '（无名）'}」`}
          >
            <strong className="nowrap">{u.entryTitle || '（无名）'}</strong>
            <span className="muted nowrap">{u.fieldLabel || u.fieldKey}</span>
          </a>
        ))}
      </div>
      <div className="hint">点一条跳到对应条目</div>
    </div>
  );
  return (
    <Popover
      open={open}
      onOpenChange={setOpen}
      trigger="click"
      placement="bottomLeft"
      arrow={false}
      content={content}
    >
      <button
        type="button"
        className="file-ref-chip used"
        aria-haspopup="dialog"
        aria-expanded={open}
        title={`被引用 ${usedBy.length} 处：点击查看引用它的条目`}
      >
        <span className="file-ref-dot" aria-hidden />
        被引用 {usedBy.length} 处
      </button>
    </Popover>
  );
}

const PAGE_SIZE = 24;

/** 深链 `#/files?file=<id>`：reference 的附件定位符直接定位到某一条附件。 */
function readFocusFile(): string {
  const m = /[?&]file=([^&]+)/.exec(window.location.hash);
  if (!m) return '';
  try { return decodeURIComponent(m[1]); } catch { return ''; }
}

/**
 * 附件工作台：统一**展示与库存管理**（上传 / 本机路径导入、预览、下载、编辑、还原、删除）。
 *
 * 附件始终挂在条目上；这里只是所有原件的总览与库存管理，不按条目分栏。
 * 真正的「上传并挂到某条条目」发生在本条目的 `file` 字段里。
 */
export default function FilesView() {
  const { toast, guard, dialog, reload } = useStore();
  const [data, setData] = useState<FilesData | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [filter, setFilter] = useState(''); // '' 全部 | 'none' 未引用
  const [q, setQ] = useState('');
  const [focusFile, setFocusFile] = useState(readFocusFile);
  const [dragOver, setDragOver] = useState(false);
  const [page, setPage] = useState(0);
  const [modal, setModal] = useState<ModalState | null>(null);
  const pickerRef = useRef<HTMLInputElement>(null);
  const dragDepth = useRef(0);

  const load = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (focusFile) params.set('file', focusFile);
      if (filter) params.set('entry', filter);
      if (q) params.set('q', q);
      params.set('limit', String(PAGE_SIZE));
      params.set('offset', String(page * PAGE_SIZE));
      const qs = params.toString();
      const d = await api<FilesData>(`/api/files${qs ? `?${qs}` : ''}`);
      setData(d);
      setErr(null);
    } catch (e) {
      setErr((e as Error).message);
      setData(null);
    }
  }, [filter, q, page, focusFile]);

  // 换筛选/搜索时回到第一页，否则会停在一个不存在的页码上
  useEffect(() => { setPage(0); }, [filter, q, focusFile]);

  // 深链变化（比如从条目里的附件定位符再次跳过来）时同步定位目标。
  useEffect(() => {
    const on = () => setFocusFile(readFocusFile());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);

  // 定位到的卡片滚进来并短暂高亮，避免用户在长列表里错过。
  useEffect(() => {
    if (!focusFile || !data) return undefined;
    const el = Array.from(document.querySelectorAll<HTMLElement>('.file-card'))
      .find((x) => x.dataset.fileId === focusFile);
    if (!el) return undefined;
    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    el.classList.add('file-card-focus');
    const timer = setTimeout(() => el.classList.remove('file-card-focus'), 2400);
    return () => clearTimeout(timer);
  }, [focusFile, data]);

  /** 离开定位态：清掉 hash 里的 file，回到完整附件列表。 */
  const clearFocus = () => {
    if (!focusFile) return;
    setFocusFile('');
    window.history.replaceState(null, '', '#/files');
  };
  // 删到当前页空了：退回最后一页，而不是显示「还没有附件」
  useEffect(() => {
    if (data?.page && page > 0 && data.files.length === 0 && data.page.total > 0) {
      setPage(Math.max(0, Math.ceil(data.page.total / PAGE_SIZE) - 1));
    }
  }, [data, page]);

  useEffect(() => { load(); }, [load]);

  const uploadFiles = useCallback(async (fileList: FileList | null) => {
    const files = Array.from(fileList || []);
    if (!files.length) return;
    let ok = 0;
    for (const file of files) {
      try {
        const content = await fileToDataUrl(file);
        await api('/api/files', { method: 'POST', body: { content, name: file.name } });
        ok += 1;
      } catch (e) {
        toast(`${file.name} 上传失败：${(e as Error).message}`, 'bad');
      }
    }
    if (ok) toast(`已导入 ${ok} 个附件（到条目里选它即可链接）`);
    await refreshAttachments();
    await load();
    await reload();
  }, [load, reload, toast]);

  const onDrop = useCallback((e: ReactDragEvent<HTMLDivElement>) => {
    e.preventDefault();
    dragDepth.current = 0;
    setDragOver(false);
    uploadFiles(e.dataTransfer.files);
  }, [uploadFiles]);

  const openPathImport = guard(async () => {
    setModal({ kind: 'path', form: { path: '', copy: false } });
  });

  const submitPathImport = guard(async (form: PathForm) => {
    if (!form.path.trim()) { toast('请填本机文件的绝对路径', 'bad'); return; }
    const r = await api<{ duplicated?: boolean; moved?: boolean }>('/api/files', { method: 'POST', body: { path: form.path.trim(), copy: form.copy } });
    setModal(null);
    toast(r.duplicated ? '库中已有相同文件' : (r.moved ? '已移动进附件库（可还原）' : '已复制进附件库'));
    await refreshAttachments();
    await load();
    await reload();
  });

  const openEdit = guard(async (file: FileRow) => {
    setModal({
      kind: 'edit',
      id: file.id,
      form: { name: file.name, tags: file.tags.join('、'), note: file.note },
    });
  });

  const submitEdit = guard(async (id: string, form: EditFormData) => {
    await api(`/api/files/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: {
        name: form.name,
        tags: form.tags.split(/[,，、;；]+/).map((x) => x.trim()).filter(Boolean),
        note: form.note,
      },
    });
    setModal(null);
    toast('附件已更新');
    await refreshAttachments();
    await load();
  });

  const restore = guard(async (file: FileRow) => {
    const answer = await dialog({
      message: `把「${file.name}」还原到哪？`,
      detail: file.sourceDisplay
        ? `默认移回原始位置并撤销台账：${file.sourceDisplay}`
        : '该附件没有原始位置记录，请在下一步填写目标目录。',
      input: file.sourceDisplay ? undefined : { placeholder: '目标目录绝对路径，例如 D:\\资料' },
      confirmText: '移回并撤销台账',
      cancelText: '取消',
    });
    if (answer === null) return;
    const body: { to?: string } = {};
    if (answer && typeof answer === 'string') body.to = answer.trim();
    const r = await api<{ displayPath: string }>(`/api/files/${encodeURIComponent(file.id)}/restore`, { method: 'POST', body });
    toast(`已还原到 ${r.displayPath}`);
    await refreshAttachments();
    await load();
    await reload();
  });

  const exportCopy = guard(async (file: FileRow) => {
    const to = await dialog({
      message: `导出「${file.name}」的副本到哪个目录？库中原件保留。`,
      input: { placeholder: '目标目录绝对路径，例如 D:\\资料' },
      confirmText: '导出副本',
    });
    if (!to) return;
    const r = await api<{ displayPath: string }>(`/api/files/${encodeURIComponent(file.id)}/restore`, {
      method: 'POST',
      body: { to: String(to).trim(), copy: true },
    });
    toast(`已导出到 ${r.displayPath}`);
  });

  const remove = guard(async (file: FileRow) => {
    const ok = await dialog({
      message: `删除附件「${file.name}」？物理原件会一起删除，删除前自动留台账快照。`,
      detail: '想保留原件、只撤销台账，请改用「还原」。',
      danger: true,
      confirmText: '删除',
    });
    if (!ok) return;
    await api(`/api/files/${encodeURIComponent(file.id)}`, { method: 'DELETE' });
    toast('已删除');
    await refreshAttachments();
    await load();
    await reload();
  });

  const copyOne = async (value: string, label: string) => {
    const ok = await copyText(value);
    toast(ok ? `已复制${label}` : '复制失败', ok ? '' : 'bad');
  };

  // 卡片只留「下载」一个主操作；导出副本 / 还原 / 编辑 / 复制路径与链接 / 删除都收进 More。
  const fileItems = (file: FileRow): MoreMenuEntry[] => [
    { key: 'edit', icon: 'pencil', label: '编辑名称 / 备注', onClick: () => openEdit(file) },
    { key: 'export', icon: 'download', label: '导出副本', onClick: () => exportCopy(file) },
    { key: 'restore', label: '还原到导入位置', onClick: () => restore(file) },
    'divider',
    { key: 'path', icon: 'copy', label: '复制物理路径', onClick: () => void copyOne(file.path, '物理路径') },
    { key: 'link', icon: 'copy', label: '复制链接', onClick: () => void copyOne(file.url, '链接') },
    'divider',
    { key: 'remove', icon: 'x', label: '删除', danger: true, onClick: () => remove(file) },
  ];

  /**
   * 一键清理**未引用**的附件（孤儿附件）。
   *
   * 判据与「未引用」筛选片同一套：没有任何条目的 file 字段引用它、正文里也没有引用它的图。
   * 逐个删是折磨 —— 批量导入 SOP 截图、临时传一份再删，都会留下这种孤儿。
   * 物理原件一起删、不可撤销，所以先弹确认并说清数量。
   */
  const cleanup = guard(async () => {
    const n = data?.unlinked || 0;
    if (!n) return;
    const ok = await dialog({
      message: `清理 ${n} 个未被任何条目引用的附件？`,
      detail: '物理原件会一起删除，不可撤销。\n想留底就先在「导出导入」页导一份。',
      danger: true,
      confirmText: '清理',
    });
    if (!ok) return;
    const r = await api<{ count?: number }>('/api/files/cleanup', { method: 'POST', body: {} });
    toast(r.count ? `已清理 ${r.count} 个未引用的附件` : '没有未引用的附件');
    await refreshAttachments();
    await load();
    await reload();
  });

  const toolItems: MoreMenuEntry[] = [
    { key: 'path', icon: 'upload', label: '本机路径导入', onClick: () => openPathImport() },
    { key: 'cleanup', icon: 'x', label: data?.unlinked ? `清理未引用（${data.unlinked}）` : '清理未引用', danger: true, disabled: !data?.unlinked, onClick: () => cleanup() },
  ];

  if (err) {
    return <div className="pad stack"><div className="bad"><strong>附件库读不到</strong></div><pre className="block">{err}</pre></div>;
  }
  if (!data) return <div className="pad muted">加载中…</div>;

  const focusedName = focusFile ? (data.files.find((f) => f.id === focusFile)?.name || '') : '';

  return (
    <div
      className={`files-page ${dragOver ? 'drag-over' : ''}`}
      onDragEnter={(e) => { e.preventDefault(); dragDepth.current += 1; setDragOver(true); }}
      onDragOver={(e) => e.preventDefault()}
      onDragLeave={(e) => {
        e.preventDefault();
        dragDepth.current -= 1;
        if (dragDepth.current <= 0) { dragDepth.current = 0; setDragOver(false); }
      }}
      onDrop={onDrop}
    >
      <div className="toolbar rowgap pad">
        <strong>附件</strong>
        <span className="muted">{data.total} 个 · {fmtBytes(data.totalBytes)}</span>
        <span className="hint" title="被条目的 file 字段或 md 正文图片引用的附件数">被引用 {data.total - data.unlinked}/{data.total}</span>
        <Copyable className="hint" text={data.rootRaw} title="点击复制附件库目录">{data.root}</Copyable>
        <span className="grow" />
        <input
          style={{ width: 260 }}
          placeholder="搜索名称 / 备注 / 标签 / 引用它的条目"
          value={q}
          onChange={(e) => { clearFocus(); setQ(e.target.value); }}
        />
        <button className="btn small" onClick={() => pickerRef.current?.click()}>上传文件</button>
        <MoreMenu label="更多附件操作" items={toolItems} />
        <input
          ref={pickerRef}
          type="file"
          multiple
          style={{ display: 'none' }}
          onChange={(e) => { uploadFiles(e.target.files); e.target.value = ''; }}
        />
      </div>

      {/* 附件不按模板分栏：只有「全部 / 未引用」与搜索；要找某条目的附件，直接搜条目名 */}
      <div className="rowgap pad file-filters">
        <button className={`tab small ${!filter ? 'active' : ''}`} onClick={() => { clearFocus(); setFilter(''); }}>
          全部<span className="count">{data.total}</span>
        </button>
        <button className={`tab small ${filter === 'none' ? 'active' : ''}`} onClick={() => { clearFocus(); setFilter('none'); }}>
          未引用<span className="count">{data.unlinked}</span>
        </button>
      </div>

      {focusFile ? (
        <div className="rowgap pad file-focus-hint">
          <span className="tag">已定位</span>
          <strong className="nowrap">{focusedName || '附件'}</strong>
          {focusedName ? null : <span className="bad">不存在或已删除</span>}
          <span className="grow" />
          <button type="button" className="btn small ghost" onClick={clearFocus}>显示全部附件</button>
        </div>
      ) : null}

      {dragOver ? <div className="drop-hint">松开鼠标，文件直接导入附件库</div> : null}

      {data.files.length ? (
        <div className="file-grid pad">
          {data.files.map((file) => {
            const when = fmtTime(file.updatedAt || file.createdAt);
            return (
            <div key={file.id} className="file-card" data-file-id={file.id}>
              <div className="file-thumb-wrap">
                <a className="file-thumb" href={file.url} target="_blank" rel="noreferrer" title="在浏览器中预览">
                  {file.isImage
                    ? <img src={file.url} alt={file.name} loading="lazy" />
                    : <span className="ext-badge">{file.ext ? file.ext.slice(1).toUpperCase() : 'FILE'}</span>}
                </a>
                <FileRefChip file={file} />
              </div>
              <div className="file-meta">
                <a className="file-name" href={file.url} target="_blank" rel="noreferrer" title={file.name}>{file.name}</a>
                <div className="file-sub">
                  <span className="hint">{fmtBytes(file.bytes)}</span>
                  {when ? <span className="hint file-time" title={`最近更新：${when}`}>{when}</span> : null}
                </div>
              </div>
              <div className="file-acts">
                <a className="btn small ghost" href={file.downloadUrl}>下载</a>
                <span className="grow" />
                <MoreMenu label={`更多操作：${file.name}`} items={fileItems(file)} />
              </div>
            </div>
            );
          })}
        </div>
      ) : (
        <div className="pad">
          <Empty>把文件拖到这里，或点「上传文件」导入；在条目的 file 字段里选用。</Empty>
          <div className="hint pad">CLI：nx-sk file add --path "D:\路径\文件.pdf"（默认移动；--copy 仅复制）</div>
        </div>
      )}

      {data.page && data.page.total > PAGE_SIZE ? (
        <div className="rowgap pad">
          <button className="btn small ghost" disabled={page === 0} onClick={() => setPage((p) => Math.max(0, p - 1))}>上一页</button>
          <span className="hint">
            第 {page + 1} / {Math.ceil(data.page.total / PAGE_SIZE)} 页 · 共 {data.page.total} 个（每页 {PAGE_SIZE}）
          </span>
          <button className="btn small ghost" disabled={!data.page.hasMore} onClick={() => setPage((p) => p + 1)}>下一页</button>
        </div>
      ) : null}

      {modal ? (
        <Modal title={modal.kind === 'edit' ? '编辑附件' : '从本机路径导入'} onClose={() => setModal(null)}>
          {modal.kind === 'path' ? (
            <PathImportForm
              form={modal.form}
              onChange={(f) => setModal((m) => (m && m.kind === 'path' ? { ...m, form: { ...m.form, ...f } } : m))}
              onSubmit={() => submitPathImport(modal.form)}
            />
          ) : (
            <EditForm
              form={modal.form}
              onChange={(f) => setModal((m) => (m && m.kind === 'edit' ? { ...m, form: { ...m.form, ...f } } : m))}
              onSubmit={() => submitEdit(modal.id, modal.form)}
            />
          )}
        </Modal>
      ) : null}
    </div>
  );
}

function PathImportForm({ form, onChange, onSubmit }: {
  form: PathForm;
  onChange: (patch: Partial<PathForm>) => void;
  onSubmit: () => void;
}) {
  return (
    <div className="stack">
      <div className="field wide">
        <div className="flabel"><span>本机文件的绝对路径</span></div>
        <div className="fctrl">
          <input
            value={form.path}
            placeholder='例如 D:\路径\文件.pdf'
            onChange={(e) => onChange({ path: e.target.value })}
          />
        </div>
      </div>
      <div className="field wide">
        <div className="flabel"><span>导入方式</span></div>
        <div className="fctrl">
          <label className="inline">
            <input
              type="checkbox"
              checked={form.copy}
              onChange={(e) => onChange({ copy: e.target.checked })}
            />
            <span>仅复制、保留原件</span>
            <InfoDot text="默认把原件移动进库，可用「还原」撤销。" />
          </label>
        </div>
      </div>
      <div className="rowgap">
        <button className="btn" onClick={onSubmit}>导入</button>
      </div>
    </div>
  );
}

function EditForm({ form, onChange, onSubmit }: {
  form: EditFormData;
  onChange: (patch: Partial<EditFormData>) => void;
  onSubmit: () => void;
}) {
  return (
    <div className="stack">
      <div className="field wide">
        <div className="flabel"><span>文件名</span></div>
        <div className="fctrl"><input value={form.name} onChange={(e) => onChange({ name: e.target.value })} /></div>
      </div>
      <div className="field wide">
        <div className="flabel"><span>标签</span><span className="fkey" title="多个用「、」分隔">多个用「、」分隔</span></div>
        <div className="fctrl"><input value={form.tags} onChange={(e) => onChange({ tags: e.target.value })} /></div>
      </div>
      <div className="field wide">
        <div className="flabel"><span>备注</span></div>
        <div className="fctrl"><textarea rows={2} value={form.note} onChange={(e) => onChange({ note: e.target.value })} /></div>
      </div>
      <div className="rowgap">
        <button className="btn" onClick={onSubmit}>保存</button>
        <InfoDot text="改名会随之移动原件；在条目的 file 字段里选它即建立链接。" />
      </div>
    </div>
  );
}

