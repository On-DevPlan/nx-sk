// source.add：从 index.ts 迁移而来的装饰式 action（依赖经容器注入）。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { EntriesDeps } from './deps.ts';
import * as service from '../service.ts';

const spec = actionSpec({
  id: 'source.add',
  cli: ['source', 'add'],
  http: ['POST', '/api/sources/:ref'],
  summary: '往资料袋里加一条：--text 文字 | --file 本机文件 | --url 网址（原样存，不改写）',
  args: [{ name: 'ref', required: false }],
  flags: {
          text: { type: 'string', hint: '粘贴进来的文字（原样落袋）' },
          file: { type: 'string', hint: '本机文件路径：先进附件库再入袋（原件保留，不搬走）' },
          url: { type: 'string', hint: '一个网址' },
          name: { type: 'string', hint: '这条资料的名字（缺省按内容推断）' },
          note: { type: 'string', hint: '备注（如「整理到哪个字段」）' },
          mapped: { type: 'array', hint: '这条资料已被同步到哪些字段 key（逗号分隔）' },
          at: { type: 'string', hint: '资料自身的时间（如邮件时间，ISO 或 2026-10-19）；缺省用入袋时间' },
          supersedes: { type: 'string', hint: '这条取代了哪条（资料 id）——旧的那条留痕并标为已取代' },
          'dry-run': { type: 'boolean' },
        },
  render: (d: Parameters<typeof service.renderSourceChange>[0]) => service.renderSourceChange(d)
});

export class SourceAddAction extends ActionBase<EntriesDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('service').addSourceItem(ctx.ref, ctx);
  }
}
