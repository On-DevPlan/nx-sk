// schema v16：字段身份收敛成「系统哈希 key + 用户名称 + 评论」。
//
// 建一个 v15 库（一个条目 + 容器 + 两个字段 + hint + 值 + source 袋 + 一个 debug 引用），
// 升级到 v16 后断言：
//   · key 全部变成 `f_<16 位 hex>`（内置 source 用固定常量）；
//   · label 原样成为名称；行 id 一字不改（值 / 历史 / 引用都挂在 id 上）；
//   · parent 跟着旧 key → 新 key 重映射，容器归属不丢；
//   · spec 的 key 换新值、label 同步，hint 从 spec 里消失；
//   · hint 非空 → meta.comments 第一条；
//   · source 袋的 mapped 数组、debug 的 locator 跟着改；
//   · hint 列被 DROP。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

async function freshHome(prefix) {
  const dir = await mkdtemp(join(tmpdir(), prefix));
  process.env.NX_SK_HOME = dir;
  process.env.NX_SK_STORE = join(dir, 'store.json');
  process.env.NX_SK_STORE_DB = join(dir, 'nxsk.db');
  return dir;
}

const { openRaw } = await import('../../src/core/db/driver.ts');
const { migrate, setMeta } = await import('../../src/core/db/migrator.ts');
const { SOURCE_KEY } = await import('../../src/core/fields/source/builtin.ts');

const SPEC = (o) => JSON.stringify(o);
const AT = '2026-12-10T00:00:00.000Z';

async function makeV15Db() {
  const dir = await freshHome('nx-sk-v16-');
  const dbPath = join(dir, 'nxsk.db');
  const db = openRaw(dbPath);
  migrate(db, { to: 15 });
  setMeta(db, 'store_kind', 'sqlite');
  setMeta(db, 'schema_version', '15');
  setMeta(db, 'rev', '1');
  setMeta(db, 'imported_from_json_at', AT);
  setMeta(db, 'created_by', 'nx-sk/test-v15');

  db.run(
    'INSERT INTO entries (id, title, description, ext, tags, view_mode, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)',
    ['e1', '简历', '', 'null', '[]', 'card', AT, AT],
  );
  db.run('INSERT INTO folders (entry_id, parent_id, sort, created_at) VALUES (?,?,?,?)', ['e1', null, 0, AT]);

  const rows = [
    // id, key, label, type, hint, spec, kind, parent, sort
    ['ef_g', 'basic', '基本信息', 'container', '', SPEC({ layout: 'stack', title: '基本信息' }), 'container', null, 0],
    ['ef_n', 'name', '姓名', 'text', '', SPEC({ key: 'name', label: '姓名', type: 'text' }), 'field', 'basic', 1],
    ['ef_p', 'phone', '电话', 'text', '手机号码', SPEC({ key: 'phone', label: '电话', type: 'text', hint: '手机号码' }), 'field', 'basic', 2],
    ['ef_d', 'ref', '参考', 'debug', '', SPEC({ key: 'ref', label: '参考', type: 'debug' }), 'field', null, 3],
    ['ef_s', 'source', '原始资料', 'source', '杂物先扔进来', SPEC({ key: 'source', label: '原始资料', type: 'source' }), 'field', null, 4],
  ];
  for (const [id, key, label, type, hint, spec, kind, parent, sort] of rows) {
    db.run(
      'INSERT INTO entry_fields (id, entry_id, key, label, type, hint, spec, fill, position, meta, kind, parent, sort) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)',
      [id, 'e1', key, label, type, hint, spec, null, sort, '{}', kind, parent, sort],
    );
  }
  // 值：name / phone / source（mapped 引用旧 key）/ debug（locator 指向旧 key）。
  const data = [
    ['d_n', 'ef_n', JSON.stringify('张三')],
    ['d_p', 'ef_p', JSON.stringify('13800000000')],
    ['d_s', 'ef_s', JSON.stringify([{ id: 's1', kind: 'text', text: '随手记', mapped: ['name', 'phone'] }])],
    ['d_d', 'ef_d', JSON.stringify({ v: 1, refs: ['nx-sk://field/e1/phone'] })],
  ];
  for (const [id, ef, value] of data) {
    db.run('INSERT INTO field_data (id, entry_field_id, value, created_at, updated_at) VALUES (?,?,?,?,?)', [id, ef, value, AT, AT]);
  }
  db.close();
  return { dbPath, dir };
}

function columnsOf(dbPath, table) {
  const db = new DatabaseSync(dbPath, { readOnly: true });
  const cols = db.prepare(`PRAGMA table_info(${table})`).all().map((r) => r.name);
  db.close();
  return cols;
}

test('v16：key 换哈希、label 即名称、parent 重映射、hint → 评论、值里引用跟着改', async () => {
  const { dbPath } = await makeV15Db();
  const { loadStore, entryStructures } = await import('../../src/core/store.ts');
  const store = await loadStore();

  const rows = entryStructures(store).get('e1') || [];
  assert.equal(rows.length, 5, '五行结构都在');
  const byId = new Map(rows.map((r) => [r.id, r]));
  const byLabel = new Map(rows.map((r) => [r.label, r]));

  // 1) 行 id 一字不改
  for (const id of ['ef_g', 'ef_n', 'ef_p', 'ef_d', 'ef_s']) assert.ok(byId.has(id), `行 ${id} 应保留原 id`);

  // 2) 字段行的 key 全部是哈希；source 是固定常量；容器 key 是结构标识（不改）。
  for (const r of rows) {
    if (r.kind === 'container') { assert.equal(r.key, 'basic', '容器 key 只是结构标识，不哈希'); continue; }
    assert.match(r.key, /^f_[0-9a-f]{16}$/, `字段 key 应为哈希: ${r.key}`);
  }
  assert.equal(byLabel.get('原始资料').key, SOURCE_KEY, '内置 source 用固定常量');
  const nameKey = byLabel.get('姓名').key;
  const phoneKey = byLabel.get('电话').key;
  const basicKey = byLabel.get('基本信息').key;
  assert.notEqual(nameKey, 'name');

  // 3) parent 跟着重映射
  assert.equal(byLabel.get('姓名').parent, basicKey);
  assert.equal(byLabel.get('电话').parent, basicKey);
  assert.equal(byLabel.get('基本信息').parent, null);

  // 4) spec：key 换新、label 保留、hint 消失
  const phone = byLabel.get('电话');
  assert.equal(phone.spec.key, phoneKey);
  assert.equal(phone.spec.label, '电话');
  assert.equal('hint' in phone.spec, false, 'spec 里的 hint 应删除');

  // 5) hint → meta.comments[0]
  const comments = phone.meta.comments;
  assert.ok(Array.isArray(comments) && comments.length === 1);
  assert.equal(comments[0].text, '手机号码');
  assert.equal(byLabel.get('姓名').meta.comments, undefined, '没有 hint 的行不加评论');

  // 6) 值：键跟着新 key 走，内容不变
  assert.equal(store.entries[0].values[nameKey], '张三');
  assert.equal(store.entries[0].values[phoneKey], '13800000000');

  // 7) source 的 mapped 数组、debug 的 locator 换成新 key
  const src = store.entries[0].values[SOURCE_KEY];
  assert.deepEqual(src[0].mapped, [nameKey, phoneKey]);
  const ref = store.entries[0].values[byLabel.get('参考').key];
  assert.deepEqual(ref.refs, [`nx-sk://field/e1/${phoneKey}`]);

  // 8) hint 列消失
  assert.equal(columnsOf(dbPath, 'entry_fields').includes('hint'), false);
});

test('v16：重复跑幂等（已迁移的库不再变 key）', async () => {
  const { dbPath } = await makeV15Db();
  const { loadStore, entryStructures } = await import('../../src/core/store.ts');
  const first = await loadStore();
  const keys1 = (entryStructures(first).get('e1') || []).map((r) => r.key).sort();

  // 直接再跑一次 applyV16（模拟重复执行）：key 已经是哈希，不再重算。
  const db = openRaw(dbPath);
  const { applyV16 } = await import('../../src/core/db/migrations/v16-apply.ts');
  applyV16(db);
  db.close();
  const again = await loadStore();
  const keys2 = (entryStructures(again).get('e1') || []).map((r) => r.key).sort();
  assert.deepEqual(keys2, keys1, '第二次跑不能改 key');
});

test('v16：迁移计数写进 meta', async () => {
  const { dbPath } = await makeV15Db();
  await (await import('../../src/core/store.ts')).loadStore();
  const db = new DatabaseSync(dbPath, { readOnly: true });
  const meta = db.prepare("SELECT value FROM meta WHERE key = 'migrate_v16'").get();
  db.close();
  const counts = JSON.parse(String(meta.value));
  assert.equal(counts.rows, 5);
  assert.equal(counts.comments, 2, 'phone 与 source 各一条 hint');
  assert.equal(counts.valuesRewritten, 2, 'source 与 debug 各一条');
});
