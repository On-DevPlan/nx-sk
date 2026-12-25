// setting.set：修改设置（PATCH 语义，只改传入项）。CLI `setting set` / PATCH /api/settings。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import * as service from '../service.ts';
import type { SettingsDeps } from './setting-get.ts';

const spec = actionSpec({
  id: 'setting.set',
  cli: ['setting', 'set'],
  http: ['PATCH', '/api/settings'],
  summary: '修改设置（PATCH 语义，只改传入项）',
  flags: {
    key: { type: 'string', hint: '设置项名' },
    value: { type: 'string', hint: '取值' },
    set: { type: 'kv', hint: 'k=v，可重复' },
    'dry-run': { type: 'boolean' },
  },
  render: (d: unknown) => service.renderSettingSet(d as Parameters<typeof service.renderSettingSet>[0]),
});

export class SettingSetAction extends ActionBase<SettingsDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    void _meta;
    return this.deps.get('settings').updateSettings(ctx);
  }
}