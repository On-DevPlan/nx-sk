// html-hub 的 service 门面：把 core/hub-service 的算子绑定到 html-hub。
//
// action 声明在 actions/*.ts（ActionBase + @action 装饰器）；这里保留同名 service 供
// 库入口 / 测试直接调用（与 mindmap / dbdesign 同一条约定）。
import * as hub from '../../core/hub-service.ts';
import type { HubCtx } from '../../core/hub-service.ts';
import * as fileSvc from '../../core/hub-file-service.ts';
import * as hubFiles from '../../core/hub-files.ts';
import type { ServerResponse } from 'node:http';

export const KIND = 'html-hub' as const;

export const listDemos = (ctx: HubCtx = {}) => hub.listDemos(KIND, ctx);
export const getHub = (ctx: HubCtx = {}) => hub.getHub(KIND, ctx);
export const addDemo = (ctx: HubCtx = {}) => hub.addDemo(KIND, ctx);
export const putSlots = (ctx: HubCtx = {}) => hub.putSlots(KIND, ctx);
export const rmDemo = (ctx: HubCtx = {}) => hub.rmDemo(KIND, ctx);
export const updateDemo = (ctx: HubCtx = {}) => hub.updateDemo(KIND, ctx);
export const addStyle = (ctx: HubCtx = {}) => hub.addStyle(KIND, ctx);
export const switchStyle = (ctx: HubCtx = {}) => hub.switchStyle(KIND, ctx);
export const rmStyle = (ctx: HubCtx = {}) => hub.rmStyle(KIND, ctx);
export const historyList = (ctx: HubCtx = {}) => hub.historyList(KIND, ctx);
export const historyRead = (ctx: HubCtx = {}) => hub.historyRead(KIND, ctx);
export const historyRestore = (ctx: HubCtx = {}) => hub.historyRestore(KIND, ctx);
export const linkStyle = (ctx: HubCtx = {}) => fileSvc.linkStyle(KIND, ctx);
export const unlinkStyle = (ctx: HubCtx = {}) => fileSvc.unlinkStyle(KIND, ctx);
export const hubFileInfo = (path: unknown) => hubFiles.hubFileInfo(path);
export const serveHubFile = (path: unknown, res: ServerResponse) => hubFiles.serveHubFile(path, res);

export {
  renderList,
  renderGet,
  renderAdd,
  renderPut,
  renderRm,
  renderUpdate,
  renderAddStyle,
  renderSwitchStyle,
  renderRmStyle,
  renderHistoryList,
  renderHistoryRead,
  renderHistoryRestore,
} from '../../core/hub-service.ts';
export { renderLink, renderUnlink } from '../../core/hub-file-service.ts';
export { renderHubFile } from '../../core/hub-files.ts';
