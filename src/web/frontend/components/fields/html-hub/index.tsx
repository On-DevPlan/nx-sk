// html-hub 字段：主页只露一张入口卡（标题 + 演示/风格数），工作台全在 Peek 子页里（默认整页）。
//
// 工作台复刻 nx-ft 的 HTML 资源管理：画廊（搜索 / 标签 / 卡片）↔ 工作台（三槽位编辑 +
// 实时预览 + 风格切换 + 编辑历史回滚）。面板只改草稿，保存走同一条 onChange 链。
import { useCallback, useEffect, useRef, useState } from 'react';
import type { HubDoc } from '../../../../../shared/fields/types.ts';
import { htmlHubHasContent, htmlHubSummary, parseHtmlHub } from '../../../../../shared/fields/html-hub/index.ts';
import { hubCounts } from '../../../../../shared/hub.ts';
import { peekDefault } from '../../peek/index.tsx';
import type { PeekMode } from '../../peek/index.tsx';
import { Peek } from '../../peek/index.tsx';
import { peekHash, useFieldPeek } from '../../peek/route.ts';
import { HubWorkbench } from '../../hub/HubWorkbench.tsx';
import { fetchHubDemoDetail, type HubDemoDetail, type HubStyleDetail } from '../../../api/hub.ts';
import type { ControlProps } from '../types.ts';

function safeDoc(value: unknown): HubDoc {
  try { return parseHtmlHub(value); } catch { return parseHtmlHub(null); }
}

export function HtmlHubControl({ def, value, onChange, ctx }: ControlProps) {
  const [open, setOpen] = useFieldPeek(String(def.key), ctx);
  const [mode, setMode] = useState<PeekMode>(() => peekDefault('html-hub', 'fullpage'));
  const [doc, setDoc] = useState<HubDoc>(() => safeDoc(value));
  // v17：字段 JSON 里只存卡片 / 风格元数据 + 演示级长数据链接（demo.data）；
  // 画廊只读元数据，点开某张入口卡片时才按需取它的整张内容（该演示下全部风格）。
  const [demoDetails, setDemoDetails] = useState<Record<string, HubDemoDetail>>({});
  const detailsRef = useRef<Record<string, HubDemoDetail>>({});
  const lastValue = useRef<unknown>(value);
  const entryId = typeof ctx?.entryId === 'string' ? ctx.entryId : '';
  const entryTitle = typeof ctx?.entryTitle === 'string' ? ctx.entryTitle : undefined;

  useEffect(() => {
    if (value === lastValue.current) return;
    lastValue.current = value;
    detailsRef.current = {};
    setDemoDetails({});
    setDoc(safeDoc(value));
  }, [value]);

  /** 按需加载某张入口卡片的整张内容（全部风格的 slots + 历史快照）；同一次打开内缓存。 */
  const loadDemo = useCallback(async (demoName: string): Promise<HubDemoDetail | null> => {
    if (detailsRef.current[demoName]) return detailsRef.current[demoName];
    if (!entryId || !demoName) return null;
    try {
      const detail = await fetchHubDemoDetail('html-hub', entryId, String(def.key), demoName);
      detailsRef.current = { ...detailsRef.current, [demoName]: detail };
      setDemoDetails(detailsRef.current);
      return detail;
    } catch {
      return null;
    }
  }, [entryId, def.key]);

  const patch = (next: HubDoc) => {
    lastValue.current = next;
    // 已加载卡片的详情缓存跟着 next 对齐（保持「已加载」标记，避免再次按服务器旧内容回填）；
    // 新加的演示没有 data 链接，直接在 doc 里带了 slots，不需要缓存。
    const prev = detailsRef.current;
    const refreshed: Record<string, HubDemoDetail> = {};
    for (const [name, detail] of Object.entries(prev)) {
      const demo = next.demos.find((d) => d.name === name);
      if (!demo || !demo.data) continue;
      const styles: Record<string, HubStyleDetail> = {};
      for (const style of demo.styles) {
        const old = detail.styles[style.name];
        styles[style.name] = {
          name: style.name,
          slots: { ...style.slots },
          snapshots: style.history,
          desc: style.desc || old?.desc || '',
          link: style.link || old?.link || null,
          mode: style.link ? 'file' : (old?.mode || 'inline'),
        };
      }
      refreshed[name] = { demo: name, styles };
    }
    detailsRef.current = refreshed;
    setDemoDetails(refreshed);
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
          <HubWorkbench
            kind="html-hub"
            doc={doc}
            onChange={patch}
            demoDetails={demoDetails}
            loadDemo={loadDemo}
          />
        </Peek>
      ) : null}
    </div>
  );
}
