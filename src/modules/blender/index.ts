// blender 模块装配：模块元信息 + 从 action 清单建实例。
import { Container } from '../../runtime/container.ts';
import { createActions } from '../../runtime/action-decorator.ts';
import { ACTIONS } from './actions/_manifest.generated.ts';
import type { BlenderDeps } from './actions/deps.ts';
import * as service from './service.ts';

export const blenderContainer = new Container<BlenderDeps>().register('service', service);

export default {
  id: 'blender',
  title: 'Blender 建模',
  order: 676,
  actions: createActions(ACTIONS, blenderContainer),
};
