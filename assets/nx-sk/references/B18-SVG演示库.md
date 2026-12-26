# B18 · SVG 演示库（svg-hub 字段）

> 一个字段管**多枚 SVG 演示**：每枚演示是一枚图标 / 品牌标 / 带动画的图形，
> 可并存**多套风格**（如 line / duotone / color）做横向对比，每次保存把改动前
> 推入该风格的编辑历史（保留最近 5 条），改坏了能回滚。
> 想用之前先跑 `nx-sk field describe svg-hub` 看这份说明的机读版本。

## 一、什么时候用这个字段

| 你要做的事 | 用哪个字段 |
| --- | --- |
| 一枚图标，同时对比多套画法（线性 / 双色 / 纯配色） | **`svg-hub`**（本字段） |
| 模型写一段 HTML 片段当可视化卡片（单张、可交互） | `visualize`（B17-可视化卡片） |
| 多个 HTML 原型场景各有多套风格 | `html-hub`（B19-HTML原型库） |
| 只是把一堆原始 SVG 文件收进来 | `source` 资料袋 + 之后再整理 |

一句话判据：**要管理「一个 SVG 场景 × 多套风格 × 编辑历史」时用 svg-hub。**

## 二、值的形状

```json
{
  "v": 1,
  "schema": "nx-sk/svg-hub@1",
  "title": "导航图标",
  "summary": "一组导航图标的多套画法",
  "demos": [
    {
      "id": "d_abc123",
      "name": "search",
      "label": "搜索",
      "desc": "放大镜：线性版与双色版",
      "tags": ["icon", "nav"],
      "activeStyle": "line",
      "styles": [
        {
          "name": "line",
          "desc": "单色线性，跟随主题色",
          "slots": {
            "svg": "<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\">…</svg>",
            "css": "",
            "js": ""
          },
          "history": [
            { "id": "h_0123abcd", "at": "2026-01-01T00:00:00.000Z", "slots": { "svg": "…", "css": "", "js": "" } }
          ]
        },
        { "name": "duotone", "desc": "双色", "slots": { "svg": "…", "css": "", "js": "" }, "history": [] }
      ]
    }
  ]
}
```

- `demos[]`：一个演示 = 一枚 SVG（`name` 唯一，`label` 是显示名）。
- `styles[]`：同一枚 SVG 的多套整份实现；`slots` 三个槽位：`svg`（主槽位，完整 `<svg>` 元素）、`css`、`js`。
- `history[]`：每次 `put` 把**改动前**的槽位快照推入，保留最近 5 条；`history restore` 会先把当前状态也推入历史。
- 整份值住在**一个字段**里：导出 / 搬库 / 交给 AI 都只传这个字段，不散在磁盘目录里。

## 三、CLI 操作

先建字段（还没建的话）：

```bash
nx-sk entry block-add <条目> --name SVG演示库 --type svg-hub
```

之后都用 `--field` 指这个字段（`--entry` 必填：条目 id 或名称）：

```bash
# 看库里有什么
nx-sk svg-hub list --entry <条目> --field SVG演示库 --json

# 新建演示（带第一套风格）
nx-sk svg-hub add --entry <条目> --field SVG演示库 --demo search --label 搜索 --style line \
  --code-svg @search.svg --code-css 'svg{stroke:currentColor}'

# 读某套风格的完整源码
nx-sk svg-hub get --entry <条目> --field SVG演示库 --demo search --style line --json

# 改源码（自动进编辑历史）
nx-sk svg-hub put --entry <条目> --field SVG演示库 --demo search --style line --code-svg @search.svg

# 再加一套风格做对比
nx-sk svg-hub style add --entry <条目> --field SVG演示库 --demo search --style duotone --copy-from line --desc "双色版"
nx-sk svg-hub style switch --entry <条目> --field SVG演示库 --demo search --style duotone
nx-sk svg-hub style rm --entry <条目> --field SVG演示库 --demo search --style duotone

# 编辑历史：看 / 读 / 回滚
nx-sk svg-hub history list --entry <条目> --field SVG演示库 --demo search --style line
nx-sk svg-hub history read --entry <条目> --field SVG演示库 --demo search --style line --snapshot <历史id>
nx-sk svg-hub history restore --entry <条目> --field SVG演示库 --demo search --style line --snapshot <历史id>

# 改演示信息 / 删除
nx-sk svg-hub update --entry <条目> --field SVG演示库 --demo search --label 放大镜 --desc "改了一笔" --tags icon,nav
nx-sk svg-hub rm --entry <条目> --field SVG演示库 --demo search
```

- 所有写命令都能先加 `--dry-run` 演练（看将要发生什么，不落盘）。
- 长内容用 `--code-svg @文件.svg`（也认 `-` 读标准输入）。
- 面板也能做同样的事：条目页点入口卡进入 Peek 子页 → 左侧代码编辑器、右侧实时预览、顶部切风格、底部看历史并回滚；`Ctrl+S` 保存。

## 四、面板布局（Peek 子页）

- **管理区**：搜索框 + 标签筛选 + 演示卡片网格（每张卡片预览当前风格、标风格数 / 标签）；「新建演示」内联起名。
- **工作台**：左上角返回；右上角风格下拉 + 描述 + 「新增风格」；主体左「三个槽位编辑器（SVG / CSS / JS）」右「实时预览」（可切手机 / 电脑视口）；底部「编辑历史（最近 5 条）」可恢复。
- 改动走草稿保存链：`保存` 按钮或 `Ctrl+S` 才把新值写回字段；未保存时切换风格 / 返回会先确认。

## 五、常见坑

| 现象 | 原因 / 改法 |
| --- | --- |
| 预览很小 / 不变形 | svg 槽位要写完整 `<svg viewBox="…">`；预览壳会把它撑满并保持长宽比 |
| 颜色在不同主题下看不清 | 写死色值了；用 `currentColor` 或 CSS 变量 |
| 历史里没有可回滚的 | 只有 `put` 真改到内容时才会推入历史；无变化会返回 `skipped` |
| 删除风格被拒 | 演示至少要保留一套风格；先新增再删旧的 |
| 字段里看不到手工改的 JSON | 值形状不对被归一化了；用命令写或按「二、值的形状」给 `entry update --data` |
