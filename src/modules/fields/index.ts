// fields 模块的装配：两条只读 action（`field list` / `field describe`）。
//
// 两端同源：CLI 与面板都查同一份字段注册表的 `behavior.describe`——
// agent 确认「这个字段适合放什么」时，一条 `nx-sk field describe <类型>` 就够。
import * as service from './service.ts';

export default {
  id: 'fields',
  title: '字段说明',
  order: 590,
  actions: [
    {
      id: 'field.list',
      cli: ['field', 'list'],
      http: ['GET', '/api/fields'],
      summary: '列出全部字段类型（定位短描述 + 专属子命令）与字段系统整体架构',
      flags: {},
      run: () => service.listFields(),
      render: (d: ReturnType<typeof service.listFields>) => service.renderFieldList(d),
    },
    {
      id: 'field.describe',
      cli: ['field', 'describe'],
      http: ['GET', '/api/fields/describe'],
      summary: '解释一个字段类型：短描述 + 长描述（完整字段手册）+ 专属子命令 + 三层落点；省略类型 = 字段系统总览',
      args: [{ name: 'type', required: false }],
      flags: {
        type: { type: 'string', hint: '字段类型（如 table / dbdesign / html-hub）；也可直接写位置参数' },
      },
      run: (ctx: { type?: string } = {}) => (ctx.type
        ? service.describeField(ctx.type)
        : { overview: true, ...service.listFields() }),
      render: (d: Record<string, unknown>) => (
        d.overview
          ? service.renderFieldList(d as unknown as ReturnType<typeof service.listFields>)
          : service.renderFieldDescribe(d as unknown as ReturnType<typeof service.describeField>)
      ),
    },
  ],
};
