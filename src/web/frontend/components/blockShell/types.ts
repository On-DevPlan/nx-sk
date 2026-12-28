// 壳层（blockShell）的公共类型。
//
// 壳的职责边界：壳只提供「把手 / 落点 / 键盘 / 比例 / 反馈」，
// 字段类型只提供控件（components/fields/<type>/）。于是新增一种字段类型时，
// 拖拽、并排、键盘编排**一行都不用写**。
import type { FieldDef } from '../../../../shared/fields/types.ts';
import type { MoreMenuEntry } from '../menu/index.tsx';

/** 块头「⋯」菜单的动作。 */
export interface FieldActions {
  /** 查看这个字段：定义 + 当前值 + 定位符（只读）。 */
  view: (key: string, def: FieldDef) => void;
  /**
   * 任务 #139：定位复制——复制这个字段的定位（定位符 + 读条目命令 + 读字段命令）。
   * 对**所有字段类型**都是同一个动作——命令按类型在 shared/fieldRef.ts 里选，
   * 壳与页面不认识任何具体类型。
   */
  copy: (key: string, def: FieldDef) => void;
  /**
   * 任务 #141：业务场景复制——定位 + 这个字段类型的操作 SOP / 内部处理口径
   * （shared/fieldScenario.ts 的模板方法；字段类型自己实现「特殊含义」，没有实现的走通用写回口径）。
   */
  scene: (key: string, def: FieldDef) => void;
  /**
   * 任务 #187：「交给 DSH」——把业务场景直接发给 DSH 会话（DSH 面板里才提供；页面注入，
   * 壳不认识具体字段类型；有业务场景的字段（非密文）默认都有这个槽位，不需要逐类型注册）。
   */
  dsh?: (key: string, def: FieldDef) => void;
  /** 看这个字段的历史版本并恢复。 */
  history: (key: string, def: FieldDef) => void;
  /** 编辑这个字段的属性（显示名 / 描述）——只作用于本条目。 */
  edit: (key: string, def: FieldDef) => void;
  /** 删除 / 从本条目移除（语义由调用方按 template 判定）。 */
  remove: (key: string, def: FieldDef) => void;
  /**
   * 字段类型专属的追加菜单项（用户评审 N07 / N12：file 字段的「换一个文件」「打开附件中心」）。
   * 由页面从字段注册表（fieldMenuExtrasOf）取，壳不认识任何具体类型。
   */
  extra?: (key: string, def: FieldDef) => MoreMenuEntry[];
}

/**
 * 键盘编排：与设计 §四 一一对应。
 *   up/down   —— Alt+↑ / Alt+↓：兄弟间换序
 *   indent    —— Tab：成为上一个兄弟的子块
 *   outdent   —— Shift+Tab：提升一层
 *   left/right—— Alt+← / Alt+→：与上一个/下一个兄弟并排
 */
export type KeyMove = 'up' | 'down' | 'indent' | 'outdent' | 'left' | 'right';
