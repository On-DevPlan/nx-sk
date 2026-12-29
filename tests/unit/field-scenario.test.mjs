// 任务 #141：「业务场景复制」的文本（shared/fieldScenario.ts + 各字段类型的 scenario.ts）。
//
// 钉住五件事：
//   ① 所有字段类型都能拼出业务场景文本：定位符 + 读条目 + 读字段命令 + 抬头，不漏空值；
//   ② source：业务场景段带「领取命令」的简单操作 SOP（task list / task mark / 字段 SOP / 原文不改），
//      且不含已退役的 defaultEntry（命令一律显式带条目）
//      + 当前袋摘要（条数 / 未整理条数 / 文件·文字·图片构成）+ 任务 #149 的「完成后必回写
//      done + result、优先转换成袋外字段（md / file / reference）」口径；脏值不抛；
//   ③ dbdesign：业务场景段强调「用户评论（notes）优先级高于 AI 生成的备注（comment）」
//      + dbdesign get/set --keep-notes/note/export 的 SOP，脏值不抛；
//   ④ 没有专属实现的类型走通用写回口径（entry update --set --dry-run），不写类型分支；
//   ⑤ 密文字段不给业务场景（不引用专用读口、不附带原文）；附带 JSON 沿用 fieldCopyIncludeJson 口径。
import assert from 'node:assert/strict';
import { test } from 'node:test';

const { FIELD_TYPES } = await import('../../src/core/fields/registry.ts');
const { fieldScenarioText, fieldScenarioOf, hasFieldScenario, fieldScenarioAvailable } = await import('../../src/shared/fieldScenario.ts');

const CTX = { entryId: 'e_abc', entryTitle: '项目甲', key: 'f_123', label: '字段', type: 'dbdesign' };

test('每种字段类型都能拼出业务场景文本：定位符 + 读条目 + 读字段 + 抬头，不漏空值', () => {
  for (const type of FIELD_TYPES) {
    const text = fieldScenarioText({ ...CTX, type });
    assert.ok(text.includes('nx-sk://field/e_abc/f_123'), `${type} 缺定位符`);
    assert.ok(text.includes('nx-sk entry get e_abc --json'), `${type} 缺读条目命令`);
    assert.ok(/读字段：nx-sk /.test(text), `${type} 缺读字段命令`);
    assert.match(text, /nx-sk 字段业务场景「字段」/, `${type} 抬头应标业务场景`);
    assert.equal(/undefined|null/.test(text), false, `${type} 的文本里漏了空值：\n${text}`);
  }
});

test('source：业务场景带「初始化上下文 + 领取命令」SOP + 两种区块摘要；脏值不抛', () => {
  const value = [
    { id: 's1', kind: 'task', text: 'nx-sk entry add-field e_abc --name 到期日 --type date', status: 'pending' },
    { id: 's2', kind: 'file', fileId: 'f_a', name: '扫描件.pdf' },
  ];
  const text = fieldScenarioText({ ...CTX, type: 'source', label: '原始资料' }, { value });
  assert.ok(text.includes('读字段：nx-sk source get e_abc --json'), 'source 的定位字符串应是专用读口');
  // 任务 #192：只有两种区块（任务 / 附件），袋里都是草稿，所有内容都要结构化进字段。
  assert.match(text, /只有两种区块——任务（task）与附件（file）/);
  assert.match(text, /所有内容都必须整理 \/ 结构化进条目里的字段/);
  assert.match(text, /有现成的表格字段就用表格字段，不要用 md 表格/);
  assert.match(text, /0\. 初始化上下文（先做）：nx-sk field list/, '第一步应先用 field list 初始化上下文');
  assert.match(text, /nx-sk task list --entry e_abc --json/);
  assert.match(text, /nx-sk task mark e_abc <任务id> --status done --result/);
  assert.match(text, /nx-sk task update e_abc <任务id> --command/);
  assert.match(text, /任务完成（done）会把它携带的附件（files）一起标为完成（done）/, '任务完成要联动附件');
  assert.match(text, /附件也有入袋回执 ackAt 与状态/, '附件也有 ack');
  assert.equal(text.includes('defaultEntry'), false, '不应再出现已退役的默认条目');
  assert.match(text, /所有命令都显式带条目/, '应说明没有默认条目、命令显式带条目');
  assert.match(text, /nx-sk field describe <类型>/, '应提醒用 field describe 拿长描述与子命令');
  assert.match(text, /nx-sk entry fields --entry e_abc --json/, '看现有字段的命令要带 --entry');
  assert.match(text, /原文不改/);
  assert.match(text, /当前袋里 1 个任务（待领取 1 \/ 已执行 0 \/ 执行失败 0 \/ 草稿 0） \+ 1 个附件；未整理到字段 2 条/);
  // 任务 #149：领取执行后必须回写状态与产出，不许一直留在待领取。
  assert.match(text, /--status done --result "产出/);
  assert.match(text, /不要把任务一直留在「待领取」状态/);
  assert.match(text, /收尾自检：nx-sk task list --entry e_abc --json 应无待领取任务/);
  // 任务 #149：袋里的东西优先转换成袋外字段（file / md / text），并留痕 mapped。
  assert.match(text, /entry fields --entry e_abc --json/);
  assert.match(text, /entry add-field e_abc --name <字段名> --type/);
  assert.match(text, /md 字段/);
  assert.match(text, /file 字段/);
  assert.match(text, /--mapped <字段key>/);
  assert.match(text, /整理优先：袋里有 1 个附件/);
  // 脏值不抛：非数组 / 含 null 项
  assert.doesNotThrow(() => fieldScenarioText({ ...CTX, type: 'source' }, { value: { bad: true } }));
  const dirty = fieldScenarioText({ ...CTX, type: 'source' }, { value: [null, 3, { kind: 'task' }] });
  assert.match(dirty, /当前袋里 1 个任务/, '非数组形状也应按条数摘要（空壳不算）');
  assert.equal(dirty.includes('undefined'), false);
});

test('source：有附件 / 任务内嵌图时「整理优先」带具体构成；空袋不硬凑', () => {
  const withMedia = fieldScenarioText({ ...CTX, type: 'source' }, {
    value: [
      { id: 's1', kind: 'file', fileId: 'f_a', name: '扫描件.pdf' },
      { id: 's2', kind: 'task', text: '截图说明\n![现场](f_b)\n![外链](https://e.com/x.png)' },
      { id: 's3', kind: 'task', text: 'nx-sk entry update e_abc --desc 新说明', status: 'pending' },
    ],
  });
  assert.match(withMedia, /当前袋里 2 个任务（待领取 2 \/ 已执行 0 \/ 执行失败 0 \/ 草稿 0） \+ 1 个附件（任务内嵌图 2 张）；未整理到字段 3 条/);
  assert.match(withMedia, /整理优先：袋里有 1 个附件、2 张任务内嵌图/);

  const fileOnly = fieldScenarioText({ ...CTX, type: 'source' }, {
    value: [{ id: 's1', kind: 'file', fileId: 'f_x', name: '已整理.pdf', mapped: ['f_x'] }],
  });
  assert.match(fileOnly, /未整理到字段 0 条/);
  assert.match(fileOnly, /整理优先：袋里有 1 个附件——/);

  const empty = fieldScenarioText({ ...CTX, type: 'source' }, { value: [] });
  assert.equal(empty.includes('整理优先'), false);
  assert.match(empty, /当前袋里 0 个任务（待领取 0 \/ 已执行 0 \/ 执行失败 0 \/ 草稿 0） \+ 0 个附件；未整理到字段 0 条/);
});

test('dbdesign：业务场景强调用户评论优先于 AI 生成的备注 + 写回命令；脏值不抛', () => {
  const doc = {
    schema: 'nx-sk/dbdesign@1',
    dialect: 'postgresql',
    tables: [{ id: 't1', name: 'users', columns: [{ id: 't1.c1', name: 'id', type: 'bigserial' }] }],
    notes: [{ id: 'n1', tableId: 't1', text: '邮箱要建唯一索引' }],
  };
  const text = fieldScenarioText({ ...CTX, type: 'dbdesign', label: '数据库设计' }, { value: doc });
  assert.match(text, /读字段：nx-sk dbdesign get --entry e_abc --field f_123 --json/);
  assert.match(text, /nx-sk dbdesign set --entry e_abc --field f_123 --keep-notes/);
  assert.match(text, /用户评论/);
  assert.match(text, /优先级/);
  assert.match(text, /备注/);
  // 任务 #143：AI 留痕走 --ai 写进 aiNotes（独立 JSON 字段），不混进用户评论 notes。
  assert.match(text, /dbdesign note --entry e_abc --field f_123 --ai/);
  assert.match(text, /aiNotes/);
  assert.match(text, /1 表 \/ 1 列 \/ 1 条评论/, '应从当前值读出画布摘要');
  // AI 评论单独计数
  const withAi = fieldScenarioText({ ...CTX, type: 'dbdesign' }, { value: { ...doc, aiNotes: [{ id: 'a1', text: '已改完' }] } });
  assert.match(withAi, /1 条 AI 评论/);
  // 脏值不抛
  assert.doesNotThrow(() => fieldScenarioText({ ...CTX, type: 'dbdesign' }, { value: 'not-json' }));
  assert.doesNotThrow(() => fieldScenarioText({ ...CTX, type: 'dbdesign' }, { value: 42 }));
});

test('没有专属实现的类型：走通用写回口径；有专属实现的类型带「业务场景」段', () => {
  assert.equal(fieldScenarioOf('text'), null);
  assert.equal(hasFieldScenario('source'), true);
  assert.equal(hasFieldScenario('dbdesign'), true);
  assert.equal(hasFieldScenario('text'), false);
  // 任务 #187：「有没有可发给 DSH 的业务场景提示词」= 非密文字段默认都有（含通用写回口径）。
  assert.equal(fieldScenarioAvailable({ type: 'text' }), true);
  assert.equal(fieldScenarioAvailable({ type: 'source' }), true);
  assert.equal(fieldScenarioAvailable({ type: 'secret' }), false);
  assert.equal(fieldScenarioAvailable({ type: 'text', sensitive: true }), false);
  assert.equal(fieldScenarioAvailable({ type: 'debug' }), true, '历史脏类型按 text 口径');

  const text = fieldScenarioText({ ...CTX, type: 'text', label: '备注' }, { value: '一段备注' });
  assert.match(text, /nx-sk entry update e_abc --set "f_123=<新值>" --dry-run/);
  assert.equal(text.includes('—— 业务场景'), false, '没有专属实现时不写业务场景段');

  const db = fieldScenarioText({ ...CTX, type: 'dbdesign', label: '数据库设计' });
  assert.ok(db.includes('—— 业务场景（这个字段怎么用）——'));
  assert.equal(db.includes('nx-sk entry update e_abc --set'), false, '有专属实现的类型由自己的 SOP 给写回口径');
});

test('密文字段：不给业务场景（不引用专用读口、不附带原文）', () => {
  const text = fieldScenarioText(
    { ...CTX, type: 'source', sensitive: true },
    { value: [{ id: 's1', kind: 'text', text: 'nx-sk entry add x' }], includeJson: true },
  );
  assert.equal(text.includes('task mark'), false, '密文字段不应出现业务场景 SOP');
  assert.equal(text.includes('task list'), false, '密文字段不应出现业务场景 SOP');
  assert.equal(text.includes('nx-sk source get'), false, '密文字段不应给专用读口');
  assert.match(text, /nx-sk resource resolve /, '密文字段退回通用解析');
  assert.match(text, /密文字段/);
});

test('附带原文 JSON 沿用 fieldCopyIncludeJson 口径（默认不附；草稿未保存要标）', () => {
  const base = fieldScenarioText({ ...CTX, type: 'text', label: '备注' }, { value: '一段备注' });
  assert.equal(base.includes('当前值'), false, '默认不附带值的原文');
  const withJson = fieldScenarioText({ ...CTX, type: 'text', label: '备注' }, { value: '一段备注', includeJson: true });
  assert.match(withJson, /当前值（JSON）：/);
  assert.match(withJson, /一段备注/);
  const unsaved = fieldScenarioText({ ...CTX, type: 'text', label: '备注' }, { value: 'x', includeJson: true, unsaved: true });
  assert.match(unsaved, /草稿尚未保存/);
});
