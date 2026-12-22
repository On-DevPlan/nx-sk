// quick 字段的入口：主页只露一张状态卡，真正的「左贴右答」工作台在 Peek（默认整页）。
//
// 与 grill / artifact 同一条产品纪律：条目页是一眼扫过的台账，「粘一段、要一句答案」
// 属于临时深读；卡片报「写了什么提示词 / 有多少条历史」，点开才进入工作台。
//
// 工作台的数据流（一屏两栏，参照用户给的翻译器截图）：
//   左栏：粘正文 + 提示词模板（可折叠，展开后能看到真正会发出去的全文）；
//   右栏：流式输出（SSE，边收边渲染；可停止 / 重试 / 复制 / 收进历史）。
// 完成一轮 = 把这一轮追加进值里的 turns，再经 ctx.onCommitField 落盘（与 grill 同一入口）。
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { QuickDoc } from '../../../../../shared/fields/types.ts';
import { parseQuick, quickSummary, renderPromptTemplate } from '../../../../../shared/fields/quick/index.ts';
import { peekDefault } from '../../peek/index.tsx';
import type { PeekMode } from '../../peek/index.tsx';
import { peekHash, useFieldPeek } from '../../peek/route.ts';
import { Icon } from '../../../asset/icon/index.tsx';
import type { ControlProps } from '../types.ts';
import QuickWorkbench from './panel/index.tsx';

/** 值的宽松读取：历史脏数据不该让面板白屏。 */
export function safeDoc(value: unknown): QuickDoc {
  try { return parseQuick(value); } catch { return parseQuick(null); }
}

/** 流式请求的默认地址（与后端 action 的 http 声明同一条；面板只走 HTTP）。 */
export const ASK_ENDPOINT = '/api/quick/ask';

export function QuickControl({ def, value, onChange, ctx }: ControlProps) {
  // Peek 子页开关走地址栏路由（`?entry=<id>&peek=<字段 key>`）：刷新后直达同一字段的 Peek 子页。
  const [open, setOpen] = useFieldPeek(String(def.key), ctx);
  const [mode, setMode] = useState<PeekMode>(() => peekDefault('quick', 'fullpage'));
  const [doc, setDoc] = useState<QuickDoc>(() => safeDoc(value));
  const lastValue = useRef<unknown>(value);

  useEffect(() => {
    if (value === lastValue.current) return;
    lastValue.current = value;
    setDoc(safeDoc(value));
  }, [value]);

  const emit = useCallback((next: QuickDoc) => {
    lastValue.current = next;
    setDoc(next);
    onChange(next);
  }, [onChange]);

  const commitField = typeof ctx?.onCommitField === 'function'
    ? ctx.onCommitField as (key: string, value: unknown) => Promise<boolean | undefined>
    : undefined;

  const entryId = typeof ctx?.entryId === 'string' ? ctx.entryId : '';
  const entryTitle = typeof ctx?.entryTitle === 'string' ? ctx.entryTitle : undefined;
  const newTabHref = entryId ? peekHash(entryId, String(def.key)) : undefined;
  const label = def.label && def.label !== def.key ? def.label : '快速响应';

  // 卡片上的一句话：提示词 + 历史条数；正在流式时给个明确的「生成中」。
  const summary = useMemo(() => {
    if (doc.status === 'streaming') return '生成中…';
    if (doc.status === 'error') return doc.error ? `失败：${doc.error.slice(0, 30)}` : '上次失败';
    if (doc.output.trim()) return doc.output.trim().replace(/\s+/g, ' ').slice(0, 48);
    return quickSummary(doc);
  }, [doc]);
  const empty = !doc.prompt.trim() && !doc.input.trim() && !doc.output.trim() && doc.turns.length === 0;

  // 预览「真正会发出去的提示词」：模板 + 当前输入渲染后的全文（只给悬浮看，不占版面）。
  const promptPreview = useMemo(
    () => (doc.input.trim() ? renderPromptTemplate(doc.prompt, doc.input) : doc.prompt),
    [doc.prompt, doc.input],
  );

  return (
    <div className="quick-field">
      <button
        type="button"
        className={`quick-chip${doc.status === 'streaming' ? ' busy' : ''}${doc.status === 'error' ? ' bad' : ''}`}
        onClick={() => setOpen(true)}
        aria-expanded={open}
        title={promptPreview ? `提示词：${promptPreview.slice(0, 300)}` : '打开快速响应工作台'}
      >
        <span className="quick-chip-icon" aria-hidden><Icon name="swap" size="sm" /></span>
        <span className="quick-chip-text">
          <strong className="nowrap">{label}</strong>
          <small className="nowrap">{empty ? '还没有内容' : summary}</small>
        </span>
        <span className="quick-chip-count">{doc.turns.length ? `${doc.turns.length} 轮` : '空'}</span>
        <span className="quick-chip-go" aria-hidden><Icon name="arrow-right" size="sm" /></span>
      </button>
      {open ? (
        <QuickWorkbench
          label={label}
          entryTitle={entryTitle}
          entryId={entryId || undefined}
          defKey={String(def.key)}
          doc={doc}
          onDoc={emit}
          onCommit={commitField ? (key: string, next: unknown) => commitField(key, next) : undefined}
          mode={mode}
          onMode={setMode}
          onClose={() => setOpen(false)}
          newTabHref={newTabHref}
        />
      ) : null}
    </div>
  );
}
