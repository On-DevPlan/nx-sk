// entry.keys：从 index.ts 迁移而来的装饰式 action（依赖经容器注入）。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { EntriesDeps } from './deps.ts';
import * as service from '../service.ts';

const spec = actionSpec({
  id: 'entry.keys',
  cli: ['entry', 'keys'],
  http: ['GET', '/api/entries/keys'],
  summary: '关键 key 台账（跨条目聚合 链接/账号/密码/镜像 类字段；值默认打码，--reveal 看原文）',
  flags: {
          q: { type: 'string', hint: '关键字过滤（条目/字段/值）' },
          reveal: { type: 'boolean', hint: '显示明文（密文字段会解密）' },
        },
  render: (d: Parameters<typeof service.renderKeysLedger>[0]) => service.renderKeysLedger(d)
});

export class EntryKeysAction extends ActionBase<EntriesDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('service').keysLedger(ctx);
  }
}
