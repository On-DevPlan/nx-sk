// dbdesign（数据库设计画布）契约：解析 / 归一 / 问题清单 / DDL 导出 / 类型推断 / 行为钩子。
//
// 浏览器里的画布与检查器由 tests/web-dbdesign.mjs 端到端钉住；
// 这里只钉共享层与 core 行为，以及模块 CLI（dbdesign get / set / note / export）。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { useTempHome } from '../helpers.mjs';

await useTempHome('nx-sk-dbdesign-');

const {
  DBDESIGN_SCHEMA, DIALECT_LABELS, blankDesign, dbDesignHasContent, dbDesignProblems,
  dbDesignSummary, exportDdl, formatDbDesign, importDbDesignSql, notesFor, parseDbDesign, DBDESIGN_MAX_TABLES,
} = await import('../../src/shared/fields/dbdesign/index.ts');
const { behavior } = await import('../../src/core/fields/dbdesign/index.ts');
const { notePrompt, notePromptBrief } = await import('../../src/shared/fields/dbdesign/prompt.ts');
const { appendDbDesign } = await import('../../src/shared/fields/dbdesign/merge.ts');
const { inferFieldType } = await import('../../src/core/fields/policy.ts');
const { behaviorOf } = await import('../../src/core/fields/registry.ts');
const { rbacDesign } = await import('./dbdesign-fixtures.mjs');

test('parseDbDesign：坏输入给空文档，不抛', () => {
  for (const bad of [null, undefined, '', '   ', 42, [], 'not json', '{bad json']) {
    const doc = parseDbDesign(bad);
    assert.equal(doc.schema, DBDESIGN_SCHEMA);
    assert.deepEqual(doc.tables, []);
    assert.deepEqual(doc.notes, []);
    assert.equal(doc.dialect, 'postgresql');
  }
});

test('parseDbDesign：字符串 JSON 也认；缺 id / 缺类型有兜底；坐标按网格补', () => {
  const doc = parseDbDesign(JSON.stringify({
    title: 'T',
    tables: [
      { name: 'a', columns: [{ name: 'id', type: 'bigint', pk: true }] },
      { name: 'b', columns: [{ name: 'name' }] },
    ],
  }));
  assert.equal(doc.title, 'T');
  assert.equal(doc.tables[0].id, 't1');
  assert.equal(doc.tables[0].columns[0].id, 't1.c1');
  assert.equal(doc.tables[1].columns[0].type, 'text');
  assert.ok(doc.tables[0].x >= 0 && doc.tables[0].y >= 0);
  assert.notDeepEqual([doc.tables[0].x, doc.tables[0].y], [doc.tables[1].x, doc.tables[1].y]);
});

test('parseDbDesign：坐标 / 表名非法时收敛；空名表被丢弃', () => {
  const doc = parseDbDesign({
    dialect: 'mysql',
    tables: [
      { name: '', columns: [{ name: 'x' }] },
      { name: 'ok', x: '12', y: 8, color: 'red', columns: [{ name: 'x' }, null, { name: '' }] },
    ],
  });
  assert.equal(doc.dialect, 'mysql');
  assert.equal(doc.tables.length, 1);
  assert.equal(doc.tables[0].name, 'ok');
  assert.equal(doc.tables[0].x, 12);
  assert.equal(doc.tables[0].y, 8);
  assert.equal(doc.tables[0].columns.length, 1);
});

test('parseDbDesign：外键引用保留原样（坏的留给问题清单）；评论挂表/列', () => {
  const doc = parseDbDesign({
    tables: [{ id: 't1', name: 'a', columns: [
      { id: 't1.c1', name: 'id', type: 'bigint', pk: true },
      { id: 't1.c2', name: 'b_id', type: 'bigint', ref: { table: 't9', column: 't9.c1' } },
    ] }],
    notes: [{ text: 'hi', tableId: 't1', columnId: 't1.c2' }, { text: '' }, { text: '无主评论' }],
  });
  assert.deepEqual(doc.tables[0].columns[1].ref, { table: 't9', column: 't9.c1' });
  assert.equal(doc.notes.length, 2);
  assert.equal(doc.notes[0].columnId, 't1.c2');
  assert.equal(doc.notes[1].tableId, undefined);
});

test('parseDbDesign：表数量上限截断', () => {
  const many = { tables: Array.from({ length: DBDESIGN_MAX_TABLES + 15 }, (_, i) => ({ name: `t_${i}`, columns: [{ name: 'id' }] })) };
  assert.equal(parseDbDesign(many).tables.length, DBDESIGN_MAX_TABLES);
});

test('blankDesign / dbDesignHasContent / dbDesignSummary', () => {
  const empty = blankDesign();
  assert.equal(dbDesignHasContent(empty), false);
  const doc = parseDbDesign(rbacDesign());
  assert.equal(dbDesignHasContent(doc), true);
  assert.equal(dbDesignSummary(doc), 'RBAC 权限模型 · 5 表 / 12 列 / 2 条评论');
});

test('formatDbDesign：表 / 列 / 外键目标 / 评论都有', () => {
  const lines = formatDbDesign(parseDbDesign(rbacDesign()));
  assert.match(lines[0], /5 表 \/ 12 列 \/ 2 条评论 · PostgreSQL/);
  assert.ok(lines.some((l) => l.includes('users') && l.includes('账号')));
  assert.ok(lines.some((l) => l.includes('user_id') && l.includes('bigint') && l.includes('PK') && l.includes('users.id')));
  assert.ok(lines.some((l) => l.includes('邮箱要建唯一索引')));
  assert.ok(lines.some((l) => l.includes('users.email')));
});

test('dbDesignProblems：干净设计无问题；重复表名 / 缺列 / 坏引用 / 非法标识符都报', () => {
  assert.deepEqual(dbDesignProblems(parseDbDesign(rbacDesign())), []);
  const bad = parseDbDesign({
    tables: [
      { id: 't1', name: 'users', columns: [{ id: 't1.c1', name: 'id', pk: true }] },
      { id: 't2', name: 'Users', columns: [] },
      { id: 't3', name: 'bad-name', columns: [
        { id: 't3.c1', name: 'x', ref: { table: 't1', column: 't1.c9' } },
        { id: 't3.c2', name: 'x' },
      ] },
    ],
  });
  const kinds = dbDesignProblems(bad).map((p) => p.kind);
  assert.ok(kinds.includes('duplicate-table'));
  assert.ok(kinds.includes('no-columns'));
  assert.ok(kinds.includes('bad-ref'));
  assert.ok(kinds.includes('bad-name'));
  assert.ok(kinds.includes('duplicate-column'));
});

test('exportDdl（PostgreSQL）：主键 / 非空 / 唯一 / 默认 / 外键 / 注释', () => {
  const r = exportDdl(parseDbDesign(rbacDesign()));
  assert.equal(r.dialect, 'postgresql');
  assert.match(r.sql, /CREATE TABLE "users" \(/);
  assert.match(r.sql, /"id" bigserial PRIMARY KEY/);
  assert.match(r.sql, /"username" varchar\(64\) NOT NULL UNIQUE/);
  assert.match(r.sql, /"created_at" timestamp NOT NULL DEFAULT now\(\)/);
  assert.match(r.sql, /CONSTRAINT "fk_user_roles_user_id" FOREIGN KEY \("user_id"\) REFERENCES "users" \("id"\)/);
  assert.match(r.sql, /CONSTRAINT "fk_role_permissions_permission_id" FOREIGN KEY \("permission_id"\) REFERENCES "permissions" \("id"\)/);
  assert.match(r.sql, /COMMENT ON TABLE "users" IS '账号';/);
  assert.match(r.sql, /COMMENT ON COLUMN "users"."username" IS '登录名';/);
  assert.deepEqual(r.warnings, []);
  assert.equal(r.tables, 5);
  assert.equal(r.columns, 12);
});

test('exportDdl（MySQL）：反引号 / ENGINE / 内联 COMMENT / 外键', () => {
  const r = exportDdl(parseDbDesign(rbacDesign()), { dialect: 'mysql' });
  assert.equal(r.dialect, 'mysql');
  assert.match(r.sql, /CREATE TABLE `users` \(/);
  assert.match(r.sql, /`username` varchar\(64\) NOT NULL UNIQUE COMMENT '登录名'/);
  assert.match(r.sql, /\) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='账号';/);
  assert.match(r.sql, /CONSTRAINT `fk_user_roles_user_id` FOREIGN KEY \(`user_id`\) REFERENCES `users` \(`id`\)/);
  assert.equal(/COMMENT ON TABLE/.test(r.sql), false);
  // 跨方言等价替换：bigserial → bigint AUTO_INCREMENT；now() → CURRENT_TIMESTAMP。
  assert.match(r.sql, /`id` bigint AUTO_INCREMENT PRIMARY KEY/);
  assert.match(r.sql, /`created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP/);
});

test('exportDdl：跨方言类型/默认值只做最小等价替换（其余原样）', () => {
  const doc = parseDbDesign({ tables: [{ name: 'u', columns: [
    { name: 'a', type: 'jsonb' }, { name: 'b', type: 'varchar(20)' }, { name: 'c', type: 'boolean' },
  ] }] });
  const my = exportDdl(doc, { dialect: 'mysql' }).sql;
  assert.match(my, /`a` json,/);
  assert.match(my, /`b` varchar\(20\),/);
  assert.match(my, /`c` tinyint\(1\)/);
  const pg = exportDdl(doc, { dialect: 'postgresql' }).sql;
  assert.match(pg, /"a" jsonb,/);
  assert.match(pg, /"c" boolean/);
});

test('exportDdl：--drop 先出 DROP TABLE（反序）；坏引用跳过并进 warnings；标识符引号转义', () => {
  const doc = parseDbDesign({
    tables: [
      { id: 't1', name: 'a"b', columns: [{ id: 't1.c1', name: 'id', pk: true }] },
      { id: 't2', name: 'c', columns: [
        { id: 't2.c1', name: 'x', ref: { table: 't1', column: 't1.c1' } },
        { id: 't2.c2', name: 'y', ref: { table: 'nope', column: 'z' } },
      ] },
    ],
  });
  const r = exportDdl(doc, { drop: true });
  assert.match(r.sql, /DROP TABLE IF EXISTS "c";\nDROP TABLE IF EXISTS "a""b";/);
  // 表名带引号本身也会被问题清单报出来（导出 warnings 就是问题清单的文案）。
  assert.deepEqual(r.warnings, [
    '表名「a"b」不是合法标识符（字母/下划线开头）',
    'c.y 引用的 nope.z 不存在',
  ]);
  assert.equal(r.sql.includes('FOREIGN KEY ("y")'), false);
  assert.match(r.sql, /FOREIGN KEY \("x"\) REFERENCES "a""b" \("id"\)/);
});

test('notesFor：按表 / 列过滤', () => {
  const doc = parseDbDesign(rbacDesign());
  assert.equal(notesFor(doc).length, 2);
  assert.equal(notesFor(doc, 't1').length, 1);
  assert.equal(notesFor(doc, 't1', 't1.c3').length, 1);
  assert.equal(notesFor(doc, 't1', 't1.c2').length, 0);
});

test('behavior：coerce 空值归 null、有内容按 doc 落盘；format 输出摘要行', () => {
  const def = { key: 'f1', label: '设计', type: 'dbdesign' };
  assert.equal(behavior.coerce(def, ''), null);
  assert.equal(behavior.coerce(def, { tables: [] }), null);
  const doc = behavior.coerce(def, rbacDesign());
  assert.equal(doc.tables.length, 5);
  assert.equal(doc.schema, DBDESIGN_SCHEMA);
  const lines = behavior.format(def, doc, {});
  assert.match(lines[0], /5 表 \/ 12 列/);
  assert.equal(behavior.format(def, null, {}), null);
  assert.equal(behavior.cell, false);
  assert.deepEqual(behavior.subFields(def), []);
  assert.deepEqual(behavior.refs(def, doc), []);
  assert.deepEqual(behavior.remap(def, doc, new Map()), doc);
  assert.equal(behavior.sensitive(def), false);
  assert.equal(behavior.sensitive({ ...def, sensitive: true }), true);
});

test('behavior.reveal：坏值不抛、密文走 displaySensitive；behaviorOf 分派到 dbdesign', () => {
  const def = { key: 'f1', label: '设计', type: 'dbdesign' };
  assert.equal(behavior.reveal(def, null, {}), null);
  const doc = behavior.reveal(def, { tables: [{ name: 'a', columns: [{ name: 'id' }] }] }, {});
  assert.equal(doc.tables[0].name, 'a');
  assert.equal(behaviorOf('dbdesign'), behavior);
});

test('canonicalFieldType：db-design / db_design / dbDesign 都收口到 dbdesign', async () => {
  const { canonicalFieldType } = await import('../../src/shared/fields/types.ts');
  for (const alias of ['db-design', 'db_design', 'dbDesign', ' dbdesign ']) {
    assert.equal(canonicalFieldType(alias), 'dbdesign');
  }
  assert.equal(canonicalFieldType('text'), 'text');
  assert.equal(canonicalFieldType('debug'), 'reference');
});

test('inferFieldType：认 dbdesign 的 schema 与 {tables:[…]} 写法', () => {
  assert.equal(inferFieldType(rbacDesign()), 'dbdesign');
  assert.equal(inferFieldType(JSON.stringify({ tables: [{ name: 'a', columns: [] }] })), 'dbdesign');
  assert.equal(inferFieldType({ tables: [] }), 'text');
  assert.equal(inferFieldType({ prompt: 'x', turns: [] }), 'quick');
});

test('CLI 往返：block-add dbdesign → dbdesign set → get → note → export（含 --keep-notes 与 --dry-run）', async () => {
  const { addEntry, getEntry } = await import('../../src/modules/entries/service.ts');
  const { addEntryBlock } = await import('../../src/modules/entries/blocks.ts');
  const svc = await import('../../src/modules/dbdesign/service.ts');

  const created = await addEntry({ title: 'DB 设计往返', desc: 'dbdesign CLI 往返' });
  await addEntryBlock(created.id, { name: '设计', type: 'dbdesign' });
  const entry = await getEntry(created.id);
  const fieldKey = entry.structure.find((n) => n.label === '设计').key;

  // 试运行不落盘。
  const dry = await svc.setDesign({ entry: created.id, field: '设计', data: rbacDesign(), 'dry-run': true });
  assert.equal(dry.status, 'skipped');
  assert.equal((await getEntry(created.id)).values[fieldKey], null);

  const set = await svc.setDesign({ entry: created.id, field: '设计', data: rbacDesign() });
  assert.equal(set.status, 'ok');
  assert.equal(set.problems, 0);
  const read = await getEntry(created.id);
  assert.equal(read.values[fieldKey].tables.length, 5);
  assert.equal(read.values[fieldKey].notes.length, 2);

  // note：追加一条表级评论。
  const note = await svc.addNote({ entry: created.id, field: fieldKey, table: 't2', text: '角色 code 建议大写' });
  assert.equal(note.status, 'ok');
  assert.equal(note.total, 3);

  // get：整份 + 按表过滤的评论。
  const got = await svc.getDesign({ entry: created.id, field: '设计' });
  assert.equal(got.tables.length, 5);
  assert.equal(got.notes.length, 3);
  assert.equal(got.problems.length, 0);
  const scoped = await svc.getDesign({ entry: created.id, field: '设计', table: 't2' });
  assert.equal(scoped.notes.length, 1);
  assert.equal(scoped.notes[0].text, '角色 code 建议大写');

  // set --keep-notes：AI 写回时旧评论保留。
  const rewritten = rbacDesign();
  rewritten.notes = [{ id: 'n3', tableId: 't1', text: 'AI 补的评论' }];
  const merged = await svc.setDesign({ entry: created.id, field: '设计', data: rewritten, 'keep-notes': true });
  assert.equal(merged.status, 'ok');
  const after = await getEntry(created.id);
  const texts = after.values[fieldKey].notes.map((n) => n.text);
  assert.ok(texts.includes('邮箱要建唯一索引'));
  assert.ok(texts.includes('角色 code 建议大写'));
  assert.ok(texts.includes('AI 补的评论'));

  // export：默认方言 + 切换 mysql。
  const pg = await svc.exportDesign({ entry: created.id, field: '设计' });
  assert.match(pg.sql, /CREATE TABLE "users"/);
  const my = await svc.exportDesign({ entry: created.id, field: '设计', dialect: 'mysql' });
  assert.match(my.sql, /CREATE TABLE `users`/);
  assert.equal(DIALECT_LABELS.mysql, 'MySQL');
});


test('importDbDesignSql：CREATE TABLE → 设计草图（列/主键/非空/唯一/默认/注释/外键）', () => {
  const sql = `
    CREATE TABLE users (
      id bigserial PRIMARY KEY,
      email varchar(255) NOT NULL UNIQUE,
      created_at timestamp DEFAULT now(),
      name varchar(50) COMMENT '姓名'
    );
    CREATE TABLE posts (
      id bigserial PRIMARY KEY,
      user_id bigint NOT NULL,
      title varchar(100),
      CONSTRAINT fk_user FOREIGN KEY (user_id) REFERENCES users (id)
    );
  `;
  const r = importDbDesignSql(sql, 'postgresql');
  assert.deepEqual(r.warnings, []);
  assert.equal(r.doc.tables.length, 2);
  assert.equal(r.doc.tables[0].name, 'users');
  const users = r.doc.tables[0];
  assert.equal(users.columns[0].pk, true);
  assert.equal(users.columns[1].nullable, false);
  assert.equal(users.columns[1].unique, true);
  assert.equal(users.columns[2].default, 'now()');
  assert.equal(users.columns[3].comment, '姓名');
  const posts = r.doc.tables[1];
  assert.deepEqual(posts.columns[1].ref, { table: users.id, column: users.columns[0].id });
  // 草图走的是同一份值契约：round-trip 能原样读回。
  assert.equal(parseDbDesign(r.doc).tables.length, 2);
});

test('importDbDesignSql：反引号 / decimal(10,2) 里的逗号 / 表级主键 / 坏目标都处理', () => {
  const sql = `
    CREATE TABLE \`orders\` (
      \`id\` bigint NOT NULL,
      amount decimal(10,2) DEFAULT 0.00,
      user_id bigint,
      PRIMARY KEY (id),
      FOREIGN KEY (user_id) REFERENCES \`missing\` (id)
    );
  `;
  const r = importDbDesignSql(sql, 'mysql');
  assert.equal(r.doc.dialect, 'mysql');
  assert.equal(r.doc.tables.length, 1);
  assert.equal(r.doc.tables[0].name, 'orders');
  assert.equal(r.doc.tables[0].columns.length, 3, 'decimal(10,2) 不能把列切碎');
  assert.equal(r.doc.tables[0].columns[0].pk, true);
  assert.deepEqual(r.warnings, ['orders.user_id：外键目标 missing.id 不在已解析的表里']);
});

test('importDbDesignSql：空输入给空草图，不抛', () => {
  const r = importDbDesignSql('not sql', 'postgresql');
  assert.deepEqual(r.doc.tables, []);
  assert.deepEqual(r.warnings, []);
});

test('importDbDesignSql → exportDdl 往返：导出的 SQL 再导入表/列/外键都在', () => {
  const exported = exportDdl(parseDbDesign(rbacDesign())).sql;
  const back = importDbDesignSql(exported, 'postgresql');
  assert.equal(back.doc.tables.length, 5);
  assert.equal(back.doc.tables.reduce((n, t) => n + t.columns.length, 0), 12);
  const ur = back.doc.tables.find((t) => t.name === 'user_roles');
  assert.deepEqual(ur.columns[0].ref, { table: 't1', column: 't1.c1' });
  assert.deepEqual(back.warnings, []);
});

test('CLI：dbdesign import（--dry-run → 真导入 → get）', async () => {
  const { addEntry, getEntry } = await import('../../src/modules/entries/service.ts');
  const { addEntryBlock } = await import('../../src/modules/entries/blocks.ts');
  const svc = await import('../../src/modules/dbdesign/service.ts');
  const created = await addEntry({ title: 'SQL 导入往返', desc: 'dbdesign import' });
  await addEntryBlock(created.id, { name: '设计', type: 'dbdesign' });
  const sql = 'CREATE TABLE a (id bigint PRIMARY KEY); CREATE TABLE b (id bigint PRIMARY KEY, a_id bigint, FOREIGN KEY (a_id) REFERENCES a (id));';
  const dry = await svc.importDesign({ entry: created.id, field: '设计', sql, 'dry-run': true });
  assert.equal(dry.status, 'skipped');
  assert.equal(dry.wouldImport.tables, 2);
  assert.equal((await getEntry(created.id)).structure.length >= 2, true);
  const ok = await svc.importDesign({ entry: created.id, field: '设计', sql, dialect: 'mysql' });
  assert.equal(ok.status, 'ok');
  assert.equal(ok.tables, 2);
  assert.deepEqual(ok.warnings, []);
  const got = await svc.getDesign({ entry: created.id, field: '设计' });
  assert.equal(got.dialect, 'mysql');
  assert.equal(got.tables[1].columns[1].ref.table, got.tables[0].id);
});

test('appendDbDesign：导入追加不覆盖，id / 表名 / 外键 / 评论都重映射', () => {
  const base = parseDbDesign(rbacDesign());
  const incoming = importDbDesignSql(
    'CREATE TABLE users (id bigint PRIMARY KEY); CREATE TABLE orders (id bigint PRIMARY KEY, user_id bigint NOT NULL, FOREIGN KEY (user_id) REFERENCES users (id));',
    'postgresql',
  ).doc;
  const merged = appendDbDesign(base, incoming);
  // 旧画布 5 张表一条不少；新导入追加在后面。
  assert.equal(merged.tables.length, 7);
  assert.deepEqual(merged.tables.slice(0, 5).map((t) => t.name), base.tables.map((t) => t.name));
  // 表名撞名（users）加 _2 后缀；id 重新编号避开 t1..t5。
  const appended = merged.tables.slice(5);
  assert.deepEqual(appended.map((t) => t.name), ['users_2', 'orders']);
  assert.ok(appended.every((t) => !base.tables.some((b) => b.id === t.id)), '新表 id 不应和旧表撞');
  // 新表内部的引用跟着新 id 走，且目标列属于新表。
  const fkCol = appended[1].columns[1];
  assert.ok(fkCol.ref, '新表外键应保留');
  assert.equal(fkCol.ref.table, appended[0].id);
  assert.equal(fkCol.ref.column, appended[0].columns[0].id);
  // 新表坐标在现有内容右侧，不重叠。
  const baseMaxX = Math.max(...base.tables.map((t) => t.x));
  assert.ok(appended.every((t) => t.x > baseMaxX), '追加的表应排在现有画布右侧');
  // 评论与标题 / 方言归现有设计所有。
  assert.equal(merged.title, base.title);
  assert.equal(merged.dialect, base.dialect);
  assert.deepEqual(merged.notes, base.notes);
  assert.deepEqual(merged.aiNotes, base.aiNotes);
  // 原 doc 不被修改（纯函数）。
  assert.equal(base.tables.length, 5);
  // 空画布：直接拿来稿（没有可覆盖的内容）。
  const fromEmpty = appendDbDesign(blankDesign(), incoming);
  assert.equal(fromEmpty.tables.length, 2);
  assert.deepEqual(fromEmpty.tables.map((t) => t.name), ['users', 'orders']);
});

// ---------------------------------------------------------------------------
// 任务 #136：「复制给 AI」的提示词 + dbdesign get --note
// ---------------------------------------------------------------------------

test('notePrompt：定位符 / 读命令 / 评论原文 / 范围都在，能一次命中', () => {
  const doc = parseDbDesign(rbacDesign());
  const note = doc.notes.find((n) => n.id === 'n1');
  const text = notePrompt(doc, note, {
    entryId: 'e_abc', entryTitle: '功能面板', fieldKey: 'f_db', fieldLabel: '数据库',
  });
  // 人读的部分：条目 / 字段 / 位置 / id / 原文
  assert.match(text, /条目：功能面板（e_abc）/);
  assert.match(text, /字段：数据库（f_db）/);
  assert.match(text, /位置：users\.email/);
  assert.match(text, /评论 id：n1/);
  assert.match(text, /> 邮箱要建唯一索引/);
  // 机器读的部分：一条能精确命中的命令 + 规范定位符
  assert.match(text, /nx-sk dbdesign get --entry e_abc --field f_db --note n1 --json/);
  assert.match(text, /nx-sk:\/\/field\/e_abc\/f_db/);
  // 两条纪律：整份写回要带 --keep-notes；读不到 = 没保存
  assert.match(text, /dbdesign set --keep-notes/);
  assert.match(text, /还没保存/);
});

test('notePrompt：缺 entryId 时降级成「未指定条目」，不拼出 undefined', () => {
  const doc = parseDbDesign({ ...rbacDesign(), notes: [{ id: 'n2', text: '整张设计：主键统一用 uuid' }] });
  const note = doc.notes.find((n) => n.id === 'n2');
  const text = notePrompt(doc, note, { fieldKey: 'f_db' });
  assert.doesNotMatch(text, /undefined|null/);
  assert.match(text, /条目：未指定条目/);
  assert.match(text, /nx-sk dbdesign get --field f_db --note n2 --json/);
  // 没有 entryId 就不给定位符（半截定位符比没有更误导）
  assert.doesNotMatch(text, /nx-sk:\/\/field/);
  // 没挂表也没挂列的评论：范围写「整张设计」
  assert.match(text, /位置：整张设计/);
  // 字段名 = 字段 id 时不渲染成 f_db（f_db）
  assert.match(text, /字段：f_db\n/);
});

test('notePrompt：多行评论用引用块包住；brief 是一行摘要', () => {
  const doc = parseDbDesign(rbacDesign());
  const note = { id: 'n9', tableId: 't1', text: '第一行\n第二行' };
  const text = notePrompt(doc, note, { entryId: 'e_1', fieldKey: 'f_db' });
  assert.match(text, /> 第一行\n> 第二行/);
  assert.equal(notePromptBrief(doc, note), 'users · 第一行 第二行');
});

test('dbdesign get --note：只回这一条 + 它挂的对象；不存在的 id 报错', async () => {
  const { addEntry, getEntry } = await import('../../src/modules/entries/service.ts');
  const { addEntryBlock } = await import('../../src/modules/entries/blocks.ts');
  const svc = await import('../../src/modules/dbdesign/service.ts');
  const created = await addEntry({ title: '评论定位', desc: 'dbdesign get --note' });
  await addEntryBlock(created.id, { name: '设计', type: 'dbdesign' });
  await svc.setDesign({ entry: created.id, field: '设计', data: rbacDesign() });

  const one = await svc.getDesign({ entry: created.id, field: '设计', note: 'n1' });
  assert.equal(one.notes.length, 1);
  assert.equal(one.notes[0].id, 'n1');
  assert.equal(one.noteScope, 'users.email');
  // 整张图仍然完整（AI 改图要看全貌）
  assert.equal(one.tables.length, 5);

  await assert.rejects(
    () => svc.getDesign({ entry: created.id, field: '设计', note: 'nope' }),
    /没有评论 id「nope」/,
  );
  // 不给 note 时行为不变（全部评论）
  const all = await svc.getDesign({ entry: created.id, field: '设计' });
  assert.equal(all.notes.length, 2);
  assert.equal(all.noteScope, undefined);
  void getEntry;
});

// ---------------------------------------------------------------------------
// 任务 #143：用户评论（notes）与 AI 评论（aiNotes）分属不同 JSON 字段
// ---------------------------------------------------------------------------

test('parseDbDesign：用户评论与 AI 评论解析到不同字段，互不混放', () => {
  const bare = parseDbDesign(rbacDesign());
  assert.deepEqual(bare.aiNotes, [], '老值没有 aiNotes 时应给空数组（无需迁移）');

  const doc = parseDbDesign({
    tables: [{ id: 't1', name: 'users', columns: [{ id: 't1.c1', name: 'id', type: 'bigserial' }] }],
    notes: [{ id: 'n1', tableId: 't1', text: '用户要求：加索引' }, { text: '' }],
    aiNotes: [{ id: 'a1', tableId: 't1', columnId: 't1.c1', text: '已加索引' }, { text: '  ' }],
  });
  assert.equal(doc.notes.length, 1);
  assert.equal(doc.notes[0].id, 'n1');
  assert.equal(doc.notes[0].text, '用户要求：加索引');
  assert.equal(doc.aiNotes.length, 1);
  assert.equal(doc.aiNotes[0].id, 'a1');
  assert.equal(doc.aiNotes[0].columnId, 't1.c1');
  assert.equal(doc.notes.some((n) => n.text === '已加索引'), false, 'AI 评论不得跑进 notes');

  // 缺 id 的 AI 评论兜底用 a 前缀，不与用户评论的 n 前缀相撞。
  const fallback = parseDbDesign({ aiNotes: [{ text: 'AI 兜底' }] });
  assert.equal(fallback.aiNotes[0].id, 'a1');
  assert.deepEqual(fallback.notes, []);
});

test('dbDesignSummary / formatDbDesign / notesFor：两类评论分开计数与展示', () => {
  const doc = parseDbDesign({
    ...rbacDesign(),
    aiNotes: [
      { id: 'a1', tableId: 't1', columnId: 't1.c3', text: '已按评论检查 email 唯一索引' },
      { id: 'a2', tableId: 't4', text: '主键顺序已确认' },
    ],
  });
  assert.equal(dbDesignHasContent(doc), true);
  assert.equal(dbDesignSummary(doc), 'RBAC 权限模型 · 5 表 / 12 列 / 2 条评论 / 2 条 AI 评论');

  const lines = formatDbDesign(doc);
  assert.ok(lines.some((l) => l.includes('用户评论（最近 2 条）:')));
  assert.ok(lines.some((l) => l.includes('AI 评论（最近 2 条）:')));
  assert.ok(lines.some((l) => l.includes('邮箱要建唯一索引')));
  assert.ok(lines.some((l) => l.includes('已按评论检查 email 唯一索引')));

  // notesFor 默认仍读用户评论（旧调用不变）；kind='ai' 读 aiNotes。
  assert.equal(notesFor(doc).length, 2);
  assert.equal(notesFor(doc, 't1', 't1.c3').length, 1);
  assert.equal(notesFor(doc, 't1').length, 1);
  assert.equal(notesFor(doc, 't1', 't1.c3', 'ai').length, 1);
  assert.equal(notesFor(doc, 't1', 't1.c3', 'ai')[0].id, 'a1');
  assert.equal(notesFor(doc, 't4', null, 'ai').length, 1);

  // 只有 AI 评论也算有内容（不被 coerce 成 null）。
  assert.equal(dbDesignHasContent(parseDbDesign({ aiNotes: [{ text: '只有 AI 评论' }] })), true);
});

test('reorderTables / reorderColumns：拖拽换序只改数组顺序，不碰 id / 外键 / 评论', async () => {
  const { reorderColumns, reorderTables } = await import('../../src/web/frontend/components/fields/dbdesign/ops.ts');
  const doc = parseDbDesign({
    tables: [
      { id: 't1', name: 'a', columns: [
        { id: 't1.c1', name: 'id', type: 'bigint', pk: true },
        { id: 't1.c2', name: 'email', type: 'text' },
        { id: 't1.c3', name: 'note', type: 'text' },
      ] },
      { id: 't2', name: 'b', columns: [{ id: 't2.c1', name: 'id', type: 'bigint' }] },
    ],
    notes: [{ id: 'n1', tableId: 't1', columnId: 't1.c2', text: '加索引' }],
  });

  const moved = reorderTables(doc, 0, 1);
  assert.deepEqual(moved.tables.map((t) => t.id), ['t2', 't1']);
  assert.deepEqual(doc.tables.map((t) => t.id), ['t1', 't2'], '不改入参');
  assert.equal(moved.notes[0].columnId, 't1.c2', '换序不能丢评论');
  assert.equal(moved.tables[1].columns[0].id, 't1.c1');

  const cols = reorderColumns(doc, 't1', 2, 0);
  assert.deepEqual(cols.tables[0].columns.map((c) => c.id), ['t1.c3', 't1.c1', 't1.c2']);
  assert.equal(cols.notes[0].text, '加索引');
  assert.deepEqual(doc.tables[0].columns.map((c) => c.id), ['t1.c1', 't1.c2', 't1.c3']);

  // 越界 / 同位置原样返回（不制造空位）。
  assert.equal(reorderTables(doc, -1, 1), doc);
  assert.equal(reorderTables(doc, 0, 9), doc);
  assert.equal(reorderColumns(doc, 't1', 1, 1), doc);
  assert.equal(reorderColumns(doc, 't9', 0, 1), doc);
});

test('reorderNotes：评论拖拽换序只改对应数组顺序，用户 / AI 两类不混排', async () => {
  const { reorderNotes } = await import('../../src/web/frontend/components/fields/dbdesign/ops.ts');
  const doc = parseDbDesign({
    notes: [
      { id: 'n1', tableId: 't1', text: '第一条' },
      { id: 'n2', tableId: 't1', text: '第二条' },
      { id: 'n3', tableId: 't1', text: '第三条' },
    ],
    aiNotes: [
      { id: 'a1', tableId: 't1', text: 'AI 一' },
      { id: 'a2', tableId: 't1', text: 'AI 二' },
    ],
  });

  const moved = reorderNotes(doc, 'user', 2, 0);
  assert.deepEqual(moved.notes.map((n) => n.id), ['n3', 'n1', 'n2']);
  assert.deepEqual(moved.aiNotes.map((n) => n.id), ['a1', 'a2'], '换用户评论不能动 AI 评论顺序');
  assert.deepEqual(doc.notes.map((n) => n.id), ['n1', 'n2', 'n3'], '不改入参');
  assert.notEqual(moved, doc, '应返回新对象');

  const aiMoved = reorderNotes(doc, 'ai', 0, 1);
  assert.deepEqual(aiMoved.aiNotes.map((n) => n.id), ['a2', 'a1']);
  assert.deepEqual(aiMoved.notes.map((n) => n.id), ['n1', 'n2', 'n3'], '换 AI 评论不能动用户评论顺序');

  assert.equal(reorderNotes(doc, 'user', 0, 0), doc);
  assert.equal(reorderNotes(doc, 'user', -1, 1), doc);
  assert.equal(reorderNotes(doc, 'user', 0, 9), doc);
  assert.equal(reorderNotes(doc, 'ai', 1, 5), doc);
});

test('dbdesign note --ai / get --note / set --keep-notes：两类评论各走各的字段', async () => {
  const { addEntry, getEntry } = await import('../../src/modules/entries/service.ts');
  const { addEntryBlock } = await import('../../src/modules/entries/blocks.ts');
  const svc = await import('../../src/modules/dbdesign/service.ts');
  const created = await addEntry({ title: '评论分字段', desc: 'notes / aiNotes 分离' });
  await addEntryBlock(created.id, { name: '设计', type: 'dbdesign' });
  await svc.setDesign({ entry: created.id, field: '设计', data: rbacDesign() });

  // 默认仍写用户评论 notes。
  const userNote = await svc.addNote({ entry: created.id, field: '设计', table: 't2', text: '用户补的要求' });
  assert.equal(userNote.status, 'ok');
  assert.equal(userNote.kind, 'user');
  assert.equal(userNote.total, 3);
  assert.ok(userNote.note.id.startsWith('n'));

  // --ai 写进单独的 aiNotes 字段，id 用 a 前缀。
  const aiNote = await svc.addNote({ entry: created.id, field: '设计', table: 't2', text: 'AI 已按评论改完', ai: true });
  assert.equal(aiNote.status, 'ok');
  assert.equal(aiNote.kind, 'ai');
  assert.equal(aiNote.total, 4);
  assert.ok(aiNote.note.id.startsWith('a'));

  const raw = (await getEntry(created.id)).values;
  const fieldKey = (await getEntry(created.id)).structure.find((n) => n.label === '设计').key;
  assert.equal(raw[fieldKey].notes.some((n) => n.id === aiNote.note.id), false, 'AI 评论不应出现在 notes');
  assert.equal(raw[fieldKey].notes.some((n) => n.text === '用户补的要求'), true);
  assert.equal(raw[fieldKey].aiNotes.length, 1);
  assert.equal(raw[fieldKey].aiNotes[0].text, 'AI 已按评论改完');

  // get 同时返回两类；--note 两边都能一次命中并带上所属字段。
  const got = await svc.getDesign({ entry: created.id, field: '设计' });
  assert.equal(got.notes.length, 3);
  assert.equal(got.aiNotes.length, 1);
  const oneAi = await svc.getDesign({ entry: created.id, field: '设计', note: aiNote.note.id });
  assert.equal(oneAi.aiNotes.length, 1);
  assert.equal(oneAi.notes.length, 0);
  assert.equal(oneAi.noteScope, 'roles');
  assert.equal(oneAi.noteKind, 'ai');
  const oneUser = await svc.getDesign({ entry: created.id, field: '设计', note: 'n1' });
  assert.equal(oneUser.notes.length, 1);
  assert.equal(oneUser.aiNotes.length, 0);
  assert.equal(oneUser.noteKind, 'user');

  // --keep-notes：两类评论各自合并去重，互不跨字段。
  const rewritten = rbacDesign();
  rewritten.notes = [{ id: 'n1', tableId: 't1', columnId: 't1.c3', text: '邮箱要建唯一索引' }];
  rewritten.aiNotes = [{ id: 'a9', tableId: 't1', text: 'AI 新留痕' }];
  const merged = await svc.setDesign({ entry: created.id, field: '设计', data: rewritten, 'keep-notes': true });
  assert.equal(merged.status, 'ok');
  const after = (await getEntry(created.id)).values[fieldKey];
  // 用户评论：n1 去重（仍是一条）+ n2 + 用户补的要求 = 3。
  assert.equal(after.notes.length, 3);
  assert.equal(after.notes.filter((n) => n.id === 'n1').length, 1);
  assert.ok(after.notes.some((n) => n.text === '用户补的要求'));
  // AI 评论：旧 a… 保留 + 新 a9 = 2；且不串进用户评论。
  assert.equal(after.aiNotes.length, 2);
  assert.ok(after.aiNotes.some((n) => n.text === 'AI 已按评论改完'));
  assert.ok(after.aiNotes.some((n) => n.id === 'a9'));
  assert.equal(after.notes.some((n) => n.id === 'a9'), false);
  assert.equal(after.aiNotes.some((n) => n.id === 'n1'), false);
});
