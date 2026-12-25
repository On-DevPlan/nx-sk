// dbdesign.parse：从 index.ts 迁移而来的装饰式 action（依赖经容器注入）。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { DbdesignDeps } from './deps.ts';
import * as service from '../service.ts';

const spec = actionSpec({
  id: 'dbdesign.parse',
  cli: ['dbdesign', 'parse'],
  http: ['POST', '/api/dbdesign/parse'],
  readOnly: true,
  summary: '把 SQL 解析成画布值（只读、不落盘）：预览「从 SQL 生成」会得到什么',
  flags: {
          sql: { type: 'string', required: true, file: true, hint: 'SQL（建表 / ALTER / COMMENT ON / CREATE INDEX）；可 --sql @dump.sql 或 --sql - 读 stdin' },
          dialect: { type: 'string', enum: ['postgresql', 'mysql'], hint: '方言（默认 postgresql）' },
          layout: { type: 'string', enum: ['auto', 'lr', 'tb', 'none'], hint: '布局：auto/lr（默认）、tb、none' },
        },
  render: (d: Parameters<typeof service.renderParse>[0]) => service.renderParse(d)
});

export class DbdesignParseAction extends ActionBase<DbdesignDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('service').parseDesign(ctx);
  }
}
