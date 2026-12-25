# B19 · HTML 原型库（html-hub 字段）

> 一个字段管**多个 HTML 原型演示**（登录按钮、定价卡片、表单…）：每个演示可并存
> **多套原型风格**（minimal / dark / glass…）做横向对比，每个风格三个槽位（HTML / CSS / JS），
> 每次保存把改动前推入该风格的编辑历史（保留最近 5 条），改坏了能回滚。
> 想用之前先跑 `nx-sk field describe html-hub` 看这份说明的机读版本。

## 一、什么时候用这个字段

| 你要做的事 | 用哪个字段 |
| --- | --- |
| 一个场景（如登录按钮）要对比多套 HTML 原型风格 | **`html-hub`**（本字段） |
| 模型写一段 HTML 当可视化卡片（单张、可交互） | `visualize`（B17-可视化卡片） |
| 多个 SVG 样式对比 | `svg-hub`（B18-SVG演示库） |
| 一段普通说明正文 | `md` |

一句话判据：**html-hub 管「多个场景 × 多套原型风格 × 编辑历史」；visualize 只管一张卡片。**

## 二、值的形状

```json
{
  "v": 1,
  "schema": "nx-sk/html-hub@1",
  "title": "组件原型库",
  "summary": "登录 / 注册的原型风格对比",
  "demos": [
    {
      "id": "d_abc123",
      "name": "login-btn",
      "label": "登录按钮",
      "desc": "一个场景多套风格",
      "tags": ["button", "login"],
      "activeStyle": "minimal",
      "styles": [
        {
          "name": "minimal",
          "desc": "极简描边",
          "slots": {
            "html": "<button class=\"btn\" type=\"button\">登录</button>",
            "css": ".btn{padding:8px 16px;border:1px solid currentColor;background:none}",
            "js": ""
          },
          "history": [
            { "id": "h_0123abcd", "at": "2026-01-01T00:00:00.000Z", "slots": { "html": "…", "css": "…", "js": "" } }
          ]
        }
      ]
    }
  ]
}
```

- `demos[]`：一个演示 = 一个场景（`name` 唯一，`label` 是显示名）。
- `styles[]`：同一场景的多套原型实现；`slots` 三个槽位：`html`（主槽位）、`css`、`js`。
- `history[]`：每次 `put` 把**改动前**的槽位快照推入，保留最近 5 条。
- 整份值住在**一个字段**里：导出 / 搬库 / 交给 AI 都只传这个字段。

## 三、CLI 操作

先建字段（还没建的话）：

```bash
nx-sk entry block-add <条目> --name HTML原型库 --type html-hub
```

之后都用 `--field` 指这个字段（省略 `--entry` = 默认条目）：

```bash
# 看库里有什么
nx-sk html-hub list --field HTML原型库 --json

# 新建演示（带第一套风格）
nx-sk html-hub add --field HTML原型库 --demo login-btn --label 登录按钮 --style minimal \
  --code-html '<button class="btn" type="button">登录</button>' \
  --code-css '.btn{padding:8px 16px;border:1px solid #333;border-radius:8px}'

# 读某套风格的完整源码
nx-sk html-hub get --field HTML原型库 --demo login-btn --style minimal --json

# 改源码（自动进编辑历史；长内容用 @文件）
nx-sk html-hub put --field HTML原型库 --demo login-btn --style minimal --code-html @btn.html --code-js @btn.js

# 再加一套风格做对比
nx-sk html-hub style add --field HTML原型库 --demo login-btn --style dark --copy-from minimal --desc "深色版"
nx-sk html-hub style switch --field HTML原型库 --demo login-btn --style dark
nx-sk html-hub style rm --field HTML原型库 --demo login-btn --style dark

# 编辑历史：看 / 读 / 回滚
nx-sk html-hub history list --field HTML原型库 --demo login-btn --style minimal
nx-sk html-hub history read --field HTML原型库 --demo login-btn --style minimal --snapshot <历史id>
nx-sk html-hub history restore --field HTML原型库 --demo login-btn --style minimal --snapshot <历史id>

# 改演示信息 / 删除
nx-sk html-hub update --field HTML原型库 --demo login-btn --label 登录按钮 --desc "加了 loading 态" --tags button,login
nx-sk html-hub rm --field HTML原型库 --demo login-btn
```

- 所有写命令都能先加 `--dry-run` 演练。
- 长内容用 `--code-html @文件.html`（也认 `-` 读标准输入）。
- 面板同样能做：条目页点入口卡进 Peek 子页 → 左侧三槽位编辑器、右侧实时预览（可切手机 / 电脑视口）、顶部切风格、底部历史回滚；`Ctrl+S` 保存。

## 四、预览壳怎么组装

- `html` 槽位写片段（`<button>` / `<div>`…）时，预览壳补 `<html><head><style>…` 并把 `css`、`js` 分别放进 `<style>` 与片段末尾的 `<script>`，默认居中显示。
- `html` 槽位写了完整 `<html>` 文档时，只补缺失的 `<style>`（进 `</head>` 前）与 `<script>`（进 `</body>` 前），其余原样。
- 预览跑在隔离 iframe 里：能执行脚本，但拿不到宿主页面与条目数据。

## 五、常见坑

| 现象 | 原因 / 改法 |
| --- | --- |
| 多个风格混在一起 | 一个演示只放一个场景；不同场景另建演示（`--demo`） |
| 历史里没有可回滚的 | 只有 `put` 真改到内容时才会推入历史；无变化会返回 `skipped` |
| 删除风格被拒 | 演示至少要保留一套风格；先新增再删旧的 |
| js 不执行 | 检查是不是被沙箱策略拦下，或脚本写在了 `html` 槽位里（应放 `js` 槽位） |
| 字段里看不到手工改的 JSON | 值形状不对被归一化了；用命令写或按「二、值的形状」给 `entry update --data` |
