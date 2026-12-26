// html-hub 字段：主页只露一张入口卡（标题 + 演示/风格数），工作台全在 Peek 子页里（默认整页）。
//
// 工作台复刻 nx-ft 的 HTML 资源管理：画廊（搜索 / 标签 / 卡片）↔ 工作台（三槽位编辑 +
// 实时预览 + 风格切换 + 编辑历史回滚）。面板只改草稿，保存走同一条 onChange 链。
import { useEffect, useRef, useState } from 'react';
import type { HubDoc } from '../../../../../shared/fields/types.ts';
import { htmlHubHasContent, htmlHubSummary, parseHtmlHub } from '../../../../../shared/fields/html-hub/index.ts';
import { hubCounts } from '../../../../../shared/hub.ts';
import { peekDefault } from '../../peek/index.tsx';
import type { PeekMode } from '../../peek/index.tsx';
import { Peek } from '../../peek/index.tsx';
import { peekHash, useFieldPeek } from '../../peek/route.ts';
import { HubWorkbench } from '../../hub/HubWorkbench.tsx';
import { fetchHubStyleSlots, hubStyleKey } from '../../../api/hub.ts';
import type { ControlProps } from '../types.ts';

function safeDoc(value: unknown): HubDoc {
  try { return parseHtmlHub(value); } catch { return parseHtmlHub(null); }
}

export function HtmlHubControl({ def, value, onChange, ctx }: ControlProps) {
  const [open, setOpen] = useFieldPeek(String(def.key), ctx);
  const [mode, setMode] = useState<PeekMode>(() => peekDefault('html-hub', 'fullpage'));
  const [doc, setDoc] = useState<HubDoc>(() => safeDoc(value));
  const [fileSlots, setFileSlots] = useState<Record<string, Record<string, string>>>({});
  const lastValue = useRef<unknown>(value);
  const entryId = typeof ctx?.entryId === 'string' ? ctx.entryId : '';
  const entryTitle = typeof ctx?.entryTitle === 'string' ? ctx.entryTitle : undefined;

  useEffect(() => {
    if (value === lastValue.current) return;
    lastValue.current = value;
    setDoc(safeDoc(value));
  }, [value]);

  // 文件链接模式的风格：打开工作台时按链接向服务端取只读源码（编辑区展示 / 复制风格用；
  // 预览本身走 iframe 原样流，相对资源也一并可用）。
  useEffect(() => {
    if (!open || !entryId) { setFileSlots({}); return undefined; }
    const targets = doc.demos.flatMap((d) => d.styles
      .filter((st) => st.link)
      .map((st) => ({ demo: d.name, style: st.name })));
    if (!targets.length) { setFileSlots({}); return undefined; }
    let cancelled = false;
    void Promise.all(targets.map(async (t) => {
      try {
        const slots = await fetchHubStyleSlots('html-hub', entryId, String(def.key), t.demo, t.style);
        return [hubStyleKey(t.demo, t.style), slots] as const;
      } catch {
        return [hubStyleKey(t.demo, t.style), {}] as const;
      }
    })).then((pairs) => {
      if (!cancelled) setFileSlots(Object.fromEntries(pairs));
    });
    return () => { cancelled = true; };
  }, [open, entryId, def.key, doc]);

  const patch = (next: HubDoc) => {
    lastValue.current = next;
    setDoc(next);
    onChange(next);
  };

  const label = def.label && def.label !== def.key ? def.label : 'HTML 原型库';
  const hasContent = htmlHubHasContent(doc);
  const counts = hubCounts(doc);
  const summary = hasContent ? htmlHubSummary(doc) : '空';

  if (!hasContent && !open) {
    return (
      <div className="hub-empty">
        <span className="hub-empty-icon" aria-hidden>H</span>
        <span>还没有原型演示。点开工作台新建，或由 agent 用 <code>nx-sk html-hub add</code> 写入。</span>
        <button type="button" className="btn small" onClick={() => setOpen(true)}>打开{label}</button>
      </div>
    );
  }

  return (
    <div className="hub-field-root">
      <button type="button" className="hub-chip" onClick={() => setOpen(true)} aria-expanded={open} title={`打开「${label}」`}>
        <span className="hub-chip-icon" aria-hidden>H</span>
        <span className="hub-chip-text">
          <strong>{doc.title?.trim() || label}</strong>
          <small>{summary}</small>
          <em>
            HTML 原型库 · {counts.demos} 个演示 · {counts.styles} 套风格{ctx?.doc ? '' : ' · 点击打开 Peek'}
          </em>
        </span>
        <span className="hub-chip-go" aria-hidden>→</span>
      </button>

      {open ? (
        <Peek
          ariaLabel={label}
          title={doc.title?.trim() || label}
          subtitle={`HTML 原型库 · ${summary}`}
          meta={<span className="hub-meta-count">{counts.demos} 演示 / {counts.styles} 风格</span>}
          fieldCopy={entryId
            ? { def: { key: String(def.key), label, type: 'html-hub' } as any, entryId, entryTitle, value: doc }
            : undefined}
          mode={mode}
          onMode={setMode}
          onClose={() => setOpen(false)}
          className="hub-peek"
          persistKey="html-hub"
          sideWeight={84}
          defaultMode="fullpage"
          newTabHref={entryId ? peekHash(entryId, String(def.key)) : undefined}
        >
          <HubWorkbench kind="html-hub" doc={doc} onChange={patch} fileSlots={fileSlots} />
        </Peek>
      ) : null}
    </div>
  );
}
