// hub 字段的通用工作台：画廊 ↔ 工作台两态，所有变更走 shared/hub 的纯算子，
// 通过受控的 onChange 写回字段草稿（与其它字段同一条保存链）。
//
// 两种 hub（svg-hub / html-hub）共用这一份 UI：差异只在 kind（槽位与预览拼法）。
import { useEffect, useState } from 'react';
import { useStore } from '../../store.tsx';
import {
  hubAddDemo, hubAddStyle, hubFindDemo, hubPutSlots, hubRemoveDemo, hubRemoveStyle,
  hubRestoreHistory, hubStyleOf, hubSwitchStyle, HUB_META, hubSummary,
  type HubKind,
} from '../../../../shared/hub.ts';
import { hubFileUrl } from '../../../../shared/hub-link.ts';
import type { HubDemo, HubDoc, HubStyle } from '../../../../shared/fields/types.ts';
import { hubStyleKey } from '../../api/hub.ts';
import { HubEditor } from './HubEditor.tsx';
import { HubGallery } from './HubGallery.tsx';

/** 面板新建演示时的起步源码（让预览有东西可看；CLI 新建仍按传入源码，不自动塞）。 */
function starterSlots(kind: HubKind): Record<string, string> {
  if (kind === 'svg-hub') {
    return {
      svg: '<svg viewBox="0 0 24 24" width="120" height="120" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8"/><path d="M12 8v4l3 2"/></svg>',
      css: '',
      js: '',
    };
  }
  return {
    html: '<button class="btn" type="button">按钮</button>',
    css: '.btn{padding:10px 18px;border:1px solid var(--line-strong,#c9c7c2);border-radius:10px;background:var(--paper,#fff);color:var(--ink,#222);font:inherit;cursor:pointer}',
    js: '',
  };
}

export function HubWorkbench({
  kind,
  doc,
  onChange,
  fileSlots,
}: {
  kind: HubKind;
  doc: HubDoc;
  onChange: (next: HubDoc) => void;
  /** 文件链接风格的只读源码缓存（来自服务端按链接读盘；只用于显示 / 复制，不写回字段）。 */
  fileSlots?: Record<string, Record<string, string>>;
}) {
  const meta = HUB_META[kind];
  const { toast, dialog } = useStore();
  const [view, setView] = useState<'gallery' | 'edit'>('gallery');
  const [demoName, setDemoName] = useState('');
  const [styleName, setStyleName] = useState('');
  const [slots, setSlots] = useState<Record<string, string>>({});
  const [dirty, setDirty] = useState(false);
  const [message, setMessage] = useState('');
  const [search, setSearch] = useState('');
  const [activeTags, setActiveTags] = useState<string[]>([]);

  const demo = demoName ? hubFindDemo(doc, demoName) : undefined;
  const style = demo ? (hubStyleOf(demo, styleName) || hubStyleOf(demo, demo.activeStyle)) : undefined;
  const fileKey = demo && style && style.link ? hubStyleKey(demo.name, style.name) : '';

  // 打开文件链接风格时可能还没取到只读源码：取到后补进编辑区（不影响预览，预览直接走原样流）。
  useEffect(() => {
    if (view !== 'edit' || !fileKey) return;
    const cached = fileSlots?.[fileKey];
    if (!cached) return;
    setSlots((prev) => {
      const same = ['html', 'css', 'js'].every((k) => (prev[k] || '') === (cached[k] || ''));
      return same ? prev : { ...cached };
    });
  }, [view, fileKey, fileSlots]);

  /** 这套风格在面板里展示的源码：内联用 slots，文件链接用按链接读到的缓存。 */
  const slotsFor = (targetDemo: HubDemo, targetStyle: HubStyle): Record<string, string> => {
    if (kind === 'html-hub' && targetStyle.link) {
      return { ...(fileSlots?.[hubStyleKey(targetDemo.name, targetStyle.name)] || {}) };
    }
    return { ...targetStyle.slots };
  };

  const flash = (text: string) => {
    setMessage(text);
    window.setTimeout(() => setMessage((cur) => (cur === text ? '' : cur)), 2400);
  };

  const confirmDiscard = async (): Promise<boolean> => {
    if (!dirty) return true;
    const ok = await dialog({
      title: '有未保存的改动',
      message: '当前编辑器里的改动还没保存，继续会丢弃它们（已保存的历史可在「编辑历史」里找回）。',
      confirmText: '放弃改动并继续',
      danger: true,
    });
    return !!ok;
  };

  const openDemo = async (name: string, styleOverride?: string) => {
    if (!(await confirmDiscard())) return;
    const target = hubFindDemo(doc, name);
    if (!target) { toast(`演示不存在：${name}`, 'bad'); return; }
    const useStyle = (styleOverride && hubStyleOf(target, styleOverride))
      ? styleOverride
      : (hubStyleOf(target, target.activeStyle)?.name || target.styles[0].name);
    const st = hubStyleOf(target, useStyle) || target.styles[0];
    setDemoName(target.name);
    setStyleName(st.name);
    setSlots(slotsFor(target, st));
    setDirty(false);
    setMessage('');
    setView('edit');
  };

  const commit = (next: HubDoc, text: string) => {
    onChange(next);
    flash(text);
  };

  const save = () => {
    if (!demo || !style) return;
    if (kind === 'html-hub' && style.link) {
      flash('文件链接模式：改本地文件，或用 nx-sk html-hub put 写回');
      return;
    }
    const res = hubPutSlots(doc, { demo: demo.name, style: style.name, slots }, kind);
    if (res.status === 'blocked') { toast(res.reason || '保存失败', 'bad'); return; }
    if (res.status === 'skipped') { setDirty(false); flash(res.reason || '内容无变化'); return; }
    setSlots({ ...(res.style?.slots || slots) });
    setDirty(false);
    commit(res.doc, `已保存 · 历史 ${res.historyCount} 条`);
  };

  // Ctrl+S 保存（仅工作台态）。
  useEffect(() => {
    if (view !== 'edit') return undefined;
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && (e.key === 's' || e.key === 'S')) {
        e.preventDefault();
        save();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, doc, demo, style, slots, dirty]);

  const backToGallery = async () => {
    if (!(await confirmDiscard())) return;
    setDirty(false);
    setView('gallery');
  };

  const switchStyle = async (name: string) => {
    if (!demo) return;
    if (!(await confirmDiscard())) return;
    const res = hubSwitchStyle(doc, { demo: demo.name, style: name });
    if (res.status === 'blocked') { toast(res.reason || '切换失败', 'bad'); return; }
    const target = hubFindDemo(res.doc, demo.name);
    const st = target ? hubStyleOf(target, name) : undefined;
    setStyleName(name);
    setSlots(target && st ? slotsFor(target, st) : {});
    setDirty(false);
    if (res.status === 'skipped') flash('已是当前风格');
    else commit(res.doc, `当前风格：${name}`);
  };

  const addStyle = (name: string, copyFrom: string, desc: string) => {
    if (!demo) return;
    if (dirty) { toast('先保存当前改动，再新增风格（新风格会复制已保存的源码）', 'bad'); return; }
    const source = copyFrom ? hubStyleOf(demo, copyFrom) : undefined;
    const fromFile = kind === 'html-hub' && !!source?.link;
    const copySlots = fromFile ? (fileSlots?.[hubStyleKey(demo.name, source!.name)] || {}) : undefined;
    const res = hubAddStyle(doc, {
      demo: demo.name, style: name,
      copyFrom: fromFile ? undefined : (copyFrom || undefined),
      desc,
      ...(copySlots ? { slots: copySlots } : {}),
    }, kind);
    if (res.status === 'blocked') { toast(res.reason || '新增风格失败', 'bad'); return; }
    if (res.status === 'skipped') { toast(`风格已存在：${name}`, 'bad'); return; }
    const target = hubFindDemo(res.doc, demo.name);
    const st = target ? hubStyleOf(target, name) : undefined;
    setStyleName(name);
    setSlots(target && st ? slotsFor(target, st) : {});
    setDirty(false);
    commit(res.doc, `已新增风格 ${name}`);
  };

  const removeStyle = async (name: string) => {
    if (!demo) return;
    const ok = await dialog({
      title: `删除风格「${name}」？`,
      message: '这套风格的源码与编辑历史会一起删除（其他风格不受影响）。',
      confirmText: '删除风格',
      danger: true,
    });
    if (!ok) return;
    const res = hubRemoveStyle(doc, { demo: demo.name, style: name });
    if (res.status === 'blocked') { toast(res.reason || '删除风格失败', 'bad'); return; }
    const target = hubFindDemo(res.doc, demo.name);
    const nextStyle = target?.activeStyle || target?.styles[0]?.name || '';
    const st = target && nextStyle ? hubStyleOf(target, nextStyle) : undefined;
    setStyleName(nextStyle);
    setSlots(target && st ? slotsFor(target, st) : {});
    setDirty(false);
    commit(res.doc, `已删除风格 ${name}`);
  };

  const restoreHistory = async (snapshotId: string) => {
    if (!demo || !style) return;
    if (kind === 'html-hub' && style.link) {
      toast('文件链接模式：历史回滚用 nx-sk html-hub history restore（同时写回本地文件）', 'bad');
      return;
    }
    const ok = await dialog({
      title: '恢复历史快照？',
      message: '当前源码会先推入编辑历史，再把这份快照写回当前（可再次回滚）。',
      confirmText: '恢复',
    });
    if (!ok) return;
    const res = hubRestoreHistory(doc, { demo: demo.name, style: style.name, snapshot: snapshotId }, kind);
    if (res.status === 'blocked') { toast(res.reason || '恢复失败', 'bad'); return; }
    const target = hubFindDemo(res.doc, demo.name);
    const st = target ? hubStyleOf(target, style.name) : undefined;
    setSlots({ ...(st?.slots || {}) });
    setDirty(false);
    commit(res.doc, `已恢复快照 ${snapshotId}`);
  };

  const removeDemo = async (target: HubDemo) => {
    const ok = await dialog({
      title: `删除${meta.noun}「${target.label || target.name}」？`,
      message: `它的 ${target.styles.length} 套风格与编辑历史会一起删除。`,
      confirmText: `删除${meta.noun}`,
      danger: true,
    });
    if (!ok) return;
    const res = hubRemoveDemo(doc, target.name);
    if (res.status === 'blocked') { toast(res.reason || '删除失败', 'bad'); return; }
    if (demoName === target.name) {
      setDemoName('');
      setStyleName('');
      setSlots({});
      setDirty(false);
      setView('gallery');
    }
    commit(res.doc, `已删除「${target.label || target.name}」`);
  };

  const createDemo = (input: { name: string; label: string; style: string; desc: string; tags: string[] }) => {
    const res = hubAddDemo(doc, { ...input, slots: starterSlots(kind) }, kind);
    if (res.status === 'blocked') { toast(res.reason || '新建失败', 'bad'); return; }
    if (res.status === 'skipped') { toast(`演示已存在：${input.name}`, 'bad'); return; }
    onChange(res.doc);
    const target = hubFindDemo(res.doc, input.name);
    const st = target ? hubStyleOf(target, target.activeStyle) : undefined;
    setDemoName(input.name);
    setStyleName(st?.name || input.style);
    setSlots({ ...(st?.slots || {}) });
    setDirty(false);
    setView('edit');
    flash(`已新建「${input.label || input.name}」`);
  };

  if (view === 'edit' && demo && style) {
    return (
      <HubEditor
        kind={kind}
        demo={demo}
        style={style}
        styles={demo.styles}
        slots={slots}
        dirty={dirty}
        message={message}
        onSlotChange={(slot, value) => {
          setSlots((prev) => ({ ...prev, [slot]: value }));
          setDirty(true);
        }}
        onSave={save}
        onBack={() => void backToGallery()}
        onSwitchStyle={(name) => void switchStyle(name)}
        onAddStyle={addStyle}
        onRemoveStyle={(name) => void removeStyle(name)}
        onRestore={(id) => void restoreHistory(id)}
        onRemoveDemo={() => void removeDemo(demo)}
        fileUrl={kind === 'html-hub' && style.link ? hubFileUrl(style.link.html) : undefined}
      />
    );
  }

  return (
    <div className="hub-root">
      <div className="hub-summary-bar">
        <strong>{doc.title?.trim() || meta.label}</strong>
        <span className="hub-card-name">{hubSummary(doc)}</span>
        <span className="hub-summary-hint">演示 {doc.demos.length} 个；每个演示可并存多套风格，保存时自动记历史（最近 5 条）</span>
      </div>
      <HubGallery
        kind={kind}
        doc={doc}
        search={search}
        onSearch={setSearch}
        activeTags={activeTags}
        onToggleTag={(tag) => setActiveTags((prev) => (prev.includes(tag) ? prev.filter((x) => x !== tag) : [...prev, tag]))}
        onOpen={(name) => void openDemo(name)}
        onRemove={(target) => void removeDemo(target)}
        onCreate={createDemo}
      />
      {message ? <div className="hub-toast-line" aria-live="polite">{message}</div> : null}
    </div>
  );
}
