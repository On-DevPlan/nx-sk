// file.list：从 index.ts 迁移而来的装饰式 action（依赖经容器注入）。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { FilesDeps } from './deps.ts';
import * as service from '../service.ts';

const spec = actionSpec({
  id: 'file.list',
  cli: ['file', 'list'],
  http: ['GET', '/api/files'],
  summary: '列附件（可按条目/关键字过滤）；返回「哪些条目在引用附件」与存储目录。组织方式由条目结构驱动，无预定义分类',
  flags: {
          entry: { type: 'string', hint: '只看某条目引用的附件（none = 只列没有任何条目引用的）' },
          file: { type: 'string', hint: '只看某个附件 id（深链定位用）' },
          category: { type: 'string', enum: ['resume', 'avatar', 'transcript', 'certificate', 'document', 'other'], hint: '按磁盘分类过滤（内部属性，一般不用）' },
          q: { type: 'string', hint: '关键字（名称 / 备注 / 标签 / 引用它的条目）' },
          limit: { type: 'number', hint: '每页数量（缺省 0 = 全部；面板用 24 避免一次渲染全部图片）' },
          offset: { type: 'number', hint: '从第几条开始（分页用）' },
        },
  render: (d: Parameters<typeof service.renderFileList>[0]) => service.renderFileList(d)
});

export class FileListAction extends ActionBase<FilesDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('service').listFiles(ctx);
  }
}
