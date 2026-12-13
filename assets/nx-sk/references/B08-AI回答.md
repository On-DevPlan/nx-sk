# B08 · AI 回答（artifact 字段）

> 值 = 一段**结构化的 AI 回答**：元信息 + 一组有类型的 block（标题 / 指标 / 表格 / 时间线…）。
> 适合「让 AI 把答案写成能读、能扫的东西」，而不是往一个 textarea 里灌一大段 markdown。

## 值是什么

```json
{
  "v": 1,
  "kicker": "AI 分析",
  "title": "本周部署风险",
  "summary": "一句话结论",
  "tags": ["部署"],
  "fields": [
    { "type": "heading", "id": "h1", "text": "结论" },
    { "type": "metrics", "id": "m1", "items": [{ "label": "风险项", "value": "3" }] },
    { "type": "table", "id": "t1", "columns": ["项", "状态"], "rows": [["A", "已修"]] }
  ]
}
```

- `fields[]` 每项必须有 `type` 与 `id`；其余 props 由该 type 的渲染器约定。
- **未知 type 自动降级成文本**——agent 加新 block 类型不会把整条打挂。
- 空文档（没有 block、没有标题/摘要）不落盘。

## 怎么用

```bash
# 面板：添加字段 → 类型「AI Artifact」，点开 Peek 贴 JSON / 用示例
nx-sk entry add-field <条目> --name 分析 --type artifact
nx-sk entry update <条目> --data @artifact.json --dry-run
nx-sk entry get <条目> --json          # values.分析 是原始文档
```

## 面板

- 条目里只露一张**摘要卡**（标题 + block 数）；真正的阅读 / 操作全在 **Peek**（默认侧边，可切居中 / 整页）。
- Peek 里可改 block、复制整份 JSON。

## 与相邻字段的边界

| 需求 | 用 |
| --- | --- |
| AI 的**结构化**回答（多块、可扫读） | `artifact`（本字段） |
| 一段**连续**的图文正文 | `md`（`B03-图文`） |
| 需要用户逐条拍板的问题 | `grill`（`B10-对齐确认单`） |
| 一张有公式的表 | `table`（`B01-表格`） |

## 常见错

| 现象 | 原因 | 改法 |
| --- | --- | --- |
| 面板只显示空白卡 | 值不是合法 ArtifactDoc | `entry get --json` 读回，按 `fields[]` 重建 |
| 某个 block 显示成一段文字 | 那个 `type` 没有渲染器 | 正常降级；改用已有 type 或当文本用 |
| 写了不保存 | 空文档不落盘 | 至少给一个 block 或标题 |
