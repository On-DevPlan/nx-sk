// 表格视图引擎（shared/fields/table/view.ts）与 core 视图配置透传的单测（任务 #208 / L1）。
import assert from 'node:assert/strict';
import { test } from 'node:test';

const T = await import('../../src/shared/fields/table/index.ts');
const { normalizeTable } = await import('../../src/core/fields/table/index.ts');

const COLS = [
  { key: 'name', label: '名称', type: 'text' },
  { key: 'qty', label: '数量', type: 'number' },
  { key: 'done', label: '完成', type: 'bool' },
  { key: 'state', label: '状态', type: 'select', options: ['未开始', '进行中', '已完成'] },
  { key: 'due', label: '截止', type: 'date' },
  { key: 'tags', label: '标签', type: 'tags' },
  { key: 'total', label: '小计', type: 'number', formula: 'qty * 2' },
];
const ROWS = [
  { name: '甲', qty: 2, done: true, state: '进行中', due: '2026-03-01', tags: ['a', 'b'] },
  { name: '乙', qty: 10, done: false, state: '未开始', due: '2026-01-15', tags: ['b'] },
  { name: '丙', qty: null, done: false, state: '已完成', due: '2026-06-20', tags: [] },
  { name: '丁', qty: 5, done: true, state: '', due: '2026-02-01', tags: ['c'] },
];

function table(rows = ROWS) {
  return T.computeTable({ columns: COLS }, { columns: COLS, rows, summary: undefined });
}

function view(patch = {}) {
  return { ...T.defaultView(COLS), ...patch };
}

test('normalizeViews：旧值没有 views → 补一个默认视图；非法项降级 / 丢弃', () => {
  const v = T.normalizeViews(undefined, COLS);
  assert.equal(v.length, 1);
  assert.equal(v[0].id, 'v1');
  assert.equal(v[0].type, 'grid');
  assert.equal(v[0].rowHeight, 'short', '#214 默认行高=低（32px）');
  assert.deepEqual(v[0].hiddenFields, []);
  assert.deepEqual(v[0].sorts, []);
  assert.equal(v[0].group, '');
  assert.equal(v[0].groupDir, 'asc', '#214 分组方向默认选项顺序');
  assert.equal(v[0].autoSort, true, '#214 自动排序默认开');

  const n = T.normalizeViews([{
    id: 'a', name: 'A', type: 'kanban',
    filter: { logic: 'or', conditions: [
      { field: 'qty', op: 'gt', value: '3' },
      { field: 'nope', op: 'gt', value: 1 },
      { field: 'name', op: 'badop', value: 'x' },
    ] },
    sorts: [{ field: 'qty', dir: 'desc' }, { field: 'qty', dir: 'asc' }, { field: 'nope', dir: 'asc' }],
    group: 'nope',
    hiddenFields: ['name', 'name', 'nope'],
    rowHeight: 'huge',
    colors: { state: { 已完成: 'blue', 进行中: 'purple-bad' }, nope: { x: 'red' } },
  }], COLS);
  assert.equal(n.length, 1);
  assert.equal(n[0].type, 'grid');
  assert.equal(n[0].filter.logic, 'or');
  assert.deepEqual(n[0].filter.conditions, [{ field: 'qty', op: 'gt', value: '3' }]);
  assert.deepEqual(n[0].sorts, [{ field: 'qty', dir: 'desc' }]);
  assert.equal(n[0].group, '');
  assert.deepEqual(n[0].hiddenFields, ['name']);
  assert.equal(n[0].rowHeight, 'short', '非法 rowHeight 回落默认低');
  assert.deepEqual(n[0].colors, { state: { 已完成: 'blue' } });

  // 重复 id 自动去重
  const dup = T.normalizeViews([{ id: 'v1', name: '一' }, { id: 'v1', name: '二' }], COLS);
  assert.equal(dup.length, 2);
  assert.notEqual(dup[0].id, dup[1].id);
});

test('sanitizeViews：非数组 / 空数组报错（写入路径）；activeView 不存在落回第一个', () => {
  assert.throws(() => T.sanitizeViews('x', COLS), /views 必须是数组/);
  assert.throws(() => T.sanitizeViews([], COLS), /至少要有一个视图/);
  const views = T.normalizeViews([{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], COLS);
  assert.equal(T.normalizeActiveView('b', views), 'b');
  assert.equal(T.normalizeActiveView('zzz', views), 'a');
  assert.equal(T.normalizeActiveView(undefined, views), 'a');
});

test('筛选：按列类型逐操作符', () => {
  const t = table();
  const run = (conditions, logic = 'and') => {
    const v = view({ filter: { logic, conditions } });
    return T.applyView(t, v).rows.map((r) => r.index);
  };
  assert.deepEqual(run([{ field: 'name', op: 'contains', value: '乙' }]), [1]);
  assert.deepEqual(run([{ field: 'name', op: 'notContains', value: '乙' }]), [0, 2, 3]);
  assert.deepEqual(run([{ field: 'name', op: 'equals', value: '丙' }]), [2]);
  assert.deepEqual(run([{ field: 'name', op: 'isNotEmpty', value: '' }]), [0, 1, 2, 3]);
  assert.deepEqual(run([{ field: 'qty', op: 'gt', value: '4' }]), [1, 3]);
  assert.deepEqual(run([{ field: 'qty', op: 'gte', value: 5 }]), [1, 3]);
  assert.deepEqual(run([{ field: 'qty', op: 'lt', value: '3' }]), [0]);
  assert.deepEqual(run([{ field: 'qty', op: 'lte', value: 10 }]), [0, 1, 3]);
  assert.deepEqual(run([{ field: 'qty', op: 'equals', value: '10' }]), [1]);
  assert.deepEqual(run([{ field: 'qty', op: 'isEmpty', value: '' }]), [2]);
  assert.deepEqual(run([{ field: 'state', op: 'is', value: '进行中' }]), [0]);
  assert.deepEqual(run([{ field: 'state', op: 'isNot', value: '进行中' }]), [1, 2, 3]);
  assert.deepEqual(run([{ field: 'done', op: 'is', value: true }]), [0, 3]);
  assert.deepEqual(run([{ field: 'done', op: 'is', value: false }]), [1, 2]);
  assert.deepEqual(run([{ field: 'tags', op: 'hasAny', value: 'b,c' }]), [0, 1, 3]);
  assert.deepEqual(run([{ field: 'tags', op: 'hasNone', value: 'b' }]), [2, 3]);
  assert.deepEqual(run([{ field: 'due', op: 'before', value: '2026-02-15' }]), [1, 3]);
  assert.deepEqual(run([{ field: 'due', op: 'after', value: '2026-02-15' }]), [0, 2]);
  assert.deepEqual(run([{ field: 'total', op: 'gt', value: '4' }]), [1, 3], '计算列可筛选');
  // and / or
  assert.deepEqual(run([{ field: 'done', op: 'is', value: true }, { field: 'qty', op: 'gt', value: 3 }]), [3]);
  assert.deepEqual(run([{ field: 'name', op: 'contains', value: '甲' }, { field: 'name', op: 'contains', value: '乙' }], 'or'), [0, 1]);
});

test('排序：类型感知、方向切换、空值总在最后、不改原数组', () => {
  const t = table();
  const order = (sorts) => T.applyView(t, view({ sorts })).rows.map((r) => r.index);
  assert.deepEqual(order([{ field: 'qty', dir: 'asc' }]), [0, 3, 1, 2], '数字升序，空值在最后');
  assert.deepEqual(order([{ field: 'qty', dir: 'desc' }]), [1, 3, 0, 2], '数字降序，空值仍在最后');
  assert.deepEqual(order([{ field: 'due', dir: 'asc' }]), [1, 3, 0, 2]);
  assert.deepEqual(order([{ field: 'state', dir: 'asc' }]), [1, 0, 2, 3], 'select 按 options 顺序，空值最后');
  assert.deepEqual(order([{ field: 'name', dir: 'asc' }]), [2, 3, 0, 1], '文本按中文拼音排序：丙 < 丁 < 甲 < 乙');
  assert.deepEqual(order([{ field: 'done', dir: 'asc' }]), [1, 2, 0, 3]);
  // 多条件：先 done，再 qty 降序
  assert.deepEqual(order([{ field: 'done', dir: 'asc' }, { field: 'qty', dir: 'desc' }]), [1, 2, 3, 0]);
  // 排序不改 rows 落盘顺序（D5）
  assert.deepEqual(ROWS.map((r) => r.name), ['甲', '乙', '丙', '丁']);
});

test('分组：select 跟 options 顺序 + 空值组；bool 是 / 否 / 空；筛选 → 分组 → 组内排序（E6）', () => {
  const t = table();
  const g = T.applyView(t, view({ group: 'state', sorts: [{ field: 'qty', dir: 'desc' }] }));
  assert.ok(g.groups);
  assert.deepEqual(g.groups.map((x) => [x.label, x.rows.map((r) => r.index)]), [
    ['未开始', [1]], ['进行中', [0]], ['已完成', [2]], ['（空）', [3]],
  ]);
  const b = T.applyView(t, view({ group: 'done' }));
  assert.deepEqual(b.groups.map((x) => [x.label, x.rows.map((r) => r.index)]), [['是', [0, 3]], ['否', [1, 2]]]);
  // 筛选先行：只留 qty > 3 的，再按 state 分组
  const fg = T.applyView(t, view({ group: 'state', filter: { logic: 'and', conditions: [{ field: 'qty', op: 'gt', value: 3 }] } }));
  assert.deepEqual(fg.groups.map((x) => [x.label, x.rows.map((r) => r.index)]), [['未开始', [1]], ['（空）', [3]]]);
  // 不可分组的列不产生分组
  assert.equal(T.applyView(t, view({ group: 'name' })).groups, null);
});

test('分组方向 groupDir：选项倒序反转预设桶；不在 options 的旧值排在（空）之前（#214）', () => {
  const rows = [...ROWS, { name: '戊', qty: 1, done: false, state: '旧值', due: '', tags: [] }];
  const t = table(rows);
  const labels = (dir) => T.applyView(t, view({ group: 'state', groupDir: dir })).groups.map((g) => g.label);
  assert.deepEqual(labels('asc'), ['未开始', '进行中', '已完成', '旧值', '（空）']);
  assert.deepEqual(labels('desc'), ['已完成', '进行中', '未开始', '旧值', '（空）']);
});

test('applyView：可见列按 hiddenFields 过滤；表尾统计按筛选后的可见行算（E4）', () => {
  const t = table();
  const v = view({ hiddenFields: ['due', 'tags'], filter: { logic: 'and', conditions: [{ field: 'done', op: 'is', value: true }] } });
  const a = T.applyView(t, v);
  assert.deepEqual(a.columns.map((c) => c.key), ['name', 'qty', 'done', 'state', 'total']);
  assert.equal(a.hiddenCount, 2);
  assert.deepEqual(a.rows.map((r) => r.index), [0, 3]);
  const sum = a.totals.find((x) => x.label === '合计');
  assert.ok(sum);
  assert.equal(sum.values.qty, 7, '筛选后只剩 2 + 5');
  assert.equal(sum.values.total, 14, '计算列同样按可见行统计');
  // 无筛选时合计 17
  const all = T.applyView(t, view());
  assert.equal(all.totals.find((x) => x.label === '合计').values.qty, 17);
});

test('行高四档 低/中等/高/超高 + 旧视图默认 medium 迁移到 short（#214）', () => {
  assert.deepEqual([...T.ROW_HEIGHTS], ['short', 'medium', 'tall', 'extra']);
  assert.deepEqual(T.ROW_HEIGHT_LABELS, { short: '低', medium: '中等', tall: '高', extra: '超高' });
  const legacy = T.normalizeViews([{ id: 'v1', rowHeight: 'medium' }], COLS)[0];
  assert.equal(legacy.rowHeight, 'short', '旧视图（无 autoSort）的默认 medium 32px → 低');
  assert.equal(legacy.autoSort, true);
  const fresh = T.normalizeViews([{ id: 'v1', rowHeight: 'medium', autoSort: true }], COLS)[0];
  assert.equal(fresh.rowHeight, 'medium', '新视图显式选的中等保留');
  assert.equal(T.normalizeViews([{ id: 'v1', rowHeight: 'extra', autoSort: true }], COLS)[0].rowHeight, 'extra');
});

test('视图配置 JSON-only：viewToJson 往返相等（对齐不变量 I9）', () => {
  const v = view({
    filter: { logic: 'or', conditions: [{ field: 'name', op: 'contains', value: '甲' }] },
    sorts: [{ field: 'qty', dir: 'desc' }],
    group: 'state',
    groupDir: 'desc',
    autoSort: false,
    hiddenFields: ['due'],
    rowHeight: 'tall',
    colors: { state: { 已完成: 'blue' } },
  });
  const json = T.viewToJson(v);
  assert.deepEqual(JSON.parse(JSON.stringify(json)), json);
  assert.deepEqual(T.normalizeViews([json], COLS)[0], json);
});

test('字段编组：只保留存在的列、列只能属于一个编组、可改名', () => {
  const g = T.normalizeColumnGroups([
    { id: 'g1', name: '票价', columns: ['name', 'qty', 'nope'] },
    { id: 'g2', name: '重复', columns: ['qty', 'state'] },
  ], COLS);
  assert.deepEqual(g, [
    { id: 'g1', name: '票价', columns: ['name', 'qty'] },
    { id: 'g2', name: '重复', columns: ['state'] },
  ]);
  assert.throws(() => T.sanitizeColumnGroups('x', COLS), /columnGroups 必须是数组/);
});

test('core normalizeTable：views / activeView / columnGroups 透传并校验；旧值不写视图', () => {
  const def = { key: 't', label: '表', type: 'table' };
  const base = normalizeTable(def, { columns: COLS, rows: ROWS });
  assert.equal(base.views, undefined, '旧值没有 views 时保存不凭空长出默认视图（J2）');
  assert.equal(base.activeView, undefined);

  const withViews = normalizeTable(def, {
    columns: COLS, rows: ROWS,
    views: [{ id: 'v1', name: '视图 1', filter: { logic: 'and', conditions: [{ field: 'qty', op: 'gt', value: 1 }] }, sorts: [{ field: 'qty', dir: 'desc' }], hiddenFields: ['due'], rowHeight: 'tall' }],
    activeView: 'v1',
    columnGroups: [{ id: 'g1', name: '编组', columns: ['name', 'qty'] }],
  });
  assert.equal(withViews.views.length, 1);
  assert.equal(withViews.views[0].rowHeight, 'tall');
  assert.deepEqual(withViews.views[0].hiddenFields, ['due']);
  assert.equal(withViews.activeView, 'v1');
  assert.deepEqual(withViews.columnGroups, [{ id: 'g1', name: '编组', columns: ['name', 'qty'] }]);
  // 往返 JSON 相等（J1）
  assert.deepEqual(JSON.parse(JSON.stringify(withViews)), withViews);

  assert.throws(() => normalizeTable(def, { columns: COLS, rows: ROWS, views: 'nope' }), /views 必须是数组/);
  assert.throws(() => normalizeTable(def, { columns: COLS, rows: ROWS, views: [] }), /至少要有一个视图/);
  assert.throws(() => normalizeTable(def, { columns: COLS, rows: ROWS, columnGroups: {} }), /columnGroups 必须是数组/);
});
