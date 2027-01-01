// entry.block-set：从 index.ts 迁移而来的装饰式 action（依赖经容器注入）。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { EntriesDeps } from './deps.ts';
import * as service from '../service.ts';

const spec = actionSpec({
  id: 'entry.block-set',
  cli: ['entry', 'block-set'],
  http: ['PATCH', '/api/entries/:ref/blocks/:key'],
  summary: '改一个块的属性：容器改 --title / --collapsed / --layout / --ratios，字段改 --name',
  args: ['ref'],
  flags: {
          key: { type: 'string', required: true, hint: '块 key（字段 id 哈希，或名称）' },
          title: { type: 'string', hint: '容器标题' },
          collapsed: { type: 'boolean', hint: '容器是否折叠（--collapsed=false 展开）' },
          layout: { type: 'string', hint: '容器排布：stack / row' },
          ratios: { type: 'string', hint: '并列各列的比例，逗号分隔（如 0.3,0.7）' },
          name: { type: 'string', hint: '字段名称' },
          type: { type: 'string', hint: '把空字段转成另一种字段类型（text / md / table / …）' },
          'doc-style': { type: 'string', hint: '文档块样式（p/h1/h2/h3/ul/ol/todo/toggle/quote/callout/divider/code/link/image/attachment）' },
          'doc-checked': { type: 'boolean', hint: '待办文档块是否已勾选（--doc-checked=false 取消）' },
          'doc-indent': { type: 'number', hint: '列表 / 待办块的缩进层级（0~3，0 = 顶格）' },
          'dry-run': { type: 'boolean' },
        },
  render: (d: Parameters<typeof service.renderBlockSet>[0]) => service.renderBlockSet(d)
});

export class EntryBlockSetAction extends ActionBase<EntriesDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('service').setEntryBlock(ctx.ref, ctx);
  }
}
