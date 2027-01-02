// entry.block-add：从 index.ts 迁移而来的装饰式 action（依赖经容器注入）。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { EntriesDeps } from './deps.ts';
import * as service from '../service.ts';

const spec = actionSpec({
  id: 'entry.block-add',
  cli: ['entry', 'block-add'],
  http: ['POST', '/api/entries/:ref/blocks'],
  summary: '加一个结构块：--kind field（字段，可带 --value 初值）或 --kind container（容器，带 --layout stack/row）',
  args: ['ref'],
  flags: {
          name: { type: 'string', hint: '块名称（字段必填；容器可留空，缺省自动生成）' },
          // 旧写法兼容：字段的 --key 现在只当**名称**用（真正的 key 由系统生成哈希）；
          // 容器的 --key 是结构标识（可沿用，缺省自动生成）。
          key: { type: 'string', hint: '旧写法：字段当名称、容器当结构标识（字段 key 由系统生成）' },
          kind: { type: 'string', default: 'field', hint: 'field（默认）或 container' },
          type: { type: 'string', default: 'text', hint: '字段类型（entry fields 可看清单；容器不填）' },
          title: { type: 'string', hint: '容器标题' },
          layout: { type: 'string', hint: '容器的排布：stack（默认，纵向）/ row（并列成列）' },
          parent: { type: 'string', hint: '放进哪个容器（缺省 = 正文/根）' },
          before: { type: 'string', hint: '插到这个兄弟之前（缺省接尾）' },
          value: { type: 'string', hint: '字段初值（凭据样字段落盘即密文）' },
          options: { type: 'json', hint: 'select 的候选值数组' },
          columns: { type: 'json', hint: 'table 的列定义数组' },
          fields: { type: 'json', hint: 'entrylist 的子列定义数组' },
          maxRows: { type: 'number', hint: 'entrylist 最大行数' },
          'doc-style': { type: 'string', hint: '文档块样式（p/h1/h2/h3/ul/ol/todo/toggle/quote/callout/divider/code/link/image/attachment）' },
          'doc-checked': { type: 'boolean', hint: '待办文档块是否已勾选' },
          'doc-indent': { type: 'number', hint: '列表 / 待办块的缩进层级（0~3）' },
          set: { type: 'kv', hint: '随本次结构操作一起落盘的值（k=v；拆块时带当前块的新值）' },
          // 任务 #217：面板乐观加块时预分配的字段 key（只认 f_ + 16 位十六进制；非法/撞车回退系统生成）。
          'field-key': { type: 'string', hint: '面板预分配的字段 key（f_ + 16 位十六进制，仅供乐观插入复用；非法或撞车时回退系统生成）' },
          'dry-run': { type: 'boolean' },
        },
  render: (d: Parameters<typeof service.renderBlockAdd>[0]) => service.renderBlockAdd(d)
});

export class EntryBlockAddAction extends ActionBase<EntriesDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('service').addEntryBlock(ctx.ref, ctx);
  }
}
