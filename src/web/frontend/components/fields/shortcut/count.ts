// shortcut 字段在条目列表 / 折叠条里用到的纯读计数（任务 #204）。
// 独立于控件实现：UI manifest 的 listCount 要同步可用，但不能把整个快捷键面板
// （含 library 子组件）拖进入口 chunk，所以从控件里拆出来单独一个轻模块。
import { labelOfCode } from '../../../../../shared/fields/shortcut/index.ts';
import type { ShortcutGroup, ShortcutItem, ShortcutStroke } from '../../../../../shared/fields/types.ts';

/** 前后端通用的值在到达面板时可能还没经过 coerce（本地乐观更新），这里只做**不抛错**的读。 */
export function looseGroups(value: unknown): ShortcutGroup[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((g) => g && typeof g === 'object')
    .map((g: any, gi: number) => ({
      id: String(g.id || `g${gi + 1}`),
      name: String(g.name || `组 ${gi + 1}`),
      ...(Number.isFinite(g.createdAt) ? { createdAt: Number(g.createdAt) } : {}),
      ...(Number.isFinite(g.updatedAt) ? { updatedAt: Number(g.updatedAt) } : {}),
      shortcuts: (Array.isArray(g.shortcuts) ? g.shortcuts : [])
        .filter((s: any) => s && typeof s === 'object')
        .map((s: any, si: number): ShortcutItem => ({
          id: String(s.id || `s${gi + 1}-${si + 1}`),
          combo: (Array.isArray(s.combo) ? s.combo : [])
            .filter((k: any) => k && typeof k === 'object' && k.code)
            .map((k: any): ShortcutStroke => ({
              code: String(k.code),
              label: String(k.label || labelOfCode(String(k.code))),
              ...(k.isModifier ? { isModifier: true } : {}),
            })),
          description: String(s.description || ''),
          ...(s.condition ? { condition: String(s.condition) } : {}),
          ...(Number.isFinite(s.createdAt) ? { createdAt: Number(s.createdAt) } : {}),
        })),
    }));
}

/** 条目列表/折叠条只用数量：组数与总条数（#5「字段显示里只报分组数量」）。 */
export function shortcutCount(value: unknown): { groups: number; items: number } {
  const groups = looseGroups(value);
  return { groups: groups.length, items: groups.reduce((n, g) => n + g.shortcuts.length, 0) };
}

