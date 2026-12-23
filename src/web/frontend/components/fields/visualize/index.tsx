// visualize 字段：主页只露一张摘要卡，卡片本身在 Peek 的沙箱 iframe 里跑。
//
// 与 artifact 同一条产品纪律（条目页是一眼扫过的台账，可视化属于「临时深读」），
// 但渲染机制完全相反：artifact 是固定 renderer 渲染结构化 JSON，
// visualize 是**模型写的一段 HTML/CSS/JS 在沙箱里执行**（见 ./runtime.ts 与 ./sandbox.ts）。
import { useEffect, useRef, useState } from 'react';
import type { VisualizeDoc } from '../../../../../shared/fields/types.ts';
import { parseVisualize, visualizeHasContent, visualizeHasScript } from '../../../../../shared/fields/visualize/index.ts';
import { peekDefault } from '../../peek/index.tsx';
import type { PeekMode } from '../../peek/index.tsx';
import { Peek } from '../../peek/index.tsx';
import { peekHash, useFieldPeek } from '../../peek/route.ts';
import { DEMO_VISUALIZE } from './demo.ts';
import { useVisualizeSandbox } from './sandbox.ts';
import type { ControlProps } from '../types.ts';

function safeDoc(value: unknown): VisualizeDoc {
  try { return parseVisualize(value); } catch { return parseVisualize(null); }
}

export function VisualizeControl({ def, value, onChange, ctx }: ControlProps) {
  const [open, setOpen] = useFieldPeek(String(def.key), ctx);
  const [mode, setMode] = useState<PeekMode>(() => peekDefault('visualize', 'side'));
  const [doc, setDoc] = useState<VisualizeDoc>(() => safeDoc(value));
  const lastValue = useRef<unknown>(value);
  const [note, setNote] = useState('');

  useEffect(() => {
    if (value === lastValue.current) return;
    lastValue.current = value;
    setDoc(safeDoc(value));
  }, [value]);

  const hasContent = visualizeHasContent(doc);
  const label = def.label && def.label !== def.key ? def.label : (doc.title || '可视化卡片');
  const entryId = typeof ctx?.entryId === 'string' ? ctx.entryId : '';
  const entryTitle = typeof ctx?.entryTitle === 'string' ? ctx.entryTitle : undefined;

  const patch = (next: Partial<VisualizeDoc>) => {
    const merged = { ...doc, ...next } as VisualizeDoc;
    lastValue.current = merged;
    setDoc(merged);
    onChange(merged);
  };

  const sandbox = useVisualizeSandbox({
    html: doc.html,
    title: doc.title || label,
    state: doc.state,
    onState: (next) => patch({ state: next }),
    onMessage: (prompt) => setNote(`卡片请求交回一句话：${prompt}`),
  });

  const loadDemo = () => {
    lastValue.current = DEMO_VISUALIZE;
    setDoc(DEMO_VISUALIZE);
    onChange(DEMO_VISUALIZE);
    setOpen(true);
  };

  const copyText = async (text: string, flag: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setNote(flag);
    } catch {
      setNote('复制失败：剪贴板不可用');
    }
    window.setTimeout(() => setNote(''), 1800);
  };

  const exportSvg = async () => {
    const svg = await sandbox.exportSvg();
    if (!svg) {
      setNote('这张卡里没有可导出的 SVG');
      window.setTimeout(() => setNote(''), 1800);
      return;
    }
    const blob = new Blob([svg], { type: 'image/svg+xml' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(doc.title || 'card').replace(/[\\/:*?"<>|]/g, '_')}.svg`;
    a.click();
    URL.revokeObjectURL(url);
    setNote('SVG 已导出');
    window.setTimeout(() => setNote(''), 1800);
  };

  if (!hasContent && !open) {
    return (
      <div className="viz-empty">
        <span className="viz-empty-icon" aria-hidden>◇</span>
        <span>还没有卡片内容。可以由 agent 写入，或先载入一份示例。</span>
        <button type="button" className="btn small" onClick={loadDemo}>载入示例卡片</button>
      </div>
    );
  }

  const ready = sandbox.ready;
  const statusLine = !ready
    ? '正在装载沙箱…'
    : ready.status === 'error'
      ? `卡片脚本报错：${ready.firstError?.message ?? '未知错误'}`
      : ready.status === 'blank'
        ? '卡片是空的：片段里没有可见内容'
        : ready.cspBlocked
          ? `卡片就绪，但有 ${ready.cspBlocked} 处被 CSP 拦下（外链资源加载不到）`
          : '';

  return (
    <div className="viz-field-root">
      <button type="button" className="viz-chip" onClick={() => setOpen(true)} aria-expanded={open} title={`打开「${label}」`}>
        <span className="viz-chip-icon" aria-hidden>◇</span>
        <span className="viz-chip-text">
          <strong>{doc.title || label}</strong>
          {doc.summary ? <small>{doc.summary}</small> : null}
          <em>
            可视化卡片 · {doc.html.length} 字符
            {visualizeHasScript(doc.html) ? ' · 含脚本' : ''}
            {ctx?.doc ? '' : ' · 点击打开 Peek'}
          </em>
        </span>
        <span className="viz-chip-go" aria-hidden>→</span>
      </button>

      {open ? (
        <Peek
          ariaLabel={label}
          title={doc.title || label}
          subtitle={doc.summary || '可视化卡片'}
          meta={<span className="viz-meta-count">{doc.html.length} 字符</span>}
          fieldCopy={entryId
            ? { def: { key: String(def.key), label, type: 'visualize' } as any, entryId, entryTitle, value: doc }
            : undefined}
          mode={mode}
          onMode={setMode}
          onClose={() => setOpen(false)}
          className="viz-peek"
          persistKey="visualize"
          sideWeight={68}
          defaultMode="side"
          newTabHref={entryId ? peekHash(entryId, String(def.key)) : undefined}
        >
          <div className="viz-peek-body">
            <div className="viz-frame-wrap">
              {sandbox.chartJsPending ? (
                <div className="viz-frame-loading">正在装载图表库…</div>
              ) : (
                <iframe
                  ref={sandbox.frameRef}
                  className="viz-frame"
                  title={label}
                  sandbox="allow-scripts"
                  referrerPolicy="no-referrer"
                  srcDoc={sandbox.srcDoc}
                  onLoad={sandbox.connect}
                  style={{ height: sandbox.height ? sandbox.height + 8 : 240 }}
                />
              )}
            </div>
            <div className="viz-status" aria-live="polite">{statusLine}</div>
            {note ? <div className="viz-status" aria-live="polite">{note}</div> : null}
          </div>
          <div className="viz-peek-foot">
            <span className="viz-foot-info">visualize · 沙箱运行 · 片段 {doc.html.length} 字符</span>
            <button type="button" className="btn small ghost" onClick={() => void copyText(doc.html, '已复制卡片片段')}>复制片段</button>
            <button type="button" className="btn small ghost" onClick={() => void exportSvg()}>导出 SVG</button>
            <button type="button" className="btn small ghost" onClick={() => void copyText(JSON.stringify(doc, null, 2), '已复制卡片 JSON')}>复制 JSON</button>
          </div>
        </Peek>
      ) : null}
    </div>
  );
}
