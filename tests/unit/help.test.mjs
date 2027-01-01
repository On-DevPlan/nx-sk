// CLI 帮助契约：三级 help（概览 / 命令组 / 单条命令）与「没带参数不直接拒绝」。
//   - `--help` / `-h` 任意位置生效（顶层 / 组级 / 命令级），`help <主题…>` 支持多段；
//   - 命令组不带子命令 → 给出该组 help + 缺子命令说明（不再报未知命令）；
//   - 单条命令缺必填参数 → 错误点名缺什么 + 补打参数/选项表（必填/可选）。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { useTempHome } from '../helpers.mjs';

await useTempHome();

const { runCli, helpTopicTokens } = await import('../../src/runtime/cli.ts');

async function run(argv) {
  const out = [];
  const err = [];
  await runCli(argv, { out: (s) => out.push(s), err: (s) => err.push(s) });
  const code = process.exitCode;
  process.exitCode = 0;
  return { out: out.join(''), err: err.join(''), code };
}

test('helpTopicTokens：字符串 / 数组 / 空白同一口径', () => {
  assert.deepEqual(helpTopicTokens('entry add'), ['entry', 'add']);
  assert.deepEqual(helpTopicTokens(['entry', 'add']), ['entry', 'add']);
  assert.deepEqual(helpTopicTokens('  '), []);
  assert.deepEqual(helpTopicTokens(undefined), []);
});

test('--help 任意位置生效：顶层概览 / 组级列表 / 单条详情', async () => {
  const top = await run(['--help']);
  assert.match(top.out, /nx-sk v\d/);
  assert.doesNotMatch(top.err, /未知命令/);

  const group = await run(['entry', '--help']);
  assert.match(group.out, /主题: entry/);
  assert.match(group.out, /nx-sk entry add /);

  const detail = await run(['entry', 'add', '--help']);
  assert.match(detail.out, /用法: nx-sk entry add/);
  assert.match(detail.out, /选项:/);
  assert.match(detail.out, /--title <值>/);
});

test('help <主题…> 支持多段：help entry add 与 entry add --help 同义', async () => {
  const a = await run(['help', 'entry', 'add']);
  assert.match(a.out, /用法: nx-sk entry add/);
  assert.match(a.out, /选项:/);
  const b = await run(['entry', 'add', 'help']);
  assert.match(b.out, /用法: nx-sk entry add/);
});

test('收位置参数的命令里，help 仍是参数值而不是求助词', async () => {
  // entry get help = 查名为 help 的条目（不是给 entry get 看帮助）→ 业务报「找不到条目」
  const r = await run(['entry', 'get', 'help']);
  assert.match(r.err, /找不到条目: help/);
});

test('命令组不带子命令 → 该组 help + 缺子命令说明（不再报未知命令）', async () => {
  const r = await run(['entry']);
  assert.equal(r.code, 1, '没真正执行命令，退出码仍为 1');
  assert.match(r.out, /缺少子命令: entry/);
  assert.match(r.out, /nx-sk entry add /);
  assert.match(r.out, /<参数> 为必填/);
  assert.doesNotMatch(r.out + r.err, /未知命令/);
});

test('命令组不带子命令 + --json → INVALID_INPUT 与子命令清单', async () => {
  const r = await run(['entry', '--json']);
  assert.equal(r.code, 1);
  const payload = JSON.parse(r.out);
  assert.equal(payload.ok, false);
  assert.equal(payload.code, 'INVALID_INPUT');
  assert.match(payload.error, /缺少子命令: entry/);
  assert.equal(payload.details.topic, 'entry');
  assert.ok(payload.details.subcommands.some((s) => s.command === 'nx-sk entry add'));
});

test('缺必填参数：错误点名缺什么，并补打该命令的参数/选项表', async () => {
  const r = await run(['entry', 'get']);
  assert.equal(r.code, 1);
  assert.match(r.err, /缺少必填参数: <ref>/);
  assert.match(r.err, /参数:/);
  assert.match(r.err, /<ref>\s+必填/);
  assert.match(r.err, /选项:/);
});

test('缺必填参数 + --json → details.missing 列出缺失项', async () => {
  const r = await run(['entry', 'get', '--json']);
  const payload = JSON.parse(r.out);
  assert.equal(payload.code, 'INVALID_INPUT');
  assert.deepEqual(payload.details.missing, ['<ref>']);
});

// help 词（不带 --）可以出现在**中间**：`entry help add` ≡ `entry add --help`。
// 判据只有一条：help 之前的 token 解析不出「收位置参数的命令」时才当求助词。
test('help 词可出现在中间：entry help add 与 entry add --help 同源', async () => {
  const mid = await run(['entry', 'help', 'add']);
  const flag = await run(['entry', 'add', '--help']);
  assert.equal(mid.code, 0, '求助不是失败，退出码 0');
  assert.equal(mid.out, flag.out, '两处入口必须落到同一份单条详情');
  assert.match(mid.out, /用法: nx-sk entry add/);
});

test('组级 help 词：entry help 与 entry --help 同为组表', async () => {
  const mid = await run(['entry', 'help']);
  const flag = await run(['entry', '--help']);
  assert.equal(mid.out, flag.out);
  assert.match(mid.out, /主题: entry/);
});

test('真未知命令仍报未知命令（不误判成组 help）', async () => {
  const r = await run(['nosuch']);
  assert.equal(r.code, 1);
  assert.match(r.err, /未知命令: nosuch/);
  assert.doesNotMatch(r.out, /缺少子命令/);
});
