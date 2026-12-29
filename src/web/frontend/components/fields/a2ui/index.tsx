// a2ui 字段：主页只露一张摘要卡，真正的 A2UI surface 在 Peek 里用官方组件渲染。
//
// 与 artifact 同一条产品纪律：条目页是一眼扫过的台账，「交互界面」属于临时深读；
// 但渲染机制不同：artifact 是固定 30 种 block 的平铺列表，a2ui 是官方 @a2ui/react 的
// 组件树（邻接表 + 数据模型 + action）。
import { useEffect, useRef, useState } from 'react';
import type { A2uiDoc } from '../../../../../shared/fields/types.ts';
import {
  A2UI_BASIC_CATALOG_ID, a2uiComponentNames, a2uiHasContent, parseA2ui,
} from '../../../../../shared/fields/a2ui/index.ts';
import { peekDefault } from '../../peek/index.tsx';
import type { PeekMode } from '../../peek/index.tsx';
import { Peek } from '../../peek/index.tsx';
import { peekHash, useFieldPeek } from '../../peek/route.ts';
import { DEMO_A2UI } from './demo.ts';
import { A2uiSurfaceView } from './surface.tsx';
import type { A2uiActionInfo } from './surface.tsx';
import type { ControlProps } from '../types.ts';

function safeDoc(value: unknown): A2uiDoc {
  try { return parseA2ui(value); } catch { return parseA2ui(null); }
}

export function A2uiControl({ def, value, onChange, ctx }: ControlProps) {
  // Peek 子页开关走地址栏路由（`?entry=<id>&peek=<字段 key>`）：刷新后直达同一字段的 Peek 子页。
  const [open, setOpen] = useFieldPeek(String(def.key), ctx);
  const [mode, setMode] = useState<PeekMode>(() => peekDefault('a2ui', 'side'));
  const [doc, setDoc] = useState<A2uiDoc>(() => safeDoc(value));
  const lastValue = useRef<unknown>(value);
  const [copied, setCopied] = useState(false);
  const [action, setAction] = useState<A2uiActionInfo | null>(null);

  useEffect(() => {
    if (value === lastValue.current) return;
    lastValue.current = value;
    setDoc(safeDoc(value));
    setAction(null);
  }, [value]);

  const hasContent = a2uiHasContent(doc);
  const label = def.label && def.label !== def.key ? def.label : (doc.title || 'A2UI 组件面');
  const entryId = typeof ctx?.entryId === 'string' ? ctx.entryId : '';
  const entryTitle = typeof ctx?.entryTitle === 'string' ? ctx.entryTitle : undefined;
  const names = a2uiComponentNames(doc);
  const surfaceId = doc.surfaceId?.trim() || 'main';
  const catalogText = doc.catalogId && doc.catalogId !== A2UI_BASIC_CATALOG_ID ? doc.catalogId : 'basic v1';

  const loadDemo = () => {
    lastValue.current = DEMO_A2UI;
    setDoc(DEMO_A2UI);
    setAction(null);
    onChange(DEMO_A2UI);
    setOpen(true);
  };

  const copyJson = async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(doc, null, 2));
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch { setCopied(false); }
  };

  if (!hasContent && !open) {
    return (
      <div className="a2ui-empty">
        <span className="a2ui-empty-icon" aria-hidden>▦</span>
        <span>还没有 a2ui 内容。可以由 agent 写入，或先载入一张官方组件示例。</span>
        <button type="button" className="btn small" onClick={loadDemo}>载入示例 A2UI</button>
      </div>
    );
  }

  return (
    <div className="a2ui-field-root">
      <button type="button" className="a2ui-chip" onClick={() => setOpen(true)} aria-expanded={open} title={`打开「${label}」`}>
        <span className="a2ui-chip-icon" aria-hidden>▦</span>
        <span className="a2ui-chip-text">
          <strong>{doc.title || label}</strong>
          {doc.summary ? <small>{doc.summary}</small> : null}
          <em>A2UI 组件面 · {doc.components.length} 组件 · {names.length} 种{ctx?.doc ? '' : ' · 点击打开 Peek'}</em>
        </span>
        <span className="a2ui-chip-go" aria-hidden>→</span>
      </button>

      {open ? (
        <Peek
          ariaLabel={label}
          title={doc.title || label}
          subtitle={doc.summary || 'A2UI 组件面'}
          meta={<span className="a2ui-meta-count">{doc.components.length} 组件</span>}
          fieldCopy={entryId
            ? { def: { key: String(def.key), label, type: 'a2ui' } as any, entryId, entryTitle, value: doc }
            : undefined}
          mode={mode}
          onMode={setMode}
          onClose={() => setOpen(false)}
          className="a2ui-peek"
          persistKey="a2ui"
          sideWeight={64}
          defaultMode="side"
          newTabHref={entryId ? peekHash(entryId, String(def.key)) : undefined}
        >
          <div className="a2ui-peek-body">
            <div className="a2ui-peek-intro">
              {doc.summary ? <p>{doc.summary}</p> : null}
              <div className="a2ui-peek-tags">
                {doc.updatedAt ? <span>{doc.updatedAt}</span> : null}
                <span>surface · {surfaceId}</span>
                <span>catalog · {catalogText}</span>
                {names.slice(0, 8).map((n) => <span className="a2ui-tag" key={n}>{n}</span>)}
                {names.length > 8 ? <span className="a2ui-tag">+{names.length - 8}</span> : null}
              </div>
              <div className="a2ui-peek-stat"><b>{doc.components.length}</b> 组件 · <b>{names.length}</b> 种 · 官方 basic catalog（18 个组件）</div>
            </div>

            <A2uiSurfaceView doc={doc} onAction={setAction} />

            {action ? (
              <div className="a2ui-action" aria-live="polite" data-a2ui-action={action.name}>
                <div className="a2ui-action-head">
                  <strong>动作回执</strong>
                  <code>{action.name}</code>
                  <span>来自 {action.sourceComponentId}</span>
                </div>
                <pre className="a2ui-action-json">{JSON.stringify(action.context, null, 2)}</pre>
              </div>
            ) : (
              <div className="a2ui-action-hint">点组件里的 Button 会在这里留下 action 回执（name / sourceComponentId / context）。</div>
            )}
          </div>
          <div className="a2ui-peek-foot">
            <span className="a2ui-foot-info">a2ui · {doc.components.length} components · surface {surfaceId}</span>
            <button type="button" className="btn small ghost" onClick={() => void copyJson()}>
              {copied ? '已复制 JSON' : '复制 A2UI JSON'}
            </button>
          </div>
        </Peek>
      ) : null}
    </div>
  );
}