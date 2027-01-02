// #99：命名空间从「唯一归属」改成「多空间成员」的服务层回归。
//
// 钉住的产品约束：
//   · 同一条条目可以同时属于多个空间（默认空间恒含）；
//   · 默认空间是**隐式全集**：计数 = 全部条目，列它 = 全部条目；
//   · 自定义空间的计数 = 它的成员数；
//   · 删空间 ≠ 删条目：条目还在，仍在默认空间可见；
//   · 默认空间不可重命名 / 不可删除 / 条目不可移出默认空间；
//   · v20 的旧参数（唯一归属）必须**明确报错**，不能静默失效。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { useTempHome } from '../helpers.mjs';

await useTempHome();

const service = await import('../../src/modules/entries/service.ts');

/** 建一条只带标题的条目。 */
const mkEntry = (title) => service.addEntry({ title });

/** 建一个自定义空间（每个用例用独立名字，互不干扰）。 */
async function mkSpace(name) {
  const created = await service.addNamespace({ name });
  const list = await service.listNamespaces();
  return list.namespaces.find((n) => n.id === created.id);
}

test('默认空间是隐式全集：计数 = 全部条目，列它 = 全部条目', async () => {
  await mkEntry('甲');
  await mkEntry('乙');
  const ns = await service.listNamespaces();
  const dflt = ns.namespaces.find((n) => n.id === 'ns_default');
  const all = await service.listEntries({});
  assert.equal(dflt.count, all.total, '默认空间收纳全部条目');
  const viaDefault = await service.listEntries({ namespace: 'ns_default' });
  assert.equal(viaDefault.count, all.total, '按默认空间过滤 = 不筛（全集视图）');
});

test('同一条条目可以同时属于多个空间', async () => {
  const space = await mkSpace('资料甲');
  const e = await mkEntry('丙');
  await service.updateEntry(e.id, { 'add-namespace': [space.id] });
  await service.updateEntry(e.id, { 'add-namespace': ['ns_default'] });
  const got = await service.getEntry(e.id);
  assert.deepEqual(got.namespaceIds, ['ns_default', space.id], '成员列表 = 默认空间 + 自定义空间');
  const after = await service.listNamespaces();
  const dflt = after.namespaces.find((n) => n.id === 'ns_default');
  const custom = after.namespaces.find((n) => n.id === space.id);
  const all = await service.listEntries({});
  assert.equal(dflt.count, all.total, '默认空间仍是全集');
  assert.equal(custom.count, 1, '自定义空间数自己的成员');
  const inA = await service.listEntries({ namespace: space.id });
  assert.equal(inA.count, 1, '按自定义空间列 = 它的成员');
});

test('移出成员：只掉那个身份，条目本身不消失', async () => {
  const space = await mkSpace('资料乙');
  const e = await mkEntry('丁');
  await service.updateEntry(e.id, { 'add-namespace': [space.id] });
  await service.updateEntry(e.id, { 'remove-namespace': [space.id] });
  const got = await service.getEntry(e.id);
  assert.deepEqual(got.namespaceIds, ['ns_default'], '移出后只剩默认空间');
  const inA = await service.listEntries({ namespace: space.id });
  assert.equal(inA.count, 0, '该空间不再有这个成员');
  const all = await service.listEntries({});
  assert.ok(all.entries.some((x) => x.id === e.id), '条目还在（默认空间 = 全集）');
});

test('删空间 ≠ 删条目：条目回到默认空间，一条都不少', async () => {
  const space = await mkSpace('资料丙');
  const e = await mkEntry('戊');
  await service.updateEntry(e.id, { 'add-namespace': [space.id] });
  const before = await service.listEntries({});
  const removed = await service.removeNamespace(space.id);
  assert.equal(removed.removed.members, 1, '被删空间的成员数要报出来');
  const after = await service.listEntries({});
  assert.equal(after.count, before.count, '删空间不许带走条目');
  const got = await service.getEntry(e.id);
  assert.deepEqual(got.namespaceIds, ['ns_default'], '条目回到默认空间');
  const list = await service.listNamespaces();
  assert.equal(list.namespaces.find((n) => n.id === 'ns_default').count, after.total, '默认空间仍是全集');
});

test('默认空间受保护：不可删、不可改名，条目也不可移出它', async () => {
  await assert.rejects(() => service.removeNamespace('ns_default'), /默认.*不可删除/);
  await assert.rejects(() => service.updateNamespace('ns_default', { name: '改名' }), /默认.*不可重命名/);
  const e = await mkEntry('己');
  await assert.rejects(
    () => service.updateEntry(e.id, { 'remove-namespace': ['ns_default'] }),
    /默认空间收纳全部条目/,
  );
});

test('v20 的旧参数不静默失效：明确报错并给新参数名', async () => {
  const e = await mkEntry('庚');
  await assert.rejects(() => service.updateEntry(e.id, { namespace: 'ns_default' }), /--add-namespace|--remove-namespace/);
  await assert.rejects(() => service.addEntry({ title: '辛', namespace: 'ns_default' }), /--namespaces/);
  await assert.rejects(() => service.addNamespace({ name: '新空间', 'move-entries': [e.id] }), /--add-entries/);
});

test('新建条目可以一次加入多个空间（默认空间恒含）', async () => {
  const a = await mkSpace('资料丁');
  const b = await mkSpace('资料戊');
  const e = await service.addEntry({ title: '壬', namespaces: [a.id, b.id] });
  const got = await service.getEntry(e.id);
  assert.deepEqual(got.namespaceIds, ['ns_default', a.id, b.id]);
  const list = await service.listNamespaces();
  assert.equal(list.namespaces.find((n) => n.id === a.id).count, 1);
  assert.equal(list.namespaces.find((n) => n.id === b.id).count, 1, '一条条目可同时算进多个空间');
});
