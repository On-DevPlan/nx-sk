// artifact 字段：主页只露一张摘要卡，真正的阅读/操作全在 Peek 三态里。
//
// 与 grill 同一条产品纪律：条目页是一眼扫过的台账，AI 回答属于「临时深读」；
// 摘要卡负责报「这是什么 / 多少字段」，点开才进入完整 artifact。
import { useEffect, useRef, useState } from 'react';
import type { ArtifactDoc } from '../../../../../shared/fields/types.ts';
import { artifactHasContent, parseArtifact } from '../../../../../shared/fields/artifact/index.ts';
import { peekDefault } from '../../peek/index.tsx';
import type { PeekMode } from '../../peek/index.tsx';
import { Peek } from '../../peek/index.tsx';
import { peekHash, useFieldPeek } from '../../peek/route.ts';
import { DEMO_ARTIFACT } from './demo.ts';
import { ArtifactBlockView, blockCount } from './renderers.tsx';
import type { ControlProps } from '../types.ts';

function safeDoc(value: unknown): ArtifactDoc {
  try { return parseArtifact(value); } catch { return parseArtifact(null); }
}

export function ArtifactControl({ def, value, onChange, ctx }: ControlProps) {
  // Peek 子页开关走地址栏路由（`?entry=<id>&peek=<字段 key>`）：刷新后直达同一字段的 Peek 子页。
  const [open, setOpen] = useFieldPeek(String(def.key), ctx);
  const [mode, setMode] = useState<PeekMode>(() => peekDefault('artifact', 'side'));
  const [doc, setDoc] = useState<ArtifactDoc>(() => safeDoc(value));
  const lastValue = useRef<unknown>(value);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (value === lastValue.current) return;
    lastValue.current = value;
    setDoc(safeDoc(value));
  }, [value]);

  const hasContent = artifactHasContent(doc);
  const label = def.label && def.label !== def.key ? def.label : (doc.title || 'AI Artifact');
  // 任务 #141：Peek 边框的「定位复制 / 业务场景复制」按钮要的条目上下文。
  const entryId = typeof ctx?.entryId === 'string' ? ctx.entryId : '';
  const entryTitle = typeof ctx?.entryTitle === 'string' ? ctx.entryTitle : undefined;

  const loadDemo = () => {
    lastValue.current = DEMO_ARTIFACT;
    setDoc(DEMO_ARTIFACT);
    onChange(DEMO_ARTIFACT);
    setOpen(true);
  };

  const patchBlock = (id: string, patch: Record<string, unknown>) => {
    const next = { ...doc, fields: doc.fields.map((b) => (b.id === id ? { ...b, ...patch } : b)) };
    lastValue.current = next;
    setDoc(next);
    onChange(next);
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
      <div className="art-empty">
        <span className="art-empty-icon" aria-hidden>▤</span>
        <span>还没有 artifact 内容。可以由 agent 写入，或先载入一份调研示例。</span>
        <button type="button" className="btn small" onClick={loadDemo}>载入示例 Artifact</button>
      </div>
    );
  }

  return (
    <div className="art-field-root">
      <button type="button" className="art-chip" onClick={() => setOpen(true)} aria-expanded={open} title={`打开「${label}」`}>
        <span className="art-chip-icon" aria-hidden>▤</span>
        <span className="art-chip-text">
          <strong>{doc.title || label}</strong>
          {doc.summary ? <small>{doc.summary}</small> : null}
          <em>{doc.kicker || 'AI Artifact'} · {doc.fields.length} 字段{ctx?.doc ? '' : ' · 点击打开 Peek'}</em>
        </span>
        <span className="art-chip-go" aria-hidden>→</span>
      </button>

      {open ? (
        <Peek
          ariaLabel={label}
          title={doc.title || label}
          subtitle={doc.kicker || 'AI Artifact'}
          meta={<span className="art-meta-count">{doc.fields.length} 字段</span>}
          fieldCopy={entryId
            ? { def: { key: String(def.key), label, type: 'artifact' } as any, entryId, entryTitle, value: doc }
            : undefined}
          mode={mode}
          onMode={setMode}
          onClose={() => setOpen(false)}
          className="art-peek"
          persistKey="artifact"
          sideWeight={62}
          defaultMode="side"
          newTabHref={entryId ? peekHash(entryId, String(def.key)) : undefined}
        >
          <div className="art-peek-body">
            <div className="art-peek-intro">
              <p>{doc.summary}</p>
              <div className="art-peek-tags">
                {doc.updated ? <span>{doc.updated}</span> : null}
                {doc.source ? <span>{doc.source}</span> : null}
                {doc.tags?.map((t) => <span className="art-tag" key={t}>{t}</span>)}
              </div>
              <div className="art-peek-stat"><b>{blockCount()}</b> 种字段渲染器 · 未知 type 自动降级为文本</div>
            </div>
            {doc.fields.map((block) => <ArtifactBlockView block={block} key={block.id} onPatch={(patch) => patchBlock(block.id, patch)} />)}
          </div>
          <div className="art-peek-foot">
            <span className="art-foot-info">artifact · {doc.fields.length} blocks</span>
            <button type="button" className="btn small ghost" onClick={() => void copyJson()}>
              {copied ? '已复制 JSON' : '复制 Artifact JSON'}
            </button>
          </div>
        </Peek>
      ) : null}
    </div>
  );
}
