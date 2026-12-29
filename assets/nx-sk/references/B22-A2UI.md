# B22 · A2UI 组件面（a2ui 字段）

> 一个字段管**一张 A2UI surface**（v1.0 协议）：组件是**邻接表**（`components[]`，每项
> `{id, component, ...props}`，必须有 `id: "root"` 的根组件），属性用 `{"@path": "/…"}`
> 绑定到 `dataModel`；面板用**官方** `@a2ui/react` + `@a2ui/web_core` 的 `basic` catalog 渲染
> （18 个组件 + 14 个函数）。用之前先跑 `nx-sk field describe a2ui` 看这份说明的机读版本。

## 一、什么时候用这个字段

| 你要做的事 | 用哪个字段 |
| --- | --- |
| 让 AI 产出**可交互**的界面：输入框、选择器、滑杆、按钮带 action | **`a2ui`**（本字段） |
| 只要「能读能扫」的结构化回答（标题 / 指标 / 表格 / 时间线等固定 block） | `artifact`（B08） |
| 要自由画图 / 写任意 HTML+CSS+JS、不受组件约束 | `visualize`（B17） |
| 需要用户逐条拍板、要留确认回执（ack） | `grill`（B10） |

一句话判据：**组件要嵌套、要绑定数据、要触发 action → a2ui；只要平铺的展示块 → artifact；
要突破组件限制的任意视觉 → visualize。**

与 artifact 的差别（不是「换一套 block」，是协议级差别）：

- artifact 的 `fields[]` 是**平铺列表**，没有子组件，没有数据模型，没有事件；
- a2ui 是**组件树**（`children` / `child` 用 id 引用别的组件），有独立 `dataModel`
  （`{"@path": "/user/name"}` 绑定，输入类组件改值会回写），`action` 是一等协议
  （`{event: {name, context}}` 触发后界面能收到 `action` 对象）；
- a2ui 的组件集合是 **catalog**（JSON Schema 声明，可扩展）：当前只注册官方 `basic` v1。

## 二、值的形状

```json
{
  "v": 1,
  "schema": "nx-sk/a2ui@1",
  "title": "发布前确认",
  "summary": "一张可交互确认单",
  "surfaceId": "release-review",
  "components": [
    { "id": "root", "component": "Column", "children": ["nameField", "goBtn"] },
    { "id": "nameField", "component": "TextField", "label": "负责人", "value": { "@path": "/owner" } },
    { "id": "goBtn", "component": "Button", "variant": "primary", "child": "goLabel",
      "action": { "event": { "name": "submit", "context": { "owner": { "@path": "/owner" } } } } },
    { "id": "goLabel", "component": "Text", "text": "提交" }
  ],
  "dataModel": { "owner": "陈墨" }
}
```

- `components[]`：官方 `updateComponents.components` **原样**；每项必须有 `id` 与 `component`，
  其余键是该组件的 props；**必须有 `id: "root"`**（surface 的入口）。
- `children` / `child` / `tabs[].child` / `modal.trigger|content` 都是**组件 id 引用**（邻接表）。
- `dataModel`：surface 的数据模型（根对象）；组件的 `value` / `text` 等属性可以写
  `{"@path": "/owner"}` 绑定到它。
- `surfaceId` 缺省 `main`；`catalogId` 缺省 = 官方 basic v1
  （`https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json`）。填了别的 catalog：
  面板会如实提示「未注册」，不渲染。
- 也接受官方 v1.0 **消息流**：`{"messages": [{"version":"1.0","createSurface":…}, …]}`，
  解析时收成同一份快照（取第一个 surface）。
- 上限：`components` 400 项（按 id 去重，先到先得）、`dataModel` 序列化 400K 字符。
- 空文档（没有组件、没有标题/摘要）不落盘。

## 三、官方 basic catalog 的 18 个组件

| 类别 | 组件 | 必填 props |
| --- | --- | --- |
| 文本 | `Text` | `text`（支持 Markdown，`variant`: body / caption） |
| 媒体 | `Image` / `Icon` / `Video` / `AudioPlayer` | `url` / `name` / `url` / `url` |
| 布局 | `Row` / `Column` / `List` / `Card` / `Tabs` / `Modal` / `Divider` | `children` / `children` / `children` / `child` / `tabs` / `trigger`+`content` / 无 |
| 交互 | `Button` | `child` + `action`（`{event:{name, context}}` 或函数调用） |
| 表单 | `TextField` / `CheckBox` / `ChoicePicker` / `Slider` / `DateTimeInput` | `label`+`value` / `label`+`value` / `options`+`value` / `value`+`max` / `value` |

函数（14 个）：`required` / `regex` / `length` / `numeric` / `email` / `formatString` /
`formatNumber` / `formatCurrency` / `formatDate` / `pluralize` / `openUrl` / `and` / `or` / `not`。

> 面板里的 `action` 不发给后端：点一下会在 Peek 底部的「动作回执」里显示
> `name / sourceComponentId / context`（可复制 JSON），用来验证交互链路。

## 四、怎么用

```bash
# 面板：添加字段 → 类型「A2UI 组件面」，点「载入示例 A2UI」看官方组件效果
nx-sk entry add-field <条目> --name 确认单 --type a2ui
nx-sk entry update <条目> --data @a2ui.json --dry-run
nx-sk entry get <条目> --json          # values.确认单 是 A2uiDoc（components + dataModel）
```

写入后读回：`nx-sk entry get <条目> --json`，改 `components` / `dataModel` 再 `entry update`。

## 五、面板

- 条目里只露一张**摘要卡**（标题 + 组件数）；正文在 **Peek**（默认侧边，可切居中 / 整页）。
- Peek 里是真正的 A2UI surface：组件由官方 `@a2ui/web_core` 的 universal custom elements
  （`a2ui-basic-text` / `a2ui-basic-button` / `a2ui-card` …）渲染，`@a2ui/react` 的
  `A2uiSurface` 负责挂载与响应式更新。
- 底部有「复制 JSON」；右侧「动作回执」区显示最近一次 action。
- 解析/校验报错（组件 schema 不合、缺 root、未知 catalog）会在 Peek 顶部列出，不让整页白屏。

## 六、常见坑

| 现象 | 原因 / 改法 |
| --- | --- |
| Peek 提示「缺 id 为 root 的根组件」 | `components` 里必须有一项 `id: "root"`；它通常是 `Column` / `Row` / `Card` |
| 组件显示不出来 / 顶部列 schema 报错 | props 不合 basic catalog 的 JSON Schema（如 `Button` 缺 `action`、`Slider` 缺 `max`）；按第四节的必填 props 补齐 |
| 提示「未注册的 catalog」 | `catalogId` 填了 basic v1 之外的值；删掉或填官方 basic 的 catalogId |
| 绑定不生效，文字是 `@path` 的原样 | `dataModel` 里没有对应路径（如 `{"@path":"/owner"}` 需要 `dataModel.owner`）；路径必须从 `/` 开头 |
| 点按钮没反应 | `action` 写了 `event` 才会触发；面板只在「动作回执」里显示，不发给后端 |
| 输入框改了没保存 | 输入回写的是 **surface 内**的数据模型（`dataModel` 的运行时副本）；要把改动落库，需要在提交后重新 `entry update` |