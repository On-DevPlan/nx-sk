// mindmap（思维导图）的**唯一数据契约**：解析 / 归一 / 计数 / 人读 / Markdown 互转。
//
// 值 = 一份自描述 JSON：
//   ① `nodeData` 是根节点，节点树沿用 Mind Elixir 的 NodeObj 形状（topic / id / children /
//      note / tags / hyperLink…），所以面板把 Mind Elixir 的 `getData()` 原样写回即可，
//      不另造一套节点模型；
//   ② 人读与 AI 互转走 **Markdown 大纲**（标题 + 缩进列表）：AI 生成一段大纲就能导入，
//      导出的 Markdown 也能直接喂给下一个模型——这是 markmap / Mind Elixir Plaintext
//      在 AI 时代推广开的「纯文本是内容、图只是视图」思路；
//   ③ 解析是**宽松读**：老数据 / 脏值 / 缺少 id 的节点都能收口成稳定形状，不抛错拖垮面板。
//
// 本文件零依赖（浏览器会打包 src/shared/**）：纯函数，不做 IO。
import type { MindMapDoc, MindMapNode } from '../types.ts';

export const MINDMAP_SCHEMA = 'nx-sk/mindmap@1';
export const MINDMAP_MAX_NODES = 5000;
export const MINDMAP_MAX_TEXT = 20_000;
export const MINDMAP_MAX_DEPTH = 100;

export type MindMapDirection = 0 | 1 | 2 | 3;

export const MINDMAP_DIRECTIONS: readonly MindMapDirection[] = [0, 1, 2, 3];
export const MINDMAP_DIRECTION_LABELS: Record<MindMapDirection, string> = {
  0: '向左展开',
  1: '向右展开',
  2: '两侧展开',
  3: '向下展开',
};

function clip(v: unknown, max = MINDMAP_MAX_TEXT): string {
  if (v === null || v === undefined) return '';
  return String(v).slice(0, max);
}

function cleanId(v: unknown): string {
  return clip(v, 64).trim();
}

function directionOf(v: unknown, fallback: MindMapDirection = 1): MindMapDirection {
  const n = Number(v);
  return n === 0 || n === 1 || n === 2 || n === 3 ? n as MindMapDirection : fallback;
}

interface ParseState {
  next: number;
  count: number;
}

function nextId(state: ParseState): string {
  const id = `n${state.next}`;
  state.next += 1;
  return id;
}

/** 递归归一一个节点：补 id、topic 转字符串、去掉循环的 parent、限制深度与规模。 */
function normalizeNode(raw: unknown, state: ParseState, depth: number): MindMapNode | null {
  if (depth > MINDMAP_MAX_DEPTH || state.count >= MINDMAP_MAX_NODES) return null;
  if (typeof raw === 'string') {
    const topic = clip(raw).trim();
    if (!topic) return null;
    state.count += 1;
    return { id: nextId(state), topic };
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const topic = clip(o.topic ?? o.text ?? o.title ?? o.label).trim();
  const id = cleanId(o.id) || nextId(state);
  state.count += 1;
  // 保留 Mind Elixir 的扩展键（style / tags / note / hyperLink / icons / expanded…），
  // 去掉 parent（树形引用会造成循环）并把 children 换成归一后的子节点。
  const out: Record<string, unknown> = { ...o };
  delete out.parent;
  delete out.children;
  out.id = id;
  out.topic = topic;
  if (o.note !== undefined) out.note = clip(o.note);
  const kidsRaw = Array.isArray(o.children) ? o.children : [];
  const kids: MindMapNode[] = [];
  for (const k of kidsRaw) {
    const child = normalizeNode(k, state, depth + 1);
    if (child) kids.push(child);
  }
  if (kids.length) out.children = kids;
  return out as MindMapNode;
}

function blankRoot(): MindMapNode {
  return { id: 'root', topic: '' };
}

export function blankMindMap(): MindMapDoc {
  return { v: 1, schema: MINDMAP_SCHEMA, nodeData: blankRoot(), direction: 1 };
}

/** 新建一张只有一个中心主题的思维导图（空态打开 Peek / 点击入口时用）。 */
export function seedMindMap(topic = '中心主题'): MindMapDoc {
  const topicText = clip(topic).trim() || '中心主题';
  return { v: 1, schema: MINDMAP_SCHEMA, nodeData: { id: 'root', topic: topicText }, direction: 1 };
}

export interface ParsedMindMap {
  doc: MindMapDoc;
}

/**
 * 把任意输入收口成 MindMapDoc（宽松读，不抛）。
 *
 * 认得的形状：
 *   · 字符串：JSON（文档 / MindElixirData / 单个节点）或 Markdown 大纲；
 *   · 文档：`{ v, schema, nodeData, title?, direction?, arrows?, summaries? }`；
 *   · MindElixirData：`{ nodeData: {...}, direction?, arrows?, summaries? }`；
 *   · 单个节点：`{ topic, children? }`；
 *   · 文档包节点：`{ root: {...} }`。
 */
export function parseMindMap(raw: unknown): MindMapDoc {
  const state: ParseState = { next: 1, count: 0 };
  let value = raw;
  if (typeof value === 'string') {
    const text = value.trim();
    if (!text) return blankMindMap();
    if (text.startsWith('{') || text.startsWith('[')) {
      try { value = JSON.parse(text); } catch { return blankMindMap(); }
    } else {
      return markdownToMindMap(text);
    }
  }
  if (value === null || value === undefined) return blankMindMap();
  if (typeof value !== 'object' || Array.isArray(value)) return blankMindMap();
  const o = value as Record<string, unknown>;
  const title = clip(o.title, 500).trim();
  const direction = directionOf(o.direction);
  const arrows = Array.isArray(o.arrows) && o.arrows.length ? o.arrows.slice(0, 500) : undefined;
  const summaries = Array.isArray(o.summaries) && o.summaries.length ? o.summaries.slice(0, 500) : undefined;
  const updatedAt = clip(o.updatedAt, 40).trim();
  // 文档包一层 root/nodeData；也兼容直接给 MindElixirData 或单个根节点。
  let source: unknown = null;
  if (o.nodeData && typeof o.nodeData === 'object') source = o.nodeData;
  else if (o.root && typeof o.root === 'object') source = o.root;
  else if (o.topic !== undefined || Array.isArray(o.children)) source = o;
  else if (o.data && typeof o.data === 'object' && !Array.isArray(o.data)) {
    const inner = o.data as Record<string, unknown>;
    if (inner.nodeData && typeof inner.nodeData === 'object') source = inner.nodeData;
  }
  const root = source ? normalizeNode(source, state, 1) : null;
  const nodeData = root || blankRoot();
  // 没有 id 时 normalizeNode 会分配；根节点若初始没有 id 也走同一套序号。
  const doc: MindMapDoc = { v: 1, schema: MINDMAP_SCHEMA, nodeData, direction };
  if (title) doc.title = title;
  if (arrows) doc.arrows = arrows;
  if (summaries) doc.summaries = summaries;
  if (updatedAt) doc.updatedAt = updatedAt;
  return doc;
}

/** 有没有值得落盘的内容：空 topic 且没有子节点 = 空（coerce 成 null）。 */
export function mindMapHasContent(doc: MindMapDoc): boolean {
  const root = doc.nodeData;
  if (!root) return false;
  return Boolean(String(root.topic || '').trim()) || (Array.isArray(root.children) && root.children.length > 0);
}

/** 节点总数（含根节点）。 */
export function mindMapNodeCount(doc: MindMapDoc | null | undefined): number {
  if (!doc || typeof doc !== 'object') return 0;
  const count = (node: MindMapNode | null | undefined, depth: number): number => {
    if (!node || depth > MINDMAP_MAX_DEPTH) return 0;
    let n = 1;
    const kids = Array.isArray(node.children) ? node.children : [];
    for (const k of kids) n += count(k, depth + 1);
    return n;
  };
  return count(doc.nodeData, 1);
}

/** 最大层级（只有根 = 1 层）。 */
export function mindMapDepth(doc: MindMapDoc | null | undefined): number {
  if (!doc || typeof doc !== 'object') return 0;
  const depthOf = (node: MindMapNode | null | undefined, depth: number): number => {
    if (!node || depth > MINDMAP_MAX_DEPTH) return depth - 1;
    const kids = Array.isArray(node.children) ? node.children : [];
    if (!kids.length) return depth;
    let max = depth;
    for (const k of kids) max = Math.max(max, depthOf(k, depth + 1));
    return max;
  };
  return depthOf(doc.nodeData, 1);
}

/** 主页入口 / Peek 头部用的一行规模摘要。 */
export function mindMapSummary(doc: MindMapDoc | null | undefined): string {
  const count = mindMapNodeCount(doc);
  if (!count) return '空';
  return `${count} 个节点 · ${mindMapDepth(doc)} 层`;
}

/** 显示标题：文档 title → 根节点 topic → 默认占位。 */
export function mindMapTitle(doc: MindMapDoc | null | undefined, fallback = '思维导图'): string {
  return String(doc?.title || '').trim() || String(doc?.nodeData?.topic || '').trim() || fallback;
}

/** CLI / 导出用的人读行：标题摘要 + 缩进大纲。 */
export function formatMindMap(doc: MindMapDoc | null | undefined): string[] {
  if (!doc || typeof doc !== 'object') return [];
  const lines: string[] = [`${mindMapTitle(doc)} · ${mindMapSummary(doc)}`];
  const walk = (node: MindMapNode, depth: number) => {
    if (depth > 40) return;
    const text = String(node.topic || '').replace(/\s+/g, ' ').trim() || '（未命名）';
    lines.push(`${'  '.repeat(depth)}${depth === 0 ? '#' : '-'} ${text}`);
    const kids = Array.isArray(node.children) ? node.children : [];
    for (const k of kids) walk(k, depth + 1);
  };
  if (doc.nodeData && mindMapHasContent(doc)) walk(doc.nodeData, 0);
  return lines;
}

interface OutlineItem { text: string; level: number }

function bulletIndent(line: string): { indent: number; text: string } | null {
  const m = /^(\s*)(?:[-*+]|\d+[.)])\s+(.*)$/.exec(line);
  if (!m) return null;
  const indent = m[1].replace(/\t/g, '  ').length;
  return { indent, text: m[2].trim() };
}

/**
 * Markdown 大纲 → 节点列表。
 *
 * 支持两种常见写法，也能混用：
 *   · 标题层级：`# 根` / `## 分支` / `### 叶子`；
 *   · 缩进列表：`- 根` / `  - 分支` / `    - 叶子`（每 2 空格或 1 个 Tab 一层）；
 *   · 标题下接列表：标题算一层，其下缩进列表按层级继续挂。
 */
function parseOutline(markdown: string): OutlineItem[] {
  const items: OutlineItem[] = [];
  let lastHeadingLevel = 0;
  for (const rawLine of markdown.replace(/\r\n?/g, '\n').split('\n')) {
    const line = rawLine.replace(/\s+$/, '');
    if (!line.trim()) continue;
    // 跳过代码围栏行；围栏里的内容按普通行（无结构）处理也没意义，直接忽略标记行。
    if (/^\s*```/.test(line)) continue;
    const heading = /^\s*(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
    if (heading) {
      const level = heading[1].length;
      const text = heading[2].trim();
      if (!text) continue;
      lastHeadingLevel = level;
      items.push({ text, level });
      continue;
    }
    const bullet = bulletIndent(line);
    if (bullet) {
      const depth = Math.floor(bullet.indent / 2);
      const base = lastHeadingLevel > 0 ? lastHeadingLevel + 1 : 1;
      if (!bullet.text) continue;
      items.push({ text: bullet.text, level: base + depth });
      continue;
    }
    // 普通行：当作一个与上一个同级或首级节点，避免导入时整段被丢掉。
    const text = line.trim();
    if (!text) continue;
    const level = lastHeadingLevel > 0 ? lastHeadingLevel + 1 : 1;
    items.push({ text, level });
  }
  return items;
}

/**
 * Markdown 大纲 → 思维导图文档。
 *
 * 单根时该根就是 nodeData；出现多个顶层项时包一层「中心主题」作为根，
 * 保证结果是合法的一棵树（Mind Elixir 只有一个根）。
 */
export function markdownToMindMap(markdown: string, title?: string): MindMapDoc {
  const items = parseOutline(String(markdown ?? ''));
  if (!items.length) return blankMindMap();
  interface Draft { topic: string; children: Draft[] }
  const roots: Draft[] = [];
  const stack: Array<{ level: number; node: Draft }> = [];
  for (const it of items) {
    const node: Draft = { topic: it.text, children: [] };
    while (stack.length && stack[stack.length - 1].level >= it.level) stack.pop();
    if (stack.length) stack[stack.length - 1].node.children.push(node);
    else roots.push(node);
    stack.push({ level: it.level, node });
  }
  const state: ParseState = { next: 1, count: 0 };
  const toNode = (d: Draft, depth: number): MindMapNode => {
    const node: MindMapNode = { id: nextId(state), topic: clip(d.topic, 2000).trim() || '（未命名）' };
    if (d.children.length && depth < MINDMAP_MAX_DEPTH && state.count < MINDMAP_MAX_NODES) {
      const kids: MindMapNode[] = [];
      for (const c of d.children) {
        if (state.count >= MINDMAP_MAX_NODES) break;
        state.count += 1;
        kids.push(toNode(c, depth + 1));
      }
      if (kids.length) node.children = kids;
    }
    return node;
  };
  let rootDraft: Draft;
  if (roots.length === 1) {
    rootDraft = roots[0];
  } else {
    rootDraft = { topic: String(title || '').trim() || '中心主题', children: roots };
  }
  const root = toNode(rootDraft, 1);
  const doc: MindMapDoc = { v: 1, schema: MINDMAP_SCHEMA, nodeData: root, direction: 1 };
  const t = String(title || '').trim();
  if (t) doc.title = clip(t, 500);
  return doc;
}

/** 思维导图文档 → Markdown 大纲（根用一级标题，后代用缩进列表；再导入可还原）。 */
export function mindMapToMarkdown(doc: MindMapDoc | null | undefined): string {
  if (!doc || typeof doc !== 'object' || !doc.nodeData) return '';
  const root = doc.nodeData;
  const rootText = String(root.topic || '').trim() || '中心主题';
  const lines: string[] = [`# ${rootText.replace(/\s+/g, ' ')}`];
  const walk = (node: MindMapNode, depth: number) => {
    if (depth > 40) return;
    const kids = Array.isArray(node.children) ? node.children : [];
    for (const k of kids) {
      const text = String(k.topic || '').replace(/\s+/g, ' ').trim() || '（未命名）';
      lines.push(`${'  '.repeat(depth)}- ${text}`);
      walk(k, depth + 1);
    }
  };
  walk(root, 0);
  return `${lines.join('\n')}\n`;
}
