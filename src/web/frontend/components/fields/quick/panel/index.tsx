// quick 工作台（Peek 内的正文）：左边粘正文，右边流式出答案。
//
// 三个「不要」：
//   · 不要用 api()：那个统一客户端 30s 就 abort，而模型回答经常要更久；SSE 必须自己读流。
//   · 不要在流式过程中每次 delta 都 onChange：那会把整条条目每几十毫秒写一次草稿。
//     只在「完成 / 出错 / 停止」时把最终值交给上层（草稿由本组件内部累积）。
//   · 不要把历史塞进第二张表：历史就是值里的 turns，导出 / 搬库 / 看历史只有一份真相。
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { QuickDoc, QuickTurn } from '../../../../../../shared/fields/types.ts';
import {
  hasInputPlaceholder, makeTurn, parseQuick, renderPromptTemplate,
} from '../../../../../../shared/fields/quick/index.ts';
import { copyText } from '../../../ui/index.tsx';
import { Icon } from '../../../../asset/icon/index.tsx';
import { Peek } from '../../../peek/index.tsx';
import type { PeekMode } from '../../../peek/index.tsx';
import { ASK_ENDPOINT } from '../index.tsx';
import QuickHistory from './history.tsx';
import { useQuickLayout } from './useQuickLayout.ts';

/** SSE 帧（后端 `serveAsk` 写的形状）。 */
type Frame =
  | { type: 'meta'; prompt: string; hasPlaceholder: boolean; provider?: string; model?: string }
  | { type: 'delta'; text: string }
  | { type: 'done'; text: string }
  | { type: 'error'; reason: string; message: string };

interface WorkbenchProps {
  label: string;
  entryTitle?: string;
  /** 任务 #141：Peek 边框的「定位复制 / 业务场景复制」按钮要的条目 id。 */
  entryId?: string;
  defKey: string;
  doc: QuickDoc;
  onDoc: (next: QuickDoc) => void;
  /** 立即落盘（有就点「收进历史」时用；没有就只改草稿）。 */
  onCommit?: (key: string, next: unknown) => Promise<boolean | undefined>;
  mode: PeekMode;
  onMode: (mode: PeekMode) => void;
  onClose: () => void;
  newTabHref?: string;
}

function nowIso() {
  return new Date().toISOString();
}

function errText(e: unknown): string {
  return (e as Error)?.message || String(e);
}

export default function QuickWorkbench({
  label, entryTitle, entryId, defKey, doc, onDoc, onCommit, mode, onMode, onClose, newTabHref,
}: WorkbenchProps) {
  const [input, setInput] = useState(doc.input);
  const [output, setOutput] = useState(doc.output);
  const [prompt, setPrompt] = useState(doc.prompt);
  const [status, setStatus] = useState<QuickDoc['status']>(doc.status);
  const [error, setError] = useState(doc.error || '');
  const [showPrompt, setShowPrompt] = useState(!doc.prompt.trim());
  const [notice, setNotice] = useState('');
  /** 用户评审 N20：这一轮自动落盘成功后的 turn id（状态「已存为第 N 轮 · 查看」据此生成）。 */
  const [savedTurnId, setSavedTurnId] = useState<string | null>(null);
  /** 「· 查看」跳到下方历史：展开并滚到这一轮（tick 让同一条也能再次触发）。 */
  const [focusTurn, setFocusTurn] = useState<{ id: string; tick: number } | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const outRef = useRef<HTMLDivElement>(null);
  const workRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const streaming = status === 'streaming';

  // 版面：两栏的分界 / 历史区的高度都能拖着改（任务 #111 的「拽线」）。
  const { layout, dragging, startColumnDrag, startRowDrag, setCollapsed } = useQuickLayout(defKey, workRef);

  /** 把改过的 turns 交出去：先改草稿，再走同一条落盘链（与「完成一轮」同一入口）。 */
  const applyTurns = useCallback((turns: QuickTurn[]) => {
    const base = parseQuick(doc);
    const next = parseQuick({ ...base, turns, updatedAt: nowIso() }) as QuickDoc;
    onDoc(next);
    if (onCommit) void onCommit(defKey, next);
  }, [doc, onDoc, onCommit, defKey]);

  // 面板关闭 / 组件卸载时把正在跑的请求停掉：否则关掉工作台后它还在后台烧 token。
  useEffect(() => () => { abortRef.current?.abort(); }, []);

  // 输出跟随滚动到底（用户往上翻看时不打扰：只在接近底部时自动跟）。
  useEffect(() => {
    const el = outRef.current;
    if (!el || !streaming) return;
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    if (nearBottom) el.scrollTop = el.scrollHeight;
  }, [output, streaming]);

  const rendered = useMemo(() => renderPromptTemplate(prompt, input), [prompt, input]);
  const withPlaceholder = hasInputPlaceholder(prompt);
  const canRun = !!input.trim() && !streaming;

  /** 把「当前这一轮」收成值。完成时才调；流式中途不落盘。 */
  const buildDoc = useCallback((turn: QuickTurn | null, nextStatus: QuickDoc['status'], nextOutput: string, nextError: string, inputText: string): QuickDoc => {
    const base = parseQuick(doc);
    const turns = turn ? [...base.turns, turn].slice(-100) : base.turns;
    // 交给上层之前先过一遍 parseQuick：**与服务端归一（coerce）同一份形状**。
    // 不然面板手里这份与服务端存的那份键序不同，脏值比较会一直判「有改动」，
    // 自动保存就成了 endless 的 PATCH 链（任务 #110）。
    return parseQuick({
      ...base,
      prompt,
      input: inputText,
      output: nextOutput,
      status: nextStatus,
      turns,
      ...(nextError ? { error: nextError } : { error: undefined }),
      updatedAt: nowIso(),
    }) as QuickDoc;
  }, [doc, prompt]);

  const finishTurn = useCallback((text: string, nextStatus: 'done' | 'error', nextError: string, conn?: { provider?: string; model?: string }, inputText = input) => {
    const turn = makeTurn({
      input: inputText,
      output: text,
      status: nextStatus,
      prompt: rendered,
      startedAt: nowIso(),
      finishedAt: nowIso(),
      ...(conn?.provider ? { provider: conn.provider } : {}),
      ...(conn?.model ? { model: conn.model } : {}),
      ...(nextError ? { error: nextError } : {}),
    });
    const next = buildDoc(turn, nextStatus, text, nextError, inputText);
    onDoc(next);
    // 「右边完成 = 一轮完整输出」：完成即落盘，不等用户再点保存。
    // 失败也落盘（历史里保留错误，用户回头能看出哪一轮没成）。
    if (onCommit) {
      void onCommit(defKey, next).then((ok) => { if (ok) setSavedTurnId(turn.id); }).catch(() => { /* 落盘失败留给上层 toast */ });
    }
  }, [input, rendered, buildDoc, onDoc, onCommit, defKey]);

  const run = useCallback(async (textOverride?: string) => {
    const text = textOverride ?? input;
    if (!text.trim() || streaming) return;
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setStatus('streaming');
    setError('');
    setNotice('');
    setSavedTurnId(null);
    setOutput('');
    let acc = '';
    try {
      const res = await fetch(ASK_ENDPOINT, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ input: text, prompt }),
        signal: ctrl.signal,
      });
      if (!res.ok || !res.body) {
        // 流还没开始就失败（参数错 / 服务端 500）：后端此时会回 JSON 错误。
        let msg = `HTTP ${res.status}`;
        try { const j = await res.json(); if (j && j.error) msg = j.error; } catch { /* 非 JSON 错误体 */ }
        throw new Error(msg);
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let doneText = '';
      let conn: { provider?: string; model?: string } | undefined;
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        // SSE 帧以空行分隔；半帧留在 buffer 里等下一次。
        let idx = buffer.indexOf('\n\n');
        while (idx >= 0) {
          const raw = buffer.slice(0, idx);
          buffer = buffer.slice(idx + 2);
          idx = buffer.indexOf('\n\n');
          const line = raw.split('\n').find((l) => l.startsWith('data:'));
          if (!line) continue;
          const payload = line.slice(5).trim();
          if (payload === '[DONE]') continue;
          let frame: Frame;
          try { frame = JSON.parse(payload) as Frame; } catch { continue; }
          if (frame.type === 'meta') { conn = { provider: frame.provider, model: frame.model }; }
          else if (frame.type === 'delta') { acc += frame.text; setOutput(acc); }
          else if (frame.type === 'done') { doneText = frame.text || acc; }
          else if (frame.type === 'error') {
            setStatus('error');
            setError(frame.message);
            finishTurn(acc, 'error', frame.message, conn, text);
            return;
          }
        }
      }
      const finalText = doneText || acc;
      setOutput(finalText);
      setStatus('done');
      finishTurn(finalText, 'done', '', conn, text);
    } catch (e) {
      if ((e as Error)?.name === 'AbortError') {
        setStatus('idle');
        setNotice('已停止；这一轮没有收进历史');
        return;
      }
      setStatus('error');
      setError(errText(e));
      finishTurn(acc, 'error', errText(e), undefined, text);
    } finally {
      abortRef.current = null;
    }
  }, [input, prompt, streaming, finishTurn]);

  const stop = () => { abortRef.current?.abort(); };

  /**
   * 用户评审 N20：手动留档改名「固定为版本 / 取消固定」，与自动记入历史**不同名**。
   * 自动落盘已经成功 → 只给这一轮打/摘 pinned 标记（不再重复追加一条）；
   * 当前输出还没落盘（失败 / 无 onCommit）→ 才补存成一轮并固定。
   */
  const pinVersion = async () => {
    if (!output.trim() || streaming) return;
    const base = parseQuick(doc);
    const hit = savedTurnId ? base.turns.find((t) => t.id === savedTurnId) : undefined;
    if (hit) {
      const nextPinned = !hit.pinned;
      const turns = base.turns.map((t) => {
        if (t.id !== hit.id) return t;
        if (!nextPinned) return { ...t, pinned: false };
        return { ...t, pinned: true };
      });
      const next = parseQuick({ ...base, turns, updatedAt: nowIso() }) as QuickDoc;
      onDoc(next);
      if (onCommit) {
        const ok = await onCommit(defKey, next);
        if (!ok) { setNotice('固定失败：条目未改动'); return; }
      }
      const n = base.turns.findIndex((t) => t.id === hit.id) + 1;
      setNotice(nextPinned ? `已固定为版本（第 ${n} 轮）` : '已取消固定');
      return;
    }
    const turn = makeTurn({ input, output, status: 'done', prompt: rendered, finishedAt: nowIso(), pinned: true });
    const next = buildDoc(turn, 'done', output, '', input);
    onDoc(next);
    if (onCommit) {
      const ok = await onCommit(defKey, next);
      if (!ok) { setNotice('固定失败：条目未改动'); return; }
    }
    setSavedTurnId(turn.id);
    setNotice(`已固定为版本（第 ${next.turns.length} 轮）`);
  };

  /** 「已存为第 N 轮 · 查看」：展开历史区并滚到这一轮（QuickHistory 会顺手展开全文）。 */
  const revealSaved = () => {
    if (!savedTurnId) return;
    setCollapsed(false);
    setFocusTurn((prev) => ({ id: savedTurnId, tick: (prev?.tick || 0) + 1 }));
  };

  const copy = async () => {
    const ok = await copyText(output);
    setNotice(ok ? '已复制结果' : '复制失败：浏览器拒绝了剪贴板访问');
  };

  const loadTurn = (t: QuickTurn) => {
    setSavedTurnId(null);
    setInput(t.input);
    setOutput(t.output);
    setPrompt(t.prompt ?? prompt);
    setStatus(t.status === 'error' ? 'error' : 'done');
    setError(t.error || '');
    setNotice(`已载入第 ${doc.turns.findIndex((x) => x.id === t.id) + 1} 轮（再点生成会覆盖右侧）`);
  };

  const clear = () => {
    setSavedTurnId(null);
    setInput('');
    setOutput('');
    setStatus('idle');
    setError('');
    setNotice('');
  };

  /** 对调两栏：把右边结果放回左边当输入（改一改再生成是常见动作）。流式中禁用。 */
  const swap = () => {
    if (streaming) return;
    setSavedTurnId(null);
    const nextInput = output;
    const nextOutput = input;
    setInput(nextInput);
    setOutput(nextOutput);
    setStatus(nextOutput.trim() ? 'done' : 'idle');
    setError('');
    setNotice('已对调左右两栏');
  };

  /** 新一轮：清掉右边这一轮的输出，光标回到左栏（历史里的「＋ 新一轮」）。 */
  const newTurn = () => {
    setSavedTurnId(null);
    setOutput('');
    setStatus('idle');
    setError('');
    setNotice('');
    inputRef.current?.focus();
  };

  // 历史在值里是**从旧到新**，显示时最新的在上面（与之前一致）。
  // 拖拽换序发生在「显示顺序」里，落盘前再翻回「从旧到新」。
  const displayTurns = useMemo(() => [...doc.turns].reverse(), [doc.turns]);
  const savedIdx = savedTurnId ? doc.turns.findIndex((t) => t.id === savedTurnId) : -1;
  const savedTurn = savedIdx >= 0 ? doc.turns[savedIdx] : null;
  const isPinned = savedTurn?.pinned === true;
  const footHint = status === 'done' && output
    ? '这一轮已完成，尚未记入历史'
    : (streaming ? '生成中…完成后自动记入历史' : '完成后自动记入历史');

  return (
    <Peek
      ariaLabel={label}
      title={label}
      entryTitle={entryTitle}
      subtitle="快速响应"
      history={{ count: doc.turns.length, onClick: () => { setCollapsed(false); } }}
      fieldCopy={entryId
        ? { def: { key: defKey, label, type: 'quick' } as any, entryId, entryTitle, value: doc }
        : undefined}
      mode={mode}
      onMode={onMode}
      onClose={onClose}
      className="quick-peek"
      persistKey="quick"
      defaultMode="fullpage"
      newTabHref={newTabHref}
    >
      <div
        className={`quick-work${dragging === 'column' ? ' dragging' : ''}`}
        ref={workRef}
        style={{ '--quick-split': `${layout.split}%` } as React.CSSProperties}
      >
        {/* 用户评审 N23：左栏的动作全收在底栏一条动作条里（提示词模板 ▾ ｜ 637 字 … 清空）。 */}
        <div className="quick-pane quick-pane-in">
          <div className="quick-pane-head">
            <span className="quick-pane-title">输入</span>
          </div>
          <textarea
            className="quick-input"
            ref={inputRef}
            value={input}
            placeholder="把要处理的文字粘在这里（左贴右答）…"
            spellCheck={false}
            onChange={(e) => setInput(e.target.value)}
            onPaste={(e) => {
              // 任务 #107：粘一段就自动生成——贴完不必再点按钮（用户口径「ctrl c 就自动触发」）。
              // 只接管**纯文本**粘贴（带文件的粘贴交给默认行为）；用剪贴板文本作为这一轮的输入，
              // 避免受控 state 还没更新就发请求。streaming 时 pasteGuard 拦住重复触发。
              const text = e.clipboardData?.getData('text');
              if (!text || !text.trim() || streaming) return;
              e.preventDefault();
              setInput(text);
              void run(text);
            }}
            onKeyDown={(e) => {
              // Ctrl/Cmd+Enter = 生成：与多数编辑器一致，不抢回车（粘多行时还要换行）。
              if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); void run(); }
            }}
          />
          <div className="quick-pane-foot quick-foot-in">
            <button
              type="button"
              className="btn small quick-prompt-toggle"
              onClick={() => setShowPrompt((v) => !v)}
              aria-expanded={showPrompt}
              title={withPlaceholder ? '模板含 {{input}} 占位符' : '模板没写占位符：正文会接在后面'}
            >
              提示词模板
              <span className={`quick-caret${showPrompt ? ' open' : ''}`} aria-hidden>▾</span>
            </button>
            <span className="quick-foot-sep" aria-hidden>｜</span>
            <span className="quick-count">{input.length} 字</span>
            <span className="grow" />
            <button type="button" className="btn small ghost quick-clear-btn" onClick={clear} disabled={streaming}>清空</button>
          </div>
          {showPrompt ? (
            <div className="quick-prompt">
              <div className="quick-prompt-head">
                <span className="quick-pane-title">提示词模板</span>
                <span className="quick-hint">
                  {withPlaceholder ? '模板含 {{input}} 占位符' : '模板没写占位符：正文会接在后面'}
                </span>
              </div>
              <textarea
                className="quick-prompt-input"
                value={prompt}
                placeholder="写提示词模板，例如：把下面这段翻译成英文，只给译文。&#10;用 {{input}} 表示正文要插在哪里；不写占位符时正文接在模板后面。"
                spellCheck={false}
                onChange={(e) => setPrompt(e.target.value)}
              />
              <details className="quick-preview">
                <summary>看真正会发出去的全文</summary>
                <pre>{rendered || '（空）'}</pre>
              </details>
            </div>
          ) : null}
        </div>

        {/* 两栏之间的拽线：拖着改两栏宽度（任务 #111：不同面板要能拽）。 */}
        <div
          className="quick-vsplit"
          role="separator"
          aria-orientation="vertical"
          title="拖动改两栏宽度"
          onPointerDown={startColumnDrag}
        >
          <Icon name="grip" size="sm" />
        </div>

        {/* 两栏之间的对调按钮（参照翻译器截图）：把结果放回输入，改一改再生成。 */}
        <div className="quick-swap-wrap">
          <button
            type="button"
            className="quick-swap"
            onClick={swap}
            disabled={streaming || (!input && !output)}
            title="对调左右两栏（把结果放回输入）"
            aria-label="对调左右两栏"
          >
            <Icon name="swap" size="sm" />
          </button>
        </div>

        {/* 用户评审 N20 / N23：右栏头只留标题与流式控件（停止 / 复制）；
            底部一条动作条：「状态（已存为第 N 轮 · 查看）… 固定为版本 ｜ 再生成一次（主按钮）」。 */}
        <div className="quick-pane quick-pane-out">
          <div className="quick-pane-head">
            <span className="quick-pane-title">输出</span>
            {streaming ? <span className="quick-live">生成中…</span> : null}
            <span className="grow" />
            {streaming ? (
              <button type="button" className="btn small ghost" onClick={stop}>停止</button>
            ) : (
              <button
                type="button"
                className="btn small ghost icon-btn"
                onClick={() => void copy()}
                disabled={!output}
                title="复制结果"
                aria-label="复制结果"
              >
                <Icon name="copy" size="sm" />
              </button>
            )}
          </div>
          <div className={`quick-output${status === 'error' ? ' bad' : ''}`} ref={outRef}>
            {output ? <pre>{output}</pre> : (
              <div className="quick-empty">
                {status === 'error' ? null : <span>{streaming ? '等待第一段…' : '右侧会在这里流式出现答案'}</span>}
              </div>
            )}
            {error ? <div className="quick-error">{error}</div> : null}
          </div>
          <div className="quick-pane-foot quick-foot-out">
            {notice ? (
              <span className="quick-hint quick-foot-hint">{notice}</span>
            ) : savedTurnId && savedTurn ? (
              <button
                type="button"
                className="quick-saved-link"
                onClick={revealSaved}
                title="在下方历史里展开并查看这一轮"
              >
                已存为第 {savedIdx + 1} 轮 · 查看
              </button>
            ) : (
              <span className="quick-hint quick-foot-hint">{footHint}</span>
            )}
            <span className="grow" />
            <button
              type="button"
              className="btn small ghost quick-pin-btn"
              onClick={() => void pinVersion()}
              disabled={streaming || !output}
              aria-pressed={isPinned}
              title={isPinned ? '取消固定这个版本' : '把这一轮固定为版本（与自动记入历史区分，不重复追加）'}
            >
              {isPinned ? '已固定' : '固定为版本'}
            </button>
            <span className="quick-foot-sep" aria-hidden>｜</span>
            <button type="button" className="btn small quick-run-btn" onClick={() => void run()} disabled={!canRun}>
              {status === 'done' ? '再生成一次' : '生成'}
            </button>
          </div>
        </div>
      </div>

      {/* 历史区上沿的拽线：拖着改历史区高度。 */}
      <div
        className={`quick-hsplit${dragging === 'row' ? ' dragging' : ''}`}
        role="separator"
        aria-orientation="horizontal"
        title="拖动改历史区高度"
        onPointerDown={startRowDrag}
      >
        <Icon name="grip" size="sm" />
      </div>

      <div className="quick-history" style={{ height: layout.collapsed ? 'auto' : `${layout.historyH}px` }}>
        <div className="quick-history-head">
          <span className="quick-pane-title">历史</span>
          <span className="quick-hint">共 {doc.turns.length} 轮</span>
          <span className="grow" />
          <button
            type="button"
            className="btn small ghost"
            onClick={() => setCollapsed(!layout.collapsed)}
            aria-expanded={!layout.collapsed}
          >
            {layout.collapsed ? '展开' : '收起'}
          </button>
        </div>
        {layout.collapsed ? null : (
          <QuickHistory
            turns={displayTurns}
            onLoad={loadTurn}
            onTurnsChange={(next) => applyTurns([...next].reverse())}
            onNewTurn={newTurn}
            focus={focusTurn}
          />
        )}
      </div>
    </Peek>
  );
}
