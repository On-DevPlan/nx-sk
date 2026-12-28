// 字段级通用动作：定位复制 / 业务场景复制 / 交给 DSH（Peek 子页边框共用一份）。
//
// 为什么是一个菜单而不是排一排文字/图标按钮（任务 #191）：
//   Peek 子页头部原来把「定位复制 / 业务场景复制 / 交给 DSH / 历史 / 打开方式 / 关闭」
//   全铺在一行，source 还叠了副标题与条数，头部像工具条市场。现在边框遵守「只留
//   primary + 其他收进 ⋯」：字段级通用动作统一进「字段操作」菜单（与块头 ⋯ 菜单同一套
//   动作名：定位复制 / 业务场景复制 / 交给 DSH），按钮外形、菜单样式与全站 MoreMenu 一致。
//   DSH 面板里「交给 DSH」是一等动作，单独留一颗图标钮（data-dsh-send="field"）。
//
// 文本怎么拼**只**在两处有：
//   · 定位复制 → shared/fieldRef.ts（fieldRefText）；
//   · 业务场景复制 → shared/fieldScenario.ts（fieldScenarioText：定位骨架 + 字段类型的 SOP）。
// 这里只负责读偏好、拿剪贴板、给反馈。
import { useState } from 'react';
import { useStore } from '../../store.tsx';
import { copyText } from '../ui/index.tsx';
import { Icon } from '../../asset/icon/index.tsx';
import { MoreMenu } from '../menu/index.tsx';
import type { MoreMenuEntry } from '../menu/index.tsx';
import { fieldRefText } from '../../../../shared/fieldRef.ts';
import { fieldScenarioText, fieldScenarioAvailable } from '../../../../shared/fieldScenario.ts';
import type { FieldDef } from '../../../../shared/fields/types.ts';
import { buildFieldScenarioPrompt, isDshEmbedded, sendPromptToDsh } from '../../util/dshBridge.ts';

export interface FieldActionProps {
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
export type CopyFieldRefButtonProps = FieldActionProps;
export type CopyFieldScenarioButtonProps = FieldActionProps;

/**
 * Peek 边框的「字段操作」菜单：定位复制 / 业务场景复制。
 * 不给 `entryId` 时返回 null：定位符必须以条目 id 开头，拼不出来就不要摆死控件。
 */
export function FieldCopyActionsMenu({ def, entryId, entryTitle, value, unsaved }: FieldActionProps) {
  const { boot, toast } = useStore();
  const id = String(entryId ?? '').trim();
  if (!id) return null;
  const label = def.label || def.key;
  const run = async (isScene: boolean) => {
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
  const items: MoreMenuEntry[] = [
    {
      key: 'ref', icon: 'copy', label: '定位复制（给 AI / 终端）',
      keywords: 'copy locator cli ai', onClick: () => { void run(false); },
    },
  ];
  if (fieldScenarioAvailable(def)) {
    items.push({
      key: 'scene', icon: 'book', label: '业务场景复制（给 AI / 终端）',
      keywords: 'copy scenario sop business ai', onClick: () => { void run(true); },
    });
  }
  return <MoreMenu label="字段操作" items={items} buttonClass="peek-field-menu" />;
}

/**
 * 「交给 DSH」：把该字段的业务场景（与「业务场景复制」同一份文本，source 即领取任务的 SOP）
 * 直接发给 DSH 宿主——同一 entryId 复用该条目之前的 DSH 会话（追加任务，保持上下文连贯），
 * 没有就新建；默认完全权限。只在 DSH 的 nx-sk 面板（iframe，?embed=dsh）里显示，
 * 且所有有业务场景（非密文）的字段都自动出现，不需要各字段单独注册。
 * 任务 #191：按钮收成图标（与头部其他动作同尺寸），说明在 title / aria-label。
 */
export function SendFieldScenarioToDshButton({
  def, entryId, entryTitle, value, unsaved, className = '',
}: FieldActionProps) {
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
      className={`btn small ghost icon-btn dsh-send-btn${className ? ` ${className}` : ''}`}
      onClick={() => { void run(); }}
      disabled={busy}
      data-dsh-send="field"
      title="交给 DSH（把该字段的业务场景发给 DSH：同条目复用会话，默认完全权限）"
      aria-label={`交给 DSH：${label}`}
    >
      <Icon name="send" size="sm" />
    </button>
  );
}
