// skill.get：从 index.ts 迁移而来的装饰式 action（依赖经容器注入）。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { SkillDeps } from './deps.ts';
import * as service from '../service.ts';

const spec = actionSpec({
  id: 'skill.get',
  cli: ['skill', 'get'],
  http: ['POST', '/api/skills/get'],
  summary: '输出 SKILL.md 或 references/<ref> 全文（prefix + 文档 + install 状态三段），同时按 install 逻辑装好',
  args: [{ name: 'name', required: false }, { name: 'ref', required: false }],
  flags: {
          to: { type: 'string' },
          mode: { type: 'string', enum: ['copy', 'symlink'] },
          force: { type: 'boolean' },
          'dry-run': { type: 'boolean', hint: '只输出文档，不装到本机' },
        },
  render: (d: Parameters<typeof service.renderSkillContext>[0]) => service.renderSkillContext(d)
});

export class SkillGetAction extends ActionBase<SkillDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('service').getSkill(ctx);
  }
}
