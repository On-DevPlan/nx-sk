// dbdesign.layout：从 index.ts 迁移而来的装饰式 action（依赖经容器注入）。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { DbdesignDeps } from './deps.ts';
import * as service from '../service.ts';

const spec = actionSpec({
  id: 'dbdesign.layout',
  cli: ['dbdesign', 'layout'],
  http: ['POST', '/api/dbdesign/layout'],
  summary: '按外键方向自动排布表位置（dagre；坐标写回值，和手动拖表同一份数据）',
  flags: {
          entry: { type: 'string', required: true, hint: '条目 id 或名称（必填）' },
          field: { type: 'string', required: true, hint: 'dbdesign 字段的 id 或名称' },
          direction: { type: 'string', enum: ['lr', 'tb'], hint: '分层方向：lr（默认）从左到右，tb 从上到下' },
          'dry-run': { type: 'boolean' },
        },
  render: (d: Parameters<typeof service.renderLayout>[0]) => service.renderLayout(d)
});

export class DbdesignLayoutAction extends ActionBase<DbdesignDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('service').layoutDesignDoc(ctx);
  }
}
