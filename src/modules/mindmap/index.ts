// mindmap 模块（任务 #154）的装配：四个 action 手写在 index.ts 里。
//
// 两端同源：`mindmap get` 是 AI 的读入口，`mindmap set` 是整份写入口，
// `mindmap import --markdown` / `mindmap export` 负责 Markdown 大纲互转
// （给模型生成大纲、或把导图喂给下一个模型）。面板的画布与解析走同一份 shared 纯函数。
import * as service from './service.ts';

export default {
  id: 'mindmap',
  title: '思维导图',
  order: 670,
  actions: [
    {
      id: 'mindmap.get',
      cli: ['mindmap', 'get'],
      http: ['GET', '/api/mindmap'],
      summary: '读一张思维导图：节点数 / 层数 / 标题 / 节点树（--json 拿结构）',
      flags: {
        entry: { type: 'string', hint: '条目（省略 = 默认条目）' },
        field: { type: 'string', required: true, hint: 'mindmap 字段的 id 或名称' },
      },
      run: (ctx: Parameters<typeof service.getMap>[0] = {}) => service.getMap(ctx),
      render: (d: Parameters<typeof service.renderGet>[0]) => service.renderGet(d),
    },
    {
      id: 'mindmap.set',
      cli: ['mindmap', 'set'],
      http: ['PUT', '/api/mindmap'],
      summary: '整份写入思维导图（节点树 JSON；--data @map.json；--dry-run 先演练）',
      flags: {
        entry: { type: 'string', hint: '条目（省略 = 默认条目）' },
        field: { type: 'string', required: true, hint: 'mindmap 字段的 id 或名称' },
        data: { type: 'json', hint: '整份思维导图 JSON（nodeData 根节点 + 可选 title / direction / arrows / summaries），或 @file.json' },
        'dry-run': { type: 'boolean' },
      },
      run: (ctx: Parameters<typeof service.setMap>[0] = {}) => service.setMap(ctx),
      render: (d: Parameters<typeof service.renderSet>[0]) => service.renderSet(d),
    },
    {
      id: 'mindmap.import',
      cli: ['mindmap', 'import'],
      http: ['POST', '/api/mindmap/import'],
      summary: '从 Markdown 大纲导入思维导图（# 标题 + - 缩进列表；替换整张导图）',
      flags: {
        entry: { type: 'string', hint: '条目（省略 = 默认条目）' },
        field: { type: 'string', required: true, hint: 'mindmap 字段的 id 或名称' },
        markdown: { type: 'string', required: true, file: true, hint: 'Markdown 大纲（# 标题 + - 缩进列表）；可 --markdown @outline.md 或 --markdown - 读 stdin' },
        title: { type: 'string', hint: '可选标题（不写则取根主题）' },
        'dry-run': { type: 'boolean' },
      },
      run: (ctx: Parameters<typeof service.importMarkdown>[0] = {}) => service.importMarkdown(ctx),
      render: (d: Parameters<typeof service.renderImport>[0]) => service.renderImport(d),
    },
    {
      id: 'mindmap.export',
      cli: ['mindmap', 'export'],
      http: ['GET', '/api/mindmap/markdown'],
      summary: '把思维导图导出成 Markdown 大纲（根 = 一级标题，后代 = 缩进列表）',
      flags: {
        entry: { type: 'string', hint: '条目（省略 = 默认条目）' },
        field: { type: 'string', required: true, hint: 'mindmap 字段的 id 或名称' },
      },
      run: (ctx: Parameters<typeof service.exportMarkdown>[0] = {}) => service.exportMarkdown(ctx),
      render: (d: Parameters<typeof service.renderExport>[0]) => service.renderExport(d),
    },
  ],
};
