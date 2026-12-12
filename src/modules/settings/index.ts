// settings 模块（模板形态）：只做装配——模块元信息 + 从 action 清单建实例。
//
// action 清单由 `pnpm gen` 扫 actions/ 目录生成（actions/_manifest.generated.ts），
// 本文件**不手工列举** action 类——加一条 action = 新建一个文件 + 跑一次生成。
import { Container } from '../../runtime/container.ts';
import { createActions } from '../../runtime/action-decorator.ts';
import { ACTIONS } from './actions/_manifest.generated.ts';
import type { SettingsDeps } from './actions/setting-get.ts';
import * as service from './service.ts';

export const settingsContainer = new Container<SettingsDeps>().register('settings', service);

export default {
  id: 'settings',
  title: '设置',
  order: 900,
  // 单例配置：全局只有一份，读出来改回去 → 退化为 get / set，不硬凑 CRUD 五操作
  actions: createActions(ACTIONS, settingsContainer),
};
