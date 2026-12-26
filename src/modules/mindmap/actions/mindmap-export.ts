// mindmap.export：从 index.ts 迁移而来的装饰式 action（依赖经容器注入）。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { MindmapDeps } from './deps.ts';
import * as service from '../service.ts';

const spec = actionSpec({
  id: 'mindmap.export',
  cli: ['mindmap', 'export'],
  http: ['GET', '/api/mindmap/markdown'],
  summary: '把思维导图导出成 Markdown 大纲（根 = 一级标题，后代 = 缩进列表）',
  flags: {
          entry: { type: 'string', required: true, hint: '条目 id 或名称（必填）' },
          field: { type: 'string', required: true, hint: 'mindmap 字段的 id 或名称' },
        },
  render: (d: Parameters<typeof service.renderExport>[0]) => service.renderExport(d)
});

export class MindmapExportAction extends ActionBase<MindmapDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('service').exportMarkdown(ctx);
  }
}
