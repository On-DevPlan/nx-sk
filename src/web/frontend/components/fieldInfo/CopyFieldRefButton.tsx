// 「复制字段定位」的共用按钮（任务 #139）。
//
// 为什么不是一个只在块头菜单里出现的动作：用户的原话是「现在对于 source 和 dbdesign 的定位
// 还是感觉很卡手」——这两个字段的正文全在 Peek 子页里，而块头的「⋯」在 Peek 打开时
// 被盖在面板后面。所以同一个动作在两处都能点到：
//   · 块头「⋯ → 复制字段定位」（所有类型）；
//   · Peek 头部的小按钮（source / dbdesign 这两个「正文在子页」的类型）。
//
// 文本怎么拼**只**在 shared/fieldRef.ts 有一份；这里只负责读偏好、拿剪贴板、给反馈。
import { useStore } from '../../store.tsx';
import { copyText } from '../ui/index.tsx';
import { Icon } from '../../asset/icon/index.tsx';
import { fieldRefText } from '../../../../shared/fieldRef.ts';
import type { FieldDef } from '../../../../shared/fields/types.ts';

/** 这些类型的正文在 Peek 里：Peek 头部给一颗「复制字段定位」。 */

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

/**
 * 一颗「复制字段定位」按钮（带图标，窄按钮）。
 * 不给 `entryId` 时返回 null：定位符必须以条目 id 开头，拼不出来就不要摆一颗死按钮。
 */
export function CopyFieldRefButton({
  def, entryId, entryTitle, value, unsaved, className = '',
}: CopyFieldRefButtonProps) {
  const { boot, toast } = useStore();
  const id = String(entryId ?? '').trim();
  if (!id) return null;
  const run = async () => {
    const text = fieldRefText(
      {
        entryId: id,
        entryTitle,
        key: String(def.key),
        label: def.label,
        type: def.type,
        sensitive: def.sensitive === true || def.type === 'secret',
      },
      { value, includeJson: boot?.settings?.fieldCopyIncludeJson === true, unsaved },
    );
    const direct = await copyText(text);
    toast(
      direct ? `已复制「${def.label || def.key}」的定位：贴给 AI 即可` : `已复制「${def.label || def.key}」的定位`,
      direct ? 'ok' : undefined,
    );
  };
  return (
    <button
      type="button"
      className={`btn small ghost icon-btn${className ? ` ${className}` : ''}`}
      onClick={() => { void run(); }}
      title="复制字段定位（定位符 + 读条目 + 读字段命令），贴给 AI 即可"
      aria-label={`复制字段定位：${def.label || def.key}`}
    >
      <Icon name="copy" size="sm" />
    </button>
  );
}
