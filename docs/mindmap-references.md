# AI 时代思维导图：开源项目调研与选型（任务 #154）

> 任务要求搜索顺序：B站 → 知乎 → 小红书 → GitHub，然后「先复制相关的思维导图代码 / 直接导入对应的库」并实现 `mindmap` 字段。
> 结论与 `docs/dbdesign-references.md` 一致：**不复制第三方源码，直接导入 MIT 许可的库**。原因见文末许可表。

## 搜索路径与结果

| 顺序 | 关键词 / 渠道 | 命中的主要项目 | 判断 |
| --- | --- | --- | --- |
| 1 | B站生态（视频转导图 / UP 主圈层） | **M10C**（SSShooter，B站/YouTube 视频与网页 → AI 导图）、**BiliTube-AI-Summary**（B站字幕 → Markmap，支持时间戳跳转）、**Bilibili-AI 插件**（WXT + Vue3 + Markmap） | B站相关项目多以「内容 → AI 生成导图」为主，底层引擎是 Mind Elixir 或 Markmap |
| 2 | 知乎 / 中文社区（AI 思维导图 开源推荐） | **markmap/markmap**（Markdown → 交互导图，~13k stars，MIT）、**Mind Elixir / obsidian-mindmap**（Markdown 与导图双向转换）、**DeepDiagramAI**（Mind Elixir + React Flow + ECharts 的多 Agent 平台） | 知乎直达页面少，聚合站指向同一批底层引擎；共识是「Markdown 大纲 + 导图渲染」最适合模型生成 |
| 3 | 小红书 / 本地部署（AI 思维导图 工具） | **AI-Media2Doc**（音视频 → 小红书/公众号/知识笔记/思维导图，MIT）、**ThinkFlow AI**（Local-first，OpenAI 兼容接口）、**MindZ**（Electron 桌面端，支持 DeepSeek/Kimi）、**Thinking Map**（想法拆解成可视化地图） | 应用层产品形态，不适合做 nx-sk 的字段控件；可借鉴「本地优先 + 自带 API Key + 大纲导入」的产品思路 |
| 4 | GitHub（引擎与库） | **SSShooter/mind-elixir-core**（`mind-elixir` npm 包，MIT，6.0.4）、**markmap/markmap**（MIT）、**wanglin2/mind-map**（simple-mind-map，MIT）、**PGshen/thinking-map**（Apache-2.0） | `mind-elixir` 是唯一同时满足「可编辑画布 + 框架无关的 DOM 核心 + MIT + NodeObj JSON 形状 + 中文 i18n」的候选 |

## 为什么选 `mind-elixir@6.0.4`

1. **MIT 许可**：可以直接作为依赖引入 nx-sk（MIT），不污染本仓库许可。
2. **框架无关 + 普通依赖**：它就是 `package.json` 里的一条普通依赖，静态 `import` 即可；因为面板按路由懒加载条目页（`route/registry.ts`），它只进条目页那一段 chunk，不进首屏基础包。另需显式引入 `mind-elixir/style.css`（包 README 的要求），否则画布只有 DOM 没有布局规则；`destroy()` 可干净卸载（React StrictMode 双挂载安全）。
3. **数据与 AI 友好**：`getData()` 返回一棵 `NodeObj`（`topic` / `id` / `children` / `note` / `tags` / `hyperLink`），AI 可精准改节点而不丢 id；同时提供 `mind-elixir/i18n` 的 `cn` 语言包。
4. **编辑能力齐备**：节点增删改、拖拽、多选、撤销/重做、缩放/适应、右键菜单与快捷键都是现成的，不需要自己写一套 pointer 事件。
5. **Markdown 大纲互转由 nx-sk 自己实现**：在 `src/shared/fields/mindmap/index.ts` 里做纯函数（`# 标题 + - 缩进列表` ↔ 节点树），CLI（`mindmap import/export`）与面板共用一份，不额外发 HTTP 请求（遵守 `tests/unit/consistency.test.mjs` 的能力对账）。这也是 markmap / Mind Elixir Plaintext 在 AI 时代被反复采用的「纯文本是内容、图只是视图」思路。

## 许可对照：为什么不是「复制代码」

与 `docs/dbdesign-references.md` 中 drawDB / ChartDB 的教训相同：

| 项目 | 许可证 | 能否复制源码进 nx-sk（MIT） |
| --- | --- | --- |
| `mind-elixir` / `markmap` / `simple-mind-map` | MIT | 可作为依赖引入；无需复制源码 |
| `Thinking Map` (PGshen) | Apache-2.0 | 可作依赖，但形态是 Go + TypeScript 的 AI Agent 应用，不是画布库 |
| `Mind Map Wizard` | CC BY-NC 4.0 | 非商用许可，不收 |
| 各类 AGPL 应用（如 drawDB / ChartDB 一类） | AGPL-3.0 | 不可复制进本仓库 |

所以本次实现是「**直接导入 MIT 库 + 自己写薄适配**」：
- 规格 / Markdown 互转：`src/shared/fields/mindmap/index.ts`（零依赖纯函数）；
- 后端行为与模块：`src/core/fields/mindmap/index.ts`、`src/modules/mindmap/`（`get/set/import/export`）；
- 面板：`src/web/frontend/components/fields/mindmap/`（主页入口卡报节点规模，Peek 里挂 Mind Elixir 画布）。

## 参考链接

- https://github.com/SSShooter/mind-elixir-core （`mind-elixir` 核心库，MIT）
- https://github.com/markmap/markmap （Markdown → 交互思维导图，MIT）
- https://github.com/SSShooter/M10C （B站/YouTube 视频 → AI 导图）
- https://github.com/WallenLee/BiliTube-AI-Summary （B站字幕 → Markmap）
- https://github.com/wanglin2/mind-map （simple-mind-map，MIT）
- https://github.com/PGshen/thinking-map （AI 思考过程可视化，Apache-2.0）
- https://github.com/beyond-motion/AI-Media2Doc 、 https://github.com/zhengyongz/MindZ （应用层开源产品）
