// 任务 #139：「复制字段定位」的文本（shared/fieldRef.ts）与偏好默认值。
//
// 钉住四件事：
//   ① 所有字段类型都有同一个动作，文本里必带稳定定位符 + 读条目 + 读字段两条命令；
//   ② 专用读口只在真有更合适读法的类型上生效（dbdesign / source / table），其余走通用解析；
//   ③ 密文字段：命令不带 --reveal、附加 JSON 永远不出现（剪贴板可能被贴进聊天窗口）；
//   ④ 偏好 fieldCopyIncludeJson 默认关；打开后才附带原文 JSON，草稿未保存要标出来。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { useTempHome } from '../helpers.mjs';

await useTempHome('nx-sk-fieldref-');

const { FIELD_TYPES } = await import('../../src/core/fields/registry.ts');
const { fieldRefText, fieldGetCommand, fieldLocator, FIELD_REF_JSON_MAX } = await import('../../src/shared/fieldRef.ts');
const { defaultSettings } = await import('../../src/core/store-shape.ts');
const { SETTING_KEYS, getSettings, updateSettings, settingsSchema } = await import('../../src/modules/settings/service.ts');

const CTX = { entryId: 'e_abc', entryTitle: '项目甲', key: 'f_123', label: '数据库设计', type: 'dbdesign' };

test('每种字段类型都能拼出定位文本：定位符 + entry get + 一条读字段命令', () => {
  for (const type of FIELD_TYPES) {
    const text = fieldRefText({ ...CTX, type });
    assert.ok(text.includes('nx-sk://field/e_abc/f_123'), `${type} 缺定位符`);
    assert.ok(text.includes('nx-sk entry get e_abc --json'), `${type} 缺读条目命令`);
    assert.ok(/读字段：nx-sk /.test(text), `${type} 缺读字段命令`);
    assert.equal(/undefined|null/.test(text), false, `${type} 的文本里漏了空值：${text}`);
  }
});

test('专用读口：dbdesign / source / table 用各自的读命令，其余走 resource resolve', () => {
  assert.match(fieldGetCommand({ ...CTX, type: 'dbdesign' }), /^nx-sk dbdesign get --entry e_abc --field f_123 --json$/);
  assert.match(fieldGetCommand({ ...CTX, type: 'source' }), /^nx-sk source get e_abc --json$/);
  assert.match(fieldGetCommand({ ...CTX, type: 'table' }), /^nx-sk entry table e_abc --field f_123 --json$/);
  for (const type of ['text', 'md', 'reference', 'quick', 'grill', 'artifact', 'shortcut']) {
    assert.match(fieldGetCommand({ ...CTX, type }), /^nx-sk resource resolve nx-sk:\/\/field\/e_abc\/f_123 --json$/, type);
  }
  // 旧名 debug 收口到 reference（#124）：同样走通用解析，不因别名掉进别的分支。
  assert.equal(fieldGetCommand({ ...CTX, type: 'debug' }), fieldGetCommand({ ...CTX, type: 'reference' }));
});

test('密文字段：命令不带 --reveal，附带 JSON 打开也不出原文', () => {
  const secret = { ...CTX, type: 'secret', sensitive: true };
  const cmd = fieldGetCommand(secret);
  assert.equal(cmd.includes('--reveal'), false, `密文字段的命令不该自动带 --reveal：${cmd}`);
  // 密文即使标成 source（历史数据）也不许走专用读口（`source get` 会直接打印明文）。
  assert.match(fieldGetCommand({ ...CTX, type: 'source', sensitive: true }), /^nx-sk resource resolve /);

  const text = fieldRefText(secret, { value: 'sk-plaintext', includeJson: true });
  assert.equal(text.includes('sk-plaintext'), false, '密文字段的原文不该出现在复制文本里');
  assert.match(text, /密文字段/);
});

test('附带原文 JSON：默认不附；打开后附；超长截断；草稿未保存要标出来', () => {
  const plain = { ...CTX, type: 'text', label: '备注' };
  const bare = fieldRefText(plain, { value: '一段备注' });
  assert.equal(bare.includes('当前值'), false, '默认不附带值的原文');

  const withJson = fieldRefText(plain, { value: '一段备注', includeJson: true });
  assert.ok(withJson.includes('当前值（JSON）：'), withJson);
  assert.ok(withJson.includes('"一段备注"'), '字符串值应是 JSON 字面量');

  const obj = fieldRefText(plain, { value: { a: 1, b: [2] }, includeJson: true });
  assert.ok(obj.includes('"a": 1'), '对象应是缩进 JSON');

  const draft = fieldRefText(plain, { value: 'x', includeJson: true, unsaved: true });
  assert.match(draft, /草稿尚未保存/);

  const huge = fieldRefText(plain, { value: 'x'.repeat(FIELD_REF_JSON_MAX + 100), includeJson: true });
  assert.ok(huge.includes('已截断'), '超长值要截断并注明');
  assert.ok(huge.length < FIELD_REF_JSON_MAX + 2000, '截断后不该仍是一整份超长文本');
});

test('脏 id：定位符返回空串（不抛），文本仍然可读', () => {
  assert.equal(fieldLocator({ ...CTX, entryId: 'e/1' }), '');
  assert.equal(fieldLocator({ ...CTX, key: 'a b' }), '');
  const text = fieldRefText({ ...CTX, key: 'a b' });
  assert.equal(text.includes('定位符：'), false, '拼不出定位符时不该写一行空的「定位符：」');
  assert.ok(text.includes('nx-sk entry get e_abc --json'));
});

test('偏好：fieldCopyIncludeJson 默认关、进设置清单、可经 setting set 写', async () => {
  assert.equal(defaultSettings().fieldCopyIncludeJson, false, '默认必须是关');
  assert.ok(SETTING_KEYS.includes('fieldCopyIncludeJson'));
  const item = settingsSchema().find((x) => x.key === 'fieldCopyIncludeJson');
  assert.ok(item, '设置 schema 里应有这一项');
  assert.equal(item.type, 'boolean');

  await updateSettings({ set: { fieldCopyIncludeJson: true } });
  assert.equal((await getSettings()).settings.fieldCopyIncludeJson, true);
  await updateSettings({ set: { fieldCopyIncludeJson: false } });
  assert.equal((await getSettings()).settings.fieldCopyIncludeJson, false);
});
