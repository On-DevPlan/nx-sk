// 把「一段任务文本 + 已上传的附件」追加进 source 袋的纯函数（主页面卡片与 Peek 共用）。
//
// 任务 #192：source 只有两种区块——任务（task）与附件（file）：
//   · 每个上传的附件先成为一条 kind:'file' 的附件目（入袋记 ackAt + status pending 已收下）；
//   · 任务条目携带这些附件（files: [附件条目 id]）；任务标 done 时它们会联动标 done。
// 任务的 ack 文案里带上任务 id 与携带的附件数（附件也各自有 ack），输入方一眼确认「收下了」。
import { makeCommandItem, makeFileItem, normalizeCommandInput } from '../../../../../shared/fields/source/command.ts';
import type { SourceItem } from '../../../../../shared/fields/types.ts';
import type { UploadedFile } from './upload.ts';

export interface SentSourceTask {
  task: SourceItem;
  files: SourceItem[];
  next: SourceItem[];
  /** 入袋回执（ack）文案：任务 id + 附件数。 */
  ack: string;
}

export function newSourceItemId(): string {
  return `s_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * 追加一条任务（可携带附件）：
 *   · 任务正文按 nx-sk 命令行规约 normalize（空的 / 只有前缀 → null，不落袋）；
 *   · 附件先建 kind:'file' 条目（带 ackAt / status），任务记录 files = 它们 id；
 *   · 返回新数组与 ack 文案。不会修改传入的 items。
 */
export function appendSourceTask(items: SourceItem[], rawText: string, uploads: UploadedFile[] = []): SentSourceTask | null {
  const text = normalizeCommandInput(String(rawText || ''));
  if (!text || text === 'nx-sk') return null;
  const now = new Date().toISOString();
  const files = (uploads || [])
    .filter((rec) => rec && rec.id)
    .map((rec) => makeFileItem(rec.id, {
      id: newSourceItemId(),
      name: rec.name || rec.id,
      addedAt: now,
      ackAt: now,
      status: 'pending',
    }));
  const task = makeCommandItem(text, {
    id: newSourceItemId(),
    addedAt: now,
    ackAt: now,
    files: files.map((f) => String(f.id)),
  });
  const next = [...items, ...files, task];
  const filePart = files.length ? ` · 携带附件 ${files.length} 个（${files.map((f) => f.id).join('、')}）` : '';
  return { task, files, next, ack: `已入袋 · 待领取 · 任务 ${task.id}${filePart}` };
}
