// artifact 的 block 渲染器注册表：agent 输出 JSON → 可读字段。
//
// 扩展成本：新增一种 block = 写一个只读 props 的函数 + 在 ARTIFACT_RENDERERS 加一行。
// 未知 type 走 UnknownBlock（保留 type + text），单条坏数据不拖垮整页。
import { Component, useId, useState } from 'react';
import type { ReactNode } from 'react';
import type { ArtifactBlock } from '../../../../../shared/fields/types.ts';

/** 语义色（渲染层自用；shared 的字段契约不引入视觉词汇）。 */
type FieldTone = 'neutral' | 'info' | 'success' | 'warn' | 'danger';

type B = ArtifactBlock & Record<string, any>;
export interface BlockProps { block: B; onPatch?: (patch: Record<string, unknown>) => void }
type BlockRenderer = (p: BlockProps) => ReactNode;

const tone = (t?: FieldTone) => `tone-${t || 'neutral'}`;

function Head({ block, title }: { block: B; title?: string }) {
  return (
    <div className="art-field-head">
      <h3>{title || block.title}</h3>
      {block.hint ? <p>{block.hint}</p> : null}
    </div>
  );
}

function HeadingBlock({ block }: BlockProps) {
  const b = block as B;
  const tag = Math.min(4, Math.max(2, Number(b.level) || 2));
  const H = (`h${tag}` as 'h2' | 'h3' | 'h4');
  return <section className={`art-heading art-heading-${tag}`}><H>{String(b.text || '')}</H>{b.note ? <p>{String(b.note)}</p> : null}</section>;
}
function LeadBlock({ block }: BlockProps) { return <p className="art-lead">{String((block as B).text || '')}</p>; }
function TextBlock({ block }: BlockProps) { return <p className="art-text">{String((block as B).text || '')}</p>; }

function CalloutBlock({ block }: BlockProps) {
  const b = block as B;
  return (
    <div className={`art-callout ${tone(b.tone)}`} role="note">
      <span className="art-callout-mark" aria-hidden />
      <div>{b.title ? <strong>{String(b.title)}</strong> : null}<p>{String(b.body || '')}</p></div>
    </div>
  );
}

function MetricsBlock({ block }: BlockProps) {
  const b = block as B;
  const items = (b.items || []) as Array<{ label: string; value: string; delta?: string; note?: string; tone?: FieldTone }>;
  return <div className="art-metrics">{items.map((m, i) => (
    <div className={`art-metric ${tone(m.tone)}`} key={`${m.label}-${i}`}>
      <span className="art-metric-label">{m.label}</span>
      <span className="art-metric-value">{m.value}</span>
      {m.delta ? <span className="art-metric-delta">{m.delta}</span> : null}
      {m.note ? <span className="art-metric-note">{m.note}</span> : null}
    </div>
  ))}</div>;
}

function KeyValueBlock({ block }: BlockProps) {
  const b = block as B;
  const rows = (b.rows || []) as Array<{ key: string; value: string }>;
  return <div className="art-field"><Head block={b} /><dl className="art-kv">{rows.map((r) => <div key={r.key}><dt>{r.key}</dt><dd>{r.value}</dd></div>)}</dl></div>;
}

function BadgesBlock({ block }: BlockProps) {
  const b = block as B;
  const items = (b.items || []) as Array<{ label: string; tone?: FieldTone }>;
  return <div className="art-field"><Head block={b} /><div className="art-badges">{items.map((x) => <span key={x.label} className={`art-badge ${tone(x.tone)}`}>{x.label}</span>)}</div></div>;
}

function ChecklistBlock({ block, onPatch }: BlockProps) {
  const b = block as B;
  const items = (b.items || []) as Array<{ id: string; label: string; checked?: boolean; note?: string }>;
  const [checked, setChecked] = useState<Record<string, boolean>>(() => Object.fromEntries(items.map((x) => [x.id, !!x.checked])));
  const done = items.filter((x) => checked[x.id]).length;
  return (
    <div className="art-field"><Head block={b} /><div className="art-check">
      {items.map((x) => {
        const on = !!checked[x.id];
        return <label className={`art-check-row${on ? ' on' : ''}`} key={x.id}>
          <input type="checkbox" checked={on} onChange={(e) => { const next = { ...checked, [x.id]: e.target.checked }; setChecked(next); onPatch?.({ items: items.map((it) => (it.id === x.id ? { ...it, checked: !!next[x.id] } : it)) }); }} />
          <span className="art-check-box" aria-hidden />
          <span className="art-check-label">{x.label}{x.note ? <small>{x.note}</small> : null}</span>
        </label>;
      })}
    </div><div className="art-field-foot">{done}/{items.length} 已完成</div></div>
  );
}

function ProgressBlock({ block }: BlockProps) {
  const b = block as B;
  const items = (b.items || []) as Array<{ label: string; value: number; tone?: FieldTone }>;
  return <div className="art-field"><Head block={b} /><div className="art-progress">{items.map((p) => (
    <div className="art-progress-row" key={p.label}><span>{p.label}</span><span className="art-track"><span className={`art-bar ${tone(p.tone)}`} style={{ width: `${Math.max(0, Math.min(100, p.value))}%` }} /></span><b>{p.value}%</b></div>
  ))}</div></div>;
}

function StepsBlock({ block }: BlockProps) {
  const b = block as B;
  const items = (b.items || []) as Array<{ title: string; desc?: string; state?: string }>;
  return <div className="art-field"><Head block={b} /><ol className="art-steps">{items.map((s, i) => (
    <li className={`art-step ${s.state || 'todo'}`} key={`${s.title}-${i}`}><span className="art-step-mark">{s.state === 'done' ? '√' : i + 1}</span><span><strong>{s.title}</strong>{s.desc ? <small>{s.desc}</small> : null}</span></li>
  ))}</ol></div>;
}

function TimelineBlock({ block }: BlockProps) {
  const b = block as B;
  const items = (b.items || []) as Array<{ time: string; title: string; desc?: string; tone?: FieldTone }>;
  return <div className="art-field"><Head block={b} /><ol className="art-timeline">{items.map((x, i) => (
    <li className={tone(x.tone)} key={`${x.time}-${i}`}><span className="art-time">{x.time}</span><span className="art-dot" aria-hidden /><span><strong>{x.title}</strong>{x.desc ? <small>{x.desc}</small> : null}</span></li>
  ))}</ol></div>;
}

function TableBlock({ block }: BlockProps) {
  const b = block as B;
  const cols = (b.columns || []) as Array<{ key: string; label: string; align?: string }>;
  const rows = (b.rows || []) as Array<Record<string, string>>;
  return <div className="art-field"><Head block={b} /><div className="art-table-wrap"><table className="art-table"><thead><tr>{cols.map((c) => <th key={c.key} className={c.align === 'right' ? 'right' : ''}>{c.label}</th>)}</tr></thead><tbody>{rows.map((r, i) => <tr key={i}>{cols.map((c) => <td key={c.key} className={c.align === 'right' ? 'right' : ''}>{r[c.key] ?? ''}</td>)}</tr>)}</tbody></table></div></div>;
}

function BarChartBlock({ block }: BlockProps) {
  const b = block as B;
  const items = (b.items || []) as Array<{ label: string; value: number }>;
  const max = Math.max(1, ...items.map((x) => x.value));
  return <div className="art-field"><Head block={b} /><div className="art-bars">{items.map((x) => (
    <div className="art-bar-row" key={x.label}><span>{x.label}</span><span className="art-track"><span className="art-bar" style={{ width: `${(x.value / max) * 100}%` }} /></span><b>{x.value}{b.unit || ''}</b></div>
  ))}</div></div>;
}

function LineChartBlock({ block }: BlockProps) {
  const b = block as B;
  const points = (b.points || []) as Array<{ label: string; value: number }>;
  const W = 640; const H = 150; const pad = 16;
  const max = Math.max(1, ...points.map((p) => p.value));
  const min = Math.min(...points.map((p) => p.value), 0);
  const span = Math.max(1, max - min);
  const xs = points.map((_, i) => pad + (i * (W - pad * 2)) / Math.max(1, points.length - 1));
  const ys = points.map((p) => pad + (1 - (p.value - min) / span) * (H - pad * 2));
  const path = xs.map((x, i) => `${i ? 'L' : 'M'}${x},${ys[i]}`).join(' ');
  return <div className="art-field"><Head block={b} /><div className="art-line"><svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={String(b.title || '趋势')}><path className="art-line-area" d={`${path} L${xs[xs.length - 1]},${H - pad} L${xs[0]},${H - pad} Z`} /><path className="art-line-path" d={path} />{xs.map((x, i) => <circle key={i} cx={x} cy={ys[i]} r="3" />)}</svg><div className="art-line-labels">{points.map((p) => <span key={p.label}>{p.label}<b>{p.value}</b></span>)}</div></div>{b.caption ? <p className="art-caption">{String(b.caption)}</p> : null}</div>;
}

function DonutBlock({ block }: BlockProps) {
  const b = block as B;
  const items = (b.items || []) as Array<{ label: string; value: number; tone?: FieldTone }>;
  const total = items.reduce((n, x) => n + x.value, 0) || 1;
  const R = 52; const C = 2 * Math.PI * R;
  const colors: Record<string, string> = { neutral: '#4b515a', info: '#1f5f8b', success: '#2f6f5e', warn: '#8a6d3b', danger: '#8c6b6b' };
  let acc = 0;
  return <div className="art-field"><Head block={b} /><div className="art-donut"><svg viewBox="0 0 130 130" role="img" aria-label="字段占比"><circle cx="65" cy="65" r={R} className="art-donut-track" />{items.map((x) => { const len = (x.value / total) * C; const el = <circle key={x.label} cx="65" cy="65" r={R} fill="none" strokeWidth="13" stroke={colors[x.tone || 'neutral']} strokeDasharray={`${Math.max(0, len - 2)} ${C}`} strokeDashoffset={-acc} />; acc += len; return el; })}</svg><div className="art-legend">{items.map((x) => <span key={x.label}><i style={{ background: colors[x.tone || 'neutral'] }} />{x.label}<b>{x.value}</b></span>)}</div></div></div>;
}

function HeatmapBlock({ block }: BlockProps) {
  const b = block as B;
  const rows = (b.rowLabels || []) as string[];
  const cols = (b.colLabels || []) as string[];
  const values = (b.values || []) as number[][];
  return <div className="art-field"><Head block={b} /><div className="art-heat"><div className="art-heat-line" style={{ gridTemplateColumns: `88px repeat(${cols.length}, 1fr)` }}><span />{cols.map((c) => <span className="art-heat-col" key={c}>{c}</span>)}</div>{rows.map((r, ri) => <div className="art-heat-line" key={r} style={{ gridTemplateColumns: `88px repeat(${cols.length}, 1fr)` }}><span className="art-heat-row">{r}</span>{cols.map((c, ci) => { const v = Number(values[ri]?.[ci] ?? 0); return <span key={c} className="art-heat-cell" title={`${r} × ${c}：${v}`} style={{ background: `rgba(31,95,139,${0.04 + Math.max(0, Math.min(4, v)) * 0.15})` }}>{v}</span>; })}</div>)}</div></div>;
}

function CompareBlock({ block }: BlockProps) {
  const b = block as B;
  const sides = [b.left, b.right] as Array<{ title: string; tone?: FieldTone; items: string[] }>;
  return <div className="art-field"><Head block={b} /><div className="art-compare">{sides.map((s, i) => <div className={`art-compare-col ${tone(s.tone)}`} key={s.title}><strong>{s.title}</strong><ul>{s.items.map((x) => <li key={x}><i>{i ? '√' : '–'}</i>{x}</li>)}</ul></div>)}</div></div>;
}

function MatrixBlock({ block }: BlockProps) {
  const b = block as B;
  const points = (b.points || []) as Array<{ label: string; x: number; y: number; note?: string }>;
  return <div className="art-field"><Head block={b} /><div className="art-matrix"><span className="art-axis-y">{String(b.yLabel || '')}</span><div className="art-plot">{points.map((p) => <span className={`art-point${p.note ? ' on' : ''}`} key={p.label} style={{ left: `${p.x}%`, top: `${100 - p.y}%` }}><i />{p.label}{p.note ? <small>{p.note}</small> : null}</span>)}</div><span className="art-axis-x">{String(b.xLabel || '')}</span></div></div>;
}

function TabsBlock({ block }: BlockProps) {
  const b = block as B;
  const items = (b.items || []) as Array<{ label: string; title: string; body: string[]; code?: string }>;
  const [at, setAt] = useState(0);
  const base = useId().replace(/:/g, '');
  const cur = items[at] || items[0];
  if (!cur) return null;
  const focusTab = (next: number) => {
    const i = (next + items.length) % items.length;
    setAt(i);
    document.getElementById(`${base}-tab-${i}`)?.focus();
  };
  return <div className="art-field"><Head block={b} /><div className="art-tabs"><div className="art-tablist" role="tablist">{items.map((x, i) => <button key={x.label} id={`${base}-tab-${i}`} type="button" role="tab" aria-selected={i === at} aria-controls={`${base}-panel`} tabIndex={i === at ? 0 : -1} className={i === at ? 'on' : ''} onClick={() => setAt(i)} onKeyDown={(e) => { if (e.key === 'ArrowRight') { e.preventDefault(); focusTab(at + 1); } else if (e.key === 'ArrowLeft') { e.preventDefault(); focusTab(at - 1); } else if (e.key === 'Home') { e.preventDefault(); focusTab(0); } else if (e.key === 'End') { e.preventDefault(); focusTab(items.length - 1); } }}>{x.label}</button>)}</div><div className="art-tabpanel" role="tabpanel" id={`${base}-panel`} aria-labelledby={`${base}-tab-${at}`}><strong>{cur.title}</strong>{(cur.body || []).map((x) => <p key={x}>{x}</p>)}{cur.code ? <code>{cur.code}</code> : null}</div></div></div>;
}

function AccordionBlock({ block }: BlockProps) {
  const b = block as B;
  const items = (b.items || []) as Array<{ q: string; a: string }>;
  return <div className="art-field"><Head block={b} /><div className="art-accordion">{items.map((x, i) => <details key={x.q} open={i === 0}><summary>{x.q}</summary><p>{x.a}</p></details>)}</div></div>;
}

function CodeBlock({ block }: BlockProps) {
  const b = block as B;
  const [copied, setCopied] = useState(false);
  const code = String(b.code || '');
  const copy = async () => { try { await navigator.clipboard.writeText(code); setCopied(true); setTimeout(() => setCopied(false), 1200); } catch { setCopied(false); } };
  return <div className="art-field"><div className="art-code-head"><Head block={b} /><button type="button" className="art-mini" onClick={() => void copy()}>{copied ? '已复制' : '复制'}</button></div><pre className="art-code"><code>{code}</code></pre></div>;
}

function DiffBlock({ block }: BlockProps) {
  const b = block as B;
  const before = (b.before || []) as string[]; const after = (b.after || []) as string[];
  return <div className="art-field"><Head block={b} /><div className="art-diff">{([['before', before], ['after', after]] as const).map(([k, arr]) => <div className={`art-diff-col ${k}`} key={k}><span>{k === 'before' ? 'BEFORE' : 'AFTER'}</span>{(arr as string[]).map((x, i) => <p key={i}><i>{k === 'before' ? '−' : '+'}</i>{x}</p>)}</div>)}</div></div>;
}

function QuoteBlock({ block }: BlockProps) {
  const b = block as B;
  return <blockquote className="art-quote"><p>{String(b.text || '')}</p>{b.cite ? <cite>— {String(b.cite)}</cite> : null}</blockquote>;
}

function safeHref(href: string): string | null {
  try {
    const u = new URL(href);
    return ['http:', 'https:', 'mailto:'].includes(u.protocol) ? u.toString() : null;
  } catch { return null; }
}

function LinksBlock({ block }: BlockProps) {
  const b = block as B;
  const items = (b.items || []) as Array<{ title: string; href: string; desc?: string; tag?: string }>;
  return <div className="art-field"><Head block={b} /><div className="art-links">{items.map((x) => {
    const href = safeHref(x.href);
    const body = <><span>{x.title}{x.tag ? <em>{x.tag}</em> : null}</span>{x.desc ? <small>{x.desc}</small> : null}<code>{x.href.replace(/^https?:\/\//, '')}</code></>;
    return href
      ? <a key={x.href} href={href} target="_blank" rel="noreferrer">{body}</a>
      : <span className="art-link-blocked" key={x.href}>{body}</span>;
  })}</div></div>;
}

function FilesBlock({ block }: BlockProps) {
  const b = block as B;
  const items = (b.items || []) as Array<{ name: string; size: string; kind: string; note?: string }>;
  return <div className="art-field"><Head block={b} /><div className="art-files">{items.map((x) => <div key={x.name}><span className="art-file-kind">{x.kind}</span><span>{x.name}{x.note ? <small>{x.note}</small> : null}</span><code>{x.size}</code></div>)}</div></div>;
}

function TreeBlock({ block }: BlockProps) {
  const b = block as B;
  const root = b.root as { label: string; desc?: string; children?: any[] } | undefined;
  const render = (n: any, d: number): ReactNode => <li key={`${n.label}-${d}`}><div className="art-tree-row"><i /><strong>{n.label}</strong>{n.desc ? <span>{n.desc}</span> : null}</div>{n.children?.length ? <ul>{n.children.map((c: any) => render(c, d + 1))}</ul> : null}</li>;
  return root ? <div className="art-field"><Head block={b} /><ul className="art-tree">{render(root, 0)}</ul></div> : null;
}

function KanbanBlock({ block }: BlockProps) {
  const b = block as B;
  const cols = (b.columns || []) as Array<{ title: string; tone?: FieldTone; cards: Array<{ title: string; desc?: string; tag?: string }> }>;
  return <div className="art-field"><Head block={b} /><div className="art-kanban">{cols.map((col) => <div className={`art-kan-col ${tone(col.tone)}`} key={col.title}><div className="art-kan-head"><span>{col.title}</span><b>{col.cards.length}</b></div>{col.cards.map((c) => <div className="art-kan-card" key={c.title}><strong>{c.title}</strong>{c.desc ? <span>{c.desc}</span> : null}{c.tag ? <em>{c.tag}</em> : null}</div>)}</div>)}</div></div>;
}

function SwatchesBlock({ block }: BlockProps) {
  const b = block as B;
  const items = (b.items || []) as Array<{ name: string; value: string }>;
  const [copied, setCopied] = useState('');
  const copy = async (v: string) => { try { await navigator.clipboard.writeText(v); setCopied(v); setTimeout(() => setCopied(''), 1200); } catch { setCopied(''); } };
  return <div className="art-field"><Head block={b} /><div className="art-swatches">{items.map((x) => <button type="button" key={x.name} className="art-swatch" onClick={() => void copy(x.value)} title={`复制 ${x.value}`}><i style={{ background: x.value }} /><span>{x.name}</span><code>{copied === x.value ? '已复制' : x.value}</code></button>)}</div></div>;
}

function GaugeBlock({ block }: BlockProps) {
  const b = block as B;
  const value = Math.max(0, Math.min(100, Number(b.value) || 0));
  const C = Math.PI * 58;
  return <div className="art-field"><Head block={b} /><div className="art-gauge"><svg viewBox="0 0 160 96" role="img" aria-label={`${value}/100`}><path className="art-gauge-track" d="M22 80 A58 58 0 0 1 138 80" /><path className="art-gauge-fill" d="M22 80 A58 58 0 0 1 138 80" strokeDasharray={C} strokeDashoffset={C * (1 - value / 100)} /></svg><div className="art-gauge-value">{value}<small>/100</small></div><div className="art-caption">{String(b.label || '')}</div></div></div>;
}

function DividerBlock({ block }: BlockProps) { return <div className="art-divider"><span>{String((block as B).label || '')}</span></div>; }

function UnknownBlock({ block }: BlockProps) {
  const b = block as B;
  return <div className="art-unknown"><span>未渲染的 block type：<code>{b.type}</code></span>{b.text ? <p>{String(b.text)}</p> : null}</div>;
}

export const ARTIFACT_RENDERERS: Record<string, BlockRenderer> = {
  heading: HeadingBlock, lead: LeadBlock, text: TextBlock, callout: CalloutBlock,
  metrics: MetricsBlock, keyvalue: KeyValueBlock, badges: BadgesBlock, checklist: ChecklistBlock,
  progress: ProgressBlock, steps: StepsBlock, timeline: TimelineBlock, table: TableBlock,
  barchart: BarChartBlock, linechart: LineChartBlock, donut: DonutBlock, heatmap: HeatmapBlock,
  compare: CompareBlock, matrix: MatrixBlock, tabs: TabsBlock, accordion: AccordionBlock,
  code: CodeBlock, diff: DiffBlock, quote: QuoteBlock, links: LinksBlock, files: FilesBlock,
  tree: TreeBlock, kanban: KanbanBlock, swatches: SwatchesBlock, gauge: GaugeBlock, divider: DividerBlock,
};

class BlockBoundary extends Component<{ type: string; children: ReactNode }, { err: unknown }> {
  state = { err: null as unknown };
  static getDerivedStateFromError(err: unknown) { return { err }; }
  render() {
    if (this.state.err) {
      return <div className="art-block-error"><strong>这个字段渲染失败</strong><span>type: {this.props.type} · 其余字段不受影响</span></div>;
    }
    return this.props.children;
  }
}

export function ArtifactBlockView({ block, onPatch }: { block: ArtifactBlock; onPatch?: (patch: Record<string, unknown>) => void }) {
  const C = ARTIFACT_RENDERERS[block.type] || UnknownBlock;
  return <div className="art-block" data-block-type={block.type} id={block.id}><BlockBoundary type={block.type}><C block={block as B} onPatch={onPatch} /></BlockBoundary></div>;
}

export function blockCount(): number { return Object.keys(ARTIFACT_RENDERERS).length; }
