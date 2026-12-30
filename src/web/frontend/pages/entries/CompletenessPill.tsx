// 完整度胶囊（用户评审 N05）：可点开看「怎么算的、还缺哪些字段」，点一条滚到那个字段。
//
// 原来它是一枚死 `.tag`（只有数字，没有解释、点不开）；完整度是条目化的核心元数据，
// 该直接告诉用户「下一步补哪个格子」。popover 内容分三块：
//   · 概览：已填 filled / 共 total + 进度条；有 optional 被排除时写明「已排除 N 项，不计入」；
//   · 缺的字段：逐条可点（onJump → 滚到该块并聚焦），点完自动收起 popover；
//   · 被排除的字段名：灰字列出来，让「分母为什么变小」有据可查。
import { useState } from 'react';
import { Popover } from 'antd';
import type { SerializedEntry } from '../../../../shared/model.ts';

export default function CompletenessPill({
  current,
  onJump,
  className = '',
}: {
  current: SerializedEntry;
  /** 点「缺的字段」里一条：滚到那个块并聚焦（传的是字段 key）。 */
  onJump?: (key: string) => void;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const c = current.completeness;
  const missing = current.missing || [];
  const excluded = current.excluded || [];
  const excludedLabels = excluded
    .map((e) => String(e.label || e.key || ''))
    .filter(Boolean);

  const content = (
    <div className="cmp-pop">
      <div className="cmp-pop-head">
        <strong>完整度 {c.ratio}%</strong>
        <span className="muted">已填 {c.filled} / 共 {c.total}</span>
      </div>
      <div className="rail-meter cmp-meter" aria-hidden>
        <span style={{ width: `${Math.max(0, Math.min(100, c.ratio))}%` }} />
      </div>
      {c.excluded ? (
        <div className="hint">
          有 {c.excluded} 项已排除、不计入完整度（可选项标了不填，或属于原始资料暂存区）
        </div>
      ) : null}
      {missing.length ? (
        <>
          <div className="cmp-pop-title">
            <span>还缺 {missing.length} 项</span>
            <span className="cmp-pop-sub">点一条滚到那个字段</span>
          </div>
          <div className="cmp-pop-list">
            {missing.map((m) => (
              <button
                key={m.key}
                type="button"
                className="cmp-pop-item"
                title={`滚到「${m.label}」`}
                onClick={() => {
                  setOpen(false);
                  onJump?.(m.key);
                }}
              >
                <span className="nowrap">{m.label}</span>
              </button>
            ))}
          </div>
        </>
      ) : (
        <div className="hint">计入完整度的字段都已填满。</div>
      )}
      {excludedLabels.length ? (
        <div className="cmp-pop-excluded">不计入：{excludedLabels.join('、')}</div>
      ) : null}
    </div>
  );

  return (
    <Popover
      open={open}
      onOpenChange={setOpen}
      trigger="click"
      placement="bottomRight"
      arrow={false}
      content={content}
    >
      <button
        type="button"
        className={`tag cmp-pill${missing.length ? '' : ' strong'}${className ? ` ${className}` : ''}`}
        title="点开看完整度怎么算、还缺哪些字段"
        aria-label={`完整度 ${c.ratio}%，点击查看还缺哪些字段`}
        aria-haspopup="dialog"
        aria-expanded={open}
      >
        {/* 任务 #79（第 7 轮，落地第 6 轮原型 C「全无框」）：左边补一根 34px 迷你进度条，
            把「量」显性化——进度条是信息不是控件，所以无框、槽用弱色。
            按钮本体仍是 button + popover（不换成 span），aria 与 caret 全部保留。 */}
        <span className="cmp-meter-mini" aria-hidden="true">
          <i style={{ width: `${Math.max(0, Math.min(100, c.ratio))}%` }} />
        </span>
        <span className="cmp-label">完整度</span>
        <span className="cmp-pct">{c.ratio}%</span>
        <span className="cmp-pill-caret" aria-hidden>▾</span>
      </button>
    </Popover>
  );
}