// entry.add：从 index.ts 迁移而来的装饰式 action（依赖经容器注入）。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { EntriesDeps } from './deps.ts';
import * as service from '../service.ts';

const spec = actionSpec({
  id: 'entry.add',
  cli: ['entry', 'add'],
  http: ['POST', '/api/entries'],
  summary: '新增条目。空白条目，或 --from 复制现有条目的结构（不复制值）；同库同名报 CONFLICT。字段值用 --set 字段=值 或 --data @file.json，没见过的键会自动登记',
  flags: {
          from: { type: 'string', hint: '从现有条目复制结构（只复制结构，不复制值）' },
          parent: { type: 'string', hint: '父条目 id（建成它的子条目；缺省 = 根）' },
          title: { type: 'string', hint: '条目名（必填，或由第一个文本字段推断）' },
          desc: { type: 'string', hint: '一句话说明（给 agent / 人认条目用，不是字段）' },
          set: { type: 'kv', hint: '字段=值，可重复；键可用 key 或中文标签' },
          data: { type: 'json', hint: '整份 JSON，或 @文件路径' },
          tags: { type: 'array' },
          'view-mode': { type: 'string', hint: '呈现方式：card（卡片块，默认）或 doc（整页文档）或 canvas（画布）' },
          namespaces: { type: 'array', hint: '条目同时属于哪些命名空间（id 或名称，逗号分隔，可多个）；默认空间恒含' },
          namespace: { type: 'string', hint: '【已废弃】命名空间不再是唯一归属——请改用 --namespaces' },
          draft: { type: 'boolean', hint: '草稿：允许空标题、跳过重名检查（面板新建用）' },
          'dry-run': { type: 'boolean' },
        },
  render: (d: Parameters<typeof service.renderEntryChange>[0]) => service.renderEntryChange(d)
});

export class EntryAddAction extends ActionBase<EntriesDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('service').addEntry(ctx);
  }
}
