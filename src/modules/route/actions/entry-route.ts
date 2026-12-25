// entry.route：从 index.ts 迁移而来的装饰式 action（依赖经容器注入）。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { RouteDeps } from './deps.ts';
import * as service from '../service.ts';

const spec = actionSpec({
  id: 'entry.route',
  cli: ['entry', 'route'],
  http: ['GET', '/api/entries/route'],
  summary: '按一句需求在目录树里逐层定位条目（desc 为主要判别依据）；默认关，routeBackend=jev 用 Jev 决策模型，失败或 heuristic 时本机关键词打分',
  args: [{ name: 'q', required: false }],
  flags: {
          q: { type: 'string', hint: '要找什么（一句自然语言）；也可直接写成位置参数' },
          from: { type: 'string', hint: '从哪个条目开始下钻（缺省 = 根）' },
          backend: { type: 'string', enum: ['off', 'heuristic', 'jev'], hint: '覆盖设置里的 routeBackend' },
          'max-depth': { type: 'number', default: 8, hint: '最多下钻几层（1–32）' },
          beam: { type: 'number', default: 3, hint: '每层保留几条分支（1–8，也是单次请求的 question 数上限）' },
          'min-prob': { type: 'number', default: 0.6, hint: 'jev 后端：概率达到多少就认定「这一支很可能」并标出来（文件夹仍会继续下钻；0–1）' },
          margin: { type: 'number', default: 0.25, hint: 'heuristic 后端：top1 − top2 达到多少才判定命中（0–1）' },
          'max-calls': { type: 'number', default: 8, hint: '单次定位的请求数上限（1–32）' },
          'desc-max': { type: 'number', default: 120, hint: '写进候选说明的 desc 截断长度（20–2000 字符）' },
          'dry-run': { type: 'boolean', hint: '只打印出站 payload，不发请求' },
        },
  render: (d: Parameters<typeof service.renderRoute>[0]) => service.renderRoute(d)
});

export class EntryRouteAction extends ActionBase<RouteDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('service').routeEntry(ctx);
  }
}
