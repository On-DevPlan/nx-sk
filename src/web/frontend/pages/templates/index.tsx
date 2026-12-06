import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { DragEvent as ReactDragEvent, ReactNode } from 'react';
import { MoreMenu } from '../../components/menu/index.tsx';
import { api } from '../../api/client.ts';
import { useStore } from '../../store.tsx';
import { Empty, Modal, Tag } from '../../components/ui/index.tsx';
import { checkZipFile, fmtBytes, postZip } from '../../api/zip.ts';
import DictEditor from './dictEditor.tsx';
import type { FieldDef } from '../../../../shared/fields/types.ts';
/** `/api/templates/tree` 里的一行条目模板。 */
interface TreeTemplateRow {
  id: string;
  title: string;
  description?: string;
  order?: number;
  template?: string | null;
  fields: number;
  entries: number;
}

/** `/api/templates/tree` 的响应（外部 JSON 边界；条目索引不再在这个页面使用）。 */
interface TreeData {
  count: number;
  templates: TreeTemplateRow[];
}

/** `/api/templates/presets` 的一行。 */
interface TemplateRow {
  id: string;
  label: string;
  fields: number;
}

/**
 * 字段字典一项的**读侧形状**（v13）：就是结构树的一行——
 *   · `kind`：'container' = 容器行（props 带 layout/title，没有值）；
 *   · `parent`：归属容器 key（null = 正文根）；
 *   · `sort`：兄弟间的顺序。
 * fieldList 已按树的先序（DFS）排好：容器行在前，成员紧跟。归属与顺序只有这一份。
 */
export type FieldRow = FieldDef & {
  kind?: string;
  parent?: string | null;
  sort?: number;
  props?: { layout?: string; title?: string; collapsed?: boolean };
};

/** `/api/templates/:id` 的条目模板全量（属性编辑器的数据源）。 */
export interface TemplateFull {
  id: string;
  title: string;
  description: string;
  order: number;
  titleLabel: string;
  titleField?: string | null;
  template?: string | null;
  groupList?: Array<{ id: string; title: string }>;
  fieldList?: FieldRow[];
}

interface CreateFormData {
  id: string;
  title: string;
  preset: string;
  description: string;
}

type ModalState =
  | { kind: 'dump'; title: string; body: ReactNode }
  | { kind: 'create'; form: CreateFormData };

/** 零配置导入预览（`/api/import.zip?dry-run=1`）。 */
interface GlobalPreview {
  status: string;
  exportedAt?: string;
  encrypted: boolean;
  withSecrets: boolean;
  template: { title: string; targetId: string; renamedFrom: string | null; fieldsToAdd: unknown[] };
  entries: { total: number; fresh: number };
  files: { new: number; reused: number; bytes: number };
  warnings: string[];
}

/** 零配置导入落地结果（只读条目模板 id/标题与新增条目数）。 */
interface GlobalApplyResult {
  template: { id: string; title: string };
  entries: { added: number };
}

interface ZipState { fileName: string; buffer: ArrayBuffer; preview: GlobalPreview }

// 选中项用带前缀的 key：只有条目模板一种类型，前缀保留是为了和持久化的
// ui 选择（`sec:` / `ent:`）保持同构，不至于读旧状态时串味。
const SK = (id: string) => `sec:${id}`;

/**
 * 条目模板管理：**一张条目模板列表**，不在这里展开条目。
 *
 * 条目模板只是「新建条目时复制一份的初始字段」；某个模板下实际有哪些条目，
 * 属于侧栏目录树的职责。把条目塞进这一页会让人分不清「在管模板还是在管内容」，
 * 也让批量删除的语义变成两类对象混在一起。这里只保留条目模板本身：
 * 新建 / 改名 / 编辑结构 / 导入 / 拖拽排序 / 删除模板（条目回落到空白模板）。
 */
export default function TemplatesView() {
  const { reload, toast, guard, dialog, boot, patchUi } = useStore();
  // 字段类型是**后端定义的封闭枚举**（core/fields.FIELD_TYPES），面板不再自己抄一份：
  // 抄一份的后果是「后端加了一种类型，这里的下拉框永远看不到它」，而且没人会发现。
  const types = boot?.fieldTypes || [];
  // 类型的中文名（后端下发）：下拉框渲染成「图文（可贴图）（md）」，
  // 既看得懂，也不丢内部 id（排查时用得上）。
  const labels = boot?.fieldTypeLabels || {};
  const [data, setData] = useState<TreeData | null>(null);
  const [templates, setTemplates] = useState<TemplateRow[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [modal, setModal] = useState<ModalState | null>(null);
  // #15：属性编辑从弹窗升级为整页编辑器（块式分组 + 拖拽排序）
  const [editing, setEditing] = useState<{ id: string; full: TemplateFull } | null>(null);
  // 零配置导入：不选条目模板，按包内结构新建；id 冲突自动加序号
  const [zip, setZip] = useState<ZipState | null>(null);
  const [importing, setImporting] = useState(false);
  const [dragDepth, setDragDepth] = useState(0);
  const [q, setQ] = useState('');
  const [sel, setSel] = useState<Set<string>>(() => new Set());
  // 批量删除是低频破坏性操作：默认不摆勾选框，从「更多」显式进入批量模式
  const [batch, setBatch] = useState(false);
  const [busy, setBusy] = useState(false);
  // 拖动排序：只有把手能起拖；拖到行的上半/下半 = 插到它前/后（Notion 同款落点线）
  const [dragId, setDragId] = useState<string | null>(null);
  const [dropMark, setDropMark] = useState<{ id: string; at: 'before' | 'after' } | null>(null);
  const canDrag = !q.trim() && !busy && !batch;
  const zipInput = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try {
      const [t, tpl] = await Promise.all([
        api<TreeData>('/api/templates/tree'),
        api<{ presets: TemplateRow[] }>('/api/templates/presets'),
      ]);
      setData(t);
      setTemplates(tpl.presets);
      setErr(null);
      // 选中项里清掉已经不存在的（别的标签页删过），否则「已选 3」里有两个是幽灵
      setSel((prev) => {
        if (!prev.size) return prev;
        const alive = new Set(t.templates.map((s) => SK(s.id)));
        const next = new Set([...prev].filter((k) => alive.has(k)));
        return next.size === prev.size ? prev : next;
      });
    } catch (e) {
      setErr((e as Error).message);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  /** 搜索：只匹配条目模板本身（id / 标题 / 描述）。 */
  const view = useMemo<TreeTemplateRow[]>(() => {
    if (!data) return [];
    // 顺序以 order 为准（拖拽排序写回的就是它）；order 相同再按 id，保证刷新前后可复现
    const base = [...data.templates].sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.id.localeCompare(b.id));
    const kw = q.trim().toLowerCase();
    if (!kw) return base;
    return base.filter((s) => [s.id, s.title, s.description || ''].join(' ').toLowerCase().includes(kw));
  }, [data, q]);

  const secState = (s: TreeTemplateRow) => ({ isSec: sel.has(SK(s.id)) });

  /** 勾选只代表「删除这个条目模板」；它下面的条目不跟着死，回落到空白模板。 */
  const toggleSec = (s: TreeTemplateRow) => setSel((prev) => {
    const next = new Set(prev);
    if (next.has(SK(s.id))) next.delete(SK(s.id)); else next.add(SK(s.id));
    return next;
  });

  const visibleKeys = useMemo(() => view.map((s) => SK(s.id)), [view]);
  const allOn = visibleKeys.length > 0 && visibleKeys.every((k) => sel.has(k));
  const someOn = !allOn && visibleKeys.some((k) => sel.has(k));
  const toggleAll = () => setSel((prev) => {
    const next = new Set(prev);
    if (allOn) visibleKeys.forEach((k) => next.delete(k));
    else visibleKeys.forEach((k) => next.add(k));
    return next;
  });

  /** 删除计划：只统计选中的条目模板（条目回落到空白模板，不在这一页删）。 */
  const plan = useMemo(() => {
    const secs = (data?.templates || []).filter((s) => sel.has(SK(s.id)));
    return { secs, total: secs.length };
  }, [data, sel]);

  const confirmRemove = async ({ secs = [] }: { secs?: TreeTemplateRow[] }) => {
    const detail = secs
      .map((s) => `删除条目模板：${s.title}（${s.id}）· ${s.entries} 条条目将落到空白模板`)
      .join('\n');
    return dialog({
      message: `确认删除 ${secs.length} 个条目模板？删除只影响「以后用什么结构建条目」，已有条目的结构行与值原样保留并回落到空白模板。`,
      detail: detail.length > 1600 ? `${detail.slice(0, 1600)}\n…（共 ${secs.length} 项）` : detail,
      danger: true,
      confirmText: '继续',
    });
  };

  const doRemove = async (secs: TreeTemplateRow[]) => {
    setBusy(true);
    try {
      if (secs.length) {
        await api('/api/templates/remove-many', { method: 'POST', body: { ids: secs.map((s) => s.id), force: true } });
      }
      setSel(new Set());
      setBatch(false);
      toast(`已删除 ${secs.length} 个条目模板`);
      await load();
      await reload();
    } finally {
      setBusy(false);
    }
  };

  const removeSelected = guard(async () => {
    if (!plan.total) return;
    if (!(await confirmRemove(plan))) return;
    await doRemove(plan.secs);
  });

  const removeTemplateOne = guard(async (s: TreeTemplateRow) => {
    if (!(await confirmRemove({ secs: [s] }))) return;
    await doRemove([s]);
  });

  /** 重命名：只改标题，不动字段字典与条目；和「编辑」里的基本属性走同一条 PATCH。 */
  const renameTemplate = guard(async (s: TreeTemplateRow) => {
    const answer = await dialog({
      message: `条目模板「${s.title}」的新名称？`,
      input: { defaultValue: s.title, placeholder: '例如 项目档案' },
      confirmText: '保存',
    });
    if (answer === null || answer === undefined) return;
    const title = String(answer).trim();
    if (!title || title === s.title) return;
    await api(`/api/templates/${encodeURIComponent(s.id)}`, { method: 'PATCH', body: { title } });
    toast(`已重命名为「${title}」`);
    await load();
    await reload();
  });

  /** 拖动排序：把 from 插到 target 的上半/下半；整份顺序一次 POST，落盘后重拉。 */
  const commitReorder = guard(async (fromId: string, targetId: string, at: 'before' | 'after') => {
    if (fromId === targetId) return;
    const ordered = [...(data?.templates || [])]
      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.id.localeCompare(b.id));
    const moving = ordered.find((x) => x.id === fromId);
    if (!moving) return;
    const rest = ordered.filter((x) => x.id !== fromId);
    const atIdx = rest.findIndex((x) => x.id === targetId);
    if (atIdx < 0) return;
    rest.splice(at === 'after' ? atIdx + 1 : atIdx, 0, moving);
    await api('/api/templates/reorder', { method: 'POST', body: { ids: rest.map((x) => x.id) } });
    await load();
    await reload();
  });

  const dropAt = (e: ReactDragEvent<HTMLElement>): 'before' | 'after' => {
    const rect = e.currentTarget.getBoundingClientRect();
    return e.clientY > rect.top + rect.height / 2 ? 'after' : 'before';
  };

  const startDrag = (e: ReactDragEvent<HTMLElement>, id: string) => {
    if (!canDrag) return;
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', id);
    const row = e.currentTarget.closest('.tree-sec');
    if (row) e.dataTransfer.setDragImage(row as Element, 12, 12);
    setDragId(id);
    setDropMark(null);
  };

  const overRow = (e: ReactDragEvent<HTMLElement>, id: string) => {
    if (!dragId || dragId === id) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    const at = dropAt(e);
    setDropMark((prev) => (prev?.id === id && prev.at === at ? prev : { id, at }));
  };

  const dropOnRow = (e: ReactDragEvent<HTMLElement>, id: string) => {
    if (!dragId || dragId === id) return;
    e.preventDefault();
    const at = dropMark?.id === id ? dropMark.at : dropAt(e);
    const from = dragId;
    setDragId(null);
    setDropMark(null);
    void commitReorder(from, id, at);
  };

  const endDrag = () => { setDragId(null); setDropMark(null); };

  /** 进条目模板：写地址栏 + 记选择（面板据此切视图）。 */
  const go = (sid: string) => {
    window.location.hash = `#/${sid}`;
    patchUi({ view: sid, entry: '' });
  };

  const openDump = guard(async (s: TreeTemplateRow) => {
    const d = await api<unknown>(`/api/templates/${encodeURIComponent(s.id)}/dump`);
    setModal({ kind: 'dump', title: `${s.title}（${s.id}）的全部信息`, body: <pre className="block">{JSON.stringify(d, null, 2)}</pre> });
  });

  const openEdit = guard(async (s: TreeTemplateRow) => {
    const full = await api<TemplateFull>(`/api/templates/${encodeURIComponent(s.id)}`);
    setEditing({ id: s.id, full });
  });

  const create = guard(async (form: CreateFormData) => {
    const body: { id: string; title: string; preset?: string; description: string } = { id: form.id.trim(), title: form.title.trim() || form.id.trim(), preset: form.preset || undefined, description: form.description };
    await api('/api/templates', { method: 'POST', body });
    toast('条目模板已创建');
    setModal(null);
    await load();
    await reload();
  });

  const handleZip = guard(async (file: File) => {
    if (!file) return;
    const bad = checkZipFile(file);
    if (bad) { toast(bad, 'bad'); return; }
    setImporting(true);
    try {
      const buffer = await file.arrayBuffer();
      const preview = await postZip<GlobalPreview>('/api/import.zip?dry-run=1', buffer, file.name);
      setZip({ fileName: file.name, buffer, preview });
    } catch (e) {
      toast((e as Error).message || String(e), 'bad');
    } finally {
      setImporting(false);
    }
  });

  const applyZip = guard(async () => {
    if (!zip) return;
    setImporting(true);
    try {
      const r = await postZip<GlobalApplyResult>('/api/import.zip', zip.buffer, zip.fileName);
      setZip(null);
      toast(`已导入为新条目模板「${r.template.title}」（${r.entries.added} 条）`);
      await load();
      await reload();
      // 直接跳到新条目模板，省掉「导入完还得自己找」
      patchUi({ view: r.template.id, entry: '' });
    } catch (e) {
      toast((e as Error).message || String(e), 'bad');
    } finally {
      setImporting(false);
    }
  });

  const hasFiles = (e: ReactDragEvent<HTMLElement>) => [...(e.dataTransfer?.types || [])].includes('Files');
  const onDragEnter = (e: ReactDragEvent<HTMLDivElement>) => { if (!hasFiles(e)) return; e.preventDefault(); setDragDepth((d) => d + 1); };
  const onDragOver = (e: ReactDragEvent<HTMLDivElement>) => { if (hasFiles(e)) e.preventDefault(); };
  const onDragLeave = () => setDragDepth((d) => Math.max(0, d - 1));
  const onDrop = (e: ReactDragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragDepth(0);
    const f = [...(e.dataTransfer?.files || [])][0];
    if (f) handleZip(f);
  };

  if (err) return <div className="pad stack"><div className="bad"><strong>读不到条目模板</strong></div><pre className="block">{err}</pre></div>;
  if (!data) return <div className="pad muted">加载中…</div>;

  // 属性编辑器整页接管（hooks 都已跑完，这里是合法提前返回）
  if (editing) {
    return (
      <DictEditor
        templateId={editing.id}
        initial={editing.full}
        types={types}
        labels={labels}
        builtin={boot?.builtin || {}}
        onClose={() => setEditing(null)}
        onChanged={() => { void load(); void reload(); }}
      />
    );
  }

  return (
    <div
      className="template-wrap"
      onDragEnter={onDragEnter}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      <div className="toolbar rowgap pad">
        <strong>条目模板</strong>
        <span className="muted">{data.count} 个条目模板</span>
        <span className="grow" />
        <input
          className="tree-search"
          placeholder="搜索条目模板"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <MoreMenu
          label="更多条目模板操作"
          items={[
            { key: 'reload', icon: 'reload', label: '刷新', onClick: () => load() },
            { key: 'import', icon: 'upload', label: '导入 ZIP', onClick: () => zipInput.current?.click() },
            'divider',
            { key: 'batch', label: batch ? '退出批量删除' : '批量删除…', danger: !batch, onClick: () => { setSel(new Set()); setBatch(!batch); } },
          ]}
        />
        <input
          ref={zipInput}
          type="file"
          accept=".zip,application/zip"
          style={{ display: 'none' }}
          onChange={(e) => {
            const f = [...(e.target.files || [])][0];
            e.target.value = '';
            handleZip(f);
          }}
        />
        <button className="btn small" onClick={() => setModal({ kind: 'create', form: { id: '', title: '', preset: templates[0]?.id || '', description: '' } })}>新建条目模板</button>
      </div>

      {batch ? (
        <div className="tree-batch">
          <label className="inline pickall">
            <input type="checkbox" checked={allOn} ref={(el) => { if (el) el.indeterminate = someOn; }} onChange={toggleAll} />
            <span>全选{q ? '（当前结果）' : ''}</span>
          </label>
          <span className="hint">
            {plan.total
              ? `已选 ${plan.secs.length} 个条目模板（删除，条目不删）`
              : '勾条目模板 = 删除这个条目模板，已有条目落到空白模板、内容不动'}
          </span>
          <span className="grow" />
          <button type="button" className="btn small ghost" onClick={() => { setSel(new Set()); setBatch(false); }}>退出</button>
          <button type="button" className="btn small danger" disabled={!plan.total || busy} onClick={removeSelected}>
            {busy ? '处理中…' : `删除选中${plan.total ? `（${plan.total}）` : ''}`}
          </button>
        </div>
      ) : null}

      <div className="tree">
        <div className="tree-head">
          <span className="tree-col-name">名称</span>
          <span className="tree-col-meta">结构</span>
          <span className="tree-col-acts">操作</span>
        </div>
        {view.length ? view.map((s) => (
          <TreeTemplate
            key={s.id}
            s={s}
            state={secState(s)}
            mark={dropMark?.id === s.id ? dropMark.at : null}
            dragging={dragId === s.id}
            canDrag={canDrag}
            batch={batch}
            onDragStart={(e) => startDrag(e, s.id)}
            onDragOver={(e) => overRow(e, s.id)}
            onDrop={(e) => dropOnRow(e, s.id)}
            onDragEnd={endDrag}
            onToggle={() => toggleSec(s)}
            onGo={() => go(s.id)}
            onRename={() => renameTemplate(s)}
            onEdit={() => openEdit(s)}
            onDump={() => openDump(s)}
            onRemove={() => removeTemplateOne(s)}
          />
        )) : (
          <div className="pad">
            <Empty>
              {q
                ? `没有匹配「${q}」的条目模板。`
                : '还没有条目模板。点「新建条目模板」，用预置（求职 / 密钥 / 项目 / 实习 / 校内实践）起步，或建一个空条目模板自己定义字段。'}
            </Empty>
          </div>
        )}
      </div>

      <div className="pad hint">
        条目模板 = 一组初始化字段。这里只管理条目模板本身：新建、改名、编辑字段与结构、
        拖动左侧把手调整顺序、删除（已有条目不会跟着删，会落到空白模板并保留原结构与值）。
        某个模板下实际有哪些条目，在左侧目录树里看。
      </div>

      {dragDepth > 0 ? <div className="drop-mask"><div>松开导入为新条目模板</div></div> : null}

      {zip ? (
        <Modal
          title={`导入为新条目模板 · ${zip.fileName}`}
          onClose={() => { if (!importing) setZip(null); }}
          footer={(
            <>
              <button className="btn ghost" onClick={() => setZip(null)} disabled={importing}>取消</button>
              <button className="btn" onClick={applyZip} disabled={importing}>{importing ? '导入中…' : '导入为新条目模板'}</button>
            </>
          )}
        >
          {(() => {
            const p = zip.preview;
            return (
              <div className="stack">
                <div>
                  将新建条目模板：<strong>{p.template.title}</strong>
                  <span className="muted">（{p.template.targetId}）</span>
                  {p.template.renamedFrom ? <span className="bad">　id {p.template.renamedFrom} 已存在，已另存</span> : null}
                </div>
                <div className="hint">导出时间 {p.exportedAt || '未知'}　·　{p.withSecrets ? '含凭据明文' : '凭据已打码'}</div>
                <div className="rowgap">
                  <Tag>条目 {p.entries.total}</Tag>
                  <Tag>字段 {p.template.fieldsToAdd.length}</Tag>
                  <Tag>附件 新增 {p.files.new} / 复用 {p.files.reused}（{fmtBytes(p.files.bytes)}）</Tag>
                </div>
                <div className="hint">条目模板结构、字段字典、附件都会一起建好，导入后可直接使用。</div>
                {p.warnings.map((w) => <div key={w} className="hint bad">注意：{w}</div>)}
              </div>
            );
          })()}
        </Modal>
      ) : null}

      {modal ? (
        <Modal title={modalTitle(modal)} onClose={() => setModal(null)}>
          {modal.kind === 'dump' ? modal.body : null}
          {modal.kind === 'create' ? (
            <CreateForm
              templates={templates}
              form={modal.form}
              onChange={(f) => setModal((m) => (m && m.kind === 'create' ? { ...m, form: { ...m.form, ...f } } : m))}
              onSubmit={() => {
                if (!/^[a-z][a-z0-9_-]{0,63}$/.test(modal.form.id.trim())) { toast('条目模板 id 必须是小写字母开头，仅含 a-z 0-9 _ -', 'bad'); return; }
                create(modal.form);
              }}
            />
          ) : null}
        </Modal>
      ) : null}
    </div>
  );
}

function modalTitle(m: ModalState) {
  if (m.kind === 'dump') return m.title;
  return '新建条目模板';
}

/**
 * 一行条目模板：拖拽把手 + 批量勾选 + 名称 + 结构/条目计数 + 行内操作。
 *
 * 条目列表不在这里展开——条目是内容，归侧栏目录树管；这里只处理模板本身。
 */
function TreeTemplate({
  s, state, mark, dragging, canDrag, batch, onDragStart, onDragOver, onDrop, onDragEnd,
  onToggle, onGo, onRename, onEdit, onDump, onRemove,
}: {
  s: TreeTemplateRow;
  state: { isSec: boolean };
  mark: 'before' | 'after' | null;
  dragging: boolean;
  canDrag: boolean;
  batch: boolean;
  onDragStart: (e: ReactDragEvent<HTMLElement>) => void;
  onDragOver: (e: ReactDragEvent<HTMLElement>) => void;
  onDrop: (e: ReactDragEvent<HTMLElement>) => void;
  onDragEnd: () => void;
  onToggle: () => void;
  onGo: () => void;
  onRename: () => void;
  onEdit: () => void;
  onDump: () => void;
  onRemove: () => void;
}) {
  return (
    <div
      className={`tree-row tree-sec${state.isSec ? ' on' : ''}${dragging ? ' dragging' : ''}${mark ? ` drop-${mark}` : ''}`}
      onDragOver={onDragOver}
      onDrop={onDrop}
    >
      <span
        className="tree-grip"
        draggable={canDrag}
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
        title="拖动调整条目模板顺序"
        aria-label="拖动调整条目模板顺序"
      />
      {batch ? (
        <input type="checkbox" className="tree-check" checked={state.isSec} onChange={onToggle}
          title="勾上 = 删除这个条目模板（已有条目落到空白模板，不删条目）" />
      ) : <span className="tree-check-slot" aria-hidden="true" />}
      <span className="tree-title">
        <button type="button" className="tree-link" onClick={onGo} title="进入这个条目模板">
          {s.title}
        </button>
        <span className="mono muted tree-id">{s.id}</span>
        {s.template && s.template !== s.id ? <Tag>{s.template}</Tag> : null}
        {s.description ? <span className="tree-desc muted nowrap">{s.description}</span> : null}
      </span>
      <span className="tree-meta">
        {s.fields} 字段 · {s.entries} 条目
      </span>
      <span className="tree-acts">
        <MoreMenu
          label={`更多操作：${s.title}`}
          items={[
            { key: 'rename', label: '改名', onClick: onRename },
            { key: 'edit', label: '编辑字段与结构', onClick: onEdit },
            { key: 'dump', icon: 'eye', label: '信息', onClick: onDump },
            'divider',
            { key: 'remove', icon: 'x', label: '删除条目模板', danger: true, onClick: onRemove },
          ]}
        />
      </span>
    </div>
  );
}

function CreateForm({ templates, form, onChange, onSubmit }: {
  templates: TemplateRow[];
  form: CreateFormData;
  onChange: (patch: Partial<CreateFormData>) => void;
  onSubmit: () => void;
}) {
  return (
    <div className="stack">
      <div className="grid">
        <div className="field">
          <div className="flabel"><span>条目模板 id</span><span className="fkey">小写字母开头，仅 a-z 0-9 _ -</span></div>
          <div className="fctrl"><input value={form.id} onChange={(e) => onChange({ id: e.target.value })} placeholder="例如 projects" /></div>
        </div>
        <div className="field">
          <div className="flabel"><span>标题</span></div>
          <div className="fctrl"><input value={form.title} onChange={(e) => onChange({ title: e.target.value })} placeholder="例如 项目档案" /></div>
        </div>
        <div className="field">
          <div className="flabel"><span>从预置起步</span></div>
          <div className="fctrl">
            <select value={form.preset} onChange={(e) => onChange({ preset: e.target.value })}>
              <option value="">（空条目模板，自定义字段）</option>
              {templates.map((t) => <option key={t.id} value={t.id}>{t.label}（{t.fields} 字段）</option>)}
            </select>
          </div>
        </div>
      </div>
      <div className="field wide">
        <div className="flabel"><span>描述</span></div>
        <div className="fctrl"><input value={form.description} onChange={(e) => onChange({ description: e.target.value })} /></div>
      </div>
      <div className="rowgap">
        <button className="btn" onClick={onSubmit}>创建</button>
        <span className="hint">新建后排在末尾，回到列表拖动把手即可调顺序。同 id 已存在会直接报冲突，不会静默覆盖。</span>
      </div>
    </div>
  );
}

