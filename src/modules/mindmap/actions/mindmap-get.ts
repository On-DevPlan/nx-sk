// mindmap.get：从 index.ts 迁移而来的装饰式 action（依赖经容器注入）。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { MindmapDeps } from './deps.ts';
import * as service from '../service.ts';

const spec = actionSpec({
  id: 'mindmap.get',
  cli: ['mindmap', 'get'],
  http: ['GET', '/api/mindmap'],
  summary: '读一张思维导图：节点数 / 层数 / 标题 / 节点树（--json 拿结构）',
  flags: {
          entry: { type: 'string', required: true, hint: '条目 id 或名称（必填）' },
          field: { type: 'string', required: true, hint: 'mindmap 字段的 id 或名称' },
        },
  render: (d: Parameters<typeof service.renderGet>[0]) => service.renderGet(d)
});

export class MindmapGetAction extends ActionBase<MindmapDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('service').getMap(ctx);
  }
}
