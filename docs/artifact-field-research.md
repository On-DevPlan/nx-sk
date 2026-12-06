# 生成式 UI / Artifact 字段：框架与案例速览

> 任务 #91 的调研底稿。问题：AI 的回答除了 Markdown，还能怎样用 HTML / UI 组件呈现，
> 并把「看 → 比 → 做」的点击压到最少？
>
> 配套实现：`artifact` 字段（`src/web/frontend/components/fields/artifact/`），主页只留摘要卡，
> 详情在 Peek 三态（side / center / fullpage）里，由 30 种 block renderer 渲染。

## 结论

1. **最稳的落地是「受约束数据 + 前端字段注册表」**：让模型输出 `{type, id, ...props}` 的 JSON，
   前端按 type 映射组件。schema 可校验、未知 type 可降级、新增字段只改前端注册表。
2. **字段的价值是减少整理动作**：结论、指标、对比、时间线、行动项各有最合适的形状；
   把它们放在同一个视图里，读者不用「读完再回翻」。
3. **容器用 Peek 而不是新页面**：回答是临时深读，Peek 保留上下文，读完即关（Esc / × / 遮罩）；
   主页面只负责「这是什么」。
4. **颜色只表达语义**：墨色 + 四个低饱和语义色；图表用低饱和专用色，不把分类色画成告警色。

## 六种常见路径

| 路径 | 代表 | 输出 / 渲染 | 适合 | 成本 |
| --- | --- | --- | --- | --- |
| 受约束 JSON → 前端字段 | 本实现；通用 JSON schema 方案 | 模型输出 schema 化 JSON，前端 `registry[type]` | 知识型回答、报表、任务摘要 | 低 |
| 工具调用返回 UI | Vercel AI SDK Generative UI、CopilotKit | tool result → React 组件 | 搜索、日历、表单等真实动作 | 中 |
| 生成式 UI API | Thesys C1 等 | 服务端返回可渲染 UI 描述 | 产品化、跨端复用 | 中 |
| 组件 DSL / 组件树 | 各类 LLM 生成 JSX/DSL 实验 | 模型直接产出组件结构 | 每次布局都不同的强交互 | 高 |
| Markdown + 约定块 | 文档产品渐进升级 | 保留 Markdown，只增强表格/清单 | 文档、说明、长文 | 低 |
| 浏览器沙箱 Artifact | Claude Artifacts 类产品 | 一段 HTML/React 在沙箱运行 | 一次性可视化、可分享原型 | 中 |

## 参考入口

- Vercel AI SDK · Generative UI：<https://ai-sdk.dev/docs/ai-sdk-ui/generative-user-interfaces>
- CopilotKit：<https://docs.copilotkit.ai/>
- Thesys C1：<https://thesys.dev/>
- Model Context Protocol：<https://modelcontextprotocol.io/>
- LangGraph：<https://langchain-ai.github.io/langgraph/>

## 本实现的字段分类（30 种 block）

- **结构**：heading / lead / text / divider / badges / keyvalue
- **叙事**：callout / quote / diff / timeline / steps / accordion
- **数值**：metrics / progress / gauge / barchart / linechart / donut / heatmap
- **关系**：table / compare / matrix / tree
- **行动**：checklist / kanban / links / files
- **交互**：tabs / code（复制）/ swatches（复制色值）

agent 写入新字段时先 `entry block-add --type artifact` 建块，再 `entry set` 写 JSON 值；
新增一种 block：`renderers.tsx` 写一个只读 props 的函数 + 在 `ARTIFACT_RENDERERS` 加一行；
`demo.ts` 放一条夹具。`tests/unit/artifact-field.test.mjs` 检查 demo 里的每种 type 都有 renderer。

## 点击成本

| 操作 | 目标点击 | 做法 |
| --- | --- | --- |
| 从条目打开再看到结论 | 1 | 点摘要卡进入 Peek；进入后结论第一屏不再需要点击 |
| 勾选行动项 | 1 | checklist 直接点 |
| 切换策略 | 1 | tabs 单行 |
| 复制 Artifact JSON | 1 | Peek 底部固定按钮 |
| 关闭回到条目 | 1（或 Esc） | Peek 关闭 |

## 颜色与克制

- 文字：`--ink` / `--ink-2` / `--mid`；面：`--paper` / `--soft`；线：`--line`。
- 语义：`info #1f5f8b`、`success #1f7a4d`、`warn #99690f`、`danger #b3261e`，只用小面积。
- 图表专用低饱和色：`#4b515a` / `#1f5f8b` / `#2f6f5e` / `#8a6d3b` / `#8c6b6b`。
- 无渐变、无大面积色块；hover 只加深线/浅底。

## 为什么放在 Peek

- 条目页保持台账节奏；Peek 保留左侧条目上下文；side 默认宽 62%（移动端 86vw）；
- side / center / fullpage 三态沿用 nx-sk 的 `components/peek`，支持拖分栏、Esc、焦点归还；
- 移动端 side 自动收成全宽；字段网格降为单列（见 `styles/artifact.css`）。
