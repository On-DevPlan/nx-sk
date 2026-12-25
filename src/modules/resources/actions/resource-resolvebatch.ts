// resource.resolveBatch：从 index.ts 迁移而来的装饰式 action（依赖经容器注入）。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { ResourcesDeps } from './deps.ts';
import * as service from '../service.ts';

const spec = actionSpec({
  id: 'resource.resolveBatch',
  cli: ['resource', 'resolve-batch'],
  http: ['POST', '/api/resources/resolve-batch'],
  readOnly: true,
  summary: '批量解析定位符（面板内联数据板一次取回全部实时值）：每项 {locator, ok, info|error}，坏链不抛；值一律打码口径（无 --reveal）',
  flags: { refs: { type: 'json', hint: 'locator 数组（JSON，如 --refs \'["nx-sk://entry/e_1"]\'）' } },
  render: (d: Awaited<ReturnType<typeof service.resolveBatch>>) => {
          if (!d.count) return '没有可解析的引用（refs 为空）';
          const lines: string[] = [`批量解析：${d.count} 项`];
          for (const x of d.items) {
            lines.push('', x.ok && x.info ? service.renderResourceResolve(x.info) : `${x.locator}\n  × ${x.error}`);
          }
          return lines.join('\n');
        }
});

export class ResourceResolveBatchAction extends ActionBase<ResourcesDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('service').resolveBatch(ctx);
  }
}
