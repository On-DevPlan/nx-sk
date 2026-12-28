// source 命令条目的 CLI 读写口（任务 #114）：外部 AI「领取」的正式路径。
//
// 钉三件事：
//   1. 新建条目自带 source 字段且排在结构树第一块（方便主视图头部输入）；
//   2. `entry source` 能列出命令条目的 id/状态/原文（默认只列命令，不掺普通资料）；
//   3. `entry source-mark` 能把状态/结果写回，**原文一个字都不改**。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { useTempHome } from '../helpers.mjs';

await useTempHome('nx-sk-src-cmd-');

const crud = await import('../../src/modules/entries/crud.ts');
const { listSourceCommands, markSourceCommand } = await import('../../src/modules/entries/source-commands.ts');
const { SOURCE_FIELD } = await import('../../src/core/fields/source/builtin.ts');
const { COMMAND_PREFIX } = await import('../../src/shared/fields/source/command.ts');

const CMD = `${COMMAND_PREFIX}entry add-field 项目 --name 项目名称 --type text`;

async function makeEntry(title) {
  return crud.addEntry({ title, desc: 'source 命令测试' });
}

test('新建条目：自带 source 字段，且是结构树第一块（头部）', async () => {
  const e = await makeEntry('头部检查');
  const got = await crud.getEntry(e.id);
  assert.ok(got.structure.length >= 1);
  assert.equal(got.structure[0].key, SOURCE_FIELD.key, '原始资料应是第一块（头部）');
  assert.equal(got.structure[0].type, 'source');
  assert.equal(got.structure[0].parent, null);
});

test('entry source：只列任务条目，带状态；附件不掺进来', async () => {
  const e = await makeEntry('命令清单');
  await crud.updateEntry(e.id, {
    set: {
      [SOURCE_FIELD.key]: [
        { id: 's_cmd1', kind: 'task', text: CMD, addedAt: '2026-12-18T06:00:00.000Z' },
        { id: 's_file', kind: 'file', fileId: 'f_x', name: '附件.pdf', addedAt: '2026-12-18T06:00:01.000Z' },
        { id: 's_cmd2', kind: 'task', text: `${COMMAND_PREFIX}entry add --title 子条目`, addedAt: '2026-12-18T06:00:02.000Z' },
      ],
    },
  });
  const all = await listSourceCommands({ ref: e.id });
  assert.equal(all.total, 2, '只列任务条目（附件不掺进来）');
  assert.deepEqual(all.commands.map((c) => c.id), ['s_cmd1', 's_cmd2']);
  assert.equal(all.pending, 2);
  assert.equal(all.commands[0].status, 'pending');
  assert.equal(all.commands[0].command, 'entry add-field 项目 --name 项目名称 --type text');

  // --status pending / done 过滤
  assert.equal((await listSourceCommands({ ref: e.id, status: 'pending' })).total, 2);
  assert.equal((await listSourceCommands({ ref: e.id, status: 'done' })).total, 0);
});

test('entry source-mark：状态与结果写回，原文不改；按状态可再筛出来', async () => {
  const e = await makeEntry('标记回写');
  await crud.updateEntry(e.id, { set: { [SOURCE_FIELD.key]: [
    { id: 's_mark', kind: 'task', text: CMD, addedAt: '2026-12-18T06:00:00.000Z' },
  ] } });

  const marked = await markSourceCommand({ ref: e.id, item: 's_mark', status: 'done', result: '已添加字段「项目名称」' });
  assert.equal(marked.command.status, 'done');
  assert.equal(marked.command.result, '已添加字段「项目名称」');

  const got = await crud.getEntry(e.id);
  const item = got.values[SOURCE_FIELD.key].find((x) => x.id === 's_mark');
  assert.equal(item.text, CMD, '命令原文一个字都不改');
  assert.equal(item.status, 'done');
  assert.equal(item.result, '已添加字段「项目名称」');
  assert.ok(item.executedAt, '执行时间要记下来');

  assert.equal((await listSourceCommands({ ref: e.id, status: 'done' })).total, 1);
  assert.equal((await listSourceCommands({ ref: e.id, status: 'pending' })).total, 0);

  // 失败的场景：结果写失败原因，状态标 failed
  const failed = await markSourceCommand({ ref: e.id, item: 's_mark', status: 'failed', result: '命令不在白名单里' });
  assert.equal(failed.command.status, 'failed');
  assert.equal(failed.command.result, '命令不在白名单里');
});

test('entry source-mark：附件不是任务不给标（附件请用 source update）；草稿要先提交', async () => {
  const e = await makeEntry('非命令');
  await crud.updateEntry(e.id, { set: { [SOURCE_FIELD.key]: [
    { id: 's_file2', kind: 'file', fileId: 'f_plain', name: '附件.pdf', addedAt: '2026-12-18T06:00:00.000Z' },
    { id: 's_plain2', kind: 'text', text: '普通资料', addedAt: '2026-12-18T06:00:00.000Z' },
  ] } });
  await assert.rejects(
    () => markSourceCommand({ ref: e.id, item: 's_file2', status: 'done' }),
    /不是任务条目/,
  );
  await assert.rejects(
    () => markSourceCommand({ ref: e.id, item: 's_plain2', status: 'done' }),
    /状态不能从「草稿」/,
  );
  await assert.rejects(
    () => markSourceCommand({ ref: e.id, item: 'nope', status: 'done' }),
    /没有 id 为 nope/,
  );
  await assert.rejects(
    () => markSourceCommand({ ref: e.id, item: 's_plain2', status: 'oops' }),
    /--status/,
  );
});
