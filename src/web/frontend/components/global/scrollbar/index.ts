// 全局滚动条组件出口（任务 #48）。
//
// 用法：
//   import { installScrollbarFade } from './components/global/scrollbar/index.ts'; // 应用级，App 里装一次
// 视觉（更细、默认透明、滚动渐显、停手淡出）在 ./scrollbar.css：经由本出口一并引入，
// 行为层与样式层始终同进同出，不会出现「装了行为没带样式」的半截状态。
import './scrollbar.css';
export * from './scrollbar.ts';
