// dbdesign.import：从 index.ts 迁移而来的装饰式 action（依赖经容器注入）。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { DbdesignDeps } from './deps.ts';
import * as service from '../service.ts';

const spec = actionSpec({
  id: 'dbdesign.import',
  cli: ['dbdesign', 'import'],
  http: ['POST', '/api/dbdesign/import'],
  summary: '从 SQL 生成设计（AST 识别建表/改表/注释/唯一索引 → 画布，自动布局；先 --dry-run 看形状）',
  flags: {
          entry: { type: 'string', required: true, hint: '条目 id 或名称（必填）' },
          field: { type: 'string', required: true, hint: 'dbdesign 字段的 id 或名称' },
          sql: { type: 'string', required: true, file: true, hint: 'SQL（建表 / ALTER / COMMENT ON / CREATE INDEX）；可 --sql @dump.sql 或 --sql - 读 stdin' },
          dialect: { type: 'string', enum: ['postgresql', 'mysql'], hint: '方言（不给则沿用值里的）' },
          layout: { type: 'string', enum: ['auto', 'lr', 'tb', 'none'], hint: '导入后布局：auto/lr（默认）、tb、none' },
          'dry-run': { type: 'boolean' },
        },
  render: (d: Parameters<typeof service.renderImport>[0]) => service.renderImport(d)
});

export class DbdesignImportAction extends ActionBase<DbdesignDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('service').importDesign(ctx);
  }
}
