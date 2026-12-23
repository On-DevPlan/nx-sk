// md 实时编辑器里的 **GFM 表格块**（任务 #162）。
//
// 为什么单独一块：CodeMirror 的 markdown 解析器认 `Table` 节点，但解析器只给出行号，
// 不给「表格布局」——旧装饰只把表头/表体行改成等宽字，`| --- |` 与竖线全留在页面上，
// 看起来就是没渲染（用户截图里正是这样）。这里把整张表收成一个 **block widget**：
//
//   · 光标不在表格里（或编辑器未聚焦）→ 整块替换成真正的 `<table>`（表头 / 对齐 / 行内粗体、
//     斜体、删除线、行内代码、链接、内联图全部按排版显示，分隔行不显示）；
//   · 点表格任意单元格 → 把选区落到那一格的源码区间，编辑器随即露出整张表的 markdown 源
//     （与标题/粗体同一条「光标所在行露源码」规则），可以直接改文字或增删行；
//   · 鼠标移出表格（取消聚焦 / 光标离开）→ 重新收成渲染后的表格。
//
// 行内内容不改原文：直接用 CodeMirror 的语法树（`SyntaxNode`）生成一份只读 AST，
// 再拼 DOM —— 不手写第二套 markdown 解析，也不把 md 字符串回写成 HTML。

import { EditorView, WidgetType } from '@codemirror/view';
import { syntaxTree } from '@codemirror/language';
import type { EditorState } from '@codemirror/state';
import { imageRecord } from '../../mdView/index.tsx';
import type { ImageMap, ImageRecord } from '../../mdView/index.tsx';
import { cleanHttpUrl, isHttpUrl } from '../../../../../shared/fields/md/inline.ts';

type MdNode = ReturnType<typeof syntaxTree>['topNode'];
type MdDoc = EditorState['doc'];

export type InlinePart =
  | { t: 'text'; v: string }
  | { t: 'code'; v: string }
  | { t: 'strong'; c: InlinePart[] }
  | { t: 'em'; c: InlinePart[] }
  | { t: 'del'; c: InlinePart[] }
  | { t: 'link'; href: string; c: InlinePart[] }
  | { t: 'img'; src: string; alt: string };

export interface MdTableCell {
  from: number;
  to: number;
  parts: InlinePart[];
}

export interface MdTableRow {
  from: number;
  to: number;
  cells: MdTableCell[];
}

export interface MdTableModel {
  from: number;
  to: number;
  source: string;
  header: MdTableCell[];
  rows: MdTableRow[];
  aligns: Array<'left' | 'center' | 'right' | null>;
}

const ENTITY: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

function decodeEntities(raw: string): string {
  return raw.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]+);/gi, (whole, body: string) => {
    if (body[0] === '#') {
      const code = body[1] === 'x' || body[1] === 'X' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
    }
    return ENTITY[body.toLowerCase()] ?? whole;
  });
}

function appendPart(parts: InlinePart[], part: InlinePart): void {
  if (!part) return;
  if (part.t === 'text') {
    if (!part.v) return;
    const prev = parts[parts.length - 1];
    if (prev && prev.t === 'text') { prev.v += part.v; return; }
  }
  parts.push(part);
}

function pushText(parts: InlinePart[], raw: string): void {
  if (raw) appendPart(parts, { t: 'text', v: decodeEntities(raw) });
}

/** 只在 [from, to] 范围内收集子节点（用来跳过 Link/Emphasis 自己的标记符号）。 */
function collectInline(doc: MdDoc, parent: MdNode, from: number, to: number): InlinePart[] {
  const parts: InlinePart[] = [];
  let cursor = from;
  for (let child = parent.firstChild; child; child = child.nextSibling) {
    if (child.to <= from) continue;
    if (child.from >= to) break;
    const a = Math.max(child.from, from);
    const b = Math.min(child.to, to);
    if (a > cursor) pushText(parts, doc.sliceString(cursor, a));
    if (b > a) {
      for (const p of inlineNode(doc, child, a, b)) appendPart(parts, p);
    }
    if (b > cursor) cursor = b;
  }
  if (cursor < to) pushText(parts, doc.sliceString(cursor, to));
  return parts;
}

function inlineNode(doc: MdDoc, node: MdNode, from: number, to: number): InlinePart[] {
  const name = node.name;
  const slice = (a: number, b: number) => doc.sliceString(Math.max(a, from), Math.min(b, to));

  if (name === 'Escape') {
    const raw = doc.sliceString(node.from, node.to);
    return [{ t: 'text', v: decodeEntities(raw.startsWith('\\') ? raw.slice(1) : raw) }];
  }
  if (name === 'Entity') {
    return [{ t: 'text', v: decodeEntities(doc.sliceString(node.from, node.to)) }];
  }
  if (name === 'InlineCode') {
    const marks = node.getChildren('CodeMark');
    let s = marks.length >= 2 ? slice(marks[0].to, marks[marks.length - 1].from) : slice(node.from, node.to);
    if (s.length >= 2 && s.startsWith(' ') && s.endsWith(' ') && /[^ ]/.test(s)) s = s.slice(1, -1);
    return [{ t: 'code', v: s }];
  }
  if (name === 'StrongEmphasis' || name === 'Emphasis' || name === 'Strikethrough') {
    const markName = name === 'Strikethrough' ? 'StrikethroughMark' : 'EmphasisMark';
    const marks = node.getChildren(markName);
    const innerFrom = marks.length >= 2 ? marks[0].to : node.from;
    const innerTo = marks.length >= 2 ? marks[marks.length - 1].from : node.to;
    const c = collectInline(doc, node, Math.max(innerFrom, from), Math.min(innerTo, to));
    if (name === 'StrongEmphasis') return [{ t: 'strong', c }];
    if (name === 'Emphasis') return [{ t: 'em', c }];
    return [{ t: 'del', c }];
  }
  if (name === 'Link') {
    const marks = node.getChildren('LinkMark');
    const urlNode = node.getChild('URL');
    const href = urlNode ? doc.sliceString(urlNode.from, urlNode.to).trim() : '';
    const innerFrom = marks.length >= 2 ? marks[0].to : node.from;
    const innerTo = marks.length >= 2 ? marks[1].from : node.to;
    const c = collectInline(doc, node, Math.max(innerFrom, from), Math.min(innerTo, to));
    if (!href) return c;
    return [{ t: 'link', href, c }];
  }
  if (name === 'Image') {
    const marks = node.getChildren('LinkMark');
    const urlNode = node.getChild('URL');
    const src = urlNode ? doc.sliceString(urlNode.from, urlNode.to).trim() : '';
    const alt = marks.length >= 2 ? decodeEntities(doc.sliceString(marks[0].to, marks[1].from)) : '';
    return [{ t: 'img', src, alt }];
  }
  if (name === 'URL' || name === 'Autolink') {
    const urlNode = name === 'Autolink' ? node.getChild('URL') : node;
    const raw = urlNode ? doc.sliceString(urlNode.from, urlNode.to).trim() : '';
    if (!raw) return [];
    return [{ t: 'link', href: raw, c: [{ t: 'text', v: raw }] }];
  }
  if (name === 'HardBreak' || name === 'SoftBreak') return [{ t: 'text', v: ' ' }];
  return [{ t: 'text', v: decodeEntities(slice(node.from, node.to)) }];
}

function parseAligns(raw: string): Array<'left' | 'center' | 'right' | null> {
  let s = raw.trim();
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|')) s = s.slice(0, -1);
  return s.split('|').map((cell) => {
    const t = cell.trim();
    if (!/^:?-+:?$/.test(t)) return null;
    const l = t.startsWith(':');
    const r = t.endsWith(':');
    if (l && r) return 'center';
    if (r) return 'right';
    if (l) return 'left';
    return null;
  });
}

function cellModel(doc: MdDoc, node: MdNode): MdTableCell {
  return { from: node.from, to: node.to, parts: collectInline(doc, node, node.from, node.to) };
}

/** 从 lezer 的 `Table` 节点抽出可序列化的表格模型（表头 / 表体 / 对齐 / 每个单元源码区间）。 */
export function buildTableModel(state: EditorState, table: MdNode): MdTableModel {
  const doc = state.doc;
  let header: MdTableCell[] = [];
  let delimiterText = '';
  const rows: MdTableRow[] = [];

  for (let child = table.firstChild; child; child = child.nextSibling) {
    if (child.name === 'TableHeader') {
      header = child.getChildren('TableCell').map((c) => cellModel(doc, c));
    } else if (child.name === 'TableDelimiter') {
      delimiterText = doc.sliceString(child.from, child.to);
    } else if (child.name === 'TableRow') {
      rows.push({
        from: child.from,
        to: child.to,
        cells: child.getChildren('TableCell').map((c) => cellModel(doc, c)),
      });
    }
  }
  return {
    from: table.from,
    to: table.to,
    source: doc.sliceString(table.from, table.to),
    header,
    rows,
    aligns: parseAligns(delimiterText),
  };
}

type CellTarget = HTMLElement & {
  dataset: DOMStringMap & { cellFrom?: string; cellTo?: string };
};
type ImgTarget = HTMLImageElement & {
  dataset: DOMStringMap & { imgId?: string; imgAlt?: string };
};

function renderPart(part: InlinePart, byId: ImageMap): Node {
  if (part.t === 'text') return document.createTextNode(part.v);
  if (part.t === 'code') {
    const el = document.createElement('code');
    el.textContent = part.v;
    return el;
  }
  if (part.t === 'strong' || part.t === 'em' || part.t === 'del') {
    const el = document.createElement(part.t === 'strong' ? 'strong' : (part.t === 'em' ? 'em' : 'del'));
    for (const child of part.c) el.appendChild(renderPart(child, byId));
    return el;
  }
  if (part.t === 'link') {
    const raw = part.href.trim();
    let href = '';
    let title = '';
    if (isHttpUrl(raw)) {
      href = cleanHttpUrl(raw);
      title = `在新标签页打开：${href}`;
    } else {
      const rec = byId?.get(raw);
      if (rec?.url) {
        href = rec.url;
        title = `在新标签页打开附件：${rec.name || raw}`;
      }
    }
    if (!href) {
      const dead = document.createElement('span');
      dead.className = 'md-link-dead';
      dead.title = '只有 http(s) 链接和附件 id 可以点开';
      for (const child of part.c) dead.appendChild(renderPart(child, byId));
      return dead;
    }
    const a = document.createElement('a');
    a.className = 'md-link';
    a.href = href;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.title = title;
    for (const child of part.c) a.appendChild(renderPart(child, byId));
    return a;
  }
  // 内联图片
  const rec = imageRecord(byId, part.src, part.alt);
  if (!rec) {
    const miss = document.createElement('span');
    miss.className = 'md-missing';
    miss.title = '这条引用指向的附件已不在库里（可能已在附件中心删除）；重新粘贴一次会得到新引用';
    miss.textContent = `[图片缺失: ${part.src}]`;
    return miss;
  }
  const img = document.createElement('img') as ImgTarget;
  img.className = 'md-inline md-live-cell-img';
  img.src = rec.url || '';
  img.alt = part.alt || rec.name || '';
  img.title = rec.remote ? '外链图片（点击放大）' : '点击放大';
  img.dataset.imgId = rec.id;
  img.dataset.imgAlt = part.alt || '';
  return img;
}

function makeCell(tag: 'th' | 'td', cell: MdTableCell, align: 'left' | 'center' | 'right' | null, byId: ImageMap): CellTarget {
  const el = document.createElement(tag) as CellTarget;
  el.dataset.cellFrom = String(cell.from);
  el.dataset.cellTo = String(cell.to);
  if (align) el.style.textAlign = align;
  for (const part of cell.parts) el.appendChild(renderPart(part, byId));
  return el;
}

/**
 * 整张表的 block widget：DOM 是 `.md-body` 下的原生 `<table>`（沿用预览的表格样式），
 * 点击单元格把选区放回源码区间（整格选中，可直接改字）。
 */
export class TableWidget extends WidgetType {
  model: MdTableModel;
  byId: ImageMap;
  onOpenImage: ((rec: ImageRecord) => void) | null;

  constructor(model: MdTableModel, byId: ImageMap, onOpenImage: ((rec: ImageRecord) => void) | null) {
    super();
    this.model = model;
    this.byId = byId;
    this.onOpenImage = onOpenImage;
  }

  eq(other: WidgetType): boolean {
    if (!(other instanceof TableWidget)) return false;
    return other.model.source === this.model.source
      && other.model.from === this.model.from
      && other.byId === this.byId
      && other.onOpenImage === this.onOpenImage;
  }

  get estimatedHeight(): number {
    return Math.max(24, (this.model.rows.length + 1) * 26 + 10);
  }

  ignoreEvent(): boolean {
    return true;
  }

  toDOM(view: EditorView): HTMLElement {
    const { model, byId } = this;
    const root = document.createElement('div');
    root.className = 'md-body md-live-table';
    root.contentEditable = 'false';

    const scroller = document.createElement('div');
    scroller.className = 'md-table';
    const table = document.createElement('table');
    const cols = Math.max(model.header.length, 1);

    const thead = document.createElement('thead');
    const headTr = document.createElement('tr');
    for (let i = 0; i < cols; i += 1) {
      const cell = model.header[i] || { from: model.from, to: model.from, parts: [] };
      headTr.appendChild(makeCell('th', cell, model.aligns[i] || null, byId));
    }
    thead.appendChild(headTr);
    table.appendChild(thead);

    const tbody = document.createElement('tbody');
    for (const row of model.rows) {
      const tr = document.createElement('tr');
      for (let i = 0; i < cols; i += 1) {
        const cell = row.cells[i] || { from: row.from, to: row.from, parts: [] };
        tr.appendChild(makeCell('td', cell, model.aligns[i] || null, byId));
      }
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);
    scroller.appendChild(table);
    root.appendChild(scroller);

    // 普通点击 = 进入源码编辑那一格；Ctrl/⌘+点击链接仍按原有语义打开。
    root.addEventListener('mousedown', (event) => {
      const target = event.target as Element | null;
      if (!target || typeof target.closest !== 'function') return;
      const img = target.closest('img.md-live-cell-img') as ImgTarget | null;
      if (img) {
        event.preventDefault();
        const rec = imageRecord(byId, img.dataset.imgId, img.dataset.imgAlt);
        if (rec) this.onOpenImage?.(rec);
        return;
      }
      if (target.closest('a') && (event.ctrlKey || event.metaKey || event.button === 1)) return;
      const cell = target.closest('[data-cell-from]') as CellTarget | null;
      if (!cell) return;
      event.preventDefault();
      const from = Number(cell.dataset.cellFrom);
      const to = Number(cell.dataset.cellTo);
      view.dispatch({
        selection: { anchor: from, head: Math.max(from, to) },
        scrollIntoView: true,
      });
      view.focus();
    });
    root.addEventListener('click', (event) => {
      const target = event.target as Element | null;
      const anchor = target && typeof target.closest === 'function' ? target.closest('a') : null;
      if (anchor && !(event.ctrlKey || event.metaKey)) event.preventDefault();
    });
    // 单元格里的内联图是异步长高的：加载完重新量一次编辑器
    for (const img of root.querySelectorAll('img')) {
      img.addEventListener('load', () => view.requestMeasure());
    }
    return root;
  }
}
