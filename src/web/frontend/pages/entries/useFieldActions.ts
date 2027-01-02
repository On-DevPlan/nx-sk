// 条目页的字段动作表（任务 #217 从 index.tsx 拆出，顺手把引用钉稳）。
//
// 为什么单独一个 hook：动作表以 prop 传给每一个文档块行（DocBlockRow 走 React.memo）。
// 每次渲染新建对象 / 新建闭包 = 每个块的 memo 都失效、120 行一起重画。
// 这里把最新实现放进 ref，对外返回**引用永远不变**的 FieldActions（只建一次）。
import { useMemo, useRef } from 'react';
import type { FieldDef } from '../../../../shared/fields/types.ts';
import type { FieldActions } from '../../components/blockShell/types.ts';

export function useFieldActions(impl: FieldActions, withDsh: boolean): FieldActions {
  const implRef = useRef<FieldActions>(impl);
  implRef.current = impl;
  return useMemo<FieldActions>(() => {
    const current = () => implRef.current;
    const base: FieldActions = {
      view: (key: string, def: FieldDef) => current().view(key, def),
      copy: (key: string, def: FieldDef) => { current().copy(key, def); },
      scene: (key: string, def: FieldDef) => { current().scene(key, def); },
      history: (key: string, def: FieldDef) => current().history(key, def),
      edit: (key: string, def: FieldDef) => current().edit(key, def),
      remove: (key: string, def: FieldDef) => { current().remove(key, def); },
      extra: (key: string, def: FieldDef) => current().extra?.(key, def) ?? [],
    };
    // DSH 只在 (?embed=dsh 的 iframe) 面板里出现；普通网页端不给这个槽位（不留死按钮）。
    // withDsh 在挂载时由 isDshEmbedded() 定死（iframe 与否不会中途变化），所以依赖数组留空。
    return withDsh ? { ...base, dsh: (key: string, def: FieldDef) => { current().dsh?.(key, def); } } : base;
  }, []);
}
