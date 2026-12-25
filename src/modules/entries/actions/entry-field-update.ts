// entry.field-update：从 index.ts 迁移而来的装饰式 action（依赖经容器注入）。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { EntriesDeps } from './deps.ts';
import * as service from '../service.ts';

const spec = actionSpec({
  id: 'entry.field-update',
  cli: ['entry', 'field-update'],
  http: ['PATCH', '/api/entries/:ref/fields/:key'],
  summary: '改条目内一个字段的名称，或追加一条评论（原描述退役为评论）；只写本条目的结构行，与值无关',
  args: [{ name: 'ref', required: false }],
  flags: {
          key: { type: 'string', required: true, hint: '字段 id（哈希）或名称' },
          name: { type: 'string', hint: '新的名称' },
          comment: { type: 'string', hint: '追加一条评论（不覆盖历史；与 --name 可同时给）' },
          'dry-run': { type: 'boolean' },
        },
  render: (d: Parameters<typeof service.renderEntryUpdateField>[0]) => service.renderEntryUpdateField(d)
});

export class EntryFieldUpdateAction extends ActionBase<EntriesDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('service').updateEntryFieldDef(ctx.ref, ctx);
  }
}
