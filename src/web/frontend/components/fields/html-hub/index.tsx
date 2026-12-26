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
import { fetchHubStyleDetail, hubStyleKey, type HubStyleDetail } from '../../../api/hub.ts';
import type { ControlProps } from '../types.ts';

function safeDoc(value: unknown): HubDoc {
  try { return parseHtmlHub(value); } catch { return parseHtmlHub(null); }
}

export function HtmlHubControl({ def, value, onChange, ctx }: ControlProps) {
  const [open, setOpen] = useFieldPeek(String(def.key), ctx);
  const [mode, setMode] = useState<PeekMode>(() => peekDefault('html-hub', 'fullpage'));
  const [doc, setDoc] = useState<HubDoc>(() => safeDoc(value));
  // v17：字段 JSON 里只存元数据 + 风格长数据链接（data）；点击某套风格时才按需取它的内容。
  const [styleDetails, setStyleDetails] = useState<Record<string, HubStyleDetail>>({});
  const detailsRef = useRef<Record<string, HubStyleDetail>>({});
  const lastValue = useRef<unknown>(value);
  const entryId = typeof ctx?.entryId === 'string' ? ctx.entryId : '';
  const entryTitle = typeof ctx?.entryTitle === 'string' ? ctx.entryTitle : undefined;

  useEffect(() => {
    if (value === lastValue.current) return;
    lastValue.current = value;
    detailsRef.current = {};
    setStyleDetails({});
    setDoc(safeDoc(value));
  }, [value]);

  /** 按需加载某套风格的完整内容（slots + 历史快照）；同一次打开内缓存。 */
  const loadStyle = useCallback(async (demoName: string, styleName: string): Promise<HubStyleDetail | null> => {
    const key = hubStyleKey(demoName, styleName);
    if (detailsRef.current[key]) return detailsRef.current[key];
    if (!entryId) return null;
    try {
      const detail = await fetchHubStyleDetail('html-hub', entryId, String(def.key), demoName, styleName);
      detailsRef.current = { ...detailsRef.current, [key]: detail };
      setStyleDetails(detailsRef.current);
      return detail;
    } catch {
      return null;
    }
  }, [entryId, def.key]);

  const patch = (next: HubDoc) => {
    lastValue.current = next;
    // 已加载风格的详情缓存跟着 next 对齐（保持「已加载」标记，避免再次按服务器旧内容回填）；
    // 新加的风格没有 data 链接，直接在 doc 里带了 slots，不需要缓存。
    const prev = detailsRef.current;
    const refreshed: Record<string, HubStyleDetail> = {};
    for (const [key, detail] of Object.entries(prev)) {
      const [demoName, styleName] = key.split('::');
      const demo = next.demos.find((d) => d.name === demoName);
      const style = demo?.styles.find((st) => st.name === styleName);
      if (!style) continue;
      refreshed[key] = style.data
        ? { ...detail, slots: { ...style.slots }, snapshots: style.history, desc: style.desc || detail.desc, link: style.link || detail.link }
        : detail;
    }
    detailsRef.current = refreshed;
    setStyleDetails(refreshed);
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
            styleDetails={styleDetails}
            loadStyle={loadStyle}
          />
        </Peek>
      ) : null}
    </div>
  );
}
