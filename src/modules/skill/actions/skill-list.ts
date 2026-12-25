// skill.list：从 index.ts 迁移而来的装饰式 action（依赖经容器注入）。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { SkillDeps } from './deps.ts';
import * as service from '../service.ts';

const spec = actionSpec({
  id: 'skill.list',
  cli: ['skill', 'list'],
  http: ['GET', '/api/skills'],
  summary: '列出随包分发的内置 skill 与其 ref 文档',
  flags: {},
  render: (d: Parameters<typeof service.renderSkillList>[0]) => service.renderSkillList(d)
});

export class SkillListAction extends ActionBase<SkillDeps> {
  @action(spec)
  override run(_ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('service').listSkills();
  }
}
