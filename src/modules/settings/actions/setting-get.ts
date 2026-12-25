// setting.get：读取全部设置项（CLI `setting get` / GET /api/settings）。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import * as service from '../service.ts';

/** settings 模块的依赖表：只有它自己的 service（模块只依赖本域，符合分层）。 */
export interface SettingsDeps extends Record<string, unknown> {
  settings: typeof service;
}

const spec = actionSpec({
  id: 'setting.get',
  cli: ['setting', 'get'],
  http: ['GET', '/api/settings'],
  summary: '读取全部设置项',
  flags: {},
  render: (d: unknown) => service.renderSettings(d as Parameters<typeof service.renderSettings>[0]),
});

export class SettingGetAction extends ActionBase<SettingsDeps> {
  @action(spec)
  override run(_ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    void _ctx;
    void _meta;
    return this.deps.get('settings').getSettings();
  }
}