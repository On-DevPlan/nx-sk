// 内置示例 artifact：一条关于「生成式 UI / artifact 字段」的 AI 回答。
// 它同时是渲染器的验收夹具：每种 block type 至少出现一次。
import type { ArtifactDoc } from '../../../../../shared/fields/types.ts';

export const DEMO_ARTIFACT: ArtifactDoc = {
  v: 1,
  kicker: 'ARTIFACT · 生成式界面调研',
  title: '把 AI 的回答变成可操作的字段',
  summary: '当回答不再只是一段话，而是一组有类型的内容（结论、指标、对比、时间线、行动项），读者就不用「读完再自己整理」——界面已经替他把结构摆好了。',
  updated: '2026-12-07',
  source: '生成式 UI 调研 · nx-sk artifact',
  tags: ['生成式 UI', 'Artifact', 'Field Registry', 'Peek'],
  fields: [
    { type: 'heading', id: 'h-conclusion', level: 2, text: '一句话结论', note: '结论放在最前面，读者不需要滚动。' },
    { type: 'lead', id: 'lead', text: '生成式 UI 的价值不是「更好看」，而是把一次回答拆成读者可以直接操作的字段：看得懂、比得了、点得动。' },
    { type: 'callout', id: 'callout', tone: 'info', title: '设计原则：一个字段，只回答一个问题', body: '指标回答「多少」，对比回答「差在哪」，时间线回答「先后」，清单回答「下一步做什么」。字段类型越克制，AI 越容易稳定地产出。' },
    { type: 'metrics', id: 'metrics', items: [
      { label: '字段原型', value: '30', delta: '+30', note: '全部内联可操作' },
      { label: '字段类别', value: '6', note: '结构 / 叙事 / 数值 / 关系 / 行动 / 元信息' },
      { label: '默认跳转', value: '0', note: '主要操作在 Peek 内完成', tone: 'success' },
      { label: '语义色', value: '4', note: 'info / success / warn / danger', tone: 'warn' },
    ] },
    { type: 'heading', id: 'h-from-text', level: 2, text: '为什么是字段，而不是更长的一段话' },
    { type: 'text', id: 'p-why', text: '纯 Markdown 擅长「顺着读」，不擅长「对照」和「操作」。字段化不是把文章切碎，而是让同一份知识在正确的粒度上出现：需要比较的地方给表格，需要判断的地方给矩阵，需要执行的地方给清单。' },
    { type: 'diff', id: 'diff', title: '同一句回答的两种形态', before: ['生成式 UI 大概有几种做法：', '一是让模型直接输出组件树；', '二是输出受约束的 JSON，由前端映射；', '三是保留 Markdown，再做局部增强。'], after: ['输出：受约束的 JSON（schema 校验）', '渲染：字段注册表 → React 组件', '兜底：未知 type 降级为文本，不白屏', '成本：可比较（见下表），可维护'] },
    { type: 'heading', id: 'h-taxonomy', level: 2, text: '字段分类：六类就够用' },
    { type: 'tree', id: 'tree', root: { label: 'Artifact Field', desc: '一组有类型的内容块', children: [
      { label: '结构', desc: '标题 / 段落 / 分隔 / 标签' }, { label: '叙事', desc: '引言 / 引用 / 时间线 / 步骤' },
      { label: '数值', desc: '指标 / 进度 / 图表 / 仪表' }, { label: '关系', desc: '表格 / 对比 / 矩阵 / 树' },
      { label: '行动', desc: '清单 / 看板 / 链接 / 文件' }, { label: '元信息', desc: '键值 / 徽标 / 色板' },
    ] } },
    { type: 'heading', id: 'h-frameworks', level: 2, text: '几条主流路径（不是排名）' },
    { type: 'table', id: 'tbl-frameworks', columns: [
      { key: 'approach', label: '路径' }, { key: 'shape', label: '输出形态' },
      { key: 'fit', label: '最适合' }, { key: 'cost', label: '成本', align: 'right' },
    ], rows: [
      { approach: '受约束 JSON → 前端字段', shape: 'schema / JSON', fit: '知识型回答、报表、任务摘要', cost: '低' },
      { approach: '模型直接生成组件树', shape: '组件 DSL', fit: '强交互、每次布局都不同', cost: '高' },
      { approach: 'Markdown + 局部增强', shape: 'MD + 约定块', fit: '文档、说明、长文', cost: '低' },
      { approach: '工具调用 + UI 组件', shape: 'tool result', fit: '搜索、日历、表单等真实动作', cost: '中' },
      { approach: '浏览器沙箱 Artifact', shape: 'HTML / React', fit: '一次性可视化、可分享原型', cost: '中' },
    ] },
    { type: 'barchart', id: 'bar', title: '字段使用频率（本页示例）', unit: '次', items: [
      { label: '文本 / 标题', value: 9 }, { label: '容器 / 分隔', value: 8 }, { label: '指标 / 图表', value: 7 },
      { label: '表格 / 对比', value: 5 }, { label: '行动 / 链接', value: 5 }, { label: '代码 / 差异', value: 3 },
    ] },
    { type: 'linechart', id: 'line', title: '同一任务的点击成本（示意）', caption: '结构化字段把「找信息 → 对照 → 执行」压缩在同一个视图里。', points: [
      { label: '纯文本', value: 6 }, { label: '+ 表格', value: 4 }, { label: '+ 清单', value: 2 }, { label: '字段化', value: 1 },
    ] },
    { type: 'donut', id: 'donut', title: '字段类别占比', items: [
      { label: '叙事', value: 8 }, { label: '数值', value: 7, tone: 'info' }, { label: '关系', value: 6, tone: 'success' },
      { label: '行动', value: 6, tone: 'warn' }, { label: '元信息', value: 7, tone: 'danger' },
    ] },
    { type: 'heatmap', id: 'heat', title: '点击成本矩阵', hint: '颜色越深 = 完成该操作需要的点击越多；字段化应把常用操作留在浅色区。', rowLabels: ['看结论', '做对比', '确认下一步', '复制数据'], colLabels: ['纯文本', '表格', '卡片', '字段化'], values: [[3, 2, 1, 0], [4, 1, 2, 1], [3, 3, 2, 1], [2, 3, 2, 1]] },
    { type: 'heading', id: 'h-tradeoff', level: 2, text: '关系与取舍' },
    { type: 'matrix', id: 'matrix', title: '选型坐标：表达力 × 实现成本', xLabel: '实现成本 →', yLabel: '表达力 →', points: [
      { label: '字段注册表', x: 24, y: 62, note: '本页采用' }, { label: 'Markdown 增强', x: 12, y: 34 },
      { label: '组件树生成', x: 78, y: 88 }, { label: 'HTML Artifact', x: 60, y: 78 }, { label: '工具调用 UI', x: 48, y: 46 },
    ] },
    { type: 'compare', id: 'compare', title: '两种答案，两种阅读方式', left: { title: '纯 Markdown', items: ['顺着读很快', '跨段比较要回翻', '行动项容易淹没', '未知结构不会出错'] }, right: { title: 'Artifact 字段', tone: 'success', items: ['结论先出现', '表格/矩阵直接对照', '清单可勾选、可执行', '需要 schema 兜底'] } },
    { type: 'timeline', id: 'timeline', items: [
      { time: '01', title: '文本回答', desc: '模型输出 Markdown，前端只负责排版。' },
      { time: '02', title: '结构化回答', desc: '输出 JSON，按约定字段渲染成卡片/表格。', tone: 'info' },
      { time: '03', title: '生成式界面', desc: '模型选择字段并填值，界面随回答变化。', tone: 'success' },
      { time: '04', title: '可操作 Artifact', desc: '字段带状态与动作：勾选、下钻、复制、导出。', tone: 'warn' },
    ] },
    { type: 'heading', id: 'h-integrate', level: 2, text: '接入一条字段，只需要四步' },
    { type: 'steps', id: 'steps', items: [
      { title: '定义 type 与数据形状', desc: '例如 metric: { label, value, delta }。', state: 'done' },
      { title: '写一个 renderer', desc: '只读 props，不依赖页面上下文。', state: 'done' },
      { title: '进注册表', desc: 'ARTIFACT_RENDERERS[type] = Component。', state: 'active' },
      { title: '加一条夹具', desc: 'demo.ts 里出现一次，回归即覆盖。', state: 'todo' },
    ] },
    { type: 'code', id: 'code', title: '字段注册表（示意）', language: 'ts', code: 'const ARTIFACT_RENDERERS = {\n  heading: HeadingBlock,\n  metrics: MetricsBlock,\n  table: TableBlock,\n  timeline: TimelineBlock,\n  checklist: ChecklistBlock,\n} as const;\n\n// 未知字段 → 文本兜底，不白屏\nconst C = ARTIFACT_RENDERERS[block.type] ?? UnknownBlock;' },
    { type: 'tabs', id: 'tabs', title: '三种渲染策略', items: [
      { label: '受约束 JSON', title: '最稳，最推荐', body: ['schema 校验字段形状，失败降级为文本。', '新增字段只动注册表，不动模型提示词。'], code: 'artifact.fields[] → registry[type]' },
      { label: '组件树', title: '最自由，最难兜底', body: ['模型输出组件 DSL，布局每次不同。', '需要沙箱与白名单；否则一次坏输出白屏。'], code: '<Stack><Metric .../></Stack>' },
      { label: 'Markdown +', title: '迁移成本最低', body: ['保留原文，只把表格/清单等高频块增强。', '适合文档型产品渐进升级。'], code: ':::metrics\n...\n:::' },
    ] },
    { type: 'accordion', id: 'faq', title: '常见疑问', items: [
      { q: '字段多了会不会变成组件展览？', a: '会。约束是：每个字段必须回答一个明确问题，且默认不展开二级内容。' },
      { q: '模型输出不稳定怎么办？', a: 'schema 校验 + 未知类型降级 + 每条字段独立渲染，单条失败不拖垮整页。' },
      { q: '为什么放在 Peek 里？', a: '回答是「临时深读」，Peek 保留上下文，读完就关，不打断主流程。' },
    ] },
    { type: 'quote', id: 'quote', text: '好的 artifact 不是更花哨的 Markdown，而是让读者少做一次整理。', cite: '本页设计原则' },
    { type: 'checklist', id: 'checks', title: '上线前检查', items: [
      { id: 'c1', label: '未知字段 type 有文本兜底', checked: true },
      { id: 'c2', label: '每个字段有稳定 id，可深链', checked: true },
      { id: 'c3', label: '主要操作在 1 次点击内完成', note: '复制 JSON / 勾选 / 切标签' },
      { id: 'c4', label: '颜色只表达语义，不表达装饰' },
    ] },
    { type: 'progress', id: 'progress', title: '本原型覆盖度', items: [
      { label: '字段渲染', value: 96, tone: 'success' }, { label: '交互闭环', value: 82, tone: 'info' }, { label: '无障碍', value: 74, tone: 'warn' },
    ] },
    { type: 'gauge', id: 'gauge', title: '交互成本评分', value: 92, max: 100, label: '主要路径 0–1 次点击' },
    { type: 'kanban', id: 'kanban', title: '下一步', columns: [
      { title: '已完成', tone: 'success', cards: [{ title: '字段注册表', tag: 'core' }, { title: 'Peek 外壳', tag: 'shell' }] },
      { title: '进行中', tone: 'info', cards: [{ title: '键盘导航', desc: 'Tab 顺序与焦点环', tag: 'a11y' }] },
      { title: '待办', cards: [{ title: '字段 schema 导出', tag: 'api' }, { title: '深色主题', tag: 'theme' }] },
    ] },
    { type: 'links', id: 'links', title: '继续读', items: [
      { title: 'Vercel AI SDK · Generative UI', href: 'https://ai-sdk.dev/docs/ai-sdk-ui/generative-user-interfaces', desc: '工具调用 → React 组件的官方示例。', tag: 'docs' },
      { title: 'CopilotKit', href: 'https://docs.copilotkit.ai/', desc: '把可控 UI 与 agent 状态接到一起。', tag: 'framework' },
      { title: 'Thesys C1', href: 'https://thesys.dev/', desc: '生成式 UI API 的一种产品化路径。', tag: 'product' },
      { title: 'MCP', href: 'https://modelcontextprotocol.io/', desc: '工具/资源协议，适合把 UI 能力暴露给 agent。', tag: 'protocol' },
    ] },
    { type: 'files', id: 'files', title: '相关产物', items: [
      { name: 'artifact.schema.json', size: '2.4 KB', kind: 'JSON', note: '字段类型与必填项' },
      { name: 'artifact-renderers.tsx', size: '12 KB', kind: 'TSX', note: '注册表与兜底' },
      { name: 'artifact-peek.png', size: '180 KB', kind: 'PNG', note: '本页截图' },
    ] },
    { type: 'keyvalue', id: 'meta', title: '元信息', rows: [
      { key: 'artifact.id', value: 'artifact-genui' }, { key: 'renderer', value: 'artifact block registry' }, { key: 'fallback', value: 'text' },
    ] },
    { type: 'badges', id: 'badges', title: '语义色', items: [
      { label: 'neutral' }, { label: 'info', tone: 'info' }, { label: 'success', tone: 'success' }, { label: 'warn', tone: 'warn' }, { label: 'danger', tone: 'danger' },
    ] },
    { type: 'swatches', id: 'swatches', title: '本页色板', hint: '只使用墨色 + 四个低饱和语义色；图表也只用其中两个。', items: [
      { name: 'ink', value: '#16181c' }, { name: 'mid', value: '#838a93' }, { name: 'line', value: '#e7e5e0' },
      { name: 'live', value: '#1f7a4d' }, { name: 'info', value: '#1f5f8b' }, { name: 'warn', value: '#99690f' }, { name: 'danger', value: '#b3261e' },
    ] },
    { type: 'divider', id: 'end', label: 'END OF ARTIFACT' },
  ],
};
