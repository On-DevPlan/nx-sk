// skill.install：从 index.ts 迁移而来的装饰式 action（依赖经容器注入）。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { SkillDeps } from './deps.ts';
import * as service from '../service.ts';

const spec = actionSpec({
  id: 'skill.install',
  cli: ['skill', 'install'],
  http: ['POST', '/api/skills/install'],
  summary: '把内置 skill 装到 ~/.claude/skills（三态：安装 / 已最新 / 冲突需 --force）；--mode symlink 用软链挂过去，改完立刻生效；--all 装齐全部并直接覆盖；--auto 是 build 链路的静默同步（副本过期就更新，软链/最新跳过）',
  args: [{ name: 'name', required: false }],
  flags: {
          to: { type: 'string', hint: '安装目录，缺省 ~/.claude/skills' },
          mode: { type: 'string', enum: ['copy', 'symlink'], hint: 'copy=装副本（默认，可分发）；symlink=软链回项目源码（本机开发，改完立刻生效）' },
          force: { type: 'boolean', hint: '目标存在且内容不同时覆盖' },
          'dry-run': { type: 'boolean' },
          all: { type: 'boolean', hint: '装 assets/ 下全部 skill（隐式覆盖，不需要 --force）' },
          auto: { type: 'boolean', hint: 'build 链路静默同步：副本过期直接更新（不问 --force），软链/已最新跳过；永不抛错' },
        },
  render: (d: Awaited<ReturnType<typeof service.installSkill>>) => service.renderInstall(d)
});

export class SkillInstallAction extends ActionBase<SkillDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('service').installSkill(ctx);
  }
}
