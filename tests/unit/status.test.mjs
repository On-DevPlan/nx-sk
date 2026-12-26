// status 库概览 + entryScopeLimit + desc（默认条目已整体退役，任务 #183）。
//
// 钉住四件事：
//   ① 默认设置里没有 defaultEntry；命令一律显式带条目定位，省略 <ref> 直接报错
//      （不会猜一个条目替你改）；
//   ② status 的条目按**广度优先**截断（先带全根层条目，再往子条目走），
//      且「共 N 条 / 本次 M 条」的口径来自设置而不是硬编码；
//   ③ desc 是条目属性（entries.description），不是字段——写进去、读出来、被 status 带出去。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { useTempHome } from '../helpers.mjs';

await useTempHome('nx-sk-status-');

const store = await import('../../src/core/store.ts');
const entries = await import('../../src/modules/entries/service.ts');
const settings = await import('../../src/modules/settings/service.ts');
const system = await import('../../src/modules/system/service.ts');
const { scopeLimitOf } = await import('../../src/core/status-context.ts');

const root = await entries.addEntry({ title: '工作', desc: '长期工作的根' });
const a = await entries.addEntry({ title: '子A', parent: root.id, desc: '子条目 A' });
const b = await entries.addEntry({ title: '子B', parent: root.id, desc: '子条目 B' });
const c = await entries.addEntry({ title: '孙C', parent: a.id, desc: '孙条目 C' });

test('默认设置：没有 defaultEntry、entryScopeLimit = 5；老 store 读一次自动退役 defaultEntry', async () => {
  const defs = store.defaultSettings();
  assert.equal('defaultEntry' in defs, false, '默认设置不再有 defaultEntry');
  assert.equal(defs.entryScopeLimit, 5);
  const s = await store.loadStore();
  assert.equal('defaultEntry' in s.settings, false);
  assert.equal(s.settings.entryScopeLimit, 5);
  assert.equal(scopeLimitOf(s), 5);
  const { normalize } = await import('../../src/core/store-shape.ts');
  const legacy = normalize({ settings: { defaultEntry: root.id, entryScopeLimit: 5 } });
  assert.equal('defaultEntry' in legacy.settings, false, '老库里的 defaultEntry 读时退役');
  await assert.rejects(
    settings.updateSettings({ set: { defaultEntry: root.id } }),
    (e) => e.code === 'NOT_FOUND' && /未知设置项/.test(e.message),
    'setting set defaultEntry 不再被接受',
  );
});

test('desc 往返：add / load / get / update / 清空，且不进字段（完整度与 values 都不受影响）', async () => {
  const s = await store.loadStore();
  const row = s.entries.find((e) => e.id === root.id);
  assert.equal(row.desc, '长期工作的根', 'desc 落在 entries.description');

  const got = await entries.getEntry(root.id);
  assert.equal(got.desc, '长期工作的根');
  assert.equal(got.values.desc, undefined, 'desc 不是字段值');
  assert.equal(got.completeness.total, 0, 'desc 不进完整度');

  const upd = await entries.updateEntry(root.id, { desc: '改过的说明' });
  assert.equal(upd.desc, '改过的说明');
  assert.equal((await entries.getEntry(root.id)).desc, '改过的说明');

  await entries.updateEntry(root.id, { desc: '' });
  assert.equal((await entries.getEntry(root.id)).desc, '', '空串 = 清空');

  const list = await entries.listEntries({});
  const item = list.entries.find((e) => e.id === root.id);
  assert.ok(item && 'desc' in item, 'entry list 也要带 desc');
});

test('entryScopeLimit：1–50，CLI 字符串写法也认', async () => {
  const r = await settings.updateSettings({ key: 'entryScopeLimit', value: '3' });
  assert.equal(r.set.entryScopeLimit, 3);
  await assert.rejects(
    settings.updateSettings({ set: { entryScopeLimit: 0 } }),
    (e) => e.code === 'INVALID_INPUT',
  );
  await assert.rejects(
    settings.updateSettings({ set: { entryScopeLimit: 51 } }),
    (e) => e.code === 'INVALID_INPUT',
  );
  const s = await store.loadStore();
  assert.equal(scopeLimitOf(s), 3);
  assert.equal(scopeLimitOf(s, 1), 1, '单次 --limit 覆盖设置');
  assert.equal(scopeLimitOf(s, 999), 50, '覆盖值也夹在上限内');
});

test('status 库概览：全库条目广度优先，按设置截断并说明还剩多少；没有默认条目', async () => {
  const st = await system.statusInfo();
  assert.equal(st.status, 'ok');
  assert.equal('defaultEntry' in st, false, 'status 返回里不再有 defaultEntry');
  assert.equal(st.scope.limit, 3);
  assert.equal(st.scope.count, 3);
  assert.equal(st.scope.total, 4, '全库 4 条');
  assert.equal(st.scope.truncated, true);
  assert.deepEqual(st.entries.map((e) => e.id), [root.id, a.id, b.id], '广度优先：根层 → 子条目 → 孙条目');
  assert.deepEqual(st.entries.map((e) => e.depth), [0, 1, 1]);
  assert.equal('isDefault' in st.entries[0], false, '条目上不再有默认标记');

  // 提示词就是交付正文：条目列表、截断说明、条数上限、显式条目纪律都要在里面
  assert.match(st.prompt, /工作/);
  assert.match(st.prompt, /最多 3 条/);
  assert.match(st.prompt, /还有 1 条没带出来/);
  assert.match(st.prompt, /省略 <ref> 会直接报错/);
  assert.equal(/defaultEntry/.test(st.prompt), false, '提示词不再教 defaultEntry');

  const wider = await system.statusInfo({ limit: 10 });
  assert.equal(wider.scope.count, 4);
  assert.equal(wider.scope.truncated, false);
  assert.ok(wider.entries.some((e) => e.id === c.id), '放大上限后孙条目也进来');
});

test('省略 <ref> 一律报「缺少条目定位」：不会回落成任何条目', async () => {
  await assert.rejects(
    () => entries.getEntry(undefined),
    (e) => e.code === 'INVALID_INPUT' && /缺少条目定位/.test(e.message),
  );
  await assert.rejects(
    () => entries.updateEntry(undefined, { desc: '不该写进去' }),
    (e) => e.code === 'INVALID_INPUT' && /缺少条目定位/.test(e.message),
  );
  await assert.rejects(
    () => entries.removeEntry(undefined),
    (e) => e.code === 'INVALID_INPUT' && /缺少条目定位/.test(e.message),
  );
  assert.equal((await entries.getEntry(root.id)).desc, '', '省略 ref 的 update 不能改到任何条目');
  const s = await store.loadStore();
  assert.ok(s.entries.some((e) => e.id === root.id), '条目都还在');
});
