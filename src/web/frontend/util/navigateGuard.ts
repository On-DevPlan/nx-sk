// 页内导航守卫：**离开当前页之前**给页面一次拦截机会。
//
// 为什么需要它：条目页的字段草稿是页面本地状态，侧栏 / 深链 / 引用格子改 `ui.entry`
// 时会被目标条目的数据整体替换。`beforeunload` 只拦浏览器卸载，拦不住 hash 路由；
// 这里用一个可取消的 DOM 事件把「导航动作」交给仍然挂载的页面——页面若有未保存改动，
// 可以先弹确认/保存，再决定是否执行 run。
//
// 用法（发起方）：
//   requestNavigate(() => { patchUi(...); window.location.hash = ...; });
// 页面（守卫方）监听 NAVIGATE_REQUEST，`preventDefault()` 后自行决定何时调用 detail.run()。
export const NAVIGATE_REQUEST = 'nx-sk:navigate-request';

export interface NavigateRequestDetail {
  /** 真正执行导航的动作。守卫方在保存/确认完成后调用它。 */
  run: () => void;
  /** 守卫方取消（或保存失败）时调用，让发起方回收按钮态/乐观状态。 */
  cancel?: () => void;
}

/** 发起一次可被拦截的导航；没人拦截时立即执行。 */
export function requestNavigate(run: () => void, cancel?: () => void): void {
  const ev = new CustomEvent<NavigateRequestDetail>(NAVIGATE_REQUEST, {
    detail: { run, cancel },
    cancelable: true,
  });
  if (window.dispatchEvent(ev)) run();
}