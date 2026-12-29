// 任务 #200：source 任务的 @ file 字段提及。
//
// 钉四件事：
//   1. 共享语法：format / parse / find / expand / display（零依赖，面板与 CLI 同一份）；
//   2. 领取任务（task list）时把提及转成带短介绍的纯文本（字段 key + 附件名）；
//   3. 落盘原文一个字不改（token 留在 item.text 里）；
//   4. 字段不存在 / 空字段也有可读的纯文本兜底。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { useTempHome } from '../helpers.mjs';

await useTempHome('nx-sk-source-mention-');

const {
  formatFieldMention, parseFieldMention, findFieldMentions, expandFieldMentions, mentionsToDisplay, mentionIntro,
} = await import('../../src/shared/fields/source/mention.ts');
const crud = await import('../../src/modules/entries/crud.ts');
const fields = await import('../../src/modules/entries/fields.ts');
const filesSvc = await import('../../src/modules/files/service.ts');
const tasks = await import('../../src/modules/entries/source-commands.ts');
const { SOURCE_FIELD } = await import('../../src/core/fields/source/builtin.ts');

test('共享语法：token 往返、解析多个、展开成带短介绍的纯文本', () => {
  const token = formatFieldMention('e_abc', 'f_k1', '简历');
  assert.equal(token, '@[简历](nx-sk://field/e_abc/f_k1)');
  assert.deepEqual(parseFieldMention(token), { entryId: 'e_abc', key: 'f_k1', label: '简历' });
  assert.equal(parseFieldMention('[@简历](nx-sk://field/e_abc/f_k1)'), null, '没有 @ 前缀不算提及');
  assert.equal(parseFieldMention('@[x](https://example.com)'), null, '不是 field locator 不认');

  const text = `整理 ${token} 里的内容，对照 @[成绩单](nx-sk://field/e_abc/f_k2)`;
  const found = findFieldMentions(text);
  assert.equal(found.length, 2);
  assert.equal(found[0].key, 'f_k1');
  assert.equal(found[1].label, '成绩单');
  assert.equal(mentionsToDisplay(text), '整理 @简历 里的内容，对照 @成绩单');

  const plain = expandFieldMentions(text, (ref) => {
    if (ref.key === 'f_k1') {
      return { label: '简历', files: [{ id: 'f_1', name: '张三-简历.pdf' }, { id: 'f_2', name: '张三-简历-旧.pdf' }] };
    }
    return { label: '成绩单', files: [], comment: '本科成绩单' };
  });
  assert.ok(!plain.includes('nx-sk://field/'), '领取时应转为纯文本，不露 locator');
  assert.ok(!plain.includes('@['), '不露 markdown 标记');
  assert.match(plain, /@简历（file 字段 f_k1，附件：张三-简历\.pdf、张三-简历-旧\.pdf）/);
  assert.match(plain, /@成绩单（file 字段 f_k2，说明：本科成绩单，暂无附件）/);
  // 没有 resolver 也不裸露 token
  const fallback = expandFieldMentions(`看 ${token}`);
  assert.match(fallback, /@简历（file 字段 f_k1，暂无附件）/);
  assert.equal(mentionIntro({ key: 'f_x', missing: true }), 'file 字段 f_x（字段已不存在）');
});

test('task list：领取时展开 @ file 字段提及（字段 key + 附件名），落盘原文不改', async () => {
  const created = await crud.addEntry({ title: '提及用例', desc: 'source @ file' });
  const id = created.id;
  // 一个 file 字段挂两个附件；另一个 file 字段为空
  await fields.addEntryField(id, { name: '简历', type: 'file' });
  await fields.addEntryField(id, { name: '证书', type: 'file' });
  const got = await crud.getEntry(id);
  const resume = got.entryFields.find((f) => f.label === '简历');
  const cert = got.entryFields.find((f) => f.label === '证书');
  assert.ok(resume && cert && resume.key !== cert.key);

  const up1 = await filesSvc.addFile({ content: Buffer.from('resume v1').toString('base64'), name: '张三-简历.pdf' });
  const up2 = await filesSvc.addFile({ content: Buffer.from('resume v2').toString('base64'), name: '张三-简历-旧.pdf' });
  await crud.updateEntry(id, { set: { 简历: [up1.id, up2.id] } });

  const text = `nx-sk entry update ${id} --desc 对照 ${formatFieldMention(id, resume.key, '简历')} 与 ${formatFieldMention(id, cert.key, '证书')}`;
  const added = await tasks.addSourceCommand({ ref: id, command: text });
  assert.equal(added.status, 'ok');

  // 落盘原文保持 token 不变（原文不改）
  const after = await crud.getEntry(id);
  const raw = after.values[SOURCE_FIELD.key].find((x) => x.id === added.command.id);
  assert.equal(raw.text, text, '任务原文不改');

  // task list：command / text / prompt 都转成纯文本并携带字段短介绍
  const listed = await tasks.listCommandTasks({ entry: id, prompt: true });
  assert.equal(listed.count, 1);
  const task = listed.tasks[0];
  for (const view of [task.command, task.text, listed.prompt]) {
    assert.ok(!view.includes('nx-sk://field/'), '领取输出不应再露 locator');
    assert.ok(!view.includes('@['), '领取输出不应再露 @[ 标记');
    assert.match(view, new RegExp(`@简历（file 字段 ${resume.key}，附件：张三-简历\\.pdf、张三-简历-旧\\.pdf）`));
    assert.match(view, new RegExp(`@证书（file 字段 ${cert.key}，暂无附件）`));
  }
  assert.ok(task.command.startsWith(`entry update ${id} --desc`), '前缀仍按任务命令剥掉');

  // 任务标题也不露 token（把提及换成 @标签）
  assert.ok(!String(raw.name).includes('nx-sk://'), '任务名不露 locator');
  assert.match(String(raw.name), /@简历/);

  // 不存在的字段：领取输出退回「字段已不存在」的纯文本
  await tasks.addSourceCommand({ ref: id, command: `entry update ${id} --desc 看 @[旧字段](nx-sk://field/${id}/f_gone)` });
  const listed2 = await tasks.listCommandTasks({ entry: id });
  const gone = listed2.tasks.find((t) => String(t.command).includes('看 '));
  assert.ok(gone, '第二条任务应在队列里');
  assert.match(gone.command, /@旧字段（file 字段 f_gone（字段已不存在））/);
});
