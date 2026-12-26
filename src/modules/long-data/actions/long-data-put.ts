// long-data.put：写一条长数据记录（新建或按 id 覆盖；不做版本管理）。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { LongDataDeps } from './deps.ts';
import * as service from '../service.ts';

const spec = actionSpec({
  id: 'long-data.put',
  cli: ['long-data', 'put'],
  http: ['POST', '/api/long-data'],
  summary: '写一条长数据记录（--value 长内容写 @文件；--ext JSON 放类型专属元信息；更新即覆盖、无版本）',
  flags: {
    id: { type: 'string', hint: '已有记录 id（覆盖更新）；省略 = 新建' },
    'field-data-id': { type: 'string', hint: '归属字段值行（field_data.id）；可省略' },
    value: { type: 'string', required: true, file: true, hint: '长值（长内容写 @文件，或 - 读标准输入）' },
    ext: { type: 'json', hint: '类型专属附加元信息（JSON 对象）' },
    'dry-run': { type: 'boolean', hint: '试运行：只报告将发生什么，不落盘' },
  },
  render: (d: unknown) => service.renderPut(d as Parameters<typeof service.renderPut>[0]),
});

export class LongDataPutAction extends ActionBase<LongDataDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return service.putLongDataAction(ctx);
  }
}
