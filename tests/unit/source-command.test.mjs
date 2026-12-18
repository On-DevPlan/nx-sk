// source 命令条目（任务 #114）的契约：解析器白名单、状态归一、命令不进「取代」判定。
import assert from 'node:assert/strict';
import { test } from 'node:test';

const {
  COMMAND_PREFIX, commandStatus, commandText, isCommandItem, parseCommand, tokenizeCommand,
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

test('命令判定与状态：前缀、默认待领取、done/failed 保留', () => {
  const cmd = { id: 's1', kind: 'text', text: `${COMMAND_PREFIX}entry add --title X` };
  assert.equal(isCommandItem(cmd), true);
  assert.equal(commandStatus(cmd), 'pending', '没写状态 = 待领取');
  assert.equal(commandText(cmd), 'entry add --title X');
  assert.equal(isCommandItem({ id: 's2', kind: 'text', text: '普通文字' }), false);
  assert.equal(isCommandItem({ id: 's3', kind: 'file', fileId: 'f1' }), false);
});

test('归一：status / result / executedAt 落得下来（原文不改）', () => {
  const items = normalizeSourceItems([
    { id: 's1', kind: 'text', text: `${COMMAND_PREFIX}entry add --title X`, status: 'done', result: '已创建条目', executedAt: '2026-12-18T06:00:00.000Z' },
    { id: 's2', kind: 'text', text: `${COMMAND_PREFIX}entry add --title Y`, status: 'oops' },
  ]);
  assert.equal(items[0].status, 'done');
  assert.equal(items[0].result, '已创建条目');
  assert.equal(items[0].executedAt, '2026-12-18T06:00:00.000Z');
  assert.equal(items[0].text, `${COMMAND_PREFIX}entry add --title X`, '原文一个字都不改');
  assert.equal(items[1].status, undefined, '非法状态不落盘（读的时候按待领取算）');
  assert.equal(commandStatus(items[1]), 'pending');
});

test('命令条目是队列：两条一模一样的命令不互相取代', () => {
  const text = `${COMMAND_PREFIX}entry add-field 甲 --name B`;
  const items = resolveSourceConflicts([
    { id: 's1', kind: 'text', text, name: text, addedAt: '2026-12-18T06:00:00.000Z' },
    { id: 's2', kind: 'text', text, name: text, addedAt: '2026-12-18T06:01:00.000Z' },
  ]);
  assert.equal(items.some((x) => x.superseded), false, '命令是待执行队列，不该被标成旧版本');
  // 普通文字仍然按「同名以新的为准」走（既有行为不变）。
  const docs = resolveSourceConflicts([
    { id: 'd1', kind: 'text', text: '同一份', name: '同', addedAt: '2026-12-18T06:00:00.000Z' },
    { id: 'd2', kind: 'text', text: '同一份新版', name: '同', addedAt: '2026-12-18T06:01:00.000Z' },
  ]);
  assert.equal(docs.filter((x) => x.superseded).length, 1);
});
