// source 命令条目（任务 #114）的契约：解析器白名单、状态归一、命令不进「取代」判定。
import assert from 'node:assert/strict';
import { test } from 'node:test';

const {
  COMMAND_PREFIX, commandStatus, commandText, isCommandItem, isCommandText, isFileItem, isTaskItem,
  parseCommand, tokenizeCommand, makeFileItem, makeCommandItem, taskFiles,
} = await import('../../src/shared/fields/source/command.ts');
const { normalizeSourceItems, resolveSourceConflicts } = await import('../../src/core/fields/source/normalize.ts');

test('tokenize：引号里带空格、--flag=值 两种写法都认', () => {
  assert.deepEqual(tokenizeCommand('entry add --title "项目 甲" --desc 一句话'), ['entry', 'add', '--title', '项目 甲', '--desc', '一句话']);
  assert.deepEqual(tokenizeCommand("entry add --title='项目 乙'"), ['entry', 'add', '--title=项目 乙']);
});

test('白名单：entry add / add-field / update 解析成 actionId + ctx', () => {
  const a = parseCommand('entry add-field 项目甲 --name 项目名称 --type text');
  assert.equal(a.ok, true);
  assert.equal(a.actionId, 'entry.add-field');
  assert.deepEqual(a.ctx, { ref: '项目甲', name: '项目名称', type: 'text' });

  const b = parseCommand('entry add --title 新条目 --desc 说明');
  assert.equal(b.ok, true);
  assert.equal(b.actionId, 'entry.add');
  assert.deepEqual(b.ctx, { title: '新条目', desc: '说明' });

  const c = parseCommand('entry update 项目甲 --set 名称=值');
  assert.equal(c.ok, true);
  assert.equal(c.actionId, 'entry.update');
});

test('白名单外：不执行，给出原因（不猜参数、不静默跳过）', () => {
  const r = parseCommand('entry remove 项目甲');
  assert.equal(r.ok, false);
  assert.match(r.reason, /不在白名单/);
  assert.match(r.reason, /entry add/);

  const q = parseCommand('file cleanup');
  assert.equal(q.ok, false);
  assert.match(q.reason, /不在白名单/);
});

test('参数不全：拒（缺 --name / 缺 --title / flag 没值 / update 什么都没改）', () => {
  assert.match(parseCommand('entry add-field 项目甲 --type text').reason, /--name/);
  assert.match(parseCommand('entry add --desc 只有说明').reason, /--title/);
  assert.match(parseCommand('entry add-field 项目甲 --name').reason, /--name 缺少值/);
  assert.match(parseCommand('entry update 项目甲').reason, /没给要改的内容/);});

test('空命令：拒', () => {
  assert.equal(parseCommand('').ok, false);
  assert.equal(parseCommand('   ').ok, false);
});

test('任务 / 附件两种区块：任务带状态与前缀命令标记，附件不是任务', () => {
  const cmd = { id: 's1', kind: 'task', text: `${COMMAND_PREFIX}entry add --title X` };
  assert.equal(isTaskItem(cmd), true);
  assert.equal(isCommandItem(cmd), true, '任务条目');
  assert.equal(isCommandText(cmd.text), true, '带 nx-sk 前缀 = 可白名单执行的命令任务');
  assert.equal(commandStatus(cmd), 'pending', '没写状态 = 待领取');
  assert.equal(commandText(cmd), 'entry add --title X');
  assert.equal(isCommandItem({ id: 's2', kind: 'task', text: '普通任务（给 AI 的说明）' }), true, '任务不要求 nx-sk 前缀');
  assert.equal(isCommandText('普通任务（给 AI 的说明）'), false);
  assert.equal(isCommandItem({ id: 's3', kind: 'file', fileId: 'f1' }), false);
  assert.equal(isFileItem({ id: 's3', kind: 'file', fileId: 'f1' }), true);
  // 老的 kind=text 不再算任务原形（归一后才是 task）
  assert.equal(isTaskItem({ id: 's4', kind: 'text', text: `${COMMAND_PREFIX}entry add --title X` }), false);
  // 造一条携带附件的任务 + 附件条目：附件有 ack 与状态
  const file = makeFileItem('f_a', { id: 's_f', name: '扫描件.pdf', ackAt: '2026-12-28T00:00:00.000Z' });
  assert.equal(file.kind, 'file');
  assert.equal(file.status, 'pending');
  assert.equal(file.ackAt, '2026-12-28T00:00:00.000Z');
  const task = makeCommandItem(`${COMMAND_PREFIX}entry add --title Y`, { id: 's_t', files: ['s_f'] });
  assert.equal(task.kind, 'task');
  assert.equal(task.name, 'entry add --title Y', '标题去掉 nx-sk 前缀');
  assert.deepEqual(taskFiles(task), ['s_f']);
});

test('归一：老的 text 命令归成 task（状态 / 结果 / 时间保留，原文不改）', () => {
  const items = normalizeSourceItems([
    { id: 's1', kind: 'text', text: `${COMMAND_PREFIX}entry add --title X`, status: 'done', result: '已创建条目', executedAt: '2026-12-18T06:00:00.000Z' },
    { id: 's2', kind: 'text', text: `${COMMAND_PREFIX}entry add --title Y`, status: 'oops' },
    { id: 's3', kind: 'text', text: '一段普通文字' },
  ]);
  assert.equal(items[0].kind, 'task', '老的 text 命令归一为任务');
  assert.equal(items[0].status, 'done');
  assert.equal(items[0].result, '已创建条目');
  assert.equal(items[0].executedAt, '2026-12-18T06:00:00.000Z');
  assert.equal(items[0].text, `${COMMAND_PREFIX}entry add --title X`, '原文一个字都不改');
  assert.equal(items[1].status, undefined, '非法状态不落盘（读的时候按待领取算）');
  assert.equal(commandStatus(items[1]), 'pending');
  assert.equal(items[2].kind, 'task', '老的非命令文字 → 任务草稿');
  assert.equal(items[2].status, 'draft');
});

test('任务是队列：两条一模一样的任务不互相取代；同名附件仍按「以新的为准」', () => {
  const text = `${COMMAND_PREFIX}entry add-field 甲 --name B`;
  const items = resolveSourceConflicts([
    { id: 's1', kind: 'task', text, name: text, addedAt: '2026-12-18T06:00:00.000Z' },
    { id: 's2', kind: 'task', text, name: text, addedAt: '2026-12-18T06:01:00.000Z' },
  ]);
  assert.equal(items.some((x) => x.superseded), false, '任务是待执行队列，不该被标成旧版本');
  // 同名附件仍然按「同名以新的为准」走（旧版留痕）。
  const files = resolveSourceConflicts([
    { id: 'd1', kind: 'file', fileId: 'f_1', name: '同', addedAt: '2026-12-18T06:00:00.000Z' },
    { id: 'd2', kind: 'file', fileId: 'f_2', name: '同', addedAt: '2026-12-18T06:01:00.000Z' },
  ]);
  assert.equal(files.filter((x) => x.superseded).length, 1);
});
