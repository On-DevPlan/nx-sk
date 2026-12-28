// 任务 #117：source 命令任务的队列面。
//
// 钉六件事：
//   1. 状态机：草稿 / 待领取 / 已执行 / 执行失败 / 已删除（软删），非法转移要拒；
//   2. 入袋有 ack：条目 / 字段 / 资料 id / 回写命令都带回来，命令上记 ackAt；
//   3. 全局队列 `task list`：跨条目查待领取，--prompt 给带定位的提示词；
//   4. 回写 `task mark`：原文不改、结果单记、软删可找回；
//   5. 历史 `task history`：按字段历史还原每条任务的状态变化与完成进度；
//   6. `source add --text "nx-sk …"` 也算输入：入袋即待领取并带回执。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { useTempHome } from '../helpers.mjs';

await useTempHome('nx-sk-source-task-');

const crud = await import('../../src/modules/entries/crud.ts');
const source = await import('../../src/modules/entries/source.ts');
const tasks = await import('../../src/modules/entries/source-commands.ts');
const { SOURCE_FIELD } = await import('../../src/core/fields/source/builtin.ts');
const {
  COMMAND_PREFIX, COMMAND_STATUS_LABEL, canTransition, commandAckAt, commandStatus,
} = await import('../../src/shared/fields/source/command.ts');
const { normalizeSourceItems } = await import('../../src/core/fields/source/normalize.ts');

const CMD = `${COMMAND_PREFIX}entry add-field 项目 --name 项目名称 --type text`;

async function makeEntry(title) {
  const e = await crud.addEntry({ title, desc: 'source 任务队列测试' });
  return e.id;
}

test('状态机：五个状态都有中文标签，非法转移被拒（含「已删除直接变已执行」）', () => {
  for (const st of ['draft', 'pending', 'done', 'failed', 'deleted']) {
    assert.equal(typeof COMMAND_STATUS_LABEL[st], 'string', `${st} 缺标签`);
  }
  assert.equal(canTransition('draft', 'pending'), true);
  assert.equal(canTransition('pending', 'done'), true);
  assert.equal(canTransition('failed', 'pending'), true, '失败可以重试');
  assert.equal(canTransition('done', 'pending'), true, '完成可以重做');
  assert.equal(canTransition('deleted', 'pending'), true, '软删可以找回');
  assert.equal(canTransition('deleted', 'done'), false, '已删除不能跳过重新领取直接执行');
  assert.equal(canTransition('draft', 'done'), false, '草稿要先提交');
});

test('归一：draft / deleted / ackAt / deletedAt 落得下来；非法状态不落盘', () => {
  const items = normalizeSourceItems([
    { id: 's1', kind: 'task', text: CMD, status: 'draft', ackAt: '2026-12-18T06:00:00.000Z' },
    { id: 's2', kind: 'task', text: CMD, status: 'deleted', deletedAt: '2026-12-18T07:00:00.000Z' },
    { id: 's3', kind: 'task', text: CMD, status: 'oops' },
  ]);
  assert.equal(items[0].status, 'draft');
  assert.equal(items[0].ackAt, '2026-12-18T06:00:00.000Z');
  assert.equal(items[1].status, 'deleted');
  assert.equal(items[1].deletedAt, '2026-12-18T07:00:00.000Z');
  assert.equal(items[2].status, undefined);
  assert.equal(commandStatus(items[2]), 'pending');
  assert.equal(commandAckAt(items[0]), '2026-12-18T06:00:00.000Z');
});

test('task add：入袋即待领取并返回 ack（条目 / 字段 / 资料 id / 回写命令）', async () => {
  const id = await makeEntry('回执检查');
  const out = await tasks.addSourceCommand({ ref: id, command: 'entry add-field 回执检查 --name 项目名称 --type text' });
  assert.equal(out.status, 'ok');
  assert.equal(out.command.status, 'pending');
  assert.ok(out.command.ackAt, '入袋要记回执时间');
  assert.equal(out.ack.received, true);
  assert.equal(out.ack.entry.id, id);
  assert.match(out.ack.locate, new RegExp(`entry:${id}/source:.+/item:${out.command.id}`));
  assert.match(out.ack.mark, /task mark/);
  const got = await crud.getEntry(id);
  const item = got.values[SOURCE_FIELD.key].find((x) => x.id === out.command.id);
  assert.equal(item.text, `${COMMAND_PREFIX}entry add-field 回执检查 --name 项目名称 --type text`, '原文不改（补前缀）');
  assert.equal(item.status, 'pending');

  // 草稿：入袋但不进待领取队列；dry-run 不落盘
  const draft = await tasks.addSourceCommand({ ref: id, command: 'entry add --title 草稿条目', status: 'draft' });
  assert.equal(draft.command.status, 'draft');
  const dry = await tasks.addSourceCommand({ ref: id, command: 'entry add --title 不会落盘', 'dry-run': true });
  assert.equal(dry.status, 'skipped');
  const after = await crud.getEntry(id);
  assert.equal(after.values[SOURCE_FIELD.key].length, 2, 'dry-run 不写盘');
});

test('task list：默认只列待领取；跨条目；--prompt 带条目 / 字段 / 资料定位', async () => {
  const a = await makeEntry('队列甲');
  const b = await makeEntry('队列乙');
  await tasks.addSourceCommand({ ref: a, command: 'entry add-field 队列甲 --name A --type text' });
  await tasks.addSourceCommand({ ref: b, command: 'entry add-field 队列乙 --name B --type text' });
  await tasks.addSourceCommand({ ref: b, command: 'entry add --title 草稿', status: 'draft' });

  // 队列是全局的（前面的测试条目也还在）：这里按条目过滤，断言才稳定。
  const pendingA = await tasks.listCommandTasks({ entry: a });
  assert.equal(pendingA.count, 1, '默认只列待领取');
  assert.equal(pendingA.tasks[0].entryId, a);
  assert.ok(pendingA.tasks.every((t) => t.status === 'pending'));
  assert.ok(pendingA.tasks.every((t) => t.entryId && t.entryTitle && t.fieldKey && t.id));
  assert.match(pendingA.tasks[0].locate, /^entry:/);
  assert.match(pendingA.tasks[0].mark, /^nx-sk task mark /);

  const pendingB = await tasks.listCommandTasks({ entry: b });
  assert.equal(pendingB.count, 1, '草稿不掺进默认队列');

  const drafts = await tasks.listCommandTasks({ entry: b, status: 'draft' });
  assert.equal(drafts.count, 1);
  assert.equal(drafts.tasks[0].entryId, b);

  const allB = await tasks.listCommandTasks({ entry: b, status: 'all' });
  assert.equal(allB.count, 2);

  const prompted = await tasks.listCommandTasks({ entry: a, prompt: true });
  assert.match(prompted.prompt, /命令任务/);
  assert.match(prompted.prompt, new RegExp(a));
  assert.match(prompted.prompt, /资料/);
  assert.match(prompted.prompt, /nx-sk task mark/);
});

test('task mark：结果单记、原文不改；软删可找回；非法转移被拒', async () => {
  const id = await makeEntry('回写检查');
  const added = await tasks.addSourceCommand({ ref: id, command: 'entry add-field 回写检查 --name 名称 --type text' });
  const itemId = added.command.id;

  const done = await tasks.markSourceCommand({ ref: id, item: itemId, status: 'done', result: '已添加字段「名称」' });
  assert.equal(done.command.status, 'done');
  assert.equal(done.command.result, '已添加字段「名称」');
  assert.ok(done.command.executedAt);
  assert.equal(done.ack.received, true);

  const deleted = await tasks.markSourceCommand({ ref: id, item: itemId, status: 'deleted' });
  assert.equal(deleted.command.status, 'deleted');
  assert.ok(deleted.command.deletedAt);

  await assert.rejects(
    () => tasks.markSourceCommand({ ref: id, item: itemId, status: 'done' }),
    /状态不能从「已删除」/,
    '已删除不能直接变已执行',
  );

  const restored = await tasks.markSourceCommand({ ref: id, item: itemId, status: 'pending' });
  assert.equal(restored.command.status, 'pending');
  assert.equal(restored.command.deletedAt, '');

  const got = await crud.getEntry(id);
  const raw = got.values[SOURCE_FIELD.key].find((x) => x.id === itemId);
  assert.equal(raw.text, `${COMMAND_PREFIX}entry add-field 回写检查 --name 名称 --type text`, '每次回写都不改原文');
  assert.equal(raw.result, '已添加字段「名称」', '结果不被后续状态改动抹掉');
});

test('task history：还原提交 / 状态变化，并给出完成进度', async () => {
  const id = await makeEntry('历史检查');
  const one = await tasks.addSourceCommand({ ref: id, command: 'entry add-field 历史检查 --name 甲 --type text' });
  const two = await tasks.addSourceCommand({ ref: id, command: 'entry add-field 历史检查 --name 乙 --type text' });
  await tasks.markSourceCommand({ ref: id, item: one.command.id, status: 'done', result: '已添加字段「甲」' });

  const h = await tasks.getCommandHistory({ ref: id });
  assert.equal(h.count, 2);
  assert.equal(h.progress.total, 2);
  assert.equal(h.progress.done, 1);
  assert.equal(h.progress.pending, 1);
  assert.equal(h.progress.donePercent, 50);

  const first = h.tasks.find((t) => t.id === one.command.id);
  assert.ok(first, '历史里要能找到已完成的那条');
  assert.equal(first.status, 'done');
  assert.ok(first.events.some((e) => e.kind === 'submit'), '要有提交事件');
  assert.ok(first.events.some((e) => e.kind === 'status' && e.to === 'done'), '要有状态变化事件');
  assert.match(first.events.find((e) => e.to === 'done').note, /已添加字段「甲」/);

  const second = h.tasks.find((t) => t.id === two.command.id);
  assert.equal(second.status, 'pending');
  assert.ok(h.timeline.length >= 3, '时间线要包含两条提交与一次状态变化');

  const text = tasks.renderTaskHistory(h).join('\n');
  assert.match(text, /完成 1\/2/);
  assert.match(text, /待领取/);
});

test('source add --text "nx-sk …"：输入命令也走同一条回执与待领取口径', async () => {
  const id = await makeEntry('source 输入');
  const out = await source.addSourceItem(id, { text: 'nx-sk entry add --title 子条目' });
  assert.equal(out.status, 'ok');
  assert.equal(out.added.status, 'pending');
  assert.ok(out.added.ackAt);
  assert.equal(out.ack.entry.id, id);
  assert.match(out.ack.mark, /task mark/);

  const got = await crud.getEntry(id);
  const item = got.values[SOURCE_FIELD.key].find((x) => x.id === out.added.id);
  assert.equal(item.text, `${COMMAND_PREFIX}entry add --title 子条目`);
});

test('task update：显式修改任务原文；已执行/失败/软删回到待领取并清掉旧结果；历史记修改事件', async () => {
  const id = await makeEntry('修改任务');
  const added = await tasks.addSourceCommand({ ref: id, command: 'entry update 修改任务 --desc 旧说明' });
  const itemId = added.command.id;

  // pending：只改原文与 name，状态保持待领取
  const pendingEdit = await tasks.updateSourceCommand({ ref: id, item: itemId, command: 'entry update 修改任务 --desc 新说明' });
  assert.equal(pendingEdit.status, 'ok');
  assert.equal(pendingEdit.command.command, 'entry update 修改任务 --desc 新说明');
  assert.equal(pendingEdit.resetFrom, '');
  let got = await crud.getEntry(id);
  let raw = got.values[SOURCE_FIELD.key].find((x) => x.id === itemId);
  assert.equal(raw.text, `${COMMAND_PREFIX}entry update 修改任务 --desc 新说明`, '原文显式改成新任务（补前缀）');
  assert.equal(raw.name, 'entry update 修改任务 --desc 新说明', '标题去掉 nx-sk 前缀');
  assert.equal(raw.status, 'pending');
  assert.ok(pendingEdit.ack.locate.includes(itemId));

  // 原文无变化 → skipped（不写盘）
  const same = await tasks.updateSourceCommand({ ref: id, item: itemId, command: 'entry update 修改任务 --desc 新说明' });
  assert.equal(same.status, 'skipped');
  assert.match(same.reason, /无变化/);

  // done：改原文 = 重新提交 → 回到待领取，旧结果清空
  await tasks.markSourceCommand({ ref: id, item: itemId, status: 'done', result: '已更新条目' });
  const doneEdit = await tasks.updateSourceCommand({ ref: id, item: itemId, command: 'entry update 修改任务 --desc 再改一次' });
  assert.equal(doneEdit.status, 'ok');
  assert.equal(doneEdit.resetFrom, '已执行');
  assert.equal(doneEdit.command.status, 'pending');
  got = await crud.getEntry(id);
  raw = got.values[SOURCE_FIELD.key].find((x) => x.id === itemId);
  assert.equal(raw.status, 'pending', '改完已执行任务应回到待领取');
  assert.equal(raw.result, undefined, '旧结果应清空');
  assert.equal(raw.executedAt, undefined, '旧执行时间应清空');

  // dry-run 不落盘
  const dry = await tasks.updateSourceCommand({ ref: id, item: itemId, command: 'entry add --title 不会落盘', 'dry-run': true });
  assert.equal(dry.status, 'skipped');
  assert.equal(dry.dryRun, true);
  got = await crud.getEntry(id);
  assert.equal(got.values[SOURCE_FIELD.key].find((x) => x.id === itemId).text, `${COMMAND_PREFIX}entry update 修改任务 --desc 再改一次`);

  // 非任务（附件）/ 不存在 / 空命令 → 可读报错
  await tasks.addSourceCommand({ ref: id, command: 'entry add-field 修改任务 --name 名称 --type text' });
  await crud.updateEntry(id, { set: { [SOURCE_FIELD.key]: [
    ...got.values[SOURCE_FIELD.key],
    { id: 's_file', kind: 'file', fileId: 'f_plain', name: '附件.pdf', addedAt: '2026-12-18T06:00:00.000Z' },
  ] } });
  await assert.rejects(() => tasks.updateSourceCommand({ ref: id, item: 's_file', command: 'entry update x --desc y' }), /不是任务条目/);
  await assert.rejects(() => tasks.updateSourceCommand({ ref: id, item: 'nope', command: 'entry update x --desc y' }), /没有 id 为 nope/);
  await assert.rejects(() => tasks.updateSourceCommand({ ref: id, item: itemId, command: '   ' }), /要给新任务/);

  // 历史：能看到「修改任务」事件
  const h = await tasks.getCommandHistory({ ref: id });
  const row = h.tasks.find((t) => t.id === itemId);
  assert.ok(row, '历史里要有这条任务');
  assert.ok(row.events.some((e) => e.kind === 'edit'), '任务历史应记录修改事件');
  assert.equal(row.command, 'entry update 修改任务 --desc 再改一次', '历史里的命令应是最新原文');
});


test('任务 #192：附件入袋有 ack / 状态；任务携带附件（--file）后完成联动附件完成、退回待领取附件也退回', async () => {
  const { writeFileSync } = await import('node:fs');
  const { join } = await import('node:path');
  const { tmpdir } = await import('node:os');
  const id = await makeEntry('携带附件');
  const tmp = join(tmpdir(), `nx-sk-attach-${Date.now()}.md`);
  writeFileSync(tmp, '# 一份说明\n');

  // task add --file：附件先作为附件条目入袋（记 ack / pending），任务 files 指向它
  const added = await tasks.addSourceCommand({ ref: id, command: 'entry update 携带附件 --desc 带附件', file: [tmp] });
  assert.equal(added.status, 'ok');
  assert.equal(added.attached.length, 1);
  assert.deepEqual(added.command.files, added.attached);
  assert.equal(added.ack.item.kind, 'task');
  assert.deepEqual(added.ack.item.files, added.attached);
  let got = await crud.getEntry(id);
  let items = got.values[SOURCE_FIELD.key];
  const fileItem = items.find((x) => x.id === added.attached[0]);
  assert.equal(fileItem.kind, 'file');
  assert.ok(fileItem.ackAt, '附件入袋要记回执时间（ack）');
  assert.equal(fileItem.status, 'pending', '附件初始状态 = 已收下');

  // 任务完成 → 它携带的附件一起完成
  const done = await tasks.markSourceCommand({ ref: id, item: added.command.id, status: 'done', result: '已更新' });
  assert.equal(done.command.status, 'done');
  assert.deepEqual(done.filesUpdated, added.attached, '任务完成要联动附件');
  got = await crud.getEntry(id);
  items = got.values[SOURCE_FIELD.key];
  assert.equal(items.find((x) => x.id === fileItem.id).status, 'done');
  assert.ok(items.find((x) => x.id === fileItem.id).doneAt, '附件完成要记时间');

  // 任务退回待领取 → 附件退回待处理
  const back = await tasks.markSourceCommand({ ref: id, item: added.command.id, status: 'pending' });
  assert.deepEqual(back.filesUpdated, added.attached);
  got = await crud.getEntry(id);
  assert.equal(got.values[SOURCE_FIELD.key].find((x) => x.id === fileItem.id).status, 'pending');
  assert.equal(Boolean(got.values[SOURCE_FIELD.key].find((x) => x.id === fileItem.id).doneAt), false, 'doneAt 清空');

  // source add --file：独立附件入袋也返回 ack（附件也有回执）
  const direct = await source.addSourceItem(id, { file: tmp, name: '独立附件.md' });
  assert.equal(direct.status, 'ok');
  assert.equal(direct.added.kind, 'file');
  assert.ok(direct.added.ackAt);
  assert.equal(direct.added.status, 'pending');
  assert.equal(direct.ack.item.kind, 'file');
  assert.match(direct.ack.message, /附件/);
});

test('任务 #194：移除附件时同步摘掉任务 files 里的引用，不留悬空；移除任务时附件仍留在袋里', async () => {
  const { removeBagItem, taskFiles } = await import('../../src/shared/fields/source/command.ts');
  const base = [
    { id: 's_t', kind: 'task', text: 'nx-sk entry update x --desc y', name: 't', addedAt: '2026-12-18T06:00:00.000Z', files: ['s_f1', 's_f2'] },
    { id: 's_f1', kind: 'file', fileId: 'f_1', name: 'a', addedAt: '2026-12-18T06:00:00.000Z' },
    { id: 's_f2', kind: 'file', fileId: 'f_2', name: 'b', addedAt: '2026-12-18T06:00:00.000Z' },
  ];
  const afterFile = removeBagItem(base, 's_f1');
  assert.deepEqual(afterFile.map((x) => x.id), ['s_t', 's_f2']);
  assert.deepEqual(taskFiles(afterFile.find((x) => x.id === 's_t')), ['s_f2'], '任务 files 摘掉被移除的附件');
  const afterAll = removeBagItem(removeBagItem(afterFile, 's_f2'), 's_f2');
  assert.deepEqual(taskFiles(afterAll.find((x) => x.id === 's_t')), [], '附件摘空后不悬空');
  assert.equal(afterAll.find((x) => x.id === 's_t').files, undefined, 'files 摘空不写空数组');
  const afterTask = removeBagItem(base, 's_t');
  assert.deepEqual(afterTask.map((x) => x.id), ['s_f1', 's_f2'], '移除任务时附件仍留在袋里');

  // 服务端 source remove 走同一口径：删掉任务携带的附件后，任务 files 不再指向它。
  const { writeFileSync } = await import('node:fs');
  const { join } = await import('node:path');
  const { tmpdir } = await import('node:os');
  const id = await makeEntry('移除附件引用');
  const tmp = join(tmpdir(), `nx-sk-detach-${Date.now()}.txt`);
  writeFileSync(tmp, 'detach\n');
  const added = await tasks.addSourceCommand({ ref: id, command: 'entry update 移除附件引用 --desc 带附件', file: [tmp] });
  assert.equal(added.attached.length, 1);
  await source.removeSourceItem(id, { id: added.attached[0] });
  const got = await crud.getEntry(id);
  const task = got.values[SOURCE_FIELD.key].find((x) => x.id === added.command.id);
  assert.deepEqual(taskFiles(task), [], 'source remove 移除附件后任务 files 应摘掉它');
  assert.equal(task.files, undefined, 'files 摘空不写空数组');
});
