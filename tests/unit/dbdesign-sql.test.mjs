// dbdesign 的 SQL 识别（AST）与自动布局（dagre）契约：任务 #137 / #138。
//
// 从 dbdesign.test.mjs 拆出来的：那边钉值契约与 CLI 往返，这边钉「一份 SQL 怎么变成图」。
// 拆的原因只有一个——单文件行数预算（800 行登记档），不是职责变了。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { useTempHome } from '../helpers.mjs';

// CLI 那两条用例会写库：必须指到临时 HOME，否则会往真实库里塞条目（第一次跑就撞了「同名条目」）。
await useTempHome('nx-sk-dbdesign-sql-');

const { parseSqlDesign, splitStatements } = await import('../../src/shared/fields/dbdesign/sql.ts');
const { layoutDesign, TABLE_W, tableHeight } = await import('../../src/shared/fields/dbdesign/layout.ts');
const { exportDdl, parseDbDesign, dbDesignProblems } = await import('../../src/shared/fields/dbdesign/index.ts');
const { rbacDesign } = await import('./dbdesign-fixtures.mjs');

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

test('parseSqlDesign：复合主键 / 复合唯一都进值（#138 起不再只给提示）；复合外键给提示', () => {
  const sql = `
    CREATE TABLE users (id bigint PRIMARY KEY);
    CREATE TABLE roles (id bigint PRIMARY KEY);
    CREATE TABLE user_roles (
      user_id bigint NOT NULL,
      role_id bigint NOT NULL,
      CONSTRAINT pk_user_roles PRIMARY KEY (user_id, role_id),
      CONSTRAINT uq_pair UNIQUE (user_id, role_id)
    );
    CREATE TABLE pairs (
      a_id bigint NOT NULL,
      b_id bigint NOT NULL,
      CONSTRAINT fk_pair FOREIGN KEY (a_id, b_id) REFERENCES users (id)
    );
  `;
  const r = parseSqlDesign(sql, 'postgresql');
  const ur = r.doc.tables.find((t) => t.name === 'user_roles');
  assert.equal(ur.columns.every((c) => c.pk), true, '复合主键：每列都标 pk（导出时合并成表级 PRIMARY KEY）');
  assert.deepEqual(ur.uniqueKeys, [['user_id', 'role_id']], '复合唯一要进 table.uniqueKeys（#138）');
  assert.ok(r.warnings.some((w) => w.includes('复合外键')), `复合外键应给提示：${r.warnings.join('；')}`);
  // 导出：不能每列各写一个 PRIMARY KEY；复合唯一要拼成一条表级 UNIQUE。
  const sqlOut = exportDdl(r.doc).sql;
  assert.match(sqlOut, /PRIMARY KEY \("user_id", "role_id"\)/);
  assert.match(sqlOut, /CONSTRAINT "uq_user_roles_user_id_role_id" UNIQUE \("user_id", "role_id"\)/);
  assert.equal(/"user_id" bigint PRIMARY KEY/.test(sqlOut), false, '复合主键不能逐列写 PRIMARY KEY');
  // 往返：导出的复合唯一能被再识别回来。
  const back = parseSqlDesign(sqlOut, 'postgresql').doc;
  assert.deepEqual(back.tables.find((t) => t.name === 'user_roles').uniqueKeys, [['user_id', 'role_id']]);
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

// ---------------------------------------------------------------------------
// 任务 #138：完整 RAG 服务表结构（docs/fixtures/rag-schema.sql）+ 复合唯一 + pgvector
// ---------------------------------------------------------------------------

test('parseSqlDesign：pgvector 的 vector(1536) 与其它扩展类型能识别（包引号后解析）', () => {
  const sql = `
    CREATE TABLE chunks (
      id bigserial PRIMARY KEY,
      content text NOT NULL,
      embedding vector(1536),
      embedding_half halfvec(2000),
      tags tsvector,
      box geometry(Point, 4326)
    );
  `;
  const r = parseSqlDesign(sql, 'postgresql');
  assert.deepEqual(r.warnings, []);
  const cols = r.doc.tables[0].columns;
  assert.equal(cols.find((c) => c.name === 'embedding').type, 'vector(1536)');
  assert.equal(cols.find((c) => c.name === 'embedding_half').type, 'halfvec(2000)');
  assert.equal(cols.find((c) => c.name === 'tags').type, 'tsvector');
  // 导出的 SQL 再识别一次，类型仍然对（引号是解析期的临时手段，不该写进值）。
  const back = parseSqlDesign(exportDdl(r.doc).sql, 'postgresql');
  assert.equal(back.doc.tables[0].columns.find((c) => c.name === 'embedding').type, 'vector(1536)');
});

test('复合唯一：parseDbDesign 收 2 列以上的组；patchTable 规整顺序并去重', async () => {
  const doc = parseDbDesign({
    tables: [{
      id: 't1', name: 'cd', columns: [
        { id: 't1.c1', name: 'a', type: 'bigint' },
        { id: 't1.c2', name: 'b', type: 'bigint' },
        { id: 't1.c3', name: 'c', type: 'bigint' },
      ],
      uniqueKeys: [['a', 'b'], ['c'], ['a', 'b', 'c']],
    }],
  });
  // 单列组（['c']）没有意义（列的 unique 已表达），解析时被丢掉。
  assert.deepEqual(doc.tables[0].uniqueKeys, [['a', 'b'], ['a', 'b', 'c']]);
  assert.match(exportDdl(doc).sql, /CONSTRAINT "uq_cd_a_b" UNIQUE \("a", "b"\)/);

  const { patchTable } = await import('../../src/web/frontend/components/fields/dbdesign/ops.ts');
  const withKeys = patchTable(doc, 't1', { uniqueKeys: [['b', 'a'], ['a', 'b'], ['a']] });
  // 顺序按表里的列顺序规整（a 在 b 前）；重复组只留一条；单列组被丢掉。
  assert.deepEqual(withKeys.tables[0].uniqueKeys, [['a', 'b']]);
  const cleared = patchTable(withKeys, 't1', { uniqueKeys: [] });
  assert.equal(cleared.tables[0].uniqueKeys, undefined);
});

test('复合唯一引用了不存在的列 → 问题清单报出来（DDL 会跳过它，不能静默）', () => {
  const doc = parseDbDesign({
    tables: [{ id: 't1', name: 'cd', columns: [{ id: 't1.c1', name: 'a' }], uniqueKeys: [['a', 'gone']] }],
  });
  const problems = dbDesignProblems(doc);
  assert.ok(problems.some((p) => p.message.includes('复合唯一约束引用了不存在的列')), JSON.stringify(problems));
});

test('docs/fixtures/rag-schema.sql：完整 RAG 服务的 15 张表都能识别（status/type 字段齐、无 warnings）', async () => {
  const { readFileSync } = await import('node:fs');
  const sql = readFileSync(new URL('../../docs/fixtures/rag-schema.sql', import.meta.url), 'utf8');
  const r = parseSqlDesign(sql, 'postgresql');
  assert.deepEqual(r.warnings, []);
  assert.equal(r.stats.tables, 15);
  assert.ok(r.stats.columns >= 120, `列数偏少：${r.stats.columns}`);
  assert.ok(r.stats.foreignKeys >= 16, `外键偏少：${r.stats.foreignKeys}`);
  assert.ok(r.stats.comments >= 40, `注释偏少：${r.stats.comments}`);
  const byName = (n) => r.doc.tables.find((t) => t.name === n);
  for (const name of [
    'status_types', 'users', 'embedding_models', 'collections', 'documents', 'document_versions',
    'chunks', 'collection_documents', 'ingestion_jobs', 'job_events', 'conversations', 'messages',
    'retrievals', 'retrieval_hits', 'api_keys',
  ]) assert.ok(byName(name), `缺表 ${name}`);
  // 枚举字典：status / type 的取值不硬编码在代码里，靠这张表驱动。
  assert.deepEqual(byName('status_types').uniqueKeys, [['scope', 'code']]);
  // 关键形状：chunks 自带 pgvector 列；切片唯一性按「版本 + 序号」；关联表是复合唯一。
  const chunks = byName('chunks');
  assert.equal(chunks.columns.find((c) => c.name === 'embedding').type, 'vector(1536)');
  assert.deepEqual(chunks.uniqueKeys, [['version_id', 'chunk_index']]);
  assert.deepEqual(byName('collection_documents').uniqueKeys, [['collection_id', 'document_id']]);
  // 状态驱动：文档 / 任务 / 消息 / 密钥都有 status，且注释里写了枚举值。
  for (const [table, col] of [['documents', 'status'], ['ingestion_jobs', 'status'], ['messages', 'status'], ['api_keys', 'status']]) {
    const c = byName(table).columns.find((x) => x.name === col);
    assert.ok(c, `${table}.${col} 不存在`);
    assert.ok(c.comment && c.comment.includes('/'), `${table}.${col} 注释里应写明枚举值：${c.comment}`);
  }
  assert.deepEqual(dbDesignProblems(r.doc), []);
  // 导出 → 再识别：表 / 列 / 外键 / 复合唯一都还在（识别与导出是同一份契约的两端）。
  const back = parseSqlDesign(exportDdl(r.doc).sql, 'postgresql').doc;
  assert.equal(back.tables.length, 15);
  assert.deepEqual(back.tables.find((t) => t.name === 'chunks').uniqueKeys, [['version_id', 'chunk_index']]);
});
