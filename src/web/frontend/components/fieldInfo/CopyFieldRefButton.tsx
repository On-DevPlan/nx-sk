// 「定位复制 / 业务场景复制」的共用按钮（任务 #139 / #141）。
//
// 为什么不是一个只在块头菜单里出现的动作：用户的原话是「现在对于 source 和 dbdesign 的定位
// 还是感觉很卡手」——这两个字段的正文全在 Peek 子页里，而块头「⋯」在 Peek 打开时
// 被盖在面板后面。所以这两个动作在两处都能点到：
//   · 块头「⋯ → 定位复制 / 业务场景复制」（所有类型）；
//   · Peek 头部的小按钮（字段的 Peek 子页把字段上下文交给 Peek 的 fieldCopy，边框统一画）。
//
// 文本怎么拼**只**在两处有：
//   · 定位复制 → shared/fieldRef.ts（fieldRefText）；
//   · 业务场景复制 → shared/fieldScenario.ts（fieldScenarioText：定位骨架 + 字段类型的 SOP）。
// 这里只负责读偏好、拿剪贴板、给反馈。
import { useState } from 'react';
import { useStore } from '../../store.tsx';
import { copyText } from '../ui/index.tsx';
import { Icon } from '../../asset/icon/index.tsx';
import { fieldRefText } from '../../../../shared/fieldRef.ts';
import { fieldScenarioText, fieldScenarioAvailable } from '../../../../shared/fieldScenario.ts';
import type { FieldDef } from '../../../../shared/fields/types.ts';
import { buildFieldScenarioPrompt, isDshEmbedded, sendPromptToDsh } from '../../util/dshBridge.ts';

export interface CopyFieldRefButtonProps {
  def: FieldDef;
  /** 条目 id / 标题（blockBoard 的 ctx 给）。缺条目 id 时不渲染——没有定位符可拼。 */
  entryId?: string;
  entryTitle?: string;
  /** 当前值（面板上此刻的草稿）。 */
  value?: unknown;
  /** 值还没保存（与服务端不同）：附带 JSON 时标一句。 */
  unsaved?: boolean;
  className?: string;
}

/** 业务场景复制按钮的 props 与定位复制相同（同一个字段上下文）。 */
export type CopyFieldScenarioButtonProps = CopyFieldRefButtonProps;

type CopyKind = 'ref' | 'scene';

/**
 * 一颗复制按钮（带图标，窄按钮）。
 * 不给 `entryId` 时返回 null：定位符必须以条目 id 开头，拼不出来就不要摆一颗死按钮。
 */
function FieldCopyButton({
  kind, def, entryId, entryTitle, value, unsaved, className = '',
}: CopyFieldRefButtonProps & { kind: CopyKind }) {
  const { boot, toast } = useStore();
  const id = String(entryId ?? '').trim();
  if (!id) return null;
  const label = def.label || def.key;
  const isScene = kind === 'scene';
  const run = async () => {
    const ctx = {
      entryId: id,
      entryTitle,
      key: String(def.key),
      label: def.label,
      type: def.type,
      sensitive: def.sensitive === true || def.type === 'secret',
    };
    const opts = { value, includeJson: boot?.settings?.fieldCopyIncludeJson === true, unsaved };
    const text = isScene ? fieldScenarioText(ctx, opts) : fieldRefText(ctx, opts);
    const direct = await copyText(text);
    const what = isScene ? '业务场景' : '定位';
    toast(
      direct ? `已复制「${label}」的${what}：贴给 AI 即可` : `已复制「${label}」的${what}`,
      direct ? 'ok' : undefined,
    );
  };
  return (
    <button
      type="button"
      className={`btn small ghost icon-btn${className ? ` ${className}` : ''}`}
      onClick={() => { void run(); }}
      title={isScene
        ? '业务场景复制（定位 + 读命令 + 这个字段的操作 SOP / 内部处理口径），贴给 AI 即可'
        : '定位复制（定位符 + 读条目 + 读字段命令），贴给 AI 即可'}
      aria-label={`${isScene ? '业务场景复制' : '定位复制'}：${label}`}
    >
      <Icon name={isScene ? 'book' : 'copy'} size="sm" />
    </button>
  );
}

/** 定位复制：定位符 + 读条目 + 读字段命令（任务 #139）。 */
export function CopyFieldRefButton(props: CopyFieldRefButtonProps) {
  return <FieldCopyButton kind="ref" {...props} />;
}

/** 业务场景复制：定位 + 字段类型自己的操作 SOP / 内部处理信息（任务 #141）。 */
export function CopyFieldScenarioButton(props: CopyFieldScenarioButtonProps) {
  return <FieldCopyButton kind="scene" {...props} />;
}

/**
 * 「交给 DSH」：把该字段的业务场景（与「业务场景复制」同一份文本，source 即领取任务的 SOP）
 * 直接发给 DSH 宿主——同一 entryId 复用该条目之前的 DSH 会话（追加任务，保持上下文连贯），
 * 没有就新建；默认完全权限。只在 DSH 的 nx-sk 面板（iframe，?embed=dsh）里显示，
 * 且所有有业务场景（非密文）的字段都自动出现，不需要各字段单独注册。
 */
export function SendFieldScenarioToDshButton({
  def, entryId, entryTitle, value, unsaved, className = '',
}: CopyFieldRefButtonProps) {
  const { boot, toast } = useStore();
  const [busy, setBusy] = useState(false);
  const id = String(entryId ?? '').trim();
  if (!isDshEmbedded() || !id || !fieldScenarioAvailable(def)) return null;
  const label = def.label || def.key;
  const run = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const ctx = {
        entryId: id,
        entryTitle,
        key: String(def.key),
        label: def.label,
        type: def.type,
        sensitive: def.sensitive === true || def.type === 'secret',
      };
      const opts = { value, includeJson: boot?.settings?.fieldCopyIncludeJson === true, unsaved };
      const res = await sendPromptToDsh(buildFieldScenarioPrompt(ctx, opts), { entryId: id });
      if (res.ok) {
        toast(res.reused
          ? `已交给 DSH（复用该条目已有会话）处理「${label}」：任务完成后回到本页会自动刷新`
          : `已交给 DSH 处理「${label}」：任务完成后回到本页会自动刷新`, 'ok');
      } else {
        toast(`交给 DSH 失败：${res.error || '未知错误'}`, 'bad');
      }
    } finally {
      setBusy(false);
    }
  };
  return (
    <button
      type="button"
      className={`btn small ghost dsh-send-btn${className ? ` ${className}` : ''}`}
      onClick={() => { void run(); }}
      disabled={busy}
      data-dsh-send="field"
      title="把该字段的业务场景直接发给 DSH：同一标目复用会话，默认完全权限"
      aria-label={`交给 DSH：${label}`}
    >
      <Icon name="send" size="sm" />{busy ? '发送中…' : '交给 DSH'}
    </button>
  );
}
