// dbdesign 模块（任务 #131）的装配：四个 action 手写在 index.ts 里。
//
// 为什么不走「生成清单」那套：这里只有四条固定命令、没有依赖表，手写对象最直接
// （与 quick 模块同一判断）。
//
// 两端同源：`dbdesign get` 是 AI 的读入口（含问题清单、用户评论 notes 与 AI 评论 aiNotes），
// `dbdesign set` 是 AI 的写入口（整份替换），`dbdesign note` 给人写批注（--ai 写 AI 评论），
// `dbdesign export` 出 PostgreSQL / MySQL 建表语句。面板上的画布调同样的四条路由。
import * as service from './service.ts';

export default {
  id: 'dbdesign',
  title: '数据库设计',
  order: 660,
  actions: [
    {
      id: 'dbdesign.get',
      cli: ['dbdesign', 'get'],
      http: ['GET', '/api/dbdesign'],
      summary: '读一份数据库设计：表 / 列 / 外键 / 用户评论（notes）+ AI 评论（aiNotes）+ 问题清单（--table / --column 只看某个范围，--note 只看一条）',
      flags: {
        entry: { type: 'string', hint: '条目（省略 = 默认条目）' },
        field: { type: 'string', required: true, hint: 'dbdesign 字段的 id 或名称' },
        table: { type: 'string', hint: '只看这张表上的评论（表 id）' },
        column: { type: 'string', hint: '只看这一列上的评论（列 id；需同时给 --table）' },
        note: { type: 'string', hint: '只看这一条评论（评论 id；面板「复制给 AI」拼的就是它）' },
      },
      run: (ctx: Parameters<typeof service.getDesign>[0] = {}) => service.getDesign(ctx),
      render: (d: Parameters<typeof service.renderGet>[0]) => service.renderGet(d),
    },
    {
      id: 'dbdesign.set',
      cli: ['dbdesign', 'set'],
      http: ['PUT', '/api/dbdesign'],
      summary: '整份写入设计（表 / 列 / 外键 / 用户评论 notes / AI 评论 aiNotes）。--keep-notes 保留旧评论并分别合并两类评论',
      flags: {
        entry: { type: 'string', hint: '条目（省略 = 默认条目）' },
        field: { type: 'string', required: true, hint: 'dbdesign 字段的 id 或名称' },
        data: { type: 'json', hint: '整份设计 JSON，或 @file.json' },
        dialect: { type: 'string', enum: ['postgresql', 'mysql'], hint: '导出方言（不给则沿用值里的）' },
        'keep-notes': { type: 'boolean', hint: '把旧评论接在新评论后面（按 id 去重）' },
        'dry-run': { type: 'boolean' },
      },
      run: (ctx: Parameters<typeof service.setDesign>[0] = {}) => service.setDesign(ctx),
      render: (d: Parameters<typeof service.renderSet>[0]) => service.renderSet(d),
    },
    {
      id: 'dbdesign.import',
      cli: ['dbdesign', 'import'],
      http: ['POST', '/api/dbdesign/import'],
      summary: '从 SQL 生成设计（AST 识别建表/改表/注释/唯一索引 → 画布，自动布局；先 --dry-run 看形状）',
      flags: {
        entry: { type: 'string', hint: '条目（省略 = 默认条目）' },
        field: { type: 'string', required: true, hint: 'dbdesign 字段的 id 或名称' },
        sql: { type: 'string', required: true, file: true, hint: 'SQL（建表 / ALTER / COMMENT ON / CREATE INDEX）；可 --sql @dump.sql 或 --sql - 读 stdin' },
        dialect: { type: 'string', enum: ['postgresql', 'mysql'], hint: '方言（不给则沿用值里的）' },
        layout: { type: 'string', enum: ['auto', 'lr', 'tb', 'none'], hint: '导入后布局：auto/lr（默认）、tb、none' },
        'dry-run': { type: 'boolean' },
      },
      run: (ctx: Parameters<typeof service.importDesign>[0] = {}) => service.importDesign(ctx),
      render: (d: Parameters<typeof service.renderImport>[0]) => service.renderImport(d),
    },
    {
      id: 'dbdesign.parse',
      cli: ['dbdesign', 'parse'],
      http: ['POST', '/api/dbdesign/parse'],
      // 只读：解析出草图返回给调用方，不落盘。面板「从 SQL 生成」的预览走它——
      // AST 解析器在服务端（前端不打包 300KB 的方言 parser），预览与真正导入必然同源。
      readOnly: true,
      summary: '把 SQL 解析成画布值（只读、不落盘）：预览「从 SQL 生成」会得到什么',
      flags: {
        sql: { type: 'string', required: true, file: true, hint: 'SQL（建表 / ALTER / COMMENT ON / CREATE INDEX）；可 --sql @dump.sql 或 --sql - 读 stdin' },
        dialect: { type: 'string', enum: ['postgresql', 'mysql'], hint: '方言（默认 postgresql）' },
        layout: { type: 'string', enum: ['auto', 'lr', 'tb', 'none'], hint: '布局：auto/lr（默认）、tb、none' },
      },
      run: (ctx: Parameters<typeof service.parseDesign>[0] = {}) => service.parseDesign(ctx),
      render: (d: Parameters<typeof service.renderParse>[0]) => service.renderParse(d),
    },
    {
      id: 'dbdesign.layout',
      cli: ['dbdesign', 'layout'],
      http: ['POST', '/api/dbdesign/layout'],
      summary: '按外键方向自动排布表位置（dagre；坐标写回值，和手动拖表同一份数据）',
      flags: {
        entry: { type: 'string', hint: '条目（省略 = 默认条目）' },
        field: { type: 'string', required: true, hint: 'dbdesign 字段的 id 或名称' },
        direction: { type: 'string', enum: ['lr', 'tb'], hint: '分层方向：lr（默认）从左到右，tb 从上到下' },
        'dry-run': { type: 'boolean' },
      },
      run: (ctx: Parameters<typeof service.layoutDesignDoc>[0] = {}) => service.layoutDesignDoc(ctx),
      render: (d: Parameters<typeof service.renderLayout>[0]) => service.renderLayout(d),
    },
    {
      id: 'dbdesign.note',
      cli: ['dbdesign', 'note'],
      http: ['POST', '/api/dbdesign/notes'],
      summary: '往表 / 列上追加一条评论（默认写用户评论 notes；--ai 写 AI 评论 aiNotes）',
      flags: {
        entry: { type: 'string', hint: '条目（省略 = 默认条目）' },
        field: { type: 'string', required: true, hint: 'dbdesign 字段的 id 或名称' },
        text: { type: 'string', required: true, hint: '评论内容' },
        table: { type: 'string', hint: '挂在哪张表上（表 id；不给 = 整张设计）' },
        column: { type: 'string', hint: '挂在哪一列上（列 id；需同时给 --table）' },
        ai: { type: 'boolean', hint: '写成 AI 评论（aiNotes，单独的 JSON 字段）；不给 = 用户评论（notes）' },
        'dry-run': { type: 'boolean' },
      },
      run: (ctx: Parameters<typeof service.addNote>[0] = {}) => service.addNote(ctx),
      render: (d: Parameters<typeof service.renderAddNote>[0]) => service.renderAddNote(d),
    },
    {
      id: 'dbdesign.export',
      cli: ['dbdesign', 'export'],
      http: ['GET', '/api/dbdesign/ddl'],
      summary: '导出建表语句（PostgreSQL / MySQL）：--dialect 覆盖方言，--drop 先出 DROP TABLE',
      flags: {
        entry: { type: 'string', hint: '条目（省略 = 默认条目）' },
        field: { type: 'string', required: true, hint: 'dbdesign 字段的 id 或名称' },
        dialect: { type: 'string', enum: ['postgresql', 'mysql'], hint: '方言（不给则用值里的）' },
        drop: { type: 'boolean', hint: '先给 DROP TABLE IF EXISTS（重建场景）' },
      },
      run: (ctx: Parameters<typeof service.exportDesign>[0] = {}) => service.exportDesign(ctx),
      render: (d: Parameters<typeof service.renderExport>[0]) => service.renderExport(d),
    },
  ],
};
