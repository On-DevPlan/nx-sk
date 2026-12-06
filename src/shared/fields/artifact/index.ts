// artifact 的纯函数解析 / 格式化（零依赖，前后端共用）。
//
// parse 对任意脏输入返回空文档，不抛：历史值 / agent 输出都可能在字段上出错，
// 读侧不能因为一条坏 block 把整个条目打挂。
import type { ArtifactBlock, ArtifactDoc } from '../types.ts';

const MAX_FIELDS = 200;
const MAX_TEXT = 200_000;

function str(v: unknown): string {
  return typeof v === 'string' ? v.slice(0, MAX_TEXT) : '';
}

function asBlock(raw: unknown, index: number): ArtifactBlock | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const row = raw as Record<string, unknown>;
  const type = str(row.type).trim();
  if (!type || type.length > 64) return null;
  const id = str(row.id).trim() || `f${index + 1}`;
  return { ...row, type, id } as ArtifactBlock;
}

/** 任意输入 → ArtifactDoc；空/坏输入给空文档。 */
export function parseArtifact(raw: unknown): ArtifactDoc {
  let value = raw;
  if (typeof value === 'string') {
    const text = value.trim();
    if (!text) return { v: 1, fields: [] };
    try { value = JSON.parse(text); } catch { return { v: 1, fields: [] }; }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { v: 1, fields: [] };
  const o = value as Record<string, unknown>;
  const fields = Array.isArray(o.fields)
    ? o.fields.slice(0, MAX_FIELDS).map(asBlock).filter((x): x is ArtifactBlock => !!x)
    : [];
  const tags = Array.isArray(o.tags) ? o.tags.map(str).map((x) => x.trim()).filter(Boolean).slice(0, 30) : [];
  return {
    v: 1,
    kicker: str(o.kicker),
    title: str(o.title),
    summary: str(o.summary),
    updated: str(o.updated),
    source: str(o.source),
    tags,
    fields,
  };
}

/** 是否有可展示内容：空文档不落盘（coerce 返回 null）。 */
export function artifactHasContent(doc: ArtifactDoc): boolean {
  return doc.fields.length > 0 || !!doc.title?.trim() || !!doc.summary?.trim();
}

/** 模板 / 列表摘要：一行讲清这是什么。 */
export function artifactSummary(doc: ArtifactDoc): string {
  const title = doc.title?.trim() || '未命名 artifact';
  return `${title} · ${doc.fields.length} 字段`;
}

/** CLI / 模板的人读行。 */
export function formatArtifact(doc: ArtifactDoc): string[] {
  const lines = [artifactSummary(doc)];
  if (doc.summary?.trim()) lines.push(doc.summary.trim());
  if (doc.tags?.length) lines.push(`标签：${doc.tags.join('、')}`);
  return lines;
}
