// 任务 #129：v11 退役的 ext 系统字段（旧版「条目扩展」）不该再出现在读出口。
//
// 背景：v11 只删了 key='ext' 的 ext 行，v16 又把遗留旧 key 重命名成 f_<hash>，
// 于是部分条目还留着 type='ext' 的「条目扩展」行（多数带 meta.detached=1）。
// 读侧把它们收进 detachedFields，面板的「已从本条目移除」管理条就常驻一个
// 永远恢复不回来（ext 不在 FIELD_TYPES 里）的僵尸字段。
//
// 钉住的口径：
//   · type='ext' 行（不论脱离与否）与只装它的 extGroup 容器，读出口一律看不见；
//   · 行与值仍在库里，全量重写不丢数据（读侧过滤，不做破坏性删除）；
//   · 克隆条目时不复制这些遗留行；其他正常字段的脱离/恢复照旧。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { useTempHome } from '../helpers.mjs';

await useTempHome('nx-sk-retired-ext-');

const service = await import('../../src/modules/entries/service.ts');
const { storePathInUse } = await import('../../src/core/store.ts');
const { openRaw } = await import('../../src/core/db/driver.ts');

const AT = '2026-12-21T00:00:00.000Z';
const EXT_LIVE_KEY = 'f_aaaaaaaaaaaaaaaa';
const EXT_DETACHED_KEY = 'f_bbbbbbbbbbbbbbbb';

function withDb(fn) {
  const db = openRaw(storePathInUse());
  try { return fn(db); } finally { db.close(); }
}

const insertRow = (db, row) => db.run(
  `INSERT INTO entry_fields (id, entry_id, key, label, type, spec, fill, position, meta, kind, parent, sort)
   VALUES (:id, :entry_id, :key, :label, :type, :spec, :fill, :position, :meta, :kind, :parent, :sort)`,
  {
    id: row.id, entry_id: row.entryId, key: row.key, label: row.label, type: row.type,
    spec: JSON.stringify(row.spec || {}), fill: row.fill ?? null, position: row.position ?? 90,
    meta: JSON.stringify(row.meta || {}), kind: row.kind || 'field',
    parent: row.parent ?? null, sort: row.sort ?? 0,
  },
);

/** 给条目种一批 v11/v16 遗留的 ext 系统行 + 值。 */
function seedLegacyExt(entryId) {
  withDb((db) => {
    insertRow(db, {
      id: `ef_group_${entryId}`, entryId, key: 'extGroup', label: '条目扩展', type: 'group',
      spec: { layout: 'stack', title: '条目扩展' }, kind: 'container', position: 90,
    });
    insertRow(db, {
      id: `ef_ext_live_${entryId}`, entryId, key: EXT_LIVE_KEY, label: '条目扩展', type: 'ext',
      spec: { key: EXT_LIVE_KEY, label: '条目扩展', type: 'ext', fill: 'avoid' },
      meta: { comments: [{ id: `c_${entryId}`, text: '系统字段：存本条目的版式与字段排序', at: AT }] },
      parent: 'extGroup', sort: 0,
    });
    db.run(
      'INSERT INTO field_data (id, entry_field_id, value, created_at, updated_at) VALUES (?,?,?,?,?)',
      [`d_ext_live_${entryId}`, `ef_ext_live_${entryId}`, JSON.stringify('旧版遗留值'), AT, AT],
    );
    insertRow(db, {
      id: `ef_ext_detached_${entryId}`, entryId, key: EXT_DETACHED_KEY, label: '条目扩展', type: 'ext',
      spec: { key: EXT_DETACHED_KEY, label: '条目扩展', type: 'ext', fill: 'avoid' },
      meta: { detached: 1 },
      position: 91, sort: 1,
    });
  });
}

test('退役 ext 行不再出现在结构树、字段定义与 detachedFields 里', async () => {
  const created = await service.addEntry({ title: '遗留条目', set: { 甲: 'A' } });
  // 造一个正常的脱离字段（用户主动移除的普通字段），它必须照常留在管理条里。
  const added = await service.addEntryBlock(created.id, { name: '乙', type: 'text', value: 'B' });
  await service.removeEntryBlock(created.id, { key: added.added.key });
  seedLegacyExt(created.id);

  const got = await service.getEntry(created.id);
  const labels = got.structure.map((n) => n.label || n.props?.title);
  assert.equal(labels.includes('条目扩展'), false, '结构树不应出现退役的「条目扩展」');
  assert.equal(got.entryFields.some((f) => f.type === 'ext' || f.label === '条目扩展'), false, '字段定义不应含 ext');
  assert.equal(got.groups.some((g) => g.title === '条目扩展'), false, '空的 extGroup 容器一并隐藏');
  assert.deepEqual(got.detachedFields.map((f) => f.label), ['乙'], '管理条只列正常脱离的字段');
  assert.equal(Object.keys(got.values).some((k) => k === EXT_LIVE_KEY || k === EXT_DETACHED_KEY), false, 'values 不含退役字段');
  assert.equal(got.values[got.structure.find((n) => n.label === '甲').key], 'A', '正常字段值不受影响');
});

test('读侧过滤不丢数据：全量重写后 ext 行与它的值仍在库里；克隆不复制它', async () => {
  const created = await service.addEntry({ title: '保真源', set: { 甲: 'A' } });
  seedLegacyExt(created.id);

  await service.updateEntry(created.id, { title: '保真源（改名）' });
  withDb((db) => {
    const rows = db.all('SELECT key, type, parent FROM entry_fields WHERE entry_id = ? ORDER BY key', [created.id]);
    assert.ok(rows.some((r) => r.type === 'ext' && r.key === EXT_LIVE_KEY), '隐藏的 ext 行仍留在库里');
    const val = db.get('SELECT value FROM field_data WHERE entry_field_id = ?', [`ef_ext_live_${created.id}`]);
    assert.equal(JSON.parse(val.value), '旧版遗留值', '隐藏字段的值在全量重写后原样保留（未静默删除）');
  });

  const copy = await service.addEntry({ from: created.id, title: '保真副本' });
  const copyRows = withDb((db) => db.all('SELECT key, label, type FROM entry_fields WHERE entry_id = ?', [copy.id]));
  assert.equal(copyRows.some((r) => r.type === 'ext' || r.key === 'extGroup' || r.label === '条目扩展'), false, '克隆不应复制退役 ext 行');
  const copyGot = await service.getEntry(copy.id);
  assert.equal(copyGot.detachedFields.length, 0);
});

test('extGroup 容器若还挂着正常字段则保留，不把用户字段一起藏掉', async () => {
  const created = await service.addEntry({ title: '带正常子块', set: { 丙: 'C' } });
  withDb((db) => {
    insertRow(db, {
      id: `ef_group2_${created.id}`, entryId: created.id, key: 'extGroup', label: '条目扩展', type: 'group',
      spec: { layout: 'stack', title: '条目扩展' }, kind: 'container', position: 90,
    });
    db.run("UPDATE entry_fields SET parent = 'extGroup' WHERE entry_id = ? AND label = '丙'", [created.id]);
  });
  const got = await service.getEntry(created.id);
  assert.ok(got.structure.some((n) => n.label === '丙'), '正常字段仍可见');
  assert.ok(got.groups.some((g) => g.title === '条目扩展'), '有正常子块的容器不能藏');
});
