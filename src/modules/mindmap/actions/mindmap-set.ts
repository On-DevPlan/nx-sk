// mindmap.set：从 index.ts 迁移而来的装饰式 action（依赖经容器注入）。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { MindmapDeps } from './deps.ts';
import * as service from '../service.ts';

const spec = actionSpec({
  id: 'mindmap.set',
  cli: ['mindmap', 'set'],
  http: ['PUT', '/api/mindmap'],
  summary: '整份写入思维导图（节点树 JSON；--data @map.json；--dry-run 先演练）',
  flags: {
          entry: { type: 'string', required: true, hint: '条目 id 或名称（必填）' },
          field: { type: 'string', required: true, hint: 'mindmap 字段的 id 或名称' },
          data: { type: 'json', hint: '整份思维导图 JSON（nodeData 根节点 + 可选 title / direction / arrows / summaries），或 @file.json' },
          'dry-run': { type: 'boolean' },
        },
  render: (d: Parameters<typeof service.renderSet>[0]) => service.renderSet(d)
});

export class MindmapSetAction extends ActionBase<MindmapDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('service').setMap(ctx);
  }
}
