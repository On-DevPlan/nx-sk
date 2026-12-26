// mindmap.import：从 index.ts 迁移而来的装饰式 action（依赖经容器注入）。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { MindmapDeps } from './deps.ts';
import * as service from '../service.ts';

const spec = actionSpec({
  id: 'mindmap.import',
  cli: ['mindmap', 'import'],
  http: ['POST', '/api/mindmap/import'],
  summary: '从 Markdown 大纲导入思维导图（# 标题 + - 缩进列表；替换整张导图）',
  flags: {
          entry: { type: 'string', required: true, hint: '条目 id 或名称（必填）' },
          field: { type: 'string', required: true, hint: 'mindmap 字段的 id 或名称' },
          markdown: { type: 'string', required: true, file: true, hint: 'Markdown 大纲（# 标题 + - 缩进列表）；可 --markdown @outline.md 或 --markdown - 读 stdin' },
          title: { type: 'string', hint: '可选标题（不写则取根主题）' },
          'dry-run': { type: 'boolean' },
        },
  render: (d: Parameters<typeof service.renderImport>[0]) => service.renderImport(d)
});

export class MindmapImportAction extends ActionBase<MindmapDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('service').importMarkdown(ctx);
  }
}
