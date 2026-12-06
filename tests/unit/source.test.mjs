import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { useTempHome } from '../helpers.mjs';

await useTempHome();

const templates = await import('../../src/modules/templates/service.ts');
const entries = await import('../../src/modules/entries/service.ts');
const { normalizeSourceItems, sourceImageIds, sourceItemSummary } = await import('../../src/core/fields/source/normalize.ts');
const { getTemplate, instantiateTemplate } = await import('../../src/core/fields.ts');
const { applySpec } = await import('../../src/runtime/spec.ts');

// source 字段 = 每个条目模板的「原始资料袋」：杂乱资料先原样收下，之后再按字段字典整理。

test('每个模板实例化后都自带「原始资料」袋', () => {
  for (const id of ['job', 'projects', 'internships', 'campus', 'deploy', 'secret']) {
    const t = getTemplate(id);
    assert.ok(t, `${id} 模板应存在`);
    const inst = instantiateTemplate(id, { id: 'x' });
    const src = inst.fields.find((f) => f.type === 'source');
    assert.ok(src, `${id} 应有 source 字段`);
    assert.equal(src.key, 'source');
    assert.equal(src.fill, 'optional', '暂存区不该计入完整度');
    // 袋子**不占组**：它自己就是一块 UI（底部折叠条 → 右侧抽屉），用不着再套一层容器。
    const srcGroup = inst.fields.find((f) => f.type === 'group' && String(f.key) === 'sourceGroup');
    assert.equal(srcGroup, undefined, `${id} 不该有「原始资料」组字段（袋子不占组）`);
    const inGroup = inst.fields.filter((f) => f.type === 'group' && Array.isArray(f.keys) && f.keys.includes('source'));
    assert.equal(inGroup.length, 0, 'source 不该挂在任何组下');
  }
});

test('归一：三种入口都认，空壳丢掉，id/时间自动补', () => {
  const fromArray = normalizeSourceItems([{ kind: 'text', text: '第一段' }, { kind: 'text', text: '   ' }]);
  assert.equal(fromArray.length, 1, '空 item 丢掉');
  assert.ok(fromArray[0].id, 'id 自动生成');
  assert.ok(fromArray[0].addedAt, '时间自动补');
  assert.equal(fromArray[0].name, '第一段', '名字缺省按内容推断');

  const fromJson = normalizeSourceItems('[{"kind":"url","url":"https://a.example"}]');
  assert.equal(fromJson[0].kind, 'url');

  const fromText = normalizeSourceItems('随手记一句');
  assert.equal(fromText.length, 1);
  assert.equal(fromText[0].kind, 'text');
  assert.equal(fromText[0].text, '随手记一句');

  assert.equal(normalizeSourceItems(null), null);
  assert.equal(normalizeSourceItems('  '), null);
  assert.equal(sourceItemSummary(fromText[0]), '随手记一句');
});

test('写入读回：文字 / 网址 / 标记锚点 / 移除', async () => {
  await templates.addTemplate({ id: 'src1', title: '资料段', template: 'projects' });
  await entries.addEntry({ template: 'src1', title: '样例', set: { name: '样例' } });

  const a = await entries.addSourceItem('样例', { template: 'src1', text: '邮件原文\n第二行', name: '分配邮件' });
  assert.equal(a.added.kind, 'text');
  const b = await entries.addSourceItem('样例', { template: 'src1', url: 'https://example.com/x' });
  assert.equal(b.added.kind, 'url');

  let got = await entries.getSource('样例', { template: 'src1' });
  assert.equal(got.count, 2);
  assert.equal(got.items[0].text, '邮件原文\n第二行', '原文一字不改');

  // 标锚点：这条资料已经整理到哪些字段
  const u = await entries.updateSourceItem('样例', { template: 'src1', id: a.added.id, mapped: ['phone', 'email'] });
  assert.deepEqual(u.updated.mapped, ['phone', 'email']);
  got = await entries.getSource('样例', { template: 'src1' });
  assert.deepEqual(got.items[0].mapped, ['phone', 'email']);

  await entries.removeSourceItem('样例', { template: 'src1', id: b.added.id });
  got = await entries.getSource('样例', { template: 'src1' });
  assert.equal(got.count, 1);
  assert.equal(got.items[0].id, a.added.id);
});

test('文件进袋：先进附件库，袋里只留引用；原件不搬走', async () => {
  await templates.addTemplate({ id: 'src2', title: '文件段', template: 'projects' });
  await entries.addEntry({ template: 'src2', title: '带文件', set: { name: '带文件' } });
  const dir = await mkdtemp(join(tmpdir(), 'nx-sk-src-'));
  const p = join(dir, '截图.png');
  await writeFile(p, Buffer.from([0x89, 0x50, 0x4e, 0x47]));

  const r = await entries.addSourceItem('带文件', { template: 'src2', file: p, name: '控制台截图' });
  assert.equal(r.added.kind, 'file');
  assert.ok(r.added.fileId, '袋里留附件 id');

  const got = await entries.getSource('带文件', { template: 'src2' });
  assert.equal(got.items[0].fileId, r.added.fileId);
  assert.ok(got.files[r.added.fileId], '附件信息要解析出来（名字/路径），否则只剩一串 id');
  assert.equal(got.files[r.added.fileId].name, '截图.png');
});

test('自定义条目模板（带 --fields/--groups）也自带 source 袋；source ensure 幂等', async () => {
  await templates.addTemplate({
    id: 'cus', title: '自定义条目模板',
    groups: [{ id: 'main', title: '基本' }],
    fields: [{ key: 'name', label: '名称', type: 'text', group: 'main' }],
  });
  const got = await templates.getTemplate('cus');
  const src = got.fieldList.find((f) => f.type === 'source');
  assert.ok(src, '自定义条目模板自带 source 字段（--fields 不会把袋冲掉）');
  assert.equal(src.key, 'source');
  assert.equal(src.fill, 'optional');
  assert.ok(!got.groupList.some((g) => g.id === 'sourceGroup'), '袋子不占组：不该有 sourceGroup 容器');

  // ensure：都已自带，幂等（added 为空，cus 记为已有）
  const r = await entries.ensureSourceFields();
  assert.deepEqual(r.added, []);
  assert.ok(r.skipped.some((x) => x.id === 'cus' && x.why === '已有'));
});

test('CLI 渲染：source get 一条一行，带类型与整理去向', async () => {
  const got = await entries.getSource('样例', { template: 'src1' });
  const out = entries.renderSourceGet(got);
  assert.match(out, /原始资料 1 条/, out);
  assert.match(out, /\[文字\] 分配邮件/, out);
  assert.match(out, /已整理到 phone、email/, out);
  assert.match(out, /邮件原文/, out);
});

test('数组型 flag 的逗号要真的切（--unset a,b / --mapped a,b）', () => {
  const action = { id: 'x', flags: { unset: { type: 'array' }, mapped: { type: 'array' } } };
  assert.deepEqual(applySpec(action, { unset: 'a,b' }).unset, ['a', 'b']);
  assert.deepEqual(applySpec(action, { unset: ['a,b'] }).unset, ['a', 'b']);
  assert.deepEqual(applySpec(action, { unset: ['a', 'b'] }).unset, ['a', 'b']);
  assert.deepEqual(applySpec(action, { unset: 'a' }).unset, ['a']);
  assert.deepEqual(applySpec(action, { mapped: 'phone,email' }).mapped, ['phone', 'email']);
});

// —— 冲突以新的为准、旧的留痕 ——
// 同名即冲突（同一件事有了新版本）：时间新的那条是「当前版本」，
// 旧的**不删**（原始证据要留痕），只被标成 superseded 并指到取代它的那条。

test('同名冲突：新的胜出，旧的留痕（不删）', async () => {
  await templates.addTemplate({ id: 'src3', title: '冲突段', template: 'projects' });
  await entries.addEntry({ template: 'src3', title: '冲突样例', set: { name: '冲突样例' } });

  const old1 = await entries.addSourceItem('冲突样例', {
    template: 'src3', text: '密码是 OldPass1', name: '分配邮件', at: '2026-10-01',
  });
  const new1 = await entries.addSourceItem('冲突样例', {
    template: 'src3', text: '密码是 NewPass2', name: '分配邮件', at: '2026-10-19',
  });

  const got = await entries.getSource('冲突样例', { template: 'src3' });
  assert.equal(got.count, 2, '旧的一条不删');
  assert.equal(got.current, 1, '当前版本只有一条');
  assert.equal(got.superseded, 1);
  const old = got.items.find((i) => i.id === old1.added.id);
  const cur = got.items.find((i) => i.id === new1.added.id);
  assert.equal(old.superseded, true, '旧的被标为已取代');
  assert.equal(old.supersededBy, cur.id, '旧的指到取代它的那条');
  assert.equal(cur.superseded, undefined, '新的不被标取代');
  assert.equal(old.text, '密码是 OldPass1', '旧的原文一字不改（留痕）');
});

test('时间说了算：--at 决定谁是新的（入袋时间不同不算数）', async () => {
  const a = await entries.addSourceItem('冲突样例', {
    template: 'src3', text: '后加的但更旧', name: '同名字', at: '2026-01-01',
  });
  const b = await entries.addSourceItem('冲突样例', {
    template: 'src3', text: '先加的但更新', name: '同名字', at: '2026-10-19',
  });
  const got = await entries.getSource('冲突样例', { template: 'src3' });
  const older = got.items.find((i) => i.id === a.added.id);
  const newer = got.items.find((i) => i.id === b.added.id);
  assert.equal(older.superseded, true, '资料时间更旧的被取代（哪怕它后入袋）');
  assert.equal(newer.superseded, undefined);
  assert.equal(older.supersededBy, newer.id);
});

test('显式取代：--supersedes 把旧条标为留痕（名字不同也能用）', async () => {
  const x = await entries.addSourceItem('冲突样例', { template: 'src3', text: '原始密码', name: '旧记录' });
  await entries.addSourceItem('冲突样例', {
    template: 'src3', text: '新密码', name: '新记录', supersedes: x.added.id,
  });
  const got = await entries.getSource('冲突样例', { template: 'src3' });
  const old = got.items.find((i) => i.id === x.added.id);
  assert.equal(old.superseded, true, '被显式取代的旧条留痕');
  assert.equal(got.items.find((i) => i.name === '新记录').superseded, undefined);
});

test('CLI 渲染：旧的标「已被取代，留痕」，并报当前/留痕条数', async () => {
  const got = await entries.getSource('冲突样例', { template: 'src3' });
  const out = entries.renderSourceGet(got);
  assert.match(out, /已被取代，留痕/, out);
  assert.match(out, /留痕可查/, out);
});

// 放在文件末尾：本测试会直接改共享存储的行，模拟「老形状」数据，不能影响前面的用例。
test('存量条目模板缺 source 时 normalize 读一次即自愈', async () => {
  // 0.36 起存储是 SQLite：建一个只带 text 字段的条目模板，再**直接删掉**它的 source
  // 分组/字段行——等价于旧测试「手写一份没有 source 的 store.json」。
  await templates.addTemplate({
    id: 'oldsec', title: '老条目模板',
    groups: [{ id: 'main', title: '基本' }],
    fields: [{ key: 'a', label: 'A', type: 'text', group: 'main' }],
  });
  const { dbFile } = await import('../../src/core/paths.ts');
  const { openRaw } = await import('../../src/core/db/driver.ts');
  const db = openRaw(dbFile());
  try {
    db.run("DELETE FROM template_fields WHERE template_id = 'oldsec' AND key = 'source'");
    db.run("DELETE FROM template_fields WHERE template_id = 'oldsec' AND type = 'group' AND key = 'sourceGroup'");
  } finally { db.close(); }

  const store = await templates.listTemplates();
  const sec = store.templates.find((s) => s.id === 'oldsec');
  // v13：容器不是字段——模板「字段数」只算叶子（main 容器 + a + source 三行，其中 2 个字段）。
  assert.equal(sec.fields, 2, '归一后自带 source 字段（容器 main + 字段 a + 字段 source）');
  assert.equal(sec.groups, 1, '只剩用户声明的组（袋子不占组）');
});


// —— text 的底层是 markdown（图片内嵌，图文不分家）——

test('text 里的图片语法不进标题：第一行是一张图时，标题不能是一串 id', () => {
  const [item] = normalizeSourceItems([{ kind: 'text', text: '![聊天截图](f_abc123)\n后面的说明文字' }]);
  assert.notEqual(item.name, '一段文字');
  assert.ok(!item.name.includes('f_abc123'), 'id 不能出现在标题里');
  assert.ok(item.name.includes('后面的说明文字'), '取的是第一行剩下的文字');
});

test('摘要把图片语法压成 [图: 说明]（一行摘要里不该出现一串 md 引用）', () => {
  const [item] = normalizeSourceItems([{ kind: 'text', text: '看这张\n![发票](f_img1) 和 ![外链](https://x/y.png)' }]);
  const sum = sourceItemSummary(item);
  assert.ok(!sum.includes('](f_'), '摘要里不该有 md 引用');
  assert.ok(sum.includes('[图: 发票]') && sum.includes('[图: 外链]'));
});

test('sourceImageIds：收正文内嵌的附件图（去重、跳过外链），file item 不混进来', () => {
  const items = normalizeSourceItems([
    { kind: 'text', text: '![a](f_one) 和 ![b](https://x/y.png) 与重复 ![a2](f_one)' },
    { kind: 'file', fileId: 'f_file_item' },
    { kind: 'text', text: '没有图' },
  ]);
  assert.deepEqual(sourceImageIds(items), ['f_one'], '外链与 file item 都不算正文内嵌引用');
});


