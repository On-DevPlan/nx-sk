// dbdesign.export：从 index.ts 迁移而来的装饰式 action（依赖经容器注入）。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { DbdesignDeps } from './deps.ts';
import * as service from '../service.ts';

const spec = actionSpec({
  id: 'dbdesign.export',
  cli: ['dbdesign', 'export'],
  http: ['GET', '/api/dbdesign/ddl'],
  summary: '导出建表语句（PostgreSQL / MySQL）：--dialect 覆盖方言，--drop 先出 DROP TABLE',
  flags: {
          entry: { type: 'string', required: true, hint: '条目 id 或名称（必填）' },
          field: { type: 'string', required: true, hint: 'dbdesign 字段的 id 或名称' },
          dialect: { type: 'string', enum: ['postgresql', 'mysql'], hint: '方言（不给则用值里的）' },
          drop: { type: 'boolean', hint: '先给 DROP TABLE IF EXISTS（重建场景）' },
        },
  render: (d: Parameters<typeof service.renderExport>[0]) => service.renderExport(d)
});

export class DbdesignExportAction extends ActionBase<DbdesignDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('service').exportDesign(ctx);
  }
}
