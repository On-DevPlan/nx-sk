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
const { inferFieldType } = await import('../../src/core/fields/policy.ts');
const { behaviorOf } = await import('../../src/core/fields/registry.ts');

/** 一份 RBAC 设计（验收用例）：users / roles / permissions / user_roles / role_permissions。 */
export function rbacDesign() {
  return {
    schema: DBDESIGN_SCHEMA,
    dialect: 'postgresql',
    title: 'RBAC 权限模型',
    tables: [
      {
        id: 't1', name: 'users', x: 40, y: 40, comment: '账号',
        columns: [
          { id: 't1.c1', name: 'id', type: 'bigserial', pk: true },
          { id: 't1.c2', name: 'username', type: 'varchar(64)', nullable: false, unique: true, comment: '登录名' },
          { id: 't1.c3', name: 'email', type: 'varchar(255)', nullable: false, unique: true },
          { id: 't1.c4', name: 'created_at', type: 'timestamp', nullable: false, default: 'now()' },
        ],
      },
      {
        id: 't2', name: 'roles', x: 380, y: 40, comment: '角色',
        columns: [
          { id: 't2.c1', name: 'id', type: 'bigserial', pk: true },
          { id: 't2.c2', name: 'code', type: 'varchar(64)', nullable: false, unique: true },
        ],
      },
      {
        id: 't3', name: 'permissions', x: 720, y: 40, comment: '权限点',
        columns: [
          { id: 't3.c1', name: 'id', type: 'bigserial', pk: true },
          { id: 't3.c2', name: 'code', type: 'varchar(128)', nullable: false, unique: true },
        ],
      },
      {
        id: 't4', name: 'user_roles', x: 40, y: 320,
        columns: [
          { id: 't4.c1', name: 'user_id', type: 'bigint', pk: true, ref: { table: 't1', column: 't1.c1' } },
          { id: 't4.c2', name: 'role_id', type: 'bigint', pk: true, ref: { table: 't2', column: 't2.c1' } },
        ],
      },
      {
        id: 't5', name: 'role_permissions', x: 380, y: 320,
        columns: [
          { id: 't5.c1', name: 'role_id', type: 'bigint', pk: true, ref: { table: 't2', column: 't2.c1' } },
          { id: 't5.c2', name: 'permission_id', type: 'bigint', pk: true, ref: { table: 't3', column: 't3.c1' } },
        ],
      },
    ],
    notes: [
      { id: 'n1', tableId: 't1', columnId: 't1.c3', text: '邮箱要建唯一索引', at: '2026-12-21T08:00:00.000Z' },
      { id: 'n2', tableId: 't4', text: '联合主键顺序按 user_id 在前' },
    ],
  };
}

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

test('notePrompt：缺 entryId 时降级成默认条目，不拼出 undefined', () => {
  const doc = parseDbDesign({ ...rbacDesign(), notes: [{ id: 'n2', text: '整张设计：主键统一用 uuid' }] });
  const note = doc.notes.find((n) => n.id === 'n2');
  const text = notePrompt(doc, note, { fieldKey: 'f_db' });
  assert.doesNotMatch(text, /undefined|null/);
  assert.match(text, /条目：默认条目/);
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
// 任务 #137：AST 识别（node-sql-parser）+ 自动布局（dagre）+ 复合主键 / ON DELETE 导出
// ---------------------------------------------------------------------------

const { parseSqlDesign, splitStatements } = await import('../../src/shared/fields/dbdesign/sql.ts');
const { layoutDesign, TABLE_W, tableHeight } = await import('../../src/shared/fields/dbdesign/layout.ts');

test('splitStatements：引号 / 注释 / 美元引号 / 括号里的分号都不切', () => {
  const sql = `
    -- 注释里有个分号; 不该切
    CREATE TABLE a (id int, note text DEFAULT 'x;y');
    /* 块注释; */ CREATE TABLE b (id int);
    CREATE FUNCTION f() RETURNS void AS $$ BEGIN PERFORM 1; END $$ LANGUAGE plpgsql;
    CREATE TABLE c (id int);
  `;
  const parts = splitStatements(sql, 'postgresql');
  assert.equal(parts.length, 4, `切成了 ${parts.length} 段：${JSON.stringify(parts)}`);
  assert.match(parts[0], /^CREATE TABLE a/);
  assert.match(parts[1], /^CREATE TABLE b/);
  assert.match(parts[2], /^CREATE FUNCTION/);
  assert.match(parts[3], /^CREATE TABLE c/);
});

test('parseSqlDesign：ALTER TABLE 外键 + COMMENT ON（pg_dump 形状）+ ON DELETE + 数组类型', () => {
  const sql = `
    CREATE TABLE orgs (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL);
    CREATE TABLE users (
      id bigserial PRIMARY KEY,
      email varchar(255) NOT NULL UNIQUE,
      org_id uuid,
      tags text[],
      created_at timestamptz DEFAULT now()
    );
    ALTER TABLE users ADD CONSTRAINT fk_users_org FOREIGN KEY (org_id) REFERENCES orgs (id) ON DELETE CASCADE;
    COMMENT ON TABLE users IS '账号';
    COMMENT ON COLUMN users.email IS '邮箱';
    CREATE UNIQUE INDEX uq_users_email ON users (email);
    SELECT setval('users_id_seq', 1, false);
  `;
  const r = parseSqlDesign(sql, 'postgresql');
  assert.deepEqual(r.warnings, []);
  assert.equal(r.doc.tables.length, 2);
  const users = r.doc.tables.find((t) => t.name === 'users');
  const orgs = r.doc.tables.find((t) => t.name === 'orgs');
  assert.equal(users.comment, '账号');
  assert.equal(users.columns.find((c) => c.name === 'email').comment, '邮箱');
  const orgId = users.columns.find((c) => c.name === 'org_id');
  assert.deepEqual(orgId.ref, { table: orgs.id, column: orgs.columns[0].id, onDelete: 'CASCADE' });
  assert.equal(users.columns.find((c) => c.name === 'tags').type, 'text[]');
  assert.equal(users.columns.find((c) => c.name === 'created_at').default, 'now()');
  assert.equal(r.stats.foreignKeys, 1);
  assert.equal(r.stats.comments, 2);
  assert.equal(r.stats.alters, 1);
  assert.equal(r.stats.ignored, 1, 'SELECT setval 应该被静默跳过');
});

test('parseSqlDesign：MySQL 自增 / enum / 内联 COMMENT / 表级主键 / 表注释', () => {
  const sql = `
    CREATE TABLE \`users\` (
      \`id\` bigint NOT NULL AUTO_INCREMENT,
      \`email\` varchar(255) NOT NULL,
      PRIMARY KEY (\`id\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='账号';
    CREATE TABLE \`orders\` (
      \`id\` bigint NOT NULL AUTO_INCREMENT,
      \`status\` enum('new','paid') NOT NULL DEFAULT 'new',
      \`amount\` decimal(10,2) DEFAULT 0.00 COMMENT '金额',
      \`user_id\` bigint UNSIGNED,
      PRIMARY KEY (\`id\`),
      UNIQUE KEY \`uq_user\` (\`user_id\`),
      CONSTRAINT \`fk_user\` FOREIGN KEY (\`user_id\`) REFERENCES \`users\` (\`id\`) ON DELETE CASCADE
    ) ENGINE=InnoDB;
  `;
  const r = parseSqlDesign(sql, 'mysql');
  assert.equal(r.doc.tables.length, 2);
  const users = r.doc.tables.find((t) => t.name === 'users');
  assert.equal(users.comment, '账号');
  assert.equal(users.columns[0].type, 'bigserial', 'AUTO_INCREMENT + bigint 应记成 bigserial');
  assert.equal(users.columns[0].pk, true, '表级主键要落到列上');
  const orders = r.doc.tables.find((t) => t.name === 'orders');
  assert.equal(orders.columns.find((c) => c.name === 'status').type, "enum('new', 'paid')");
  assert.equal(orders.columns.find((c) => c.name === 'status').default, "'new'");
  assert.equal(orders.columns.find((c) => c.name === 'amount').comment, '金额');
  assert.equal(orders.columns.find((c) => c.name === 'user_id').unique, true, '单列唯一键要落到列上');
  assert.equal(orders.columns.find((c) => c.name === 'user_id').ref.onDelete, 'CASCADE');
});

test('parseSqlDesign：复合主键 / 复合唯一 / 复合外键都给提示，不静默吞掉', () => {
  const sql = `
    CREATE TABLE users (id bigint PRIMARY KEY);
    CREATE TABLE roles (id bigint PRIMARY KEY);
    CREATE TABLE user_roles (
      user_id bigint NOT NULL,
      role_id bigint NOT NULL,
      CONSTRAINT pk_user_roles PRIMARY KEY (user_id, role_id),
      CONSTRAINT uq_pair UNIQUE (user_id, role_id)
    );
  `;
  const r = parseSqlDesign(sql, 'postgresql');
  const ur = r.doc.tables.find((t) => t.name === 'user_roles');
  assert.equal(ur.columns.every((c) => c.pk), true, '复合主键：每列都标 pk（导出时合并成表级 PRIMARY KEY）');
  assert.ok(r.warnings.some((w) => w.includes('多列唯一约束')), `缺多列唯一提示：${r.warnings.join('；')}`);
  // 导出：不能每列各写一个 PRIMARY KEY。
  const sqlOut = exportDdl(r.doc).sql;
  assert.match(sqlOut, /PRIMARY KEY \("user_id", "role_id"\)/);
  assert.equal(/"user_id" bigint PRIMARY KEY/.test(sqlOut), false, '复合主键不能逐列写 PRIMARY KEY');
});

test('parseSqlDesign：方言混写时先用另一方言重试（COMMENT ON 出现在 MySQL 脚本里）', () => {
  const sql = [
    'CREATE TABLE `a` (`id` bigint NOT NULL AUTO_INCREMENT, PRIMARY KEY (`id`)) ENGINE=InnoDB;',
    "COMMENT ON TABLE a IS '甲';",
  ].join('\n');
  const r = parseSqlDesign(sql, 'mysql');
  assert.equal(r.doc.tables.length, 1);
  assert.equal(r.doc.tables[0].comment, '甲');
  assert.equal(r.stats.crossDialect, 1, 'COMMENT ON 应该由 PG 解析器接手');
  assert.deepEqual(r.warnings, []);
});

test('parseSqlDesign：认不出就退回正则兜底；空输入给空文档，不抛', () => {
  // `int4range` 两个方言的解析器都不认 → 必须退回简易识别而不是整段丢失。
  const odd = 'CREATE TABLE t (id bigint PRIMARY KEY, span int4range);';
  const r = parseSqlDesign(odd, 'mysql');
  assert.equal(r.doc.tables.length, 1, 'AST 失败时应退回正则识别');
  assert.ok(r.stats.regexFallback >= 1);
  assert.ok(r.warnings.some((w) => w.includes('简易识别兜底')));
  for (const bad of ['', '   ', 'not sql', 'SELECT 1;']) {
    const empty = parseSqlDesign(bad, 'postgresql');
    assert.deepEqual(empty.doc.tables, []);
  }
});

test('parseSqlDesign → exportDdl 往返：ON DELETE 与复合主键都活着', () => {
  const src = `
    CREATE TABLE users (id bigserial PRIMARY KEY);
    CREATE TABLE posts (
      id bigserial PRIMARY KEY,
      user_id bigint NOT NULL,
      CONSTRAINT fk_posts_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE SET NULL ON UPDATE CASCADE
    );
  `;
  const doc = parseSqlDesign(src, 'postgresql').doc;
  const sql = exportDdl(doc).sql;
  assert.match(sql, /FOREIGN KEY \("user_id"\) REFERENCES "users" \("id"\) ON DELETE SET NULL ON UPDATE CASCADE/);
  const back = parseSqlDesign(sql, 'postgresql').doc;
  const userId = back.tables.find((t) => t.name === 'posts').columns.find((c) => c.name === 'user_id');
  assert.equal(userId.ref.onDelete, 'SET NULL');
  assert.equal(userId.ref.onUpdate, 'CASCADE');
});

test('layoutDesign：按外键方向分层，坐标写回值；无表 / 单表原样返回', () => {
  const doc = parseDbDesign(rbacDesign());
  const laid = layoutDesign(doc);
  const byName = (n) => laid.tables.find((t) => t.name === n);
  // users 是 user_roles 的被引用方 → 应该排在左边（x 更小）。
  assert.ok(byName('users').x < byName('user_roles').x, '被引用的表应在左侧');
  assert.ok(byName('roles').x < byName('user_roles').x, 'roles 也应在 user_roles 左侧');
  // 坐标是整数、非负，且高度按列数算出来。
  for (const t of laid.tables) {
    assert.ok(Number.isInteger(t.x) && Number.isInteger(t.y));
    assert.ok(t.x >= 0 && t.y >= 0);
  }
  assert.equal(tableHeight(byName('users')), 36 + 4 * 26 + 8);
  assert.equal(TABLE_W, 260);
  // 入参不被改（纯函数）。
  assert.deepEqual(doc.tables.map((t) => t.x), rbacDesign().tables.map((t) => t.x));
  // 单表 / 空表：原样返回同一个对象（不白造新值，避免无意义地标脏）。
  const single = parseDbDesign({ tables: [{ name: 'a', columns: [{ name: 'id' }] }] });
  assert.equal(layoutDesign(single), single);
  const empty = parseDbDesign(null);
  assert.equal(layoutDesign(empty), empty);
});

test('layoutDesign：direction=tb 时上下分层（y 递增）', () => {
  const doc = parseDbDesign({
    tables: [
      { id: 't1', name: 'a', columns: [{ id: 't1.c1', name: 'id', pk: true }] },
      { id: 't2', name: 'b', columns: [{ id: 't2.c1', name: 'a_id', ref: { table: 't1', column: 't1.c1' } }] },
    ],
  });
  const laid = layoutDesign(doc, { direction: 'TB' });
  const a = laid.tables.find((t) => t.name === 'a');
  const b = laid.tables.find((t) => t.name === 'b');
  assert.ok(a.y < b.y, `TB 方向应上下排：a.y=${a.y} b.y=${b.y}`);
});

test('CLI：dbdesign parse（只读不落盘）与 dbdesign layout（写回坐标）', async () => {
  const { addEntry, getEntry } = await import('../../src/modules/entries/service.ts');
  const { addEntryBlock } = await import('../../src/modules/entries/blocks.ts');
  const svc = await import('../../src/modules/dbdesign/service.ts');
  const created = await addEntry({ title: 'AST 识别与布局', desc: 'dbdesign parse / layout' });
  await addEntryBlock(created.id, { name: '设计', type: 'dbdesign' });
  const fieldKey = (await getEntry(created.id)).structure.find((n) => n.label === '设计').key;

  const parsed = await svc.parseDesign({ sql: 'CREATE TABLE a (id bigint PRIMARY KEY);', dialect: 'postgresql' });
  assert.equal(parsed.tables, 1);
  assert.equal((await getEntry(created.id)).values[fieldKey], null, 'parse 不该落盘');

  await svc.setDesign({ entry: created.id, field: '设计', data: rbacDesign() });
  const before = (await getEntry(created.id)).values[fieldKey].tables.map((t) => `${t.name}:${t.x},${t.y}`);
  const dry = await svc.layoutDesignDoc({ entry: created.id, field: '设计', 'dry-run': true });
  assert.equal(dry.status, 'skipped');
  assert.deepEqual((await getEntry(created.id)).values[fieldKey].tables.map((t) => `${t.name}:${t.x},${t.y}`), before);
  const laid = await svc.layoutDesignDoc({ entry: created.id, field: '设计' });
  assert.equal(laid.status, 'ok');
  assert.ok(laid.moved > 0, '自动布局应至少挪动一张表');
  const after = (await getEntry(created.id)).values[fieldKey].tables.map((t) => `${t.name}:${t.x},${t.y}`);
  assert.notDeepEqual(after, before, '布局结果应写回值');
});
