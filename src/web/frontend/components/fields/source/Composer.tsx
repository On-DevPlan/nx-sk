// source 字段的**第一层显示**：一台「发送消息」式的命令输入框（任务 #115）。
//
// 用户口径：「复刻这个输入框，具体功能可以不要，但是整体的这种输入框的呼吸感可以迁移；
// 这个是作为 source field 的第一层显示呀，peek 页面还是需要保留 存储各种信息」。
//
// 所以它长在 source 字段里（不是条目顶部另起一条），是袋子的**入口层**：
//   · 大圆角、留白足、聚焦时整块亮起主题色浅阴影（呼吸感来自留白与过渡，不靠渐变/色块）；
//   · 回车 = 把命令原文推进袋子（状态待领取），**不自动执行**；
//   · 底部一行工具栏：资料袋（点开 Peek）、条数 / 待领取、展开就地清单、发送。
//
// 任务 #116（验收反馈「完全是混乱的，而且小字太多了」）：
//   · 原来输入框下面还挂着一条独立的「资料袋 · N 条」入口行，与本工具栏的 ＋ / ▾ / 空
//     重复成三套入口、三层「空」提示——现在**只剩这一台输入框**：资料袋的入口就是
//     工具栏左侧那颗文字按钮，就地清单由它右边的箭头管，不再有第二行。
//   · 占位文案收短（原来把一整条 CLI 示例塞在输入框里）；空袋不显示任何说明句。
import { useLayoutEffect, useRef, useState } from 'react';
import type { Ref } from 'react';
import { Icon } from '../../../asset/icon/index.tsx';
import { normalizeCommandInput } from '../../../../../shared/fields/source/command.ts';

export default function SourceComposer({
  label,
  total,
  pending,
  onSend,
  onOpenBag,
  onToggleList,
  expanded,
  disabled,
  bagRef,
}: {
  /** 资料袋的名字（字段标签，默认「原始资料」）。 */
  label: string;
  /** 袋里共几条。 */
  total: number;
  /** 待领取的命令条数（0 = 不显示角标）。 */
  pending: number;
  /** 入袋；返回 false/undefined 表示没成（保留输入，别让人重打）。 */
  onSend: (command: string) => Promise<boolean | undefined> | boolean | undefined;
  /** 打开资料袋（Peek）。 */
  onOpenBag: () => void;
  /** 就地展开 / 收起清单。 */
  onToggleList: () => void;
  expanded: boolean;
  disabled?: boolean;
  /** 资料袋按钮的 ref：Peek 关掉后焦点还给它（可访问性）。 */
  bagRef?: Ref<HTMLButtonElement>;
}) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const taRef = useRef<HTMLTextAreaElement | null>(null);

  // 自适应高度（最多 6 行）：输入一行时也是一台「输入框」，不是一条细线。
  useLayoutEffect(() => {
    const el = taRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [text]);

  const send = async () => {
    const command = normalizeCommandInput(text);
    if (!command || busy) return;
    setBusy(true);
    try {
      const ok = await onSend(command);
      if (ok !== false) setText('');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="src-composer">
      <textarea
        ref={taRef}
        className="src-composer-input"
        value={text}
        rows={1}
        placeholder="输入命令，回车入袋"
        title="命令按 nx-sk CLI 原样写，例如：entry add-field 本条目 --name 项目名称 --type text"
        aria-label="命令输入（入原始资料袋）"
        spellCheck={false}
        disabled={disabled}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          // 回车 = 发送；Shift+回车 = 换行（多行命令/备注都还能写）。
          if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void send(); }
        }}
      />
      <div className="src-composer-tools">
        {/* 资料袋入口：一颗文字按钮（不再是 「＋」图标——它看起来像「加一条」） */}
        <button
          type="button"
          ref={bagRef}
          className="source-strip"
          onClick={onOpenBag}
          title="打开资料袋（看清单 / 改条目 / 领取并执行）"
          aria-label={`打开资料袋（${total} 条）`}
        >
          <span className="source-strip-label">{label}</span>
          {total ? <span className="src-composer-count">{total} 条</span> : null}
        </button>
        {/* 空袋没有「清单」可展开：箭头不出场，省掉一行空洞的说明 */}
        {total ? (
          <button
            type="button"
            className={`src-composer-caret${expanded ? ' open' : ''}`}
            onClick={onToggleList}
            title={expanded ? '收起清单' : '展开看看袋里有什么'}
            aria-expanded={expanded}
            aria-label={expanded ? '收起资料袋清单' : '展开资料袋清单'}
          >
            <Icon name="chevron" size="sm" />
          </button>
        ) : null}
        {pending ? <span className="src-composer-pending">{pending} 待领取</span> : null}
        <span className="grow" />
        <button
          type="button"
          className="src-composer-send"
          onClick={() => void send()}
          disabled={disabled || busy || !text.trim()}
          title="入袋（不自动执行）"
          aria-label="发送到原始资料袋"
        >
          <Icon name="send" size="sm" />
        </button>
      </div>
    </div>
  );
}
