// v15：条目模板删除后，「从现有条目复制结构」是新条目的唯一结构来源。
//
// 钉住三条产品约束：
//   · clone 只抄结构（kind/parent/sort/type/label/spec），不抄值；
//   · 源条目的结构与值一行不动；
//   · 克隆出的条目独立演化（后续改源不影响它）。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { useTempHome } from '../helpers.mjs';

await useTempHome();

const service = await import('../../src/modules/entries/service.ts');

const shapeOf = (structure) => structure.map((n) => ({
  key: n.key, kind: n.kind, type: n.type, parent: n.parent, sort: n.sort,
}));

test('entry add --from：只复制结构，不复制值；源条目不动', async () => {
  const src = await service.addEntry({ title: '结构源', set: { a: 'A', b: 'B' } });
  await service.addEntryBlock(src.id, { key: 'body', type: 'md', label: '正文', value: '源正文', parent: null });
  await service.addEntryBlock(src.id, { key: 'box', kind: 'container', layout: 'stack', title: '小节', parent: null });

  const before = await service.getEntry(src.id);
  const cloned = await service.addEntry({ from: src.id, title: '结构副本', 'view-mode': 'doc' });
  const after = await service.getEntry(cloned.id);
  const srcAgain = await service.getEntry(src.id);

  assert.equal(after.viewMode, 'doc', 'clone 应保留创建时指定的呈现方式');
  assert.equal(cloned.clonedFrom, src.id, '返回值要报出复制来源');
  assert.deepEqual(shapeOf(after.structure), shapeOf(before.structure), '结构树（kind/parent/sort）必须一致');
  assert.deepEqual(Object.values(after.values).filter((v) => v !== null && v !== ''), [], 'clone 不应带任何值');
  assert.equal(after.values.a, null, 'a 应为空');
  assert.equal(after.values.body, null, 'body 应为空');
  assert.deepEqual(srcAgain.values, before.values, '源条目的值不能被 clone 改动');
  assert.deepEqual(shapeOf(srcAgain.structure), shapeOf(before.structure), '源条目的结构不能被 clone 改动');
});

test('clone 时可以同时写初值：结构来自源，值只落在副本', async () => {
  const src = await service.addEntry({ title: '带值源', set: { a: 'A', b: 'B' } });
  const copy = await service.addEntry({ from: src.id, title: '带值副本', set: { a: 'X' } });
  const got = await service.getEntry(copy.id);
  assert.equal(got.values.a, 'X', 'clone 同时 --set 的初值应生效');
  assert.equal(got.values.b, null, '没给初值的字段应保持空');
  assert.equal((await service.getEntry(src.id)).values.a, 'A', '源值不能被 clone 改');
});

test('空块转换只允许不需要额外配置的标量类型', async () => {
  const e = await service.addEntry({ title: '转换源' });
  await service.addEntryBlock(e.id, { key: 'x', type: 'text', label: 'X' });
  await assert.rejects(
    () => service.setEntryBlock(e.id, { key: 'x', type: 'table' }),
    /暂不支持把空块转成 table/,
  );
  const ok = await service.setEntryBlock(e.id, { key: 'x', type: 'md' });
  assert.equal(ok.structure.find((n) => n.key === 'x')?.type, 'md');
});

test('clone 后各自演化：改源条目的块不影响副本', async () => {
  const src = await service.addEntry({ title: '演化源', set: { a: '1' } });
  const clone = await service.addEntry({ from: src.id, title: '演化副本' });

  await service.addEntryBlock(src.id, { key: 'extra', type: 'text', label: '新增', parent: null });

  const srcNow = await service.getEntry(src.id);
  const cloneNow = await service.getEntry(clone.id);
  assert.ok(srcNow.structure.some((n) => n.key === 'extra'), '源条目应拿到新块');
  assert.equal(cloneNow.structure.some((n) => n.key === 'extra'), false, '副本不能跟着源演化');
});