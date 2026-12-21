// dbdesign 模块（任务 #131）的装配：四个 action 手写在 index.ts 里。
//
// 为什么不走「生成清单」那套：这里只有四条固定命令、没有依赖表，手写对象最直接
// （与 quick 模块同一判断）。
//
// 两端同源：`dbdesign get` 是 AI 的读入口（含问题清单与人写的评论），
// `dbdesign set` 是 AI 的写入口（整份替换），`dbdesign note` 给人写批注，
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
      summary: '读一份数据库设计：表 / 列 / 外键 / 评论 + 问题清单（--table / --column 只看某个范围，--note 只看一条）',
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
      summary: '整份写入设计（表 / 列 / 外键 / 评论）。--keep-notes 保留旧评论并合并新评论',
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
      summary: '从 CREATE TABLE 语句生成设计（SQL → 画布草图；替换当前画布，先 --dry-run 看形状）',
      flags: {
        entry: { type: 'string', hint: '条目（省略 = 默认条目）' },
        field: { type: 'string', required: true, hint: 'dbdesign 字段的 id 或名称' },
        sql: { type: 'string', required: true, hint: 'CREATE TABLE 语句（可 @file.sql）' },
        dialect: { type: 'string', enum: ['postgresql', 'mysql'], hint: '方言（不给则沿用值里的）' },
        'dry-run': { type: 'boolean' },
      },
      run: (ctx: Parameters<typeof service.importDesign>[0] = {}) => service.importDesign(ctx),
      render: (d: Parameters<typeof service.renderImport>[0]) => service.renderImport(d),
    },
    {
      id: 'dbdesign.note',
      cli: ['dbdesign', 'note'],
      http: ['POST', '/api/dbdesign/notes'],
      summary: '往表 / 列上追加一条评论（人写的批注；AI 用 dbdesign get 读到它再修图）',
      flags: {
        entry: { type: 'string', hint: '条目（省略 = 默认条目）' },
        field: { type: 'string', required: true, hint: 'dbdesign 字段的 id 或名称' },
        text: { type: 'string', required: true, hint: '评论内容' },
        table: { type: 'string', hint: '挂在哪张表上（表 id；不给 = 整张设计）' },
        column: { type: 'string', hint: '挂在哪一列上（列 id；需同时给 --table）' },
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
