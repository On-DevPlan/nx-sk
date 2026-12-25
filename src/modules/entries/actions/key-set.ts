// key.set：从 index.ts 迁移而来的装饰式 action（依赖经容器注入）。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { EntriesDeps } from './deps.ts';
import * as service from '../service.ts';

const spec = actionSpec({
  id: 'key.set',
  cli: ['key', 'set'],
  http: ['PUT', '/api/keys/:name'],
  summary: '写入密钥：不存在则新建，存在则覆盖（返回值里带 created）。值以密文落盘',
  args: ['name', 'value'],
  flags: {
          value: { type: 'string', hint: '值的另一种给法（值以 - 开头时用 --value=<值>）' },
          // 多行值经命令行会被 Windows 启动器 shim 截断成首行且不报错（见 A04（密钥）），
          // 文件与 stdin 是可靠通道。取 value 键；没有则取对象里唯一那个键。
          data: { type: 'string', hint: '@文件.json（含 value 键），或 -（从 stdin 读原文）' },
          entry: { type: 'string' },
          'dry-run': { type: 'boolean' },
        },
  render: (d: Parameters<typeof service.renderKeySet>[0]) => service.renderKeySet(d)
});

export class KeySetAction extends ActionBase<EntriesDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('service').keySet(ctx.name, ctx.value, ctx);
  }
}
