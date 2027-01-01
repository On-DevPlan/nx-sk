# dsh-nx-sk · nx-sk 的 DeepSeek Harness（dsh）插件

把 nx-sk 作为 **DeepSeek Harness 0.4 Web 客户端**里的一个原生插件页面：
侧栏多一个 `nx-sk` 入口，主面板整页托管 nx-sk 自己的 Web 前端；source 字段的
「交给 DSH」按钮把字段业务场景（scenario）直接发给 dsh 会话，由 dsh 里的 agent 完成任务并回写 source 状态。

定位：**nx-sk 的 UI 完整复刻（就是同一份前端），dsh 只当 nx-sk 的 AI 内核**——不切到 dsh 的对话页，
不关心 dsh 的对话方式；点按钮后留在 nx-sk 界面，source 任务状态自己刷新。

只做 **Web 注入**（`dsh.client.platform: 'web'`），不做桌面端（Electron）插件。

## 启用（一条命令）

```bash
pnpm run enable:dsh     # 装进默认 profile「web」（$DSH_HOME 或 ~/.dsh），逐项自检
# 然后重启 dsh Web 生效（Web UI 默认 http://127.0.0.1:3080）
dsh web
```

`enable:dsh` = `node packages/dsh-nx-sk/scripts/enable.mjs`，**幂等**：

1. 核对 dsh 版本满足 `engines.dsh`（`>=0.4.0-0 <0.5.0`）；
2. profile 不存在就按 `web` 模板建出来；
3. `dsh plugin --profile <name> add -w <本包>`（依赖里已有就跳过）；
4. `dsh --profile <name> --dump-config` 里出现 `- id: nx-sk-dsh`；
5. 仓库 `dist/web` 前端含 dsh 桥标记（没有就先 `pnpm build`，否则面板里没有「交给 DSH」按钮）；
6. PATH 上能解析 `nx-sk` CLI（autoStart 靠它拉起 `nx-sk serve`）。

每步打印 `✔` / `⚠` / `✘`，哪步不满足照提示做。可选参数：
`-- --profile <name>` 换 profile、`-- --dsh-home <dir>` 换 DSH_HOME、`-- --dry-run` 只看要做什么。

装完检查：重启 `dsh web` 后侧栏出现 `nx-sk` 入口，打开默认落在 nx-sk 面板；
nx-sk 服务没起时插件自动拉起 `nx-sk serve`（`http://127.0.0.1:7866`）。

## 为什么是 iframe 壳：完整复刻 nx-sk UI，改一处两边同时生效

- **界面本体不重写（100% 复刻）**：`main` 面板 `nx-sk` 只画一层薄壳（状态条 + `iframe` + 桥），
  iframe 载入的是 nx-sk 自己 `serve` 的前端（`http://127.0.0.1:7866/?embed=dsh`）——
  条目树、卡片 / 文档视图、所有字段控件、Peek、快捷键、资料袋……跟 nx-sk 网页端是同一份前端，不是缩水版。
  改 `src/web/frontend/**` 后重新 `vite build`，**网页端和 dsh 插件端同时更新**；
  dsh 侧只需要维护这层壳（`lib/client.js`）与 Host 侧的一小段（`lib/index.js`）。
- **dsh 专属适配都在壳里**：`embed=dsh` 时 nx-sk 前端才挂桥、才显示「交给 DSH」按钮；
  单独打开 nx-sk 网页时按钮不出现（不留死按钮）。

## 注入点（模仿 dsh 自带「拥有独立页面控制」的插件）

dsh 0.4 里自带几个自己控制整页的插件，本包照抄它们的注入方式：

| 参考插件（`@deepseek-ai/…`） | 源码位置 | 用到的注入点 |
| --- | --- | --- |
| `dsh-client-ui-plugin-manager`（Plugins 页） | `src/client/index.ts` | `main`（keyed `plugins`）+ `sidebar.panellist`（id `plugins`）+ `ctx.layout.selectPanel` |
| `dsh-client-ui-schedule`（自动化任务页） | `src/client/index.ts` | `main`（keyed）+ `sidebar.panellist`（id 同 key） |
| `dsh-experimental-client-ui-forge`（Review 页） | `src/client/review-page/review-mount.ts` | `main`（keyed）+ `sidebar.panellist` |

本包注册的两个点（`lib/client.js`）：

- `main`（keyed，scope root）：`key: 'nx-sk'` 的整页面板 → `NxSkPage`（薄壳 + iframe）；
- `sidebar.panellist`（list）：`id: 'nx-sk'`、`order: -10`（排在插件 / 自动化任务之前）、`label: () => 'nx-sk'`
  → 侧栏入口图标。点击由 dsh 侧栏自己调 `ctx.layout.selectPanel('nx-sk')` 切到本页。
- 插件激活时调一次 `ctx.layout.selectPanel('nx-sk')`：**打开 dsh Web 默认就落在 nx-sk 面板**
  （dsh 只当 AI 内核，不把对话页摆在主位）；点侧栏里的 DSH 会话仍会正常切到对话页。

浏览器半边是手写的 lazy-CJS bundle（`window.__ModuleLoader__.load({ id, factory })`，只用宿主基线里的
`react`），**没有构建步骤**；`package.json` 的 `dsh.bundle.patch` 指向 `cordis.patch.yml`，
一行 `insert` 同时挂上 Host 插件（`lib/index.js`）与浏览器半边（`exports["./client"]`）。

## 两半各做什么

**Host 半边 `lib/index.js`**（`inject: ['webServer']`，零外部依赖）：

- 注册同源路由 `GET /nx-sk-plugin/info`（`auth: 'required'`，只给 owner）：
  返回 `{ name, url, cli, status, error, workDir, hostCwd }`，浏览器半边据此拿到 nx-sk 地址、状态
  与交给 DSH 的会话工作目录 `workDir`（`hostCwd` 是 Host 进程 cwd，仅用于诊断）；
- 绑定 nx-sk 生命周期：探测 `nxSkUrl` 不可达且 `autoStart` 为真时，
  拉起 `nx-sk serve --port <port> --no-open`（可用 `nxSkBin` / `nxSkHome` 指定入口与数据目录），
  插件卸载或宿主进程退出时回收子进程；
- 不碰会话/执行链路。

**浏览器半边 `lib/client.js`**：

- `NxSkPage`：状态条（已连接 DSH / 刷新）+ `iframe[data-nx-sk-frame]`（`?embed=dsh`）+ 错误重试；
- 跨源桥（postMessage，协议见 `lib/client.js` 顶部注释与 `src/web/frontend/util/dshBridge.ts`）：
  收到 `nx-sk:dsh:prompt`（可带 `entryId`）→
  - **同一 `entryId` 优先复用上次会话**（映射存 `localStorage` 的 `dsh-nx-sk:entry-sessions`，旧会话不可用才新建），
    直接 `ctx.remote.session.prompt` 追加任务，提高会话连贯性；
  - 新建会话调 `ctx.remote.session.create({ cwd: workDir })`——`workDir` 来自 Host info（插件配置 `workDir`，
    缺省是 nx-sk 的工作目录），只设会话起始目录；**不传 `workspaceId`**，不绑定工作区；
    未拿到 `workDir` 时退回 `create({})` 用 dsh 默认目录；
  - 建好（或复用）后调 `ctx.remote.permissionPresets.set({ sessionId, preset: 'danger-full-access' })`：
    **默认完全权限**（沙箱不限工作区 + 审批 never）；预设表改了名会按 catalog 的 Full access / 完全权限兜底；
  - 再 `ctx.remote.session.prompt({ requestId, sessionId, mode: 'queue', content: [{ type: 'text', text }] })`
    入队；ack 回带 `{ sessionId, reused }`。
  **DSH 只当 nx-sk 的 AI 内核**：不调用 `openSession` / 不切到 DSH 的对话页，界面始终留在 nx-sk 面板；
- 发出提示词后壳轮询（1.5s 一次，最多 2 分钟）向 iframe 发 `nx-sk:dsh:refresh`，nx-sk 前端重读条目数据，
  source 任务状态（已执行 / 结果）自动刷新；面板切回前台或窗口重新聚焦时也刷新一次。
- nx-sk 条目页对 `REFRESH_EVENT` 的刷新是**非破坏性**的（`pages/entries/index.tsx`）：
  草稿干净时整条重读；有未保存改动时只合入不脏的字段——后台回写 source 状态不会冲掉正在编辑的草稿。

**nx-sk 前端侧的桥**（`src/web/frontend/util/dshBridge.ts`）：

- `isDshEmbedded()`：`?embed=dsh` 且不在顶层窗口；
- `buildFieldScenarioPrompt(...)`：提示词 = `shared/fieldScenario.ts` 的字段业务场景（与「业务场景复制」同一份，
  source 就是领取/执行/回写 SOP）+ 可选的「本次优先处理的任务」（资料 id + 原命令）；
- 四个入口（**都只在 dsh 面板里出现，且所有有业务场景的非密文字段默认都自动有，不需要按类型单独注册**）：
  - 字段 Peek 头部「交给 DSH」（`[data-dsh-send="field"]`，`CopyFieldRefButton.tsx`）——整字段场景；
  - 块头「⋯」菜单「交给 DSH（业务场景）」（`BlockShell.tsx` 的公共字段菜单，由页面统一注入 `actions.dsh`；
    非 DSH 面板里不显示该菜单项）——所有字段类型共用；
  - source 命令面板「交给 DSH 处理」（`[data-dsh-send="task"]` / `.cmd-panel-dsh`，`CommandPanel.tsx`）——带当前任务；
  - 左侧栏底部 `dsh` 工具页的全局任务台（`#/dsh`，任务 #215）——任务正文 + 配置字段拼成
    `shared/dshGlobalTask.ts` 的全局提示词（目录结构 / 设置与环境变量 / 自由任务），`entryId` 固定为
    `nx-sk:dsh:global`（同一面板复用同一条会话）；普通网页里没有宿主，退化成「复制提示词」。

## 发布与开发

- **npm**：本包以 `dsh-nx-sk` 发布到 npm registry（`npm i -g` 无关——它是 dsh 插件，
  安装走 `dsh plugin add` 或 `pnpm i dsh-nx-sk` 后由 dsh 读 `dsh.bundle` 元数据挂载）。
- **开发期始终用最新**：`pnpm run enable:dsh` 用 `link:` 把 profile 里的插件指向本仓库目录
  （改 `lib/` 立即生效，无需重装）；`pnpm run build` 末尾的 `enable:dsh --auto` 会在每次构建后
  自动把 link 修复回本仓库（装的是发布版或其他形态时一并迁回）。
- 版本随仓库根 package.json 一起走 GitHub Actions：`npm-publish.yml` 同一条 push main 链路依次发布
  根包 `nx-sk` 与本包 `dsh-nx-sk`（各自按 npm 上该版本是否已存在幂等跳过，带 `--provenance`；
  发版 = 改对应 package.json 的 version 后 push）。

## 安装（dsh 0.4.0-rc.1）

```bash
# 1) 把本包装进 web profile（dsh 会把它追加到 dsh.profile.bundles；pnpm 9 需要 -w）
dsh plugin --profile web add -w ./packages/dsh-nx-sk

# 2) 启动（Web UI 默认 http://127.0.0.1:3080）
dsh web
```

自定义 profile 要先从 web 模板建出来再装：
`dsh --profile <name> --from-default-profile web --help` → `dsh plugin --profile <name> add -w ./packages/dsh-nx-sk`。

装完验证：`dsh --profile web --dump-config | grep -A2 'dsh-nx-sk'` 应能看到
`- id: nx-sk-dsh` 行；Web UI 侧栏出现 `nx-sk` 入口。

> 旧版装过 `@nx-sk/dsh-nx-sk`（改名前的 scoped 包名）？`pnpm run enable:dsh` 会自动迁移：
> 先 remove 旧包（profile 的 package.json 备份成 `.bak`）再装 `dsh-nx-sk`，dump-config 里插件
> entry 始终恰好一条。

> 本仓库的 `engines.dsh` 声明 `>=0.4.0-0 <0.5.0`（面向 0.4.x；0.3 及更早没有这里依赖的
> `dsh.client` / slots / `remote.session` 组合）。

## 配置

`cordis.patch.yml` 只插一行；要改配置在 profile 的 `cordis.patch.yml` 里按 id 覆盖：

```yaml
- id: nx-sk-dsh
  config:
    nxSkUrl: http://127.0.0.1:7866   # nx-sk Web 地址（默认）
    cli: nx-sk                        # PATH 上的 nx-sk CLI 名（默认）
    autoStart: true                   # 地址不可达时自动拉起 nx-sk serve（默认）
    nxSkBin: ''                       # 可选：bin/nx-sk.mjs 绝对路径（.mjs 用当前 node 跑）
    nxSkHome: ''                      # 可选：自动拉起时传的 NX_SK_HOME（隔离数据）
    workDir: ''                       # 可选：交给 DSH 的会话默认工作目录（cwd），支持 ~ 与相对路径；
                                      # 留空 = nx-sk 工作目录（仓库根，npm 安装形态退回 nxSkHome / NX_SK_HOME / ~/nx-sk）
    startTimeoutMs: 15000             # 可选：自动拉起就绪等待上限
```

## 使用

1. 打开 dsh Web UI 默认就是 `nx-sk` 面板（也可点侧栏 `nx-sk` 入口；未启动时 Host 自动拉起 `nx-sk serve`）。
2. 在 nx-sk 里打开条目 → 点「原始资料」资料袋 → 选中一条命令任务（待领取）。
3. 点命令面板的 **「交给 DSH 处理」**（或资料袋 Peek 头部的 **「交给 DSH」** 发整个字段场景）。
4. dsh 在后台新建会话并直接发出提示词；agent 用 `nx-sk task list / task mark ... --status done --result ...`
   执行并回写。**界面留在 nx-sk 面板不动**（不看 dsh 的对话页），壳轮询刷新，任务自动变成「已执行」并显示结果。
   （执行流水在 dsh 会话里，不需要看；source 字段的状态才是结果。）

## 测试

```bash
# 包内单测：Host info 路由权限 / autoStart 拉起与回收；浏览器 bundle 注册与 sendPrompt 契约
pnpm run test:dsh        # = node --test packages/dsh-nx-sk/tests/client.test.mjs packages/dsh-nx-sk/tests/host.test.mjs

# 端到端（真实 dsh 0.4 Web + 真实 nx-sk Web + 本地假模型 + 无头 Chrome）
pnpm run e2e:dsh         # = node packages/dsh-nx-sk/scripts/e2e.mjs
```

端到端前置：

- 仓库根 `node_modules` 有 `playwright-core`，本机有 Chrome（`NX_SK_CHROME` 可指定）；
- dsh 0.4 装在 `.tool/dsh`（`node .tool/dsh/...`），或设 `DSH_BIN_JS=<@deepseek-ai/dsh/lib/bin.js 路径>`；
- 全程用临时 `DSH_HOME` / `NX_SK_HOME` 与随机端口，不碰 `~/.dsh` 与 `~/.nx-sk`；
- 脚本用 `DSH_PERMISSION_MODE=danger-full-access` 启动 dsh（仅测试用：Windows 上 `workspace-write`
  沙箱的 ACL 授权在部分环境会 `SetNamedSecurityInfoW Win32 5` 失败，与本插件无关）；
- 假模型（本地 OpenAI 兼容 SSE 服务）首轮回一个 `pwsh` 工具调用，执行
  `nx-sk task mark <条目> <资料> --status done --result "..."`，第二轮看到 tool 结果后回 `DONE`。

e2e 断言链：打开 dsh Web 默认落在 nx-sk 面板（不点侧栏）→ iframe `?embed=dsh` 载入 nx-sk → source 资料袋出现
「交给 DSH / 交给 DSH 处理」→ 点「交给 DSH 处理」→ 仍留在 nx-sk 面板（不切 dsh 对话页）→
假模型收到场景提示词（含「本次优先处理的任务」）并走工具调用 → nx-sk 存储里任务 `done` + `result` 回写 + 原文不改 →
不手动点刷新，界面自己变成「已执行」并显示结果。

## 不做什么

- 不写桌面端（Electron）注入；不重写 nx-sk 的 UI；不改 dsh 的会话/执行链路。
