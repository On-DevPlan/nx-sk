// 原始资料袋（`type: 'source'`）的面板控件。
//
// 形态：**一行入口 → 就地清单 / 右侧侧边栏（不是模态弹窗）**。
//   - 入口只占一行（条目表单底部），标着「原始资料 · N 条」——它是个暂存区，
//     不该在日常填表时占地方；但也不能藏到找不着的地方（「整理」之前得看得见）。
//     这一行是**两个按钮**：箭头 ▸/▾ = 就地展开/收起袋里的清单（只读，看一眼有什么）；
//     其余整条 = 打开资料袋（增删改都在那里）。
//   - 侧边栏里左边是清单（拖进来的一堆东西），右边是选中那条的正文 ——
//     master-detail 是这类「一堆待处理素材」唯一说得清的布局。
//   - **不遮不挡**：它是常驻窗口右侧的侧栏（portal 到 body，fixed 定位），
//     左边条目仍然能读、能滚——整理素材和读原文是同一件事的两步，不该互相盖住。
//     （早先是「全屏遮罩 + 模态 dialog」：既挡视线，又会被块的 overflow 裁掉。）
//
// 三条可访问性硬要求（来自 WCAG 2.2 AA，不是装饰）：
//   1. **拖拽不能是唯一入口**（Dragging Movements）：必须同时给「选择文件」按钮与
//      「粘贴文字」输入框，且全程键盘可达。
//   2. **焦点看得见**：侧边栏里每个可点的东西都有 focus 环（焦点指示器是 High 级要求）。
//   3. **焦点不被遮住 / 关掉要还回来**：打开时聚焦清单，关掉时焦点回到折叠条。
//
// P3.5：实现从 `components/sourcePanel.jsx` 原样迁入本文件（控件不再有第二份实现）。
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { api } from '../../../api/client.ts';
import { fileToDataUrl, listAttachments } from '../../../api/files.ts';
import { toggleTaskAtLine } from '../../../../../shared/fields/md/source.ts';
import { Icon } from '../../../asset/icon/index.tsx';
import { Copyable, copyText, InfoDot } from '../../ui/index.tsx';
import { Lightbox } from '../../lightbox/index.tsx';
import { MdView } from '../../mdView/index.tsx';
import { Peek, peekDefault } from '../../peek/index.tsx';
import type { PeekMode } from '../../peek/index.tsx';
import { peekHash, useFieldPeek } from '../../peek/route.ts';
import { useStore } from '../../../store.tsx';
import type { ControlProps } from '../types.ts';
import SourceInlineList from './InlineList.tsx';
import SourceComposer from './Composer.tsx';
import CommandPanel from './CommandPanel.tsx';
import TaskHistory from './TaskHistory.tsx';
import { commandStatus, isCommandItem, makeCommandItem } from '../../../../../shared/fields/source/command.ts';
import { KIND_LABEL, KIND_TAG, fmtTime, titleOf } from './meta.ts';

// —— 清单 / 预览之间的拖拽线 ——
// 与侧栏、条目列表同一种手感：拖动只改本地 state（不落盘），松手写 localStorage，
// 双击回默认；拖的过程中给 body 挂 col-resizing 让光标全局变成左右箭头。
const SRC_W_KEY = 'nx-sk-source-list-w';
const SRC_W_DEFAULT = 264;
const SRC_W_MIN = 160;
const SRC_W_MAX = 560;
// 预览区至少留这么宽：清单再想宽也不能把正文挤没。
// 抽屉本身很窄（side 模式）时，保证清单不越界优先——按「容器宽 - 这条线」算上限。
const SRC_VIEW_MIN = 140;

function loadSrcW(): number {
  try {
    const n = Math.round(Number(localStorage.getItem(SRC_W_KEY)));
    if (Number.isFinite(n) && n >= SRC_W_MIN && n <= SRC_W_MAX) return n;
  } catch { /* 隐私模式 */ }
  return SRC_W_DEFAULT;
}

interface SourceDrawerProps {
  items: any[];
  onChange: (value: any) => void;
  /** 任务 #114：命令状态要**立刻落盘**（外部 AI 从库里读），不能等手动保存。 */
  onCommit?: (items: any[]) => Promise<boolean | undefined> | undefined;
  onClose: () => void;
  title?: string;
  entryId?: string;
  /** 任务 #139：Peek 头部的「复制字段定位」——字段定义（key / 类型 / 名称）。 */
  fieldDef?: { key: string; label?: string; type?: string; sensitive?: boolean };
  /** 从就地清单点进来时带着的那一条 id（不给 = 默认第一条）。 */
  initialSelId?: string | null;
  /**
   * 「现在选中这一条」的请求（就地清单点了一条就带 nonce 发过来）。
   * 袋**已经开着**时再点另一条也靠它：不重挂载（重挂载会丢掉正在写的草稿），只换选中。
   */
  selectReq?: { id: string; n: number } | null;
}

/**
 * 抽屉本体。单独一个组件：它有自己的焦点生命周期（打开聚焦、关闭归还），
 * 混在字段控件里会让两件事互相干扰。
 */
function SourceDrawer({
  items, onChange, onCommit, onClose, title, entryId, fieldDef, initialSelId, selectReq,
}: SourceDrawerProps) {
  const { toast, guard } = useStore() as any;
  const [selId, setSelId] = useState(() => initialSelId || items[0]?.id || null);
  const [dragOver, setDragOver] = useState(false);
  const [editorOver, setEditorOver] = useState(false);
  const [files, setFiles] = useState<Record<string, any>>({});
  const [zoom, setZoom] = useState<any>(null);
  // 编辑器一职两用：editId 为 null = 在**收集**新的一条；有值 = 在**改**某条 text。
  // 原文不改写的纪律没有破——改动永远是人显式点了「保存」才发生。
  const [editId, setEditId] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [uploading, setUploading] = useState(0);
  // 清单节点：ref 给「已挂载」之后才能做的事（聚焦）用，state 只为触发下面那个 effect。
  // 不能只在挂载 effect 里读 ref——Peek 的面板内容由 flexlayout 渲染，比本组件的 effect 晚提交，
  // 那时 ref 还是 null，focus() 根本不会发生（实测：打开后焦点一直留在折叠条上）。
  const listRef = useRef<HTMLDivElement | null>(null);
  const [listEl, setListEl] = useState<HTMLDivElement | null>(null);
  const focusOnOpen = useRef(true);
  // 每加一 = 「把焦点交给当前选中的那条」。用 state 而不是 rAF：焦点要等**选中态已经画进 DOM**
  // 之后才找得到 `.sel`（rAF 跑在 React 提交之前，拿到的是旧选中项——实测焦点留在旧条目上）。
  const [focusTick, setFocusTick] = useState(0);
  const setListRef = useCallback((el: HTMLDivElement | null) => {
    listRef.current = el;
    setListEl(el);
  }, []);
  const fileRef = useRef<any>(null);
  const imgRef = useRef<any>(null);
  const taRef = useRef<any>(null);
  const dragDepth = useRef(0);
  const editorDepth = useRef(0);
  // 分栏宽度：打开时读上次的值；拖宽 → 松手落 localStorage；双击回默认。
  const bodyRef = useRef<HTMLDivElement>(null);
  const [listW, setListW] = useState(loadSrcW);
  const listWRef = useRef(listW);
  const [dragSplit, setDragSplit] = useState(false);
  useEffect(() => {
    if (!dragSplit) return undefined;
    const move = (ev: MouseEvent) => {
      const box = bodyRef.current?.getBoundingClientRect();
      if (!box) return;
      const max = Math.max(SRC_W_MIN, Math.min(SRC_W_MAX, Math.round(box.width - SRC_VIEW_MIN)));
      const w = Math.round(Math.max(SRC_W_MIN, Math.min(max, ev.clientX - box.left)));
      listWRef.current = w;
      setListW(w);
    };
    const up = () => {
      setDragSplit(false);
      try { localStorage.setItem(SRC_W_KEY, String(listWRef.current)); } catch { /* 隐私模式 */ }
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
    document.body.classList.add('col-resizing');
    return () => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
      document.body.classList.remove('col-resizing');
    };
  }, [dragSplit]);
  // 三态外壳：默认 side = 迁移前的右侧栏；center/fullpage 由 Peek 负责遮罩与焦点陷阱。
  // 默认形态可被「编辑默认视图」改写（localStorage，键按面板类型隔离）。
  const [mode, setMode] = useState<PeekMode>(() => peekDefault('source', 'side'));
  // 任务历史（任务 #117）：Peek 里的第三层视图——覆盖在清单 / 正文之上，返回即回到清单。
  const [showHistory, setShowHistory] = useState(false);

  const loadFiles = useCallback(async (force = false) => {
    try {
      const d = await listAttachments(force);
      const map: Record<string, any> = {};
      for (const f of d?.files || []) map[f.id] = f;
      setFiles(map);
    } catch { /* 附件库读不到：仍可粘贴纯文字 */ }
  }, []);
  useEffect(() => { loadFiles(true); }, [loadFiles]);

  // 打开时聚焦清单里**选中的那条**（从就地清单点进来时就是它；否则是第一条）：
  // 键盘用户一进来就知道自己在哪。只在「这次打开」做一次——之后形态切换导致清单重挂载时不再抢焦点。
  useEffect(() => {
    if (!listEl || !focusOnOpen.current) return;
    focusOnOpen.current = false;
    const target = listEl.querySelector<HTMLElement>('.source-item.sel') || listEl.querySelector<HTMLElement>('button');
    target?.focus();
  }, [listEl]);

  // 袋已经开着时再点就地清单的某一条：切到那一条，并把焦点交给它。
  // 首次打开时这条请求与上面的挂载聚焦指向同一条；清单还没挂上时这里什么也不做，交给上面那个 effect。
  useEffect(() => {
    if (!selectReq) return;
    setSelId(selectReq.id);
    setFocusTick((n) => n + 1);
  }, [selectReq]);

  // 选中态落进 DOM 之后再聚焦。清单还没挂上（flexlayout 还没画出面板内容）就什么都不做。
  useEffect(() => {
    if (!focusTick) return;
    const root = listRef.current;
    const target = root?.querySelector<HTMLElement>('.source-item.sel') || root?.querySelector<HTMLElement>('button');
    target?.focus();
  }, [focusTick]);

  // MdView 的 byId 要 **Map**（imageRecord 用 .get() 取），对象查不到图片
  const byId = useMemo(() => new Map(Object.entries(files)), [files]);

  const selected = useMemo(() => items.find((x) => x.id === selId) || items[0] || null, [items, selId]);
  // 冲突以新的为准、旧的留痕：当前版本与被取代的分开列。
  // 旧的默认收起——它们是证据（要能翻回去看），但不该挤在当前版本前面。
  const current = useMemo(() => items.filter((x) => !x.superseded), [items]);
  const olds = useMemo(() => items.filter((x) => x.superseded), [items]);
  const [showOld, setShowOld] = useState(false);

  const addItems = (next: any[]) => {
    onChange(next);
    if (next.length) setSelId(next[next.length - 1].id);
  };

  /** 光标处插入（未聚焦时追加到末尾）：图片和文字混排是聊天记录的常态。 */
  const insertToDraft = (snippet: string) => {
    const el = taRef.current;
    const base = draft;
    const at = el && el.selectionStart !== null ? el.selectionStart : base.length;
    const before = base.slice(0, at);
    const after = base.slice(at);
    const padL = before && !/\s$/.test(before) ? '\n' : '';
    setDraft(`${before}${padL}${snippet}${after}`);
    requestAnimationFrame(() => {
      const t = taRef.current;
      if (!t) return;
      t.focus();
      const pos = before.length + padL.length + snippet.length;
      t.setSelectionRange(pos, pos);
    });
  };

  /**
   * 把文件插进**正文**：图片 → `![名](f_xxx)`（内嵌显示）；其它 → `[名](f_xxx)`
   * （可点开的附件链接）。这是「图文混排存一条」的入口——图和文不分家。
   */
  const uploadIntoDraft = guard(async (fileList: any) => {
    const picked = [...(fileList || [])].filter(Boolean);
    if (!picked.length) return;
    setUploading(picked.length);
    try {
      const parts: string[] = [];
      const fresh: any[] = [];
      for (const file of picked) {
        try {
          const content = await fileToDataUrl(file);
          const r = await api('/api/files', { method: 'POST', body: { content, name: file.name } });
          const name = r.name || file.name;
          const isImg = /^image\//i.test(file.type || '') || /\.(png|jpe?g|gif|webp|bmp|svg)$/i.test(name);
          parts.push(isImg ? `![${name}](${r.id})` : `[${name}](${r.id})`);
          // 上传成功 ≠ 预览立刻认得它：本地 files 表不并进这条记录的话，
          // 正文按 id 查表查不到，提交后整篇「图片缺失」（要等抽屉重开才恢复）。
          // POST 的返回就是完整 describe（含 url / path / isImage），直接并进去。
          fresh.push(r);
        } catch (e: any) {
          toast(`上传失败：${e.message || e}`, 'bad');
        }
      }
      if (parts.length) {
        insertToDraft(parts.join('\n'));
        if (fresh.length) {
          setFiles((prev) => {
            const map = { ...prev };
            for (const f of fresh) if (f?.id) map[f.id] = f;
            return map;
          });
          // 再强制刷一次列表拿全量字段；上面那步保证这一帧渲染不缺图
          loadFiles(true);
        }
      }
    } finally {
      setUploading(0);
    }
  });

  // 粘贴：剪贴板里有图（截图的常态）就上传并插进正文；纯文字走浏览器默认粘贴
  const onEditorPaste = guard(async (e: any) => {
    const dt = e.clipboardData;
    if (!dt) return;
    const imgs: any[] = [];
    for (const it of dt.items || []) {
      if (it.kind !== 'file') continue;
      if (!String(it.type || '').startsWith('image/')) continue;
      const f = it.getAsFile();
      if (f) imgs.push(f);
    }
    if (!imgs.length) return;
    e.preventDefault();
    await uploadIntoDraft(imgs);
  });

  // 拖拽进编辑器 = 插进正文（拖到左栏才是「入袋成 file item」，两条路语义不同）
  const onEditorDrop = guard(async (e: any) => {
    e.preventDefault();
    e.stopPropagation();
    editorDepth.current = 0;
    setEditorOver(false);
    const list = [...(e.dataTransfer?.files || [])];
    if (list.length) await uploadIntoDraft(list);
  });

  const upload = guard(async (fileList: any) => {
    const picked = [...(fileList || [])].filter(Boolean);
    if (!picked.length) return;
    const added: any[] = [];
    const fresh: any[] = [];
    for (const file of picked) {
      try {
        const content = await fileToDataUrl(file);
        const r = await api('/api/files', { method: 'POST', body: { content, name: file.name } });
        added.push({
          id: `s_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`,
          kind: 'file',
          name: r.name || file.name,
          fileId: r.id,
          addedAt: new Date().toISOString(),
        });
        fresh.push(r); // 完整 describe（含 url），别并残缺记录——按 id 查表渲染时要用
      } catch (e: any) {
        toast(`上传失败：${e.message || e}`, 'bad');
      }
    }
    if (added.length) {
      onChange([...items, ...added]);
      setFiles((prev) => {
        const map = { ...prev };
        for (const f of fresh) if (f?.id) map[f.id] = f;
        return map;
      });
      loadFiles(true);
      toast(`已加入 ${added.length} 个文件`);
    }
  });

  /** text 的底层是 markdown：标题从第一条非空行推断，图片语法压掉（`![截图](f_x)` 当不了标题）。 */
  const commitText = () => {
    const text = draft.trim();
    if (!text) return;
    const name = text.split('\n').find((l) => l.trim())?.replace(/!\[([^\]]*)\]\(\s*[^)\s]+\s*\)/g, '').trim().slice(0, 40) || '一段文字';
    if (editId) {
      onChange(items.map((x) => (x.id === editId ? { ...x, text, name } : x)));
      setSelId(editId);
      setEditId(null);
      setDraft('');
      toast('已保存（原条就地更新——是你自己点的保存）');
      return;
    }
    addItems([...items, {
      id: `s_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`,
      kind: 'text',
      name,
      text,
      addedAt: new Date().toISOString(),
    }]);
    setDraft('');
  };

  const startEdit = (item: any) => {
    setEditId(item.id);
    setDraft(item.text || '');
    setSelId(item.id);
    requestAnimationFrame(() => taRef.current?.focus());
  };

  /** 命令条目的状态/结果写回：先改草稿，再**立刻落盘**（外部 AI 从库里读到的才是最新）。 */
  const patchCommandItem = useCallback(async (id: string, patch: Record<string, unknown>) => {
    const next = items.map((x) => (String(x.id) === id ? { ...x, ...patch } : x));
    onChange(next);
    if (onCommit) await onCommit(next);
  }, [items, onChange, onCommit]);

  const removeSel = () => {
    if (!selected) return;
    if (editId === selected.id) { setEditId(null); setDraft(''); }
    const next = items.filter((x) => x.id !== selected.id);
    onChange(next);
    setSelId(next[0]?.id || null);
  };

  // 拖拽：dragenter/dragleave 在子元素间穿梭会成对触发，用深度计数避免高亮乱闪
  const onDrop = guard(async (e: any) => {
    e.preventDefault();
    dragDepth.current = 0;
    setDragOver(false);
    const list = [...(e.dataTransfer?.files || [])];
    if (list.length) await upload(list);
  });

  const fileRec = selected?.kind === 'file' ? files[selected.fileId] : null;
  const editing = editId !== null;

  return (
    <>
      {/* 任务 #139 / #141：资料袋的正文就在这个 Peek 里，块头「⋯」被面板盖住了——
          边框（头部）统一画「定位复制 / 业务场景复制」两颗按钮，不用先关面板。 */}
      <Peek
        ariaLabel="原始资料（侧边栏）"
        title="原始资料"
        entryTitle={title || undefined}
        subtitle="资料袋"
        meta={(
          <>
            <span className="tag">{items.length} 条</span>
            {entryId ? (
              <button
                type="button"
                className={`btn small ghost icon-btn${showHistory ? ' on' : ''}`}
                onClick={() => setShowHistory((v) => !v)}
                title={showHistory ? '返回资料清单' : '看命令任务历史与完成进度'}
                aria-label={showHistory ? '返回资料清单' : '命令任务历史'}
                aria-pressed={showHistory}
              >
                <Icon name="history" size="sm" />
              </button>
            ) : null}
          </>
        )}
        fieldCopy={fieldDef && entryId
          ? { def: fieldDef as any, entryId: String(entryId), entryTitle: title, value: items }
          : undefined}
        mode={mode}
        onMode={setMode}
        onClose={onClose}
        className="source-drawer"
        persistKey="source"
        defaultMode="side"
        newTabHref={entryId ? peekHash(entryId, String(fieldDef?.key || '')) : undefined}
      >
        <div className="source-drawer-body" ref={bodyRef}>
          {/* 左：清单 + 入口 */}
          <div
            className={`source-list-pane${dragOver ? ' drag' : ''}`}
            style={{ flex: `0 0 ${listW}px` }}
            onDragEnter={(e) => { e.preventDefault(); dragDepth.current += 1; setDragOver(true); }}
            onDragOver={(e) => e.preventDefault()}
            onDragLeave={() => { dragDepth.current -= 1; if (dragDepth.current <= 0) { dragDepth.current = 0; setDragOver(false); } }}
            onDrop={onDrop}
          >
            <div
              className={`source-paste${editorOver ? ' drag' : ''}`}
              onDragEnter={(e) => { e.preventDefault(); e.stopPropagation(); editorDepth.current += 1; setEditorOver(true); }}
              onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); }}
              onDragLeave={() => { editorDepth.current -= 1; if (editorDepth.current <= 0) { editorDepth.current = 0; setEditorOver(false); } }}
              onDrop={onEditorDrop}
            >
              <div className="source-paste-head">
                {editing ? <span className="source-paste-label">正在编辑这条文字</span> : null}
                <span className="grow" />
                {uploading ? <span className="hint nowrap">上传中 {uploading}…</span> : null}
                <button type="button" className="btn small ghost icon-btn" onClick={() => fileRef.current?.click()} title="选择文件入袋（也可直接拖入这一栏）" aria-label="选择文件入袋"><Icon name="upload" size="sm" /></button>
                <input
                  ref={fileRef}
                  type="file"
                  multiple
                  style={{ display: 'none' }}
                  onChange={(e) => {
                    const list = [...(e.target.files || [])];
                    e.target.value = '';
                    if (list.length) upload(list);
                  }}
                />
                <button type="button" className="btn small ghost icon-btn" onClick={() => imgRef.current?.click()} title="选图片/文件插进正文" aria-label="插入图片"><Icon name="image" size="sm" /></button>
                <input
                  ref={imgRef}
                  type="file"
                  multiple
                  style={{ display: 'none' }}
                  onChange={(e) => {
                    const list = [...(e.target.files || [])];
                    e.target.value = '';
                    if (list.length) uploadIntoDraft(list);
                  }}
                />
                {editing ? (
                  <button type="button" className="btn small ghost icon-btn" onClick={() => { setEditId(null); setDraft(''); }} title="取消编辑" aria-label="取消编辑"><Icon name="x" size="sm" /></button>
                ) : null}
              </div>
              <textarea
                ref={taRef}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) commitText(); }}
                onPaste={onEditorPaste}
                placeholder="直接粘贴，图片 Ctrl+V / 拖入"
                title="markdown 文本；图片 Ctrl+V / 拖入会插进正文"
                rows={5}
              />
              {/* 实时预览：贴的是聊天记录，图文混排成什么样**打字的时候就要看得见**，
                  等入袋再看等于盲写。图片用同一张附件表（刚上传的记录已就地并入），
                  勾选待办直接改草稿本身——预览与入袋后是同一台渲染机器。 */}
              {draft.trim() ? (
                <div className="source-draft-preview">
                  <div className="md-preview reading source-draft-md">
                    <MdView
                      text={draft}
                      byId={byId}
                      onOpenImage={setZoom}
                      onToggleTask={(line: number) => setDraft(toggleTaskAtLine(draft, line))}
                      onCopy={async (value: string) => {
                        const ok = await copyText(value);
                        toast(ok ? `已复制 ${value}` : '复制失败：浏览器拒绝了剪贴板访问', ok ? 'ok' : 'bad');
                      }}
                    />
                  </div>
                </div>
              ) : null}
              <div className="rowgap">
                <button type="button" className="btn source-paste-add" onClick={commitText} disabled={!draft.trim()} title="加入（Ctrl+Enter）">
                  {editing ? '保存修改' : '加入'}
                </button>
                <InfoDot text="图和文存在同一条里，不会分开；Ctrl+Enter 也能加入。" />
              </div>
            </div>

            <div className="source-items" ref={setListRef}>
              {current.length ? current.map((it) => (
                <button
                  type="button"
                  key={it.id}
                  className={`source-item${selected?.id === it.id ? ' sel' : ''}`}
                  onClick={() => setSelId(it.id)}
                >
                  <span className={`tag ${KIND_TAG[it.kind] || ''}`}>{KIND_LABEL[it.kind] || it.kind}</span>
                  <span className="source-item-name">{titleOf(it)}</span>
                  {isCommandItem(it) ? (
                    <span className={`tag cmd-status ${commandStatus(it)}`}>
                      {commandStatus(it) === 'done' ? '已执行' : commandStatus(it) === 'failed' ? '执行失败' : '待领取'}
                    </span>
                  ) : null}
                  {it.at || it.addedAt ? <span className="source-item-time">{fmtTime(it.at || it.addedAt)}</span> : null}
                </button>
              )) : (
                <div className="hint pad">袋子是空的。写一段文字（可带图），或把文件拖到这一栏。</div>
              )}

              {olds.length ? (
                <>
                  <button type="button" className="source-old-toggle" onClick={() => setShowOld((v) => !v)}>
                    {showOld ? '▾' : '▸'} 已被取代的 {olds.length} 条（留痕）
                  </button>
                  {showOld ? olds.map((it) => (
                    <button
                      type="button"
                      key={it.id}
                      className={`source-item old${selected?.id === it.id ? ' sel' : ''}`}
                      onClick={() => setSelId(it.id)}
                      title={`已被更新的取代${it.supersededBy ? `（${it.supersededBy}）` : ''}`}
                    >
                      <span className={`tag ${KIND_TAG[it.kind] || ''}`}>{KIND_LABEL[it.kind] || it.kind}</span>
                      <span className="source-item-name">{titleOf(it)}</span>
                      <span className="source-item-time">{fmtTime(it.at || it.addedAt)}</span>
                    </button>
                  )) : null}
                </>
              ) : null}
            </div>
          </div>

          {/* 分栏线：左右都能拖（清单宽度记忆在 localStorage，双击回默认） */}
          <div
            className={`source-splitter${dragSplit ? ' active' : ''}`}
            role="separator"
            aria-orientation="vertical"
            title="拖动调整清单 / 预览宽度（双击恢复默认）"
            onMouseDown={() => setDragSplit(true)}
            onDoubleClick={() => {
              listWRef.current = SRC_W_DEFAULT;
              setListW(SRC_W_DEFAULT);
              try { localStorage.setItem(SRC_W_KEY, String(SRC_W_DEFAULT)); } catch { /* 隐私模式 */ }
            }}
          />

          {/* 中：选中那条的正文（text 按 markdown 渲染，图片从附件库解析 / 外链直连） */}
          <div className="source-view-pane">
            {!selected ? (
              <div className="hint pad">左边选一条看内容。</div>
            ) : (
              <>
                <div className="source-view-head">
                  <span className={`tag ${KIND_TAG[selected.kind] || ''}`}>{KIND_LABEL[selected.kind] || selected.kind}</span>
                  <strong className="grow source-view-title" title={titleOf(selected)}>{titleOf(selected)}</strong>
                  {selected.superseded ? <span className="tag bad">已被取代</span> : null}
                  {/* 时间只在左侧清单里出现一次（任务 #121）：右侧标题优先，不再被时间挤掉。 */}
                  {selected.kind === 'text' ? (
                    <>
                      <Copyable className="tag" text={selected.text || ''} title="点击复制 markdown 原文"><Icon name="copy" size="sm" /></Copyable>
                      <button type="button" className="btn small ghost icon-btn" onClick={() => startEdit(selected)} title="编辑这条文字" aria-label="编辑"><Icon name="pencil" size="sm" /></button>
                    </>
                  ) : null}
                  <button type="button" className="btn small ghost icon-btn" onClick={removeSel} title="从袋里移除" aria-label="移除"><Icon name="x" size="sm" /></button>
                </div>

                <div className="source-view-body">
                  {/* 任务 #114：命令条目 → 状态 + 领取并执行 + 人工标记 + 结果（原文在下面照常显示） */}
                  {isCommandItem(selected) ? (
                    <CommandPanel
                      item={selected}
                      onPatch={(patch) => patchCommandItem(String(selected.id || ''), patch)}
                    />
                  ) : null}
                  {/* 任务 #121：命令条目的原文只由 CommandPanel 显示一次（原来下面又按
                      markdown 渲染了一遍，等于同一行字在右侧出现两次）。 */}
                  {selected.kind === 'text' && !isCommandItem(selected) ? (
                    <div className="md-preview reading">
                      <MdView
                        text={selected.text || ''}
                        byId={byId}
                        onOpenImage={setZoom}
                        // 只读视图不给「点勾选改正文」的入口：基线在此处就没有传，保持缺省
                        onToggleTask={undefined}
                        onCopy={async (value: string) => {
                          const ok = await copyText(value);
                          toast(ok ? `已复制 ${value}` : '复制失败：浏览器拒绝了剪贴板访问', ok ? 'ok' : 'bad');
                        }}
                      />
                    </div>
                  ) : null}

                  {selected.kind === 'url' ? (
                    <div className="stack">
                      <a href={selected.url} target="_blank" rel="noreferrer" className="mono">{selected.url}</a>
                      <Copyable className="tag" text={selected.url} title="点击复制网址">复制</Copyable>
                    </div>
                  ) : null}

                  {selected.kind === 'file' ? (
                    fileRec ? (
                      <div className="stack">
                        {fileRec.isImage ? (
                          <img src={fileRec.url} alt={fileRec.name} className="source-preview-img" />
                        ) : (
                          <div className="block">{fileRec.name}</div>
                        )}
                        <div className="rowgap">
                          <a className="btn small ghost icon-btn" href={fileRec.downloadUrl || fileRec.url} download title="下载" aria-label="下载附件"><Icon name="download" size="sm" /></a>
                          <Copyable className="btn small ghost icon-btn" text={fileRec.path || ''} title="点击复制物理路径"><Icon name="copy" size="sm" /></Copyable>
                        </div>
                      </div>
                    ) : (
                      <div className="hint bad">附件 {selected.fileId} 不在库里了（可能已在附件中心删除）。</div>
                    )
                  ) : null}

                  {selected.note ? <div className="hint">备注：{selected.note}</div> : null}
                  {selected.mapped?.length ? (
                    <div className="hint">已整理到字段：{selected.mapped.join('、')}</div>
                  ) : null}
                </div>
              </>
            )}
          </div>
        </div>
        {showHistory && entryId ? (
          <div className="source-history-layer">
            <TaskHistory entryId={String(entryId)} onBack={() => setShowHistory(false)} />
          </div>
        ) : null}
      </Peek>

      {zoom ? <Lightbox item={zoom} onClose={() => setZoom(null)} /> : null}
    </>
  );
}

interface SourceFieldControlProps {
  def: any;
  value: any;
  onChange: (value: any) => void;
  /** 条目上下文（entryId / entryTitle / onCommitField）：Peek 深链需要原始 ctx，不能用合并后的 def 代替。 */
  ctx?: Record<string, unknown>;
}

/**
 * 命令输入框（第一层）+ 就地清单 + 资料袋。
 *
 * 工具栏左边是资料袋（点开 Peek），右边箭头就地展开只读清单——
 * 入口只有一个，不再在输入框下面另挂一条折叠条（任务 #116）。
 */
function SourceFieldControl({ def, value, onChange, ctx, onCommit, onlyEmpty }: SourceFieldControlProps & {
  /** 任务 #114：命令状态立刻落盘（外部 AI 从库里读）。 */
  onCommit?: (items: any[]) => Promise<boolean | undefined> | undefined;
  /** 大纲「只看空」开着：空 source 不折叠，直接露出输入框（用户评审 N03）。 */
  onlyEmpty?: boolean;
}) {
  const items = Array.isArray(value) ? value : [];
  // Peek 子页开关走地址栏路由（`?entry=<id>&peek=<字段 key>`）：刷新后直达同一字段的 Peek 子页。
  // 第二参必须是条目上下文（FieldPeekContext），不能把合并后的 def 当成 ctx（N13）。
  const [open, setOpen] = useFieldPeek(String(def.key), ctx);
  // 箭头 ▸/▾ 管的是**就地展开**（袋里有什么），不是抽屉：画了折叠符就得真的能展开、收起。
  const [expanded, setExpanded] = useState(false);
  // 用户评审 N03：卡片模式下空 source 平时只占一行（label + 空 + 写入），点「写入」才展开输入框。
  const [writing, setWriting] = useState(false);
  // 从就地清单点某一条进来时，资料袋打开后选中它（null = 默认第一条）。
  const [openSelId, setOpenSelId] = useState<string | null>(null);
  // 「选中这一条」的请求：n 每次不同，袋已经开着时再点另一条也能触发切换。
  const [selectReq, setSelectReq] = useState<{ id: string; n: number } | null>(null);
  const reqN = useRef(0);
  const stripRef = useRef<any>(null);
  const listId = useId();

  // Esc 由 Peek 外壳统一处理（三态一致），这里只保留焦点归还。
  const close = useCallback(() => {
    setOpen(false);
    requestAnimationFrame(() => stripRef.current?.focus());
  }, [setOpen]);

  const openBag = (id?: string) => {
    if (id) {
      reqN.current += 1;
      setSelectReq({ id, n: reqN.current });
    } else {
      // 点整条 = 「打开资料袋」而不是「看某一条」：把上一次的选中请求清掉，
      // 否则重开时抽屉会被上一回点过的那条带跑（不是默认的第一条）。
      setSelectReq(null);
    }
    setOpenSelId(id ?? null);
    setOpen(true);
  };

  // 卡片模式下的空 source：没在写、没展开清单、大纲也没开「只看空」→ 折叠成一行。
  const collapsed = def.doc !== true && items.length === 0 && !writing && !expanded && onlyEmpty !== true;

  return (
    <div className={`source-field${expanded ? ' expanded' : ''}${items.length ? '' : ' empty'}`}>
      {def.doc === true ? (
        /* 文档模式：正文里只留一条轻入口（箭头 + 资料条），命令输入框退场——
           读一篇文档时不该在正文中间摆一台输入框（任务 #116）。 */
        <div className="source-strip-row">
          <button
            type="button"
            className="source-caret-btn"
            onClick={() => setExpanded((v) => !v)}
            aria-expanded={expanded}
            aria-controls={expanded ? listId : undefined}
            aria-label={expanded ? '收起原始资料清单' : '展开原始资料清单'}
            title={expanded ? '收起清单' : '展开看看袋里有什么'}
          >
            <span className="source-caret" aria-hidden>{expanded ? '▾' : '▸'}</span>
          </button>
          <button
            type="button"
            ref={stripRef}
            className="source-strip"
            onClick={() => openBag()}
            aria-expanded={open}
            aria-label={`打开原始资料袋（${items.length} 条）`}
            title="打开原始资料袋"
          >
            <span className="source-strip-label">{def.label || '原始资料'}</span>
            {items.length ? <span className="tag">{items.length}</span> : null}
            <span className="grow" />
          </button>
        </div>
      ) : collapsed ? (
        /* 用户评审 N03：空 source 在卡片里原来也是一台大输入框，一条条目挂两个空 source
           就白占两屏。空的时候收成一行：字段名 + 「空」+ 写入——点「写入」就地展开输入框
           （或者右边大纲开着「只看空」时直接展开）。 */
        <div className="source-collapsed">
          <span className="source-collapsed-label">{def.label || '原始资料'}</span>
          <span className="source-collapsed-state">空</span>
          <button
            type="button"
            className="source-collapsed-write"
            onClick={() => setWriting(true)}
            title="写入一条命令或资料到原始资料袋"
          >
            <Icon name="pencil" size="sm" /> 写入
          </button>
        </div>
      ) : (
        /* 卡片模式：输入框是 source 的**唯一**第一层——资料袋入口、条数、
           就地清单开关都在它的工具栏里；清单/正文/命令执行仍在 Peek（第二层）。
           原来输入框下面还挂着一条「资料袋 · N 条（空）」入口行，三套入口叠在一起，
           现在删掉了：同一个「空」不再说三遍。 */
        <SourceComposer
          label={def.label || '原始资料'}
          total={items.length}
          pending={items.filter((x) => isCommandItem(x) && commandStatus(x) === 'pending').length}
          onSend={async (command) => {
            const item = makeCommandItem(command, {
              id: `s_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`,
            });
            const next = [...items, item];
            onChange(next);
            const ok = onCommit ? await onCommit(next) : true;
            // 入袋回执（ack）：id 是外部 AI / 人手回写状态时要用的定位。
            return ok === false ? null : `已入袋 · 待领取 · ${item.id}`;
          }}
          onOpenBag={() => openBag()}
          onToggleList={() => setExpanded((v) => !v)}
          expanded={expanded}
          bagRef={stripRef}
          autoFocus={writing}
        />
      )}

      {expanded && items.length ? (
        <div id={listId} className="source-inline-wrap">
          <SourceInlineList items={items} onOpen={openBag} />
        </div>
      ) : null}

      {open ? (
        <SourceDrawer
          items={items}
          onChange={onChange}
          onCommit={onCommit}
          onClose={close}
          title={def.entryTitle}
          entryId={def.entryId}
          fieldDef={{ key: def.key, label: def.label, type: def.type, sensitive: def.sensitive === true }}
          initialSelId={openSelId}
          selectReq={selectReq}
        />
      ) : null}
    </div>
  );
}

/**
 * 注册表入口：把表格给的一层上下文（entryTitle）合进 def，
 * 与 P2-B 包装层的合并方式完全相同（后者只做转发，已随之删除）。
 */
export function SourceControl({ def, value, onChange, ctx }: ControlProps) {
  // 任务 #114：命令状态写回要立刻落盘（与 quick/grill 同一个 onCommitField 入口）。
  const commitField = typeof ctx?.onCommitField === 'function'
    ? ctx.onCommitField as (key: string, value: unknown) => Promise<boolean | undefined>
    : undefined;
  return (
    <SourceFieldControl
      def={{ ...def, ...(ctx || {}) }}
      ctx={ctx}
      value={value}
      onChange={onChange}
      onlyEmpty={ctx?.onlyEmpty === true}
      onCommit={commitField ? (items: any[]) => commitField(String(def.key), items) : undefined}
    />
  );
}

