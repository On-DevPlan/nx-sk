// visualize（可视化卡片）的**业务场景**：告诉 AI 怎么写一张卡片、怎么读回、什么时候该用它。
//
// 这个字段是 nx-sk 里第一条「模型写代码、代码在沙箱里跑」的路（此前全仓零 innerHTML /
// iframe / eval）。所以这段提示词不只是格式说明，更是**契约与纪律**：卡片片段跑在
// opaque-origin 沙箱 iframe 里，能操作自己、不能碰宿主、不能联网。
//
// 写法口径来自 MiniMax GenUI（visualize 卡片）：片段 = <style> + 标记 + <script>，
// 颜色只用 CSS 变量，图表用 <viz-chart>。命令口径见 assets/nx-sk/references/B17-可视化卡片。
//
// 本文件零依赖（浏览器与 CLI 共用）：纯字符串拼接。
import type { FieldScenarioContext, FieldScenarioParts } from '../../fieldScenario.ts';
import { formatLocator } from '../../locator.ts';
import { parseVisualize, visualizeSummary } from './index.ts';

export function scenario(ctx: FieldScenarioContext): FieldScenarioParts {
  const id = ctx.entryId;
  const key = ctx.key;
  const locator = formatLocator({ kind: 'field', entryId: id, key });

  let summary = '';
  try {
    const doc = parseVisualize(ctx.value);
    if (doc.html.trim()) summary = `当前卡片：${visualizeSummary(doc)}。`;
  } catch { /* 脏值不抛：没有摘要也照样给 SOP */ }

  const info: string[] = [
    '这是可视化卡片（visualize）：值 = JSON {v:1, schema:"nx-sk/visualize@1", title, summary, html}；html 是**卡片片段**，在面板 Peek 的沙箱 iframe 里渲染（可交互，也可嵌 https 网页），主页只留一张摘要卡。',
  ];
  if (summary) info.push(summary);

  info.push(
    '先选对类型：',
    '· 内容是「指标 / 表格 / 时间线 / 清单」这类固定形状 → 用 **artifact**（受约束 JSON，字段化、可校验、可降级）。',
    '· 内容是「图 / 流程 / 时序 / 对比演示 / 带滑块的模拟器」这类形状自由或要交互 → 用 **visualize**（本字段）。',
    '· 连续正文、长说明 → 用 **md**，不要塞进 html。',
    '',
    '卡片片段写法（三段式，顺序固定）：',
    '1. <style>：只写作用域内的样式（先用一个根类包住整张卡，如 .mycard .x {…}），**颜色只用 CSS 变量**，不要写死色值。',
    '2. 标记：语义标签（div / svg / button / table…）+ **内联 SVG** 画图形（不要位图、不要外部图片）。',
    '3. <script>：原生 ES，无框架、无 import；只操作卡片内部的 DOM；放在片段末尾。',
    '',
    '可用的设计变量（宿主注入，跟随明暗主题）：--foreground / --muted-foreground / --subtle-foreground / --card / --muted / --background / --border / --border-strong / --accent / --success / --warning / --destructive / --chart-1…--chart-6 / --font-sans / --font-mono / --text-xs…--text-lg / --radius-control / --radius-card。',
    '预置类名可直接用：.card .row .stack .grid .btn .btn-sm .form-control .form-range .form-select .segmented .tag .badge .table .tabs .stat .stat-label .stat-value .text-xs .text-sm .text-muted .text-subtle .text-success .text-warning .text-danger .tabular-nums .viz-controls .form-label。',
    '',
    '沙箱纪律（片段在**独立沙箱**里跑，越界的写法一律无效）：',
    '· 能：改卡片内部 DOM、监听事件、算参数、动画、读 window.minimax、嵌一个 https 网页（见下）。',
    '· 不能：卡片自己的脚本联网（connect-src 断掉，fetch / XHR / WebSocket 都不可用）、读宿主页面 / cookie / localStorage、访问宿主数据、弹窗、整页跳转。',
    '· 外部资源只有白名单 CDN 可用（cdn.jsdelivr.net / cdnjs / esm.sh / unpkg / fonts.*）；其余一律不加载，**别依赖外链图片或字体**。',
    '· 想要用户点外链：调 minimax.openExternal({href})，由宿主去开，不要自己 window.open。',
    '',
    '嵌 https 网页（iframe）：',
    '· 想要直接把一个网页放进卡片（在线文档 / 演示页 / 第三方 embed），片段里写 <iframe src="https://…" width="100%" height="480" style="border:0"></iframe> 即可；极简卡片可以只写这一个标签（标题/摘要照常填，不要写空）。',
    '· 只放行 https: 的嵌套 iframe；http:、localhost / 127.0.0.1、data: / blob: / srcdoc 一律被 CSP 拦下。',
    '· 嵌进来的页继承 opaque origin 沙箱：没有 cookie / localStorage / 登录态，也读不到卡片与宿主——别指望需要登录的页面能正常用。',
    '· 对方站发 X-Frame-Options / CSP frame-ancestors 拒绝被嵌时会空白或报错：换该站提供的官方 embed 链接，别硬嵌。',
    '· iframe 只负责展示一个 https 页面，不向卡片回传数据；卡片自己的脚本仍不能联网。',
    '',
    '图表：写 <viz-chart>，配置放在子 <script type="application/json"> 里（或给元素 config 属性）。配置 = {id, title, description, spec:{type, x, y, category, value, series, colors, showValues, sortOrder, …}, rows:[…]}。',
    '  · type 可选：line / area / stackedArea / bar / horizontalBar / stackedBar / horizontalStackedBar / stackedBar100 / horizontalStackedBar100 / sparkline / scatter / pie / histogram / waterfall / heatmap / leaderboard / rankedList / funnel / boxPlot / sankey。',
    '  · 逐系列配色：spec.colors = {"营收":"var(--chart-2)"}（可用 --chart-1…6 / --success / --destructive / 十六进制色）。',
    '  · 可选：spec.referenceLines（参考线）、spec.referenceBands（参考带）、spec.annotations（标注点）、spec.uncertainty（误差区间）、spec.showValues（数值标签）、spec.sortOrder（ascending/descending）。',
    '  · 对比多图：顶层 {charts:[图1, 图2]}（2~3 张，id 互不相同）。',
    '  · 图表库（Chart.js）由宿主内联注入，**离线也能画**；卡片自己不要再引外部脚本。',
    '交互状态回写：minimax.setWidgetState({modelContent:{…}}) —— 宿主会把它存回本字段（下次打开卡片还在）；minimax.sendFollowUpMessage({prompt}) 把一句话交回宿主处理。',
    '',
    '操作 SOP：',
    `1. 读当前卡片（拿到完整 html）：nx-sk resource resolve ${locator} --json。`,
    `2. 整份写回：--data 收的是「字段 → 值」的映射，所以文件要长这样 {"<字段key或名称>": {v, schema, title, summary, html}}（字段值本身是整份 JSON 覆盖写，不是追加）。存成 card.json 后：nx-sk entry update ${id} --data @card.json（先加 --dry-run 演练）。`,
    `3. 改完用第 1 条命令读回，确认 html 真的换掉了。`,
    '',
    '纪律：一张卡片只讲一件事；卡片里只留「看得见的部分」，解释性正文放别的字段；片段必须自包含（除宿主注入的变量与预置类外，不假设任何外部 CSS / JS 存在）；交付前自查三件事——颜色有没有写死、脚本有没有依赖网络、窄屏（360px）会不会挤。',
  );

  return {
    locator: `nx-sk resource resolve ${locator} --json`,
    info,
  };
}
