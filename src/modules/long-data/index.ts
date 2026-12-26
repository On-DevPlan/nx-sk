// long-data 模块装配：系统内置长键值对区域（field_data_long）的 CLI/HTTP 出口。
import { Container } from '../../runtime/container.ts';
import { createActions } from '../../runtime/action-decorator.ts';
import { ACTIONS } from './actions/_manifest.generated.ts';
import type { LongDataDeps } from './actions/deps.ts';
import * as service from './service.ts';

export const longDataContainer = new Container<LongDataDeps>()
  .register('service', service);

export default {
  id: 'long-data',
  title: '长数据',
  order: 645,
  actions: createActions(ACTIONS, longDataContainer),
};
