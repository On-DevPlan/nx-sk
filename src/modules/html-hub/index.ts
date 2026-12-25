// html-hub 模块：HTML 原型库的 CLI / HTTP 同源入口。
//
// 命令面由 core/hub-actions.ts 的工厂按 kind 生成（与 svg-hub 同构）；
// 字段值住在条目字段里（type: 'html-hub'），本模块只做「这个字段怎么读写」。
import { makeHubActions } from '../../core/hub-actions.ts';

export default {
  id: 'html-hub',
  title: 'HTML 原型库',
  order: 672,
  actions: makeHubActions('html-hub'),
};
