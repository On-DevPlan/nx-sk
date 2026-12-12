// schema v15：删除「条目模板」概念。
//
// 建一个 v14 库（两个模板 + 一条已有条目 + 值 + section 指针 + 模板相关设置），
// 升级到 v15 后断言：
//   · 非空白模板逐个变成条目：结构行一致、值全空；空白模板跳过；
//   · 已有条目的值与结构行原样不动；
//   · templates / template_fields / entries.template_id / entry_fields.template_field_id 消失；
//   · 模板相关设置键与 section 指针被清掉。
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

const SPEC = (o) => JSON.stringify(o);
const AT = '2026-12-01T00:00:00.000Z';

async function makeV14Db() {
  const dir = await freshHome('nx-sk-v15-');
  const dbPath = join(dir, 'nxsk.db');
  const db = openRaw(dbPath);
  migrate(db, { to: 14 });
  setMeta(db, 'store_kind', 'sqlite');
  setMeta(db, 'schema_version', '14');
  setMeta(db, 'rev', '3');
  setMeta(db, 'imported_from_json_at', AT);
  setMeta(db, 'created_by', 'nx-sk/test-v14');

  // 模板：t1（结构树：容器 g + 叶子 a/b/source）。v7 迁移已建好内置 __blank__。
  db.run(
    'INSERT INTO templates (id, title, description, "order", source, blank, title_field, title_label, tags, layout, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
    ['t1', '模板一', '说明一', 10, 'demo', 0, null, '名称', '["alpha"]', 'null', AT, AT],
  );
  const tf = [
    ['g', '基本', 'container', SPEC({ layout: 'stack', title: '基本' }), null, 0],
    ['a', 'A', 'text', SPEC({ key: 'a', label: 'A', type: 'text' }), null, 1],
    ['b', 'B', 'text', SPEC({ key: 'b', label: 'B', type: 'text' }), 'g', 2],
    ['source', '原始资料', 'source', SPEC({ key: 'source', label: '原始资料', type: 'source' }), null, 3],
  ];
  for (const [key, label, type, spec, parent, sort] of tf) {
    db.run(
      'INSERT INTO template_fields (template_id, key, label, type, fill, hint, sensitive, sort, spec, kind, parent) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
      ['t1', key, label, type, 'normal', '', key === 'b' ? 1 : 0, sort, spec, type === 'container' ? 'container' : 'field', parent],
    );
  }

  // 已有条目 e_old：一行结构 + 一个值，升级后必须原样保留。
  db.run(
    'INSERT INTO entries (id, template_id, title, description, ext, tags, view_mode, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)',
    ['e_old', 't1', '老条目', '老说明', 'null', '[]', 'doc', AT, AT],
  );
  db.run('INSERT INTO folders (entry_id, parent_id, sort, created_at) VALUES (?,?,?,?)', ['e_old', null, 0, AT]);
  // 已有一条与模板同名的条目：转换时必须改名，否则标题定位二义。
  db.run(
    'INSERT INTO entries (id, template_id, title, description, ext, tags, view_mode, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)',
    ['e_same', 't1', '模板一', '', 'null', '[]', 'card', AT, AT],
  );
  db.run('INSERT INTO folders (entry_id, parent_id, sort, created_at) VALUES (?,?,?,?)', ['e_same', null, 1, AT]);
  db.run(
    'INSERT INTO entry_fields (id, entry_id, template_field_id, key, label, type, hint, spec, fill, position, meta, kind, parent, sort) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
    ['ef_old', 'e_old', 't1:a', 'a', 'A', 'text', '', SPEC({ key: 'a', label: 'A', type: 'text' }), null, 0, '{}', 'field', null, 0],
  );
  db.run(
    'INSERT INTO field_data (id, entry_field_id, value, created_at, updated_at) VALUES (?,?,?,?,?)',
    ['d_old', 'ef_old', JSON.stringify('保留值'), AT, AT],
  );

  // 设置里的模板键 + 一条无关键。
  db.run('INSERT INTO settings (key, value, updated_at) VALUES (?,?,?)', ['defaultTemplate', '"t1"', AT]);
  db.run('INSERT INTO settings (key, value, updated_at) VALUES (?,?,?)', ['navGroups', '[{"title":"x"}]', AT]);
  db.run('INSERT INTO settings (key, value, updated_at) VALUES (?,?,?)', ['autoSaveFields', 'true', AT]);

  // 指向模板的 section 指针（应被物理删除）。
  db.run(
    'INSERT INTO attachments (id, kind, name, target_kind, target_key, created_at, updated_at) VALUES (?,?,?,?,?,?,?)',
    ['att_section_x', 'section', 't1', 'section', 't1', AT, AT],
  );
  db.close();
  return { dbPath, dir };
}

function columnsOf(dbPath, table) {
  const db = new DatabaseSync(dbPath, { readOnly: true });
  const cols = db.prepare(`PRAGMA table_info(${table})`).all().map((r) => r.name);
  db.close();
  return cols;
}

test('v15：非空白模板转成条目（结构一致、值全空），已有条目不动', async () => {
  const { dbPath } = await makeV14Db();
  const { loadStore, entryStructures } = await import('../../src/core/store.ts');
  const store = await loadStore();

  // 模板表概念消失。
  const probe = new DatabaseSync(dbPath, { readOnly: true });
  const tables = probe.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((r) => r.name);
  probe.close();
  assert.equal(tables.includes('templates'), false, 'templates 表应删除');
  assert.equal(tables.includes('template_fields'), false, 'template_fields 表应删除');
  assert.equal(columnsOf(dbPath, 'entries').includes('template_id'), false, 'entries.template_id 应删除');
  assert.equal(columnsOf(dbPath, 'entry_fields').includes('template_field_id'), false, 'entry_fields.template_field_id 应删除');

  // 模板一 → 一个条目（与已有条目重名时改名）。
  const converted = store.entries.find((e) => e.id === 'e_tpl_t1');
  assert.ok(converted, '非空白模板应转成条目');
  assert.equal(converted.id, 'e_tpl_t1');
  assert.equal(converted.title, '模板一（模板）', '与已有条目重名时应加后缀');
  assert.equal(store.entries.filter((e) => e.title === '模板一').length, 1, '标题仍应唯一');
  assert.equal(converted.desc, '说明一');
  assert.deepEqual(converted.tags, ['alpha']);
  assert.equal(converted.viewMode, 'card');
  assert.deepEqual(converted.values, {}, '转换出的条目不应有任何值');

  const rows = entryStructures(store).get(converted.id) || [];
  // 迁移一路跑到 v16：字段 key 已是系统哈希，按**名称**认行（容器 key 仍是结构标识）。
  // 模板里容器行的名称是「基本」（label 与 props.title 同值）。
  const byLabel = new Map(rows.map((r) => [String(r.label), r]));
  assert.deepEqual([...byLabel.keys()].sort(), ['A', 'B', '基本', '原始资料'].sort());
  assert.equal(byLabel.get('基本').kind, 'container');
  assert.equal(byLabel.get('B').parent, byLabel.get('基本').key);
  assert.equal(byLabel.get('A').spec.label, 'A');
  assert.equal(byLabel.get('B').spec.sensitive, true, '模板行的 sensitive 列必须并进 spec');
  assert.equal(rows.every((r) => r.meta.detached === undefined), true);

  // 空白模板不转。
  assert.equal(store.entries.some((e) => e.title === '无模板'), false, '空白模板应跳过');

  // 已有条目原样保留。
  const old = store.entries.find((e) => e.id === 'e_old');
  assert.ok(old);
  assert.equal(old.title, '老条目');
  assert.equal(old.desc, '老说明');
  assert.equal(old.viewMode, 'doc', 'view_mode 原样保留');
  // 值按 v16 的哈希 key 读；旧 key 'a' 已换掉，值仍挂在同一行（行 id 不改）。
  const oldRows = entryStructures(store).get('e_old') || [];
  assert.equal(oldRows.length, 1);
  const oldRow = oldRows[0];
  assert.match(oldRow.key, /^f_[0-9a-f]{16}$/, 'v16：字段 key 已是哈希');
  assert.equal(old.values[oldRow.key], '保留值');

  // 模板相关设置键被清掉，无关键保留。
  assert.equal('defaultTemplate' in store.settings, false);
  assert.equal('navGroups' in store.settings, false);
  assert.equal(store.settings.autoSaveFields, true);
});

test('v15：复用 v7 时代的同名 folder 条目，不再复制出一条同名条目', async () => {
  const { dbPath } = await makeV14Db();
  const db = openRaw(dbPath);
  // 本用例只关心 v7 folder，去掉「同名去重」用例用的 e_same。
  db.run("DELETE FROM folders WHERE entry_id = 'e_same'");
  db.run("DELETE FROM entries WHERE id = 'e_same'");
  // 模拟 v7 的产物：模板标题有一个 root folder 条目，旧条目挂在它下面。
  db.run(
    'INSERT INTO entries (id, template_id, title, description, ext, tags, view_mode, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)',
    ['e_folder', '__blank__', '模板一', '', 'null', '[]', 'card', AT, AT],
  );
  db.run('INSERT INTO folders (entry_id, parent_id, sort, created_at) VALUES (?,?,?,?)', ['e_folder', null, 0, AT]);
  db.run('UPDATE folders SET parent_id = ? WHERE entry_id = ?', ['e_folder', 'e_old']);
  db.close();

  const { loadStore, entryStructures } = await import('../../src/core/store.ts');
  const store = await loadStore();
  const sameTitle = store.entries.filter((e) => e.title === '模板一');
  assert.equal(sameTitle.length, 1, `模板标题应只有一条条目，实际 ${sameTitle.map((e) => e.id).join(', ')}`);
  const converted = sameTitle[0];
  assert.equal(converted.id, 'e_folder', '应复用 v7 的 folder 条目，而不是新建 e_tpl_t1');
  assert.equal(converted.desc, '说明一', '模板说明应写进复用的条目');
  const rows = entryStructures(store).get('e_folder') || [];
  assert.ok(rows.some((r) => r.label === 'A'), '模板结构应写进复用的条目');
  assert.equal(store.entries.find((e) => e.id === 'e_old')?.parent, 'e_folder', '旧条目应仍挂在它下面');
});

test('v15：模板条目被移到别的 folder 时，不污染那个 folder', async () => {
  const { dbPath } = await makeV14Db();
  const db = openRaw(dbPath);
  db.run("DELETE FROM folders WHERE entry_id = 'e_same'");
  db.run("DELETE FROM entries WHERE id = 'e_same'");
  // 用户把 template_id=t1 的条目移到了无关的 root folder「工作资料」。
  db.run(
    'INSERT INTO entries (id, template_id, title, description, ext, tags, view_mode, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)',
    ['e_other', '__blank__', '工作资料', '我的真实目录', 'null', '[]', 'card', AT, AT],
  );
  db.run('INSERT INTO folders (entry_id, parent_id, sort, created_at) VALUES (?,?,?,?)', ['e_other', null, 20, AT]);
  db.run('UPDATE folders SET parent_id = ? WHERE entry_id = ?', ['e_other', 'e_old']);
  db.close();

  const { loadStore, entryStructures } = await import('../../src/core/store.ts');
  const store = await loadStore();
  const other = store.entries.find((e) => e.id === 'e_other');
  assert.equal(other?.desc, '我的真实目录', '无关 folder 的说明不能被改');
  const otherRows = entryStructures(store).get('e_other') || [];
  assert.equal(otherRows.some((r) => r.label === 'A'), false, '无关 folder 不能拿到模板结构');
  assert.equal(store.entries.find((e) => e.id === 'e_old')?.parent, 'e_other', '用户移动后的目录关系应保留');
  assert.ok(store.entries.some((e) => e.id === 'e_tpl_t1'), '没有可复用 folder 时应新建转换条目');
});

test('v15：升级前留一份库快照（migrate/<ts>-pre-v14-to-v15.db）', async () => {
  const { dir } = await makeV14Db();
  await (await import('../../src/core/store.ts')).loadStore();
  const { readdir } = await import('node:fs/promises');
  const snaps = await readdir(join(dir, 'migrate'));
  // 快照名按「库的实际版本 → 当前版本」生成；本库从 v14 起，所以一定含 pre-v14-to-。
  assert.ok(snaps.some((f) => f.includes('pre-v14-to-')), `缺少升级前快照: ${snaps.join(', ')}`);
});

test('v15：section 指针删除，迁移计数写进 meta', async () => {
  const { dbPath } = await makeV14Db();
  await (await import('../../src/core/store.ts')).loadStore();
  const db = new DatabaseSync(dbPath, { readOnly: true });
  const sections = db.prepare("SELECT COUNT(*) AS n FROM attachments WHERE kind = 'section'").get();
  const meta = db.prepare("SELECT value FROM meta WHERE key = 'migrate_v15'").get();
  db.close();
  assert.equal(Number(sections.n), 0, 'section 指针应被删除');
  const counts = JSON.parse(String(meta.value));
  assert.equal(counts.templates, 1);
  assert.equal(counts.converted, 1);
  assert.ok(counts.structureRows >= 4, `结构行至少 4，实际 ${counts.structureRows}`);
});