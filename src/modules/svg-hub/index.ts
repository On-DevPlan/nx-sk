// svg-hub 模块：SVG 演示库的 CLI / HTTP 同源入口。
//
// 命令面由 core/hub-actions.ts 的工厂按 kind 生成（与 html-hub 同构）；
// 字段值住在条目字段里（type: 'svg-hub'），本模块只做「这个字段怎么读写」。
import { makeHubActions } from '../../core/hub-actions.ts';

export default {
  id: 'svg-hub',
  title: 'SVG 演示库',
  order: 671,
  actions: makeHubActions('svg-hub'),
};
