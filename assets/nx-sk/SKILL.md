---
name: nx-sk
description: 本机个人资源管理器——条目化存储个人信息、场景凭据（账号/密码/令牌/大模型 API Key）、可复用部署配置（Dockerfile / compose / k8s）、原始资料与附件，用条目目录树组织；CLI 与 Web 面板同源，支持按 tag 检索与轻量快速搜索，敏感字段密文落盘；内置 source 命令任务队列（task list / task mark）与 Jev 语义定位（entry route）。当用户要领取 source 里的命令、按需求定位条目、记录/更新信息、填求职档案、记账号密码或存 API Key、把凭据渲染成配置文件、存/取部署配置、把一堆杂乱资料整理进库、把 PDF 转成图文 SOP、排毕业论文格式，或起一个个人资料面板时使用。触发词：nx-sk、个人资源管理器、个人信息、求职档案、条目、条目模板、目录树、文件夹、分组、字段、密钥、API key、密文、凭据、账号密码、令牌、token、配置渲染、导出、导入、迁移、面板、serve、部署配置、Dockerfile、docker-compose、k8s、原始资料、source、整理、归档、PDF、SOP、图文步骤、毕业论文、格式规范、三线表、参考文献、needdo、收件箱、混乱数据、tag、标签、搜索、entry search、默认条目、status、desc、条目说明、命令任务、task list、task mark、entry source、entry route、Jev、定位条目。不适用：纯问答与不需要落盘的临时讨论；也不适用于把密钥同步/上传到远程服务——nx-sk 只在本机落盘，不做任何上传。
---

# nx-sk · 本机个人资源管理器

一句话：**把「你的信息」按条目存起来，用目录树组织；条目自包含字段结构与值，CLI 与 Web 面板是同一套业务。**

数据落在 `~/nx-sk/`（可用 `NX_SK_HOME` 覆盖），**永远在仓库之外**。
首次运行只播种一个「字段样例」条目和它的示例内容；其余结构随写随建。
左侧导航是**条目父子树**：有子条目就是文件夹，没有独立的「模板容器」。

## 两条序列（先判，再动手）

- **A 序列 = 四种动作（存 / 读 / 存 / 认字段）**：A01 领取 source 里的命令（存）→ A02 定位条目（读）→ A03 命令案例模板（存）→ A04 字段使用 SOP（先用 `field describe` 认字段，再动手）。
- **B 序列 = 特殊字段（怎么用这个字段）**：一个字段一篇，写到某个特殊字段时翻对应那篇。

| 要做的动作（A） | ref | 一句话 |
| --- | --- | --- |
| 领取 source 里的命令 | `A01-领取source命令` | `task list` 找队列 → 把 source 所在条目设成默认条目 → 执行 → `task mark` 回写 |
| 定位要处理的条目 | `A02-定位条目` | 用户指路或 `entry route`（Jev）→ `entry get` 读信息 → 设为默认条目 |
| 按结构写入的命令模板 | `A03-命令案例模板` | 标量 / 密文 / 图文 / 附件 / 引用 / 表格 / 清单 / 容器…各给可抄的命令 |
| 认字段：先 describe 再动手 | `A04-字段使用SOP` | `nx-sk field list` 看全部短描述 → `nx-sk field describe <类型>` 拿长描述 + 专属子命令 |

| 特殊字段（B） | ref | 一句话 |
| --- | --- | --- |
| 表格：每行列不同、要类型/公式/统计 | `B01-表格` | 列结构归数据；写入即体检；面板列头 ⋮ 改列 |
| 结构清单：列固定、行变长 | `B02-结构清单` | 列在字段定义里，值是行数组；敏感列密文 |
| 图文：说明 + 截图混排 | `B03-图文` | 图片只认 `![说明](f_xxx)`；待办即正文 |
| 附件：二进制原件 | `B04-附件` | 值是附件 id 数组；三种引用都算已引用 |
| 原始资料袋：先乱入后整理 | `B05-原始资料` | 每条自带；原件受保护；不计完整度 |
| 密文：密码 / token / 证件号 | `B06-密文` | 落盘 AES-256-GCM；默认原文，`--mask` 打码 |
| 资源引用：指向条目/字段/附件 | `B07-资源引用` | locator 数组；面板内联实时值 + 悬浮预览 |
| AI 回答：结构化多块内容 | `B08-AI回答` | block 数组；主页摘要卡，正文在 Peek |
| 快捷键：组 → 条目 → 物理键位 | `B09-快捷键` | 存 `KeyboardEvent.code`，换布局不错位 |
| 对齐确认单：让用户逐条拍板 | `B10-对齐确认单` | 问题 + 答案 + ack 都在值里；只认 `ack.status` |
| 概念与放置：为什么这么设计、东西放哪 | `B11-概念与放置` | 心智模型、默认条目、聚合点 |
| 踩过的坑 | `B12-踩坑合集` | PDF、论文、归档三组真实踩坑 |
| 快速响应：左贴右答、按模板流式生成 | `B13-快速响应` | 模板 `{{input}}`；历史（输入+输出）全在值里；连接走设置表 |
| 数据库设计：可视化表结构画布 | `B14-数据库设计` | 表/列/外键/评论都在值里；`dbdesign get/set/note/import/parse/layout/export`；DDL 出 PG/MySQL |
| 思维导图：节点画布 + Markdown 互转 | `B16-思维导图` | `mindmap get/set/import/export`；入口卡报节点规模，Peek 画布 |
| 可视化卡片：模型写一段 HTML 在沙箱里跑 | `B17-可视化卡片` | 片段 = `<style>`+标记+`<script>`；颜色只用变量；沙箱断网、够不到宿主 |
| 界面各层的标准叫法：Peek 子页 | `B15-界面各层的标准叫法` | 主页面 / Peek 子页 / 三种形态（侧边预览·居中预览·整页）；别叫三视面板/次层 |
| SVG 演示库：多枚 SVG × 多套风格对比 | `B18-SVG演示库` | `svg-hub list/get/add/put/style/history`；每条演示多套风格并存，保存自动进历史（最近 5 条） |
| HTML 原型库：多个原型 × 多套风格对比 | `B19-HTML原型库` | `html-hub list/get/add/put/style/history/link/unlink`；字段只存卡片 / 风格元数据 + 演示级 `long-data:<id>` 链接（一张入口卡片一条，点开卡片才按需加载整张内容），支持内联 / `--file` 文件链接；工作台在 Peek | 
| Rive 动画：多个 .riv 动画 × 多套风格对比 | `B20-Rive动画` | `rive list/get/add/put/style/history`；base64 资产引用，工作台在 Peek（沙箱里播放） |
| Blender 建模：多个 .glb/.blend 模型 × 多套风格对比 | `B21-Blender建模` | `blender list/get/add/put/style/history`；.glb 真 3D 预览、.blend 降级元信息 |

> A 引用 B、不复制 B：A 只说「做这步 → 见 B0x」。机械格式（值形状、公式、列定义）只在 B 序列各篇写一份。
> 起名规矩：**A 一律是动作**（领 / 定位 / 存 / 认字段），
> **B 一律是字段名或名词知识**（表格 / 结构清单 / 图文 / … / 概念与放置）。

## 三条核心不变量

1. **结构归条目。** 条目自己持有字段结构（分组是其中一种可选容器）；
   想复用一套结构时从现有条目复制（`entry add --from <条目>`），复制完两边独立、互不回刷。
   台账不拦写入——`--set 任意键=值` 一律能存，没见过的键自动登记（键就是键，中文也行）。
   但**没登记的值面板看不见**，所以「写新键」= 顺手登记。
2. **面板与 CLI 是同一套业务。** 面板能做的 CLI 都能做，参数名与错误码一致。
3. **失败抛异常（退出码 1），业务结果返回 `{status}`（退出码 0）。** `conflict` / `blocked` / `skipped`
   都是正常返回，看 `status` 而不是退出码。

## 第 0 步：先 `status`，有任务再看 `task list`

每次会话开头、或换了一个话题 / 条目，先跑这几条：

```bash
nx-sk status                    # 默认条目 + 它这一支的条目（含 desc）+ 该怎么动的提示词
nx-sk status --json             # 同一份上下文的结构化形态（要精确取字段时用）
nx-sk task list                 # 还有哪些待领取的 source 命令任务（默认只列 pending）
```

`status` 一次回答三件事：**在操作哪条**（默认条目与祖先链）、**周围有什么**（广度优先的子条目，
最多 `entryScopeLimit` 条，默认 5；默认先带直接子条目，再往孙条目走）、**该怎么动**
（哪些命令能省略 `<ref>`、写值前该看什么）。默认输出就是提示词，不需要再翻文档。

- 用户说「某个条目的 source 里有个任务」→ 走 `A01-领取source命令`：领到的命令**默认作用于 source 所在条目**，
  并把该条目设成 `defaultEntry`（**后续会话也默认建立在它基础上**）。
- 用户只给了一句需求、没说条目 → 走 `A02-定位条目`：`entry route`（Jev）或用户直接给的条目定位，
  读出信息后把该条目设为默认条目。
- 没设默认条目：`status` 会给候选，并提示 `nx-sk setting set --set defaultEntry=<条目id或标题>`。
  先设再动，不要靠猜。
- 上下文被截断（「还有 N 条没带出来」）：先用 `entry context` / `entry list --parent` 下钻，
  不要凭标题猜。默认只带 5 条——超过 8 条 agent 就开始认串；该数在设置里可调（1–50）。
- 换了项目 / 话题：顺手把默认条目改到新条目，后面所有省略 `<ref>` 的命令才落在正确的地方。

### 默认条目如何影响命令

| 场景 | 省略 `<ref>` 时 | 必须显式给 id |
| --- | --- | --- |
| 读 / 改内容 | `entry get/update/table/history/field-history/add-field/field-update`、`entry context`、`source get/add/update` → 默认条目 | — |
| 新建子条目 | `entry add --parent <默认条目>` 是常见用法，但父级仍要写 | — |
| 破坏性动作 | —（刻意不回落） | `entry remove` / `entry move` / 改标题 |
| 密钥 | `key set/get/list/remove` 作用于承载 `keys` 清单的条目 | — |

> 破坏性动作不回落是设计：一次手滑的 `entry remove` 不该删掉默认条目整棵子树。
> 这张表对 A 序列各篇**同样生效**——各篇里的 `<条目>` 都遵循「省略 = 默认条目」，不逐篇重复。

### desc：每条条目的「一句话」（50–100 字）

- 新建就写：`nx-sk entry add --title "名" --desc "这条是什么"`；补写：`entry update <id> --desc "…"`。
- **长度口径：50–100 字**（中文按字符算）。一句话讲清三件事：**这条装什么、给谁用、和相邻条目差在哪**。
  太短（<20 字）等于标题复述，`status` 与 `entry route` 都分辨不出相近条目；太长（>150 字）会被截断，
  也挤占上下文。
- 它不是字段：不进 `values`、不进完整度、不占块版式；`status` / `entry list` / `entry get` 会带出来，
  导出 / 导入也保留。
- 找还没写的：`nx-sk entry list --missing-desc`；`status` 也会报「其中 N 条还没写 desc」。
- 与 tag 的分工：tag 是**横切分类**（客户 / 部署 / 论文），desc 是**这一条自己的说明**，两者互补。
- 已经存在的老条目也可以补：按上面的口径重写，让 `entry route` 能靠 desc 认条目。

写 desc 的对照：

| 写法 | 例 |
| --- | --- |
| ❌ 标题复述 | 「部署配置」 |
| ✅ 50–100 字 | 「各项目的 docker compose 与 k8s 清单：一个项目一条，含镜像、端口、环境变量占位符与上线步骤；凭据不在正文，指向该项目的场景条目。」 |

零知识主力命令：

```bash
nx-sk field list                            # 先看全部字段类型的短描述（不知道用哪种字段时）
nx-sk field describe <类型>                  # 拿某个字段的长描述（手册）+ 专属子命令（见 A04-字段使用SOP）
nx-sk entry fields --json                   # 填之前先看台账，别猜字段名
nx-sk entry get                             # 省略 <ref> = 读默认条目（含 desc / 完整度 / 未填清单）
nx-sk entry update --set 字段=值              # 省略 <ref> = 改默认条目；先加 --dry-run
nx-sk entry add --title "新条目" --parent <父条目> --desc "50–100 字说明"
nx-sk entry tree --json                     # 目录树（左侧导航同源）
nx-sk entry search --q "关键词" --json       # 轻量定位；找不到再新建
nx-sk entry route "一句需求" --json           # Jev 按需求定位（见 A02-定位条目）
```

## 字段速查（细节见 B 序列对应篇）

| 类型 | 值 | 一句话 | 详见 |
| --- | --- | --- | --- |
| text / textarea / number / date / month / bool / select / tags | 标量 | `select.options` 是候选不是白名单 | — |
| secret | 密文对象 | 落盘 AES-256-GCM，读出默认原文，`--mask` 打码 | `B06-密文` |
| file | 附件 id **数组** | 物理文件在 `~/nx-sk/files/`，同 sha256 去重 | `B04-附件` |
| md | markdown 字符串 | 图片只认 `![说明](f_xxx)` 与 http(s) 外链；`- [ ]` 可勾 | `B03-图文` |
| entrylist | 行对象数组 | 列在字段定义的 `fields` 里声明，`sensitive` 列同样加密 | `B02-结构清单` |
| table | `{columns, rows, totals}` | 结构在数据里，可带计算列与表尾统计 | `B01-表格` |
| shortcut | 组 → 条目 → 按键 | 折叠条报组数/条数；`详细` 打开键位面板 | `B09-快捷键` |
| grill | `{questions:[…], ack}` | AI 写问题，用户在 Peek 子页逐条答；`ack.status=acknowledged` 才算确认 | `B10-对齐确认单` |
| source | 资料条目数组 | 每个条目自带的「原始资料」袋，不计完整度；**它不占组** | `B05-原始资料` |
| reference | 定位符数组 | 指向条目 / 字段 / 附件（`nx-sk://…`）或外部 `http(s)://` / `file://` URL 的可点引用——只引用位置，不持有文件；悬浮实时预览（旧名 `debug` 仍兼容） | `B07-资源引用` |
| artifact | block 数组 | AI 的结构化回答；主页摘要卡，正文在 Peek | `B08-AI回答` |
| svg-hub | 演示库 JSON | 多枚 SVG 演示 × 多套风格（svg/css/js）对照；保存进历史；工作台在 Peek | `B18-SVG演示库` |
| html-hub | 演示库 JSON | 多个 HTML 原型 × 多套风格（html/css/js）对照；字段 JSON 只存卡片 / 风格元数据 + 演示级 `long-data:<id>` 链接（一张入口卡片一条，长内容住 `field_data_long`）；支持内联与文件链接两种模式；保存进历史；工作台在 Peek | `B19-HTML原型库` |
| rive | 资产库 JSON | 多个 .riv 动画 × 多套风格（base64 资产引用）对照；替换进历史；工作台在 Peek | `B20-Rive动画` |
| blender | 资产库 JSON | 多个 .glb / .blend 模型 × 多套风格对照；.glb 真 3D 预览、.blend 降级元信息 | `B21-Blender建模` |
| quick | `{prompt, turns[]}` | 左贴右答：模板 + 流式输出 + 历史；连接走设置表 | `B13-快速响应` |
| （条目属性）| `entries.ext` 列 | **不是字段**：这一条自己的版式与字段顺序；面板拖块自动维护 | — |
| group | 无值（容器） | 分组**就是字段**，且是**可选**的：`keys` 引用成员；字段默认平铺在正文里 | — |

**键名像凭据（密码/口令/密钥/账号/token/apiKey/accessKey/secretKey…）→ 自动登记成 `secret`**，
所以「直接写账号密码」也不会明文躺盘。

## 凭据自动化（最短版，详见 `B06-密文` / `A03-命令案例模板`）

- **场景凭据跟着场景走**：阿里云的密码写在 `deploy` / `platform` / 自建条目里，不要塞进 `secret`。
- **跨场景通用 key 进 `secret`**：`key set OPENAI_KEY sk-…`（`key *` 是 `entry *` 的糖，同名覆盖）。
- **要配置文件就出成品**：`entry get … --json` 取真值 → `scripts/render-config.js` 渲染 `${VAR}` → 落盘。
- **风险出口只有三个**：推 git / 打印给第三方 / 导出外发。本机文件带真值可以，但别进仓库、别进日志。
- **nx-sk 自己用的凭据**（只有 Jev 的 API key）走**设置表**（明文，像配置文件里的 token），不进条目字段（`A02-定位条目`）。

## 能力边界（什么时候不用）

- 只是随口问一句、不需要落盘——别动数据。
- 只要读一份 PDF 回答问题——直接读；用户说「保存这份文件里的 xx」才是反例（先挂原件再写字段）。
- 扫描件无文字层——先 OCR，别对着图片猜正文。
- 想找「面板上的 skill 页」——没有：skill 只走 CLI（`skill install` / `skill get`）。
- 要把密钥同步到云端/团队——只做本机落盘与本地导出，不做上传。

## 硬约束

- 所有写命令都有 `--dry-run`，先试运行；**删除不可撤销**——删条目前先停掉面板，整目录复制一份 `~/nx-sk/`
  （库 + `files/` + `.vaultkey`），这是唯一回退手段。
- 密文读出来默认原文（本机单人工具），投屏/截图才显式 `--mask`；把打码值写回会被拒绝。
- 整目录复制出去的是**明文可解**的库（连同本机密钥）：外发前确认对方可信，或只给脱敏后的内容。
- **绝不把密钥明文打进日志、提交进 git、或写进给第三方的输出。**

## 取 ref 全文（外部 agent 用这条）

```bash
nx-sk skill get nx-sk                          # 本 SKILL.md
nx-sk skill get nx-sk A01-领取source命令        # 裸名 → references/A01-…md
nx-sk skill get nx-sk A02-定位条目
nx-sk skill get nx-sk A03-命令案例模板
nx-sk skill get nx-sk A04-字段使用SOP
nx-sk skill get nx-sk B01-表格
nx-sk skill get nx-sk references/A03-命令案例模板.md   # 也认完整路径
nx-sk skill get nx-sk --json                   # {skillName, ref, content, contentBytes, install}
```
