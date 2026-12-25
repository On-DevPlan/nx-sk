// mindmap 模块装配：模块元信息 + 从 action 清单建实例。
//
// action 声明与实现都在 actions/*.ts（ActionBase + @action 装饰器），
// 清单由 `pnpm gen` 生成（actions/_manifest.generated.ts）；加一条 action 不用改本文件。
import { Container } from '../../runtime/container.ts';
import { createActions } from '../../runtime/action-decorator.ts';
import { ACTIONS } from './actions/_manifest.generated.ts';
import type { MindmapDeps } from './actions/deps.ts';
import * as service from './service.ts';

export const mindmapContainer = new Container<MindmapDeps>()
  .register('service', service);

export default {
  id: 'mindmap',
  title: '思维导图',
  order: 670,
  actions: createActions(ACTIONS, mindmapContainer),
};
