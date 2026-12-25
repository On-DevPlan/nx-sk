// html-hub 模块装配：模块元信息 + 从 action 清单建实例。
//
// action 声明与实现都在 actions/*.ts（ActionBase + @action 装饰器），
// 清单由 `pnpm gen` 生成（actions/_manifest.generated.ts）。
import { Container } from '../../runtime/container.ts';
import { createActions } from '../../runtime/action-decorator.ts';
import { ACTIONS } from './actions/_manifest.generated.ts';
import type { HtmlHubDeps } from './actions/deps.ts';
import * as service from './service.ts';

export const htmlHubContainer = new Container<HtmlHubDeps>().register('service', service);

export default {
  id: 'html-hub',
  title: 'HTML 原型库',
  order: 672,
  actions: createActions(ACTIONS, htmlHubContainer),
};
