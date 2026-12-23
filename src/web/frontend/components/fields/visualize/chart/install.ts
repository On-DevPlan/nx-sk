// 图表子系统的**注入装配**。
//
// 八个模块各自是一个自包含函数（依赖靠参数传入），这里把它们的源码按依赖顺序拼成
// 一段脚本：先定义模块，再把入口挂到 window.__nxVizChart（卡片运行时据此挂载图表、
// 刷新主题色）。
//
// 为什么用 toString 而不是打包器产物：这段代码要**原样**进沙箱 iframe，宿主不打包它；
// 自包含函数保证了 toString 出来的源码不依赖模块作用域（跨模块依赖全走参数）。

import { chartCompatModule } from './compat.ts';
import { chartColorsModule } from './colors.ts';
import { chartFormatModule } from './format.ts';
import { chartModelModule } from './model.ts';
import { chartStatsModule } from './stats.ts';
import { chartPluginsModule } from './plugins.ts';
import { chartCartesianModule } from './chartjs.ts';
import { chartExtraModule } from './chartjs-extra.ts';
import { chartDomModule } from './dom.ts';
import { chartElementModule } from './element.ts';

export const VISUALIZE_CHART_SOURCE = [
  `const __nxChartCompat = (${chartCompatModule.toString()})();`,
  `const __nxChartColors = (${chartColorsModule.toString()})();`,
  `const __nxChartFormat = (${chartFormatModule.toString()})();`,
  `const __nxChartModel = (${chartModelModule.toString()})();`,
  `const __nxChartStats = (${chartStatsModule.toString()})();`,
  `const __nxChartPlugins = (${chartPluginsModule.toString()})();`,
  `const __nxChartCartesian = (${chartCartesianModule.toString()})({ colors: __nxChartColors, format: __nxChartFormat, model: __nxChartModel });`,
  `const __nxChartExtra = (${chartExtraModule.toString()})({ colors: __nxChartColors, format: __nxChartFormat, model: __nxChartModel, stats: __nxChartStats });`,
  `const __nxChartDom = (${chartDomModule.toString()})({ format: __nxChartFormat, model: __nxChartModel, stats: __nxChartStats });`,
  `const __nxChartElement = (${chartElementModule.toString()})({ compat: __nxChartCompat, colors: __nxChartColors, model: __nxChartModel, chartjs: __nxChartCartesian, extra: __nxChartExtra, dom: __nxChartDom, plugins: __nxChartPlugins });`,
  // 注册自定义元素（MiniMax 是运行时按 HTML 里用到的标签注册控件；这里直接注册，
  // 未定义的自定义元素在注册后浏览器会自动升级已有实例）。
  'if (!customElements.get("viz-chart")) customElements.define("viz-chart", __nxChartElement.VizChart);',
  'window.__nxVizChart = { mountChart: __nxChartElement.mountChart, ensureChartJs: __nxChartElement.ensureChartJs, refreshCharts: __nxChartCompat.refreshCharts, fixChartContainers: __nxChartCompat.fixChartContainers, readPalette: __nxChartColors.readPalette };',
].join('\n');
