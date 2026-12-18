// 条目页头部的**命令输入条**（任务 #114）。
//
// 用户口径：「在主视图页面就提供命令的输入框」「这个 source 可以提交命令的条目，
// 我只需要让 AI 触发、领取 source 字段，就能完成一个条目的搭建」。
//
// 口径落在三处：
//   1. 输入的是**命令原文**（nx-sk CLI），回车/点按钮就推入该条目的 source 袋；
//      **不调 LLM**、**不自动执行**——袋子是待领取队列，执行是下一步（见 SourceDrawer）。
//   2. 样式遵守 #111：线条风、透明底、无渐变、无色块；悬浮只加主题色浅阴影。
//   3. 头部常驻：命令是「搭条目」的入口，埋进袋子里就没人想得起来用。
import { useState } from 'react';
import { Icon } from '../../asset/icon/index.tsx';
import { COMMAND_PREFIX } from '../../../../shared/fields/source/command.ts';

/**
 * 把用户输入规整成一条命令原文：已经带 `nx-sk ` 就照原样，否则补上前缀。
 * 只做**这一件**事——不校验白名单（白名单外的命令也要能先入袋，由执行方拒绝并记原因）。
 */
export function normalizeCommandInput(raw: string): string {
  const text = String(raw || '').trim();
  if (!text) return '';
  if (text.startsWith(COMMAND_PREFIX.trim())) {
    return text.startsWith(COMMAND_PREFIX) ? text : `${COMMAND_PREFIX}${text.slice(5).trimStart()}`;
  }
  return `${COMMAND_PREFIX}${text}`;
}

export default function CommandBar({
  pending,
  onAppend,
  disabled,
}: {
  /** 袋里待领取的命令条数（0 = 不显示角标）。 */
  pending: number;
  /** 入袋（父组件负责写回 source 字段）。返回 false/undefined 表示没成（保持输入不丢）。 */
  onAppend: (command: string) => Promise<boolean | undefined> | boolean | undefined;
  disabled?: boolean;
}) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    const command = normalizeCommandInput(text);
    if (!command || busy) return;
    setBusy(true);
    try {
      const ok = await onAppend(command);
      if (ok !== false) setText('');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="cmd-bar">
      <span className="cmd-bar-icon" aria-hidden><Icon name="arrow-right" size="sm" /></span>
      <input
        className="cmd-bar-input"
        value={text}
        placeholder="输入命令，回车入袋（如 entry add-field 本条目 --name 项目名称 --type text）"
        aria-label="命令输入"
        spellCheck={false}
        disabled={disabled}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') { e.preventDefault(); void submit(); }
        }}
      />
      {pending > 0 ? <span className="cmd-bar-pending" title="待领取的命令条数">{pending} 待领取</span> : null}
      <button
        type="button"
        className="btn small ghost icon-btn"
        onClick={() => void submit()}
        disabled={disabled || busy || !text.trim()}
        title="推入原始资料袋（不自动执行）"
        aria-label="入袋"
      >
        <Icon name="plus" size="sm" />
      </button>
    </div>
  );
}
