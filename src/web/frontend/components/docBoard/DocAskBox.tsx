// 文档模式的「空格提问」输入框（任务 #218，Notion AI 式）：
//
// 在文档视图里，内置「原始资料」（source）字段不再显示成块；在任一空文字块行首敲一次空格，
// 就在该块下方弹出这个会话框。输入问题回车 → 追加成 source 里的一条待领取任务
// （任务文本带「第 N 行附近」的位置信息，见 shared/docLinks.ts 的 buildDocAskTask）。
// 在 DSH 面板里（?embed=dsh）回车会同时把这条任务连同 source 业务场景直接发给 DSH。
import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import { DeepSeekLogo, Icon } from '../../asset/icon/index.tsx';

export interface DocAskBoxProps {
  /** 1 起始的行号（触发处的文档块顺序）。 */
  line: number;
  total: number;
  /** 当前是否在 DSH 面板里（决定按钮文案与回车后的去向）。 */
  dsh: boolean;
  onSubmit: (question: string) => Promise<string | null | undefined> | string | null | undefined;
  onClose: () => void;
}

export default function DocAskBox({ line, total, dsh, onSubmit, onClose }: DocAskBoxProps) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [ack, setAck] = useState('');
  const ref = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    ref.current?.focus({ preventScroll: true });
  }, []);

  const send = async () => {
    const question = text.trim();
    if (!question || busy) return;
    setBusy(true);
    try {
      const res = await onSubmit(question);
      if (res) {
        setText('');
        setAck(String(res));
      }
    } finally {
      setBusy(false);
    }
  };

  const onKeyDown = (e: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.nativeEvent as KeyboardEvent).isComposing || e.keyCode === 229) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onClose();
      return;
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void send();
    }
  };

  return (
    <div className="doc-ask-box" data-doc-ask="1" data-doc-ask-line={line}>
      <div className="doc-ask-head">
        <span className="doc-ask-title">问 AI · 第 {line} 行 / 共 {total} 行附近</span>
        <span className="doc-ask-hint">
          {dsh ? '回车记进原始资料并交给 DSH' : '回车记进原始资料袋（source）'} · Esc 关闭
        </span>
        <span className="grow" />
        <button type="button" className="doc-ask-close" title="关闭提问框" aria-label="关闭提问框" onClick={onClose}>
          <Icon name="x" size="sm" />
        </button>
      </div>
      <div className="doc-ask-row">
        <textarea
          ref={ref}
          className="doc-ask-input"
          value={text}
          rows={1}
          spellCheck={false}
          placeholder="问点什么？例如：这一段接下来该怎么写？"
          aria-label="文档提问"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKeyDown}
        />
        <button
          type="button"
          className={`doc-ask-send${dsh ? ' is-dsh' : ''}`}
          data-dsh-send={dsh ? 'doc-ask' : undefined}
          disabled={busy || !text.trim()}
          title={dsh ? '记进原始资料并交给 DSH 执行' : '记进原始资料袋（待领取任务）'}
          aria-label={dsh ? '发送并交给 DSH' : '发送到原始资料袋'}
          onClick={() => void send()}
        >
          {dsh ? <DeepSeekLogo /> : <Icon name="send" size="sm" />}
        </button>
      </div>
      {ack ? <div className="doc-ask-ack" role="status">{ack}</div> : null}
    </div>
  );
}
