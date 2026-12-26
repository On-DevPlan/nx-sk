# B19 · HTML 原型库（html-hub 字段）

> 一个字段管**多个 HTML 原型演示**（登录按钮、定价卡片、表单…）：每个演示可并存
> **多套原型风格**（minimal / dark / glass…）做横向对比，每个风格三个槽位（HTML / CSS / JS），
> 每次保存把改动前推入该风格的编辑历史（保留最近 5 条），改坏了能回滚。
> 源码有**两种模式**：简单场景把 HTML / CSS / JS 写进风格的 slots；复杂场景用**文件链接**
> 指向 `~/nx-sk/html-hub/`（与附件中心 `~/nx-sk/files/` 并列）里的本地 html 文件 / 目录组。
> **存储（v17）**：字段 JSON 只留轻量元数据 + 演示级 `data: "long-data:<id>"` 链接；**一张入口卡片
> （一个演示）一条 long-data**，装着该演示下全部风格的长内容（slots + 编辑历史），住内置长数据区
> （`field_data_long`）；读取字段不回填长内容，点开某张卡片才按需取它的整张内容。
> 想用之前先跑 `nx-sk field describe html-hub`。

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
- **落盘紧凑形状（v17）**：上面是逻辑视图；真正存进 `field_data.value` 的 JSON 里，
  每个演示（一张入口卡片）只有 `{ id, name, label?, desc?, tags, activeStyle, data: "long-data:<id>", sig, styles: [{ name, desc?, link?, historyCount }] }`：
  该演示下全部风格的 `{ name, slots, history }` 作为一个 payload 搬进内置长数据区 `field_data_long`
  （**一张入口卡片一条 long-data**；`field_data_id` 归到该字段值行，`ext` 放卡片身份与各风格的
  sizes / historyCount 等类型元信息）。`long-data` 不做版本管理；`sig` 是整张卡片 payload 的
  内容指纹（内容变了紧凑 JSON 跟着变，字段历史才能感知）；`field_history` 仍保存完整快照，
  恢复时再拆回链接 + 长数据。
- **两种源码模式（按风格各自选择，同一字段里可混用）**：
  - **内联模式**（简单）：`slots` 里直接放 HTML / CSS / JS，值跟着字段走，导出 / 搬库 / 交给 AI 都只传这一个字段。
  - **文件链接模式**（复杂本地文件组）：风格上加 `link`，指向 `~/nx-sk/html-hub/` 里的本地文件；
    `slots` 留空，源码按链接从磁盘加载，不复制进 JSON。

```json
{
  "name": "minimal",
  "desc": "从本地文件组加载",
  "link": { "html": "login-btn/index.html", "css": "login-btn/style.css", "js": "login-btn/script.js" },
  "slots": { "html": "", "css": "", "js": "" },
  "history": []
}
```

- 文件链接的路径一律相对 `~/nx-sk/html-hub/`（与附件中心 `~/nx-sk/files/` **并列**的目录），
  不允许盘符 / 绝对路径 / `..`；一个演示 = 一个 `.html` 文件（或一个目录组）。
- 字段 JSON 只存链接，文件本体在 `~/nx-sk/html-hub/`；搬库 / 备份时记得连这个目录一起拷。
- 长数据定位符：`long-data:<id>`（内置键值对区，像附件库但数据在库内）。
  查看/管理：`nx-sk long-data get long-data:<id>`（`--meta-only` 只看 ext）、
  `nx-sk long-data list --field-data-id <字段值行id> --limit 20 --offset 0`、
  `nx-sk long-data put --value @file --ext '{…}'`、`nx-sk long-data rm long-data:<id>`。

## 三、CLI 操作

先建字段（还没建的话）：

```bash
nx-sk entry block-add <条目> --name HTML原型库 --type html-hub
```

之后都用 `--field` 指这个字段（`--entry` 必填：条目 id 或名称）：

```bash
# 看库里有什么
nx-sk html-hub list --entry <条目> --field HTML原型库 --json

# 新建演示（带第一套风格）
nx-sk html-hub add --entry <条目> --field HTML原型库 --demo login-btn --label 登录按钮 --style minimal \
  --code-html '<button class="btn" type="button">登录</button>' \
  --code-css '.btn{padding:8px 16px;border:1px solid #333;border-radius:8px}'

# 读某套风格的完整源码
nx-sk html-hub get --entry <条目> --field HTML原型库 --demo login-btn --style minimal --json

# 读整张入口卡片（该演示下全部风格的源码 + 历史快照）
nx-sk html-hub get --entry <条目> --field HTML原型库 --demo login-btn --all-styles --json

# 改源码（自动进编辑历史；长内容用 @文件）
nx-sk html-hub put --entry <条目> --field HTML原型库 --demo login-btn --style minimal --code-html @btn.html --code-js @btn.js

# 再加一套风格做对比
nx-sk html-hub style add --entry <条目> --field HTML原型库 --demo login-btn --style dark --copy-from minimal --desc "深色版"
nx-sk html-hub style switch --entry <条目> --field HTML原型库 --demo login-btn --style dark
nx-sk html-hub style rm --entry <条目> --field HTML原型库 --demo login-btn --style dark

# 编辑历史：看 / 读 / 回滚
nx-sk html-hub history list --entry <条目> --field HTML原型库 --demo login-btn --style minimal
nx-sk html-hub history read --entry <条目> --field HTML原型库 --demo login-btn --style minimal --snapshot <历史id>
nx-sk html-hub history restore --entry <条目> --field HTML原型库 --demo login-btn --style minimal --snapshot <历史id>

# 改演示信息 / 删除
nx-sk html-hub update --entry <条目> --field HTML原型库 --demo login-btn --label 登录按钮 --desc "加了 loading 态" --tags button,login
nx-sk html-hub rm --entry <条目> --field HTML原型库 --demo login-btn
```

文件链接模式（本地文件组 → 导入到 `~/nx-sk/html-hub/` 并链接）：

```bash
# 单个 .html 作为演示（html 里引用的本地 css/js 会按相对位置一起导入）；
# 目录组也可以（目录里放 index.html，或唯一的 .html 作为入口，其余 css/js 一起链接）
nx-sk html-hub add --entry <条目> --field HTML原型库 --demo login-btn --label 登录按钮 --file ./login.html
nx-sk html-hub add --entry <条目> --field HTML原型库 --demo pricing --file ./pricing-card/

# 已有演示/风格改成文件链接（不存在会自动新建风格）；也可直接给 ~/nx-sk/html-hub/ 里的相对路径
nx-sk html-hub link --entry <条目> --field HTML原型库 --demo login-btn --style minimal --file ./login-group/
nx-sk html-hub link --entry <条目> --field HTML原型库 --demo login-btn --style dark --file login-btn/dark/index.html

# 文件链接风格照常 put（写回本地文件并进历史）/ get（按链接读盘）/ history restore（快照写回文件）
nx-sk html-hub put --entry <条目> --field HTML原型库 --demo login-btn --style minimal --code-css '.btn{padding:10px}'
nx-sk html-hub get --entry <条目> --field HTML原型库 --demo login-btn --style minimal --json

# 转回内联（把当前文件内容写进 JSON slots；磁盘文件保留）
nx-sk html-hub unlink --entry <条目> --field HTML原型库 --demo login-btn --style minimal
```

- 外部文件 / 目录会复制到 `~/nx-sk/html-hub/<演示名>/`（重名自动加 `-2` 后缀，不覆盖旧文件）；
  已经在 `~/nx-sk/html-hub/` 里的文件则直接引用、不复制。
- 单文件导入时：`<link href>` / `<script src>` 指向的本地 css/js 会被识别并一起拷进该演示目录；
  没有显式引用时回退到同名旁挂文件（`<html文件名>.css` / `<html文件名>.js`）。
- 文件链接风格在面板工作台里是**只读预览**：改源码请编辑本地文件，或用 `html-hub put` 写回。

- 所有写命令都能先加 `--dry-run` 演练。
- 长内容用 `--code-html @文件.html`（也认 `-` 读标准输入）。
- 面板同样能做：条目页点入口卡进 Peek 子页 → 左侧三槽位编辑器、右侧实时预览（可切手机 / 电脑视口）、顶部切风格、底部历史回滚；`Ctrl+S` 保存。
- 按需加载：打开画廊只读卡片元数据与链接（卡片显示「点击打开查看预览」）；点开某张卡片（一个演示）
  才按它的 `data` 链接取整张 long-data 内容（该演示下全部风格的 slots + 编辑历史快照），切风格不再重复取；
  编辑时保存仍写回原字段，落库由服务端自动压回紧凑形状（长内容回 long-data）。

## 四、预览壳怎么组装

- `html` 槽位写片段（`<button>` / `<div>`…）时，预览壳补 `<html><head><style>…` 并把 `css`、`js` 分别放进 `<style>` 与片段末尾的 `<script>`，默认居中显示。
- `html` 槽位写了完整 `<html>` 文档时，只补缺失的 `<style>`（进 `</head>` 前）与 `<script>`（进 `</body>` 前），其余原样。
- 文件链接模式不走上面的补壳：预览 iframe 直接加载 `~/nx-sk/html-hub/` 下的原样文件流
  （同级 css / js / 图片按相对路径自然解析），同样放在 `sandbox="allow-scripts"`（不给 `allow-same-origin`）的隔离 iframe 里。
- 预览跑在隔离 iframe 里：能执行脚本，但拿不到宿主页面与条目数据。

## 五、常见坑

| 现象 | 原因 / 改法 |
| --- | --- |
| 多个风格混在一起 | 一个演示只放一个场景；不同场景另建演示（`--demo`） |
| 历史里没有可回滚的 | 只有 `put` 真改到内容时才会推入历史；无变化会返回 `skipped` |
| 删除风格被拒 | 演示至少要保留一套风格；先新增再删旧的 |
| js 不执行 | 检查是不是被沙箱策略拦下，或脚本写在了 `html` 槽位里（应放 `js` 槽位） |
| 字段里看不到手工改的 JSON | 值形状不对被归一化了；用命令写或按「二、值的形状」给 `entry update --data` |
| `entry get` 里没有 slots / history | v17 起长内容在 long-data，字段只在演示上存 `data` 链接；用 `html-hub get --demo --style`（或 `--demo --all-styles`）按链接加载，或 `long-data get <ref>` |
| 画廊卡片显示「点击打开查看预览」 | 正常：画廊不批量取长内容，点开某张卡片才按需加载它的整张内容 |
| 字段历史恢复后源码不对 | 字段历史存完整快照并拆回 long-data；恢复后用 `html-hub get --demo --style` 读回确认 |
| 文件链接预览空白 / `get` 报文件缺失 | `~/nx-sk/html-hub/` 下的文件被挪走或删了；放回去或用 `html-hub link --file` 重新导入 |
| 文件链接风格在面板里改不了源码 | 文件链接模式面板只读预览；改本地文件，或用 `html-hub put` 写回 / `html-hub unlink` 转回内联 |
| `--file` 与 `--code-*` 一起给被拒 | 两种模式互斥：内联给 `--code-*`，文件链接给 `--file`（已内联的风格用 `html-hub link` 切模式） |
| 目录导入找不到入口 | 目录里要有一个 `index.html`（或唯一的 `.html` 文件）作为演示入口 |
