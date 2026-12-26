// rive 模块装配：模块元信息 + 从 action 清单建实例。
import { Container } from '../../runtime/container.ts';
import { createActions } from '../../runtime/action-decorator.ts';
import { ACTIONS } from './actions/_manifest.generated.ts';
import type { RiveDeps } from './actions/deps.ts';
import * as service from './service.ts';

export const riveContainer = new Container<RiveDeps>().register('service', service);

export default {
  id: 'rive',
  title: 'Rive 动画',
  order: 674,
  actions: createActions(ACTIONS, riveContainer),
};
