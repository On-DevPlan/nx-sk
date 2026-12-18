// v15+ 的「残留口径」守卫（任务 #112）：README 是用户第一入口，
// 但历史上多次有已删除命令 / 已退役设置被当成当前用法留在里面（template * /
// transfer * / --template / settings.navGroups 等）——读了照做就是死路。
//
// 这里只钉**删除过的命令与 flag 不作为「当前用法」出现**（排除开头那几句
// 「已删除 / 不要再用」的历史说明，用「命令后跟空格或行尾」的 invocation 形态
// 判断，避免误伤「`template *` 已删除」这种反例说明）。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const readme = readFileSync(new URL('README.md', `file://${ROOT}/`), 'utf8');

/** 取所有 `nx-sk <cmd> ...` 代码片段/表格里的命令行（反引号内）。 */
const commandLines = [...readme.matchAll(/`([^`\n]*\bnx-sk\b[^`\n]*)`/g)].map((m) => m[1]);

test('README 里没有把已删除命令当成当前用法教（含 --template / transfer / template）', () => {
  const DEAD = [
    ['nx-sk template', 'template * 在 v15 已整体删除'],
    ['nx-sk transfer', 'transfer * 在 v15 已整体删除'],
    ['--template', '条目没有 --template flag'],
  ];
  for (const [needle, why] of DEAD) {
    const hits = commandLines.filter((l) => l.includes(needle));
    assert.deepEqual(hits, [], `README 仍有已删除用法（${why}）：${hits.join(' | ')}`);
  }
});

test('README 的 skill 路由表列的是存在的 ref', async () => {
  const { readdir } = await import('node:fs/promises');
  const refs = new Set((await readdir(new URL('assets/nx-sk/references/', `file://${ROOT}/`)))
    .filter((n) => n.endsWith('.md')).map((n) => n.replace(/\.md$/, '')));
  const listed = [...readme.matchAll(/`(A\d\d|B\d\d)-([^`]+)`/g)].map((m) => `${m[1]}-${m[2]}`);
  const missing = listed.filter((r) => !refs.has(r));
  assert.deepEqual(missing, [], `README 列了不存在的 skill ref：${missing.join(', ')}`);
});
