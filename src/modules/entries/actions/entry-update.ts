// entry.update：从 index.ts 迁移而来的装饰式 action（依赖经容器注入）。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { EntriesDeps } from './deps.ts';
import * as service from '../service.ts';

const spec = actionSpec({
  id: 'entry.update',
  cli: ['entry', 'update'],
  http: ['PATCH', '/api/entries/:ref'],
  summary: '改条目（PATCH 语义：只改传入字段）。字典里没有的字段会自动登记，直接写就行',
  args: ['ref'],
  flags: {
          set: { type: 'kv', hint: '字段=值，可重复；键可以用 key 或中文标签，没见过的键会自动登记' },
          data: { type: 'json', hint: '整份 JSON，或 @文件路径' },
          unset: { type: 'array', hint: '要清空的字段 key，逗号分隔' },
          title: { type: 'string' },
          desc: { type: 'string', hint: '一句话说明（空串 = 清空）' },
          tags: { type: 'array' },
          'view-mode': { type: 'string', hint: '呈现方式：card（卡片块）/ doc（整页文档）/ canvas（画布）' },
          canvas: { type: 'json', hint: '画布布局 JSON：{positions, links, camera}' },
          'add-namespace': { type: 'array', hint: '加入为成员的命名空间（id 或名称，逗号分隔，可多个）' },
          'remove-namespace': { type: 'array', hint: '移出该命名空间（id 或名称；默认空间收纳全部条目，移不出去）' },
          namespace: { type: 'string', hint: '【已废弃】请改用 --add-namespace / --remove-namespace' },
          'dry-run': { type: 'boolean' },
        },
  render: (d: Parameters<typeof service.renderEntryChange>[0]) => service.renderEntryChange(d)
});

export class EntryUpdateAction extends ActionBase<EntriesDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('service').updateEntry(ctx.ref, ctx);
  }
}
