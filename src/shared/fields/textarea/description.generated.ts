// AUTO-GENERATED —— 由 scripts/gen-field-describe.mjs 生成，勿手改。
//
// textarea 的**长描述**（FieldDescribe.long）：特殊字段直接取自随包手册 B 序列对应篇
// （assets/nx-sk/references/B*.md）；没有独立 B 篇的标量字段取自
// scripts/field-long-descriptions.mjs 的完整手册（同样分小节，不是一句话）。
// 改 B 篇后跑 `node scripts/gen-field-describe.mjs` 重新生成；新鲜度由
// tests/unit/field-describe.test.mjs 对账。

export const description = "# 多行文本（textarea 字段）\n\n> 存「一整段纯文本」：长说明、备注、会议记录、多行命令片段。\n> 它**不解析 Markdown**、不挂图片、不渲染待办；要这些效果（标题 / 粗体 / 图片 / `- [ ]`）请用 `md`。\n> 只要一行短值 → `text`。\n\n## 一、值形状\n\n- 值是一个字符串，**换行原样保留**；没有格式语义（不会被当成 Markdown 渲染）。\n- 空串 / 纯空白视为未填：写入归一成 `null`；非空值原样保存。\n- 字段定义没有类型特有选项。\n\n## 二、什么时候用\n\n| 要存的东西 | 用 |\n| --- | --- |\n| 长说明 / 备注 / 纯文本片段 | `textarea`（本字段） |\n| 一行短值（姓名 / 编号 / 链接） | `text` |\n| 要标题、粗体、待办、图片、GFM 表格 | `md`（`B03-图文`） |\n| 交给视图渲染的 HTML 卡片 | `visualize`（`B17-可视化卡片`） |\n\n## 三、写入\n\n```bash\nnx-sk entry add-field <条目> --name 备注 --type textarea\nnx-sk entry update <条目> --set '备注=第一行\n第二行' --dry-run\nnx-sk entry update <条目> --data @notes.json    # 多行值建议用 --data @file.json，避免 shell 引号转义\n# notes.json 形状：{ \"备注\": \"第一行\\n第二行\" }\n```\n\nWindows 下多行文本建议写 `--data @file.json`，不要跟 shell 引号搏斗。\n\n## 四、读取\n\n```bash\nnx-sk entry get <条目> --json     # values.<字段key> 是含换行的字符串\nnx-sk entry get <条目>            # 文本渲染：原样输出多行\n```\n\n## 五、面板\n\n- 控件是**自动增高的多行输入框**，随内容撑高；不渲染任何 Markdown 语法。\n- 文档视图里按正文段落排版（占满整宽）。\n\n## 六、常见错\n\n| 现象 | 原因 | 改法 |\n| --- | --- | --- |\n| 写了 `- [ ]` 点不动 | textarea 不解析 Markdown | 改用 `md` 字段 |\n| 图片 / 表格不显示 | 同上，textarea 是纯文本 | 改用 `md` 字段 |\n| 命令行写入多行被截断或转义错 | shell 引号吃掉了换行 | 用 `--data @file.json` |\n| 只有一行却用了 textarea | 值语义仍是纯文本 | 无碍；可换 `text` 更贴切 |";
