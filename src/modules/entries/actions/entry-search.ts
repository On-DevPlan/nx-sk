// entry.search：从 index.ts 迁移而来的装饰式 action（依赖经容器注入）。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { EntriesDeps } from './deps.ts';
import * as service from '../service.ts';

const spec = actionSpec({
  id: 'entry.search',
  cli: ['entry', 'search'],
  http: ['GET', '/api/entries/search'],
  summary: '轻量搜索条目：标题 / tag / 字段标签 / 非敏感字段值，返回定位用 hit（id、tag）',
  flags: {
          q: { type: 'string', hint: '关键字；不给 q 时按 tag/parent 过滤' },
          tag: { type: 'array', hint: '按 tag 精确过滤，可重复；多个 tag 默认任一命中' },
          'tag-mode': { type: 'string', default: 'any', hint: 'any（默认）或 all（多个 tag 全部命中）' },
          parent: { type: 'string', hint: '父条目 id 或标题；root = 根' },
          limit: { type: 'number', default: 50, hint: '最多返回多少条（1–200，默认 50）' },
        },
  render: (d: Parameters<typeof service.renderEntrySearch>[0]) => service.renderEntrySearch(d)
});

export class EntrySearchAction extends ActionBase<EntriesDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('service').searchEntries(ctx);
  }
}
