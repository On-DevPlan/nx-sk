// 乐观加块的纯投影（任务 #217）：新块不等服务端确认就叠在确认结构上，
// 顺序 / 值 / 随行 set 都要与最终落库一致。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { genFieldKey, mergePendingAdds, mergeStructure } from '../../src/web/frontend/pages/entries/optimisticBlocks.ts';

const row = (key, sort, parent = null, depth = 0) => ({
  key, kind: 'field', type: 'text', label: key, parent, sort, depth,
});
const def = (key, docStyle = 'p') => ({ key, label: key, type: 'text', docStyle });
const baseEntry = (structure) => ({
  id: 'e1', title: 't', desc: '', tags: [], values: {}, structure,
  entryFields: structure.map((r) => def(r.key)), fields: [], groups: [], mask: false, files: {},
  fieldTypes: {}, entrylistFields: {}, tables: {}, completeness: {}, missing: [], excluded: [],
  createdAt: null, updatedAt: null,
});
const pending = (key, anchor, parent = null) => ({
  key, parent, anchor, row: { ...row(key, 0), parent }, def: def(key), hasValue: false,
});

test('genFieldKey：系统哈希形态 f_ + 16 位十六进制且不重复', () => {
  const a = genFieldKey();
  const b = genFieldKey();
  assert.match(a, /^f_[0-9a-f]{16}$/);
  assert.notEqual(a, b);
});

test('mergeStructure：锚点后插入 / 末尾追加 / 连发链式锚点，顺序与 sort 单调', () => {
  const base = [row('a', 0), row('b', 1)];
  // 在 a 之后连插两块（后一块锚在前一块上）：a, x, y, b
  const merged = mergeStructure(base, [pending('x', 'a'), pending('y', 'x')]);
  assert.deepEqual(merged.map((r) => r.key), ['a', 'x', 'y', 'b']);
  const aSort = merged.find((r) => r.key === 'a').sort;
  const xSort = merged.find((r) => r.key === 'x').sort;
  const ySort = merged.find((r) => r.key === 'y').sort;
  const bSort = merged.find((r) => r.key === 'b').sort;
  assert.ok(aSort < xSort && xSort < ySort && ySort < bSort, `sort 应单调：${[aSort, xSort, ySort, bSort]}`);
  // 锚点为空 = 末尾追加
  const tail = mergeStructure(base, [pending('z', null)]);
  assert.deepEqual(tail.map((r) => r.key), ['a', 'b', 'z']);
  // 不修改传入的 base 行对象
  assert.equal(base[0].sort, 0);
});

test('mergeStructure：锚点带子块时插在锚点子树之后（文档拍平顺序）', () => {
  const base = [
    row('g', 0, null, 0),
    row('c1', 0, 'g', 1),
    row('c2', 1, 'g', 1),
    row('after', 1, null, 0),
  ];
  const merged = mergeStructure(base, [pending('n', 'c2', 'g')]);
  assert.deepEqual(merged.map((r) => r.key), ['g', 'c1', 'c2', 'n', 'after']);
  assert.equal(merged.find((r) => r.key === 'n').depth, 1);
  assert.equal(merged.find((r) => r.key === 'n').parent, 'g');
});

test('mergePendingAdds：新块字段定义、初值、随行 set 都叠上去；不改原条目', () => {
  const entry = baseEntry([row('a', 0), row('b', 1)]);
  const p = {
    ...pending('x', 'a'),
    value: '右半句',
    hasValue: true,
    set: { a: '左半句' },
  };
  const out = mergePendingAdds(entry, [p]);
  assert.deepEqual(out.structure.map((r) => r.key), ['a', 'x', 'b']);
  assert.deepEqual(out.entryFields.map((f) => f.key), ['a', 'b', 'x']);
  assert.equal(out.values.x, '右半句');
  assert.equal(out.values.a, '左半句');
  assert.equal(out.values.b, undefined);
  // 原条目对象不被改动
  assert.deepEqual(entry.structure.map((r) => r.key), ['a', 'b']);
  assert.equal(entry.values.a, undefined);
  // 没有待确认块时原样返回（引用不变，memo 不退化）
  assert.equal(mergePendingAdds(entry, []), entry);
});
