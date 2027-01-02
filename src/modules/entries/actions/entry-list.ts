// entry.list：从 index.ts 迁移而来的装饰式 action（依赖经容器注入）。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { EntriesDeps } from './deps.ts';
import * as service from '../service.ts';

const spec = actionSpec({
  id: 'entry.list',
  cli: ['entry', 'list'],
  http: ['GET', '/api/entries'],
  summary: '列条目（可按父级 / tag / 关键字过滤）；返回完整度与未填清单',
  flags: {
          parent: { type: 'string', hint: '只看某个父条目的直接子条目（root = 根）' },
          q: { type: 'string', hint: '关键字' },
          tag: { type: 'array', hint: '按 tag 精确过滤，可重复；默认任一命中' },
          'tag-mode': { type: 'string', default: 'any', hint: 'any（默认）或 all' },
          'missing-desc': { type: 'boolean', hint: '只列还没写 desc（一句话说明）的条目' },
          namespace: { type: 'string', hint: '只看某个命名空间（id 或名称）里的条目（默认空间 = 全部条目）' },
        },
  render: (d: Parameters<typeof service.renderEntryList>[0]) => service.renderEntryList(d)
});

export class EntryListAction extends ActionBase<EntriesDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('service').listEntries(ctx);
  }
}
