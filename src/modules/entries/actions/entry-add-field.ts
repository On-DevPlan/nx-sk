// entry.add-field：从 index.ts 迁移而来的装饰式 action（依赖经容器注入）。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { EntriesDeps } from './deps.ts';
import * as service from '../service.ts';

const spec = actionSpec({
  id: 'entry.add-field',
  cli: ['entry', 'add-field'],
  http: ['POST', '/api/entries/:ref/fields'],
  summary: '在条目内添加扩展字段（指定名称/类型/容器）；字段 id 由系统生成（哈希），--value 顺手给初值',
  args: [{ name: 'ref', required: false }],
  flags: {
          name: { type: 'string', required: true, hint: '字段名称（这一格是什么意思）' },
          type: { type: 'string', default: 'text', hint: '字段类型（nx-sk entry fields 可看清单）' },
          group: { type: 'string', hint: '放进哪个容器（容器 key；缺省根）' },
          value: { type: 'string', hint: '初值（可留空；凭据样字段落盘即密文）' },
          'dry-run': { type: 'boolean' },
        },
  render: (d: Parameters<typeof service.renderEntryAddField>[0]) => service.renderEntryAddField(d)
});

export class EntryAddFieldAction extends ActionBase<EntriesDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('service').addEntryField(ctx.ref, ctx);
  }
}
