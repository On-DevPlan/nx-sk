// `file` 字段的**类型专属动作**（用户评审 N07 / N12）。
//
// 为什么走 window 事件：字段头 ⋯ 菜单由 BlockShell 渲染（壳不认识具体字段类型），
// 而「换一个文件」= 打开某个 FileControl 实例里的附件库选择器。壳只调注册表给出的
// 动作；动作通过一个按字段 key 寻址的事件把意图交回挂着的 FileControl：
//   · pick   → 打开附件库选择器（换 / 追加一个文件）
//   · center → 跳到附件中心（window.location.hash = '#/files'）
export const FILE_FIELD_EVENT = 'nx-sk:file-field-action';

import type { IconName } from '../../../asset/icon/index.tsx';

export type FileFieldAction = 'pick' | 'center';

export function dispatchFileFieldAction(key: string, action: FileFieldAction): void {
  window.dispatchEvent(new CustomEvent(FILE_FIELD_EVENT, { detail: { key, action } }));
}

/** 字段头 ⋯ 菜单里追加的两条入口（只在 ⋯ 出现一次，字段内部不再各摆一套按钮）。 */
export function fileFieldMenuExtras(key: string): Array<{
  key: string; icon: IconName; label: string; keywords?: string; onClick: () => void;
}> {
  return [
    {
      key: 'file-pick',
      icon: 'swap',
      label: '换一个文件（从附件库选…）',
      keywords: 'replace pick library attachment 附件库 更换',
      onClick: () => dispatchFileFieldAction(key, 'pick'),
    },
    {
      key: 'file-center',
      icon: 'arrow-right',
      label: '打开附件中心',
      keywords: 'attachment center files 附件中心 附件库',
      onClick: () => dispatchFileFieldAction(key, 'center'),
    },
  ];
}