// 「把一条用户评论交给 AI」的**唯一措辞来源**（任务 #136）。
//
// 只用于用户评论（notes）：AI 生成的评论住在 aiNotes（任务 #143），面板上单独样式展示、
// 不给「复制给 AI」按钮——它不是用户的要求，不需要再喂回给 AI。
//
// 用户在画布上写了一条批注，想直接丢给 agent 让它照着改图。难点不在复制一段文本，
// 而在 agent 拿到文本后**能不能一次定位到这条评论**：
//   · 只说「我在数据库设计里写了条评论」——agent 不知道是哪个条目、哪个字段、哪一条；
//   · 只说条目 + 字段——`dbdesign get` 的人读输出只列最近 10 条评论且**不带 id**，
//     评论一多就靠猜。
// 所以这里拼三样东西：**稳定的定位符**（`nx-sk://field/<entryId>/<key>`）、
// **一条能精确命中的读命令**（`--note <id>`），以及**评论原文**（agent 不用先读也能知道要改什么）。
//
// 纯函数、零依赖（浏览器与 node 都会打包这份代码）：只做字符串拼接，不做 IO。
import { noteScopeLabel } from './index.ts';
import type { DbDesignDoc, DbDesignNote } from '../types.ts';

/** 拼提示词需要的「这条评论住在哪」；缺项时降级成「未指定条目」，不拼出 `undefined`。 */
export interface NotePromptContext {
  entryId?: string;
  entryTitle?: string;
  /** 字段 id（`f_…`）。定位命令优先用它——字段名可能重名，`dbdesign get` 会因此报错。 */
  fieldKey?: string;
  fieldLabel?: string;
}

/** 评论原文里出现这些前缀时，用引用块包住仍然可读（避免 markdown 结构被顶掉）。 */
function quote(text: string): string {
  return text.split('\n').map((l) => `> ${l}`).join('\n');
}

/**
 * 一条评论 → 可直接粘给 AI 的提示词。
 *
 * 刻意写成「自然语言 + 一条命令」，而不是只给命令：用户可能把它发给不支持跑命令的模型，
 * 那种情况下正文里的条目 / 字段 / 评论原文仍然是完整的上下文。
 */
export function notePrompt(doc: DbDesignDoc, note: DbDesignNote, ctx: NotePromptContext = {}): string {
  const entryId = String(ctx.entryId ?? '').trim();
  const entryTitle = String(ctx.entryTitle ?? '').trim();
  const fieldKey = String(ctx.fieldKey ?? '').trim();
  const fieldLabel = String(ctx.fieldLabel ?? '').trim();
  const scope = noteScopeLabel(doc, note);

  const lines: string[] = [];
  lines.push('我在 nx-sk 的数据库设计里留了一条评论，请按它改这张图。');
  lines.push('');
  lines.push(`条目：${entryTitle ? `${entryTitle}（${entryId || '未指定条目'}）` : (entryId || '未指定条目')}`);
  // 字段：有名字就「名字（key）」；没名字只写 key 一次（别渲染成 f_db（f_db））。
  const fieldText = fieldLabel && fieldLabel !== fieldKey
    ? `${fieldLabel}${fieldKey ? `（${fieldKey}）` : ''}`
    : (fieldKey || fieldLabel || '（未命名）');
  lines.push(`字段：${fieldText}`);
  lines.push(`位置：${scope}`);
  lines.push(`评论 id：${note.id}`);
  lines.push('评论原文：');
  lines.push(quote(note.text));
  lines.push('');

  // 读命令：--note 精确到这一条（人读输出不带 id，靠它才不用猜）。
  const args = ['nx-sk', 'dbdesign', 'get'];
  if (entryId) args.push('--entry', entryId);
  if (fieldKey) args.push('--field', fieldKey);
  args.push('--note', note.id, '--json');
  lines.push(`先读（只取这一条评论 + 它挂的对象 + 整张设计）：\n${args.join(' ')}`);
  if (entryId && fieldKey) {
    lines.push('');
    lines.push(`定位符：nx-sk://field/${entryId}/${fieldKey}`);
  }
  lines.push('');
  lines.push('要求：');
  lines.push('- 以这条评论为准改设计；改完用 `nx-sk dbdesign set --keep-notes` 整份写回，别丢掉其它评论。');
  lines.push(`- 只动这条评论指向的对象（${scope}），不要顺手重排整张图。`);
  lines.push('- 如果读不到这条评论：说明面板里的改动还没保存——请先让我点「保存」再重试。');
  return lines.join('\n');
}

/** 提示词的一行摘要（按钮 title / toast 用）。 */
export function notePromptBrief(doc: DbDesignDoc, note: DbDesignNote): string {
  return `${noteScopeLabel(doc, note)} · ${note.text.replace(/\s+/g, ' ').slice(0, 40)}`;
}
