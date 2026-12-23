// md 正文的**源码级**编辑：任务列表勾选（实时编辑器里点一下复选框 = 改正文里的 `[ ]`）。
//
// 为什么单独一个文件：`mdInline.ts` 是**只读**解析（数图片、数链接，不改原文），
// 这里会**改写用户原文**，边界要窄得多 —— 只认行首的列表标记 + 复选框，
// 别处的 `[x]`（正文里的方括号、代码块里的示例）一律不碰。
//
// 勾选状态不存在别的地方：正文就是唯一真相。否则「预览里勾了、导出还是空的」
// 会变成一类查不出来的错。

/** 行首任务项：`- [ ]` / `* [x]` / `+ [X]` / `1. [ ]`，允许缩进（嵌套列表）。 */
const TASK_LINE = /^(\s*(?:[-*+]|\d+[.)])\s+\[)([ xX])(\])/;

/** 待办统计（总数 / 已完成）—— 只用于给用户一行提示，不参与渲染。 */
export function taskStats(text: unknown): { total: number; done: number } {
  let total = 0;
  let done = 0;
  for (const line of String(text ?? '').split('\n')) {
    const m = TASK_LINE.exec(line);
    if (!m) continue;
    total += 1;
    if (m[2] !== ' ') done += 1;
  }
  return { total, done };
}

/**
 * 在 `[from, to)` 处插入一段片段（图片引用 `![说明](f_xxx)` 等），并返回插完的正文
 * 与应落光标的位置（任务 #159：实时编辑器的「贴图即插入」）。
 *
 * 与前后各垫一个空格，免得 `说明` 与 `![…]` 粘成一串；但原文这侧本来就是空白 / 行首时
 * 不多垫。片段两端已有的空白也不重复垫。纯函数，方便单测钉住「插完正文长什么样、光标在哪」。
 */
export function insertSnippetAt(
  text: unknown,
  from: number,
  to: number,
  snippet: string,
): { text: string; caret: number } {
  const src = String(text ?? '');
  const start = Math.max(0, Math.min(Number.isFinite(from) ? from : src.length, src.length));
  const end = Math.max(start, Math.min(Number.isFinite(to) ? to : start, src.length));
  const before = src.slice(0, start);
  const after = src.slice(end);
  const padL = before && !/\s$/.test(before) && !/^\s/.test(snippet) ? ' ' : '';
  const padR = after && !/^\s/.test(after) && !/\s$/.test(snippet) ? ' ' : '';
  const inserted = `${padL}${snippet}${padR}`;
  return { text: `${before}${inserted}${after}`, caret: start + inserted.length };
}

/**
 * 把第 `line` 行（**1 起算**，与 markdown 解析器给的 position 同口径）的复选框取反。
 * 行号越界、或那一行不是任务项时**原样返回**：宁可什么都不发生，
 * 也不要因为行号对不上把用户别处的文字改坏。
 */
export function toggleTaskAtLine(text: unknown, line: number | string): string {
  const src = String(text ?? '');
  const lines = src.split('\n');
  const i = Number(line) - 1;
  if (!Number.isInteger(i) || i < 0 || i >= lines.length) return src;
  const m = TASK_LINE.exec(lines[i]);
  if (!m) return src;
  const mark = m[2] === ' ' ? 'x' : ' ';
  lines[i] = `${m[1]}${mark}${m[3]}${lines[i].slice(m[0].length)}`;
  return lines.join('\n');
}

