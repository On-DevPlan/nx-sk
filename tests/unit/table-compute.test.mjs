// 表格字段的纯计算回归（v15）：列/行/公式/统计配置都是数据，计算列与统计行不落盘。
import assert from 'node:assert/strict';
import { test } from 'node:test';

const COLS = [
  { key: 'task', label: '任务', type: 'text' },
  { key: 'done', label: '已办', type: 'bool' },
  { key: 'hours', label: '工时', type: 'number' },
  { key: 'rate', label: '单价', type: 'number' },
  { key: 'cost', label: '费用', formula: 'hours * rate', unit: '元' },
];
const T = await import('../../src/shared/fields/table/index.ts');
const DEF = { key: 'tasks', label: '任务表', type: 'table', columns: COLS };

test('computeTable：认「行数组」「自描述文档」「字段默认列」三种输入', () => {
  // 行数组 + 字段默认列
  const a = T.computeTable({ columns: COLS }, [{ task: 'x', hours: 2, rate: 10 }]);
  assert.equal(a.columns.length, 5);
  assert.equal(a.rows[0].values.cost, 20);

  // 自描述文档（列在数据里）—— 字段定义可以完全没有列
  const doc = { v: 1, columns: [{ key: 'n', label: '数', type: 'number' }], rows: [{ n: 1 }, { n: 2 }] };
  const b = T.computeTable({}, doc);
  assert.equal(b.columns.length, 1);
  assert.equal(b.totals[0].values.n, 3);

  // 什么都没有：从行把列推断出来（类型按第一个非空值猜）
  const c = T.computeTable({}, [{ a: 1, b: true, c: '字' }]);
  assert.deepEqual(c.columns.map((x) => `${x.key}:${x.type}`), ['a:number', 'b:bool', 'c:text']);
});

test('computeTable：文档里的列**优先于**字段默认列（数据是权威）', () => {
  const t = T.computeTable({ columns: [{ key: 'a', label: '甲', type: 'text' }] }, {
    columns: [{ key: 'b', label: '乙', type: 'number' }],
    rows: [{ b: 2 }],
  });
  assert.deepEqual(t.columns.map((c) => c.key), ['b'], '字段里的初始列不该覆盖这条数据自己的列');

  // 显式的空数组也是权威：删掉最后一列要真的生效，不能退回字段默认列
  const empty = T.computeTable({ columns: [{ key: 'a', label: '甲' }] }, { columns: [], rows: [] });
  assert.equal(empty.columns.length, 0);
});

test('computeTable：强转 + 自动合计（数值求和、勾选计是）', () => {
  const def = { columns: [{ key: 'name', label: '名称' }, { key: 'n', label: '数量', type: 'number' }, { key: 'ok', label: '已核', type: 'bool' }] };
  const t = T.computeTable(def, [{ name: 'a', n: '2', ok: '是' }, { name: 'b', n: 3, ok: false }]);
  assert.equal(t.rows[0].values.n, 2, '数字串要变成数字');
  assert.equal(t.rows[0].values.ok, true, '「是」要变成 true');
  assert.equal(t.rows[1].values.ok, false);
  assert.equal(t.totals.length, 1, '没配统计时自动给一行合计');
  assert.equal(t.totals[0].values.n, 5);
  assert.equal(t.totals[0].texts.ok, '1/2', '勾选列显示「是 / 总数」');
  assert.equal(t.errorCount, 0);
});

test('每列的统计方式：sum / avg / none 分组成多行表尾', () => {
  const t = T.computeTable({}, {
    columns: [
      { key: 'n', label: '数', type: 'number' },
      { key: 'm', label: '数2', type: 'number', total: 'avg' },
      { key: 'f', label: '不统计', type: 'number', total: 'none' },
    ],
    rows: [{ n: 1, m: 10, f: 100 }, { n: 3, m: 20, f: 100 }],
  });
  assert.deepEqual(t.totals.map((x) => x.label), ['合计', '平均']);
  assert.equal(t.totals[0].values.n, 4);
  assert.equal(t.totals[1].values.m, 15);
  assert.equal(t.totals[0].values.f, undefined, 'total:none 的列不进表尾');
});

test('computeTable：计算列按声明顺序算，能引用中文列名与前面的计算列', () => {
  const def = {
    columns: [
      { key: 'qty', label: '数量', type: 'number' },
      { key: 'price', label: '单价', type: 'number' },
      { key: 'amount', label: '金额', formula: 'qty * price' },
      { key: 'tax', label: '含税', formula: '金额 * 1.13' },
    ],
  };
  const t = T.computeTable(def, [{ qty: 2, price: 10 }]);
  assert.equal(t.rows[0].values.amount, 20);
  assert.ok(Math.abs(t.rows[0].values.tax - 22.6) < 1e-9);
});

test('computeTable：空格子当成 0 / false，不会把整列算成 NaN', () => {
  const def = { columns: [{ key: 'a', label: '甲', type: 'number' }, { key: 'b', label: '乙', formula: 'a * 2' }] };
  const t = T.computeTable(def, [{ a: null }]);
  assert.equal(t.rows[0].values.b, 0);
  assert.equal(t.errorCount, 0);
});

test('computeTable：公式报错要能照着改（不存在的名字 / 后面的计算列 / 语法 / 除零 / 对象结果）', () => {
  const unknown = T.computeTable({ columns: [{ key: 'a', type: 'number' }, { key: 'b', formula: 'a * qty' }] }, [{ a: 1 }]);
  assert.match(unknown.rows[0].errors.b, /不存在的名字「qty」/);
  assert.match(unknown.rows[0].errors.b, /可用的名字：a/);

  const late = T.computeTable({ columns: [{ key: 'a', formula: 'c + 1' }, { key: 'c', formula: '1' }] }, [{}]);
  assert.match(late.rows[0].errors.a, /计算列/);

  const syntax = T.computeTable({ columns: [{ key: 'a', formula: '1 +' }] }, [{}]);
  assert.match(syntax.rows[0].errors.a, /语法错误/);

  const div = T.computeTable({ columns: [{ key: 'a', formula: '1 / 0' }] }, [{}]);
  assert.match(div.rows[0].errors.a, /有限数字/);

  const obj = T.computeTable({ columns: [{ key: 'a', formula: '[1, 2]' }] }, [{}]);
  assert.match(obj.rows[0].errors.a, /单值/);
});

test('公式作用域：全局对象不可达，常用 JS 与内建函数可用', () => {
  const def = {
    columns: [
      { key: 'a', label: '甲', type: 'number' },
      {
        key: 'b',
        label: '乙',
        type: 'text',
        formula: '[1, 2, 3].map(x => x * a).filter(x => x > 2).join("-") + "/" + Math.max(1, 5) + "/" + JSON.stringify({ k: 1 }).length',
      },
    ],
  };
  const t = T.computeTable(def, [{ a: 2 }]);
  assert.equal(t.rows[0].values.b, '4-6/5/7');

  for (const bad of ['window', 'document', 'process', 'globalThis', 'require', 'fetch', 'localStorage']) {
    const r = T.computeTable({ columns: [{ key: 'a', formula: bad }] }, [{}]);
    assert.match(r.rows[0].errors.a, /不存在的名字/, `${bad} 不该可达`);
  }
  // 语句写不进来：只接受表达式
  const stmt = T.computeTable({ columns: [{ key: 'a', formula: 'var x = 1; x' }] }, [{}]);
  assert.match(stmt.rows[0].errors.a, /语法错误/);
});

test('统计行：agg 逐列统计，expr 用整表 + col() 算，unit 参与显示', () => {
  const def = {
    columns: COLS,
    totals: [
      { label: '合计', agg: { hours: 'sum', cost: 'sum', done: 'countTrue' } },
      { label: '平均', agg: { hours: 'avg' } },
      { label: '完成率', expr: 'pct(countTrue(col("done")), n)', unit: '%' },
    ],
  };
  const t = T.computeTable(def, [
    { task: 'a', done: true, hours: 2, rate: 100 },
    { task: 'b', done: false, hours: 3, rate: 100 },
  ]);
  assert.equal(t.totals[0].values.hours, 5);
  assert.equal(t.totals[0].values.cost, 500);
  assert.equal(t.totals[0].texts.done, '1/2');
  assert.equal(t.totals[1].values.hours, 2.5);
  assert.equal(t.totals[2].value, 50);
  assert.equal(t.totals[2].text, '50%', 'unit 要参与显示，否则只剩一个裸数字');
});

test('统计行的开关：文档里 totals: [] 或 summary:false 都是「不要表尾」', () => {
  const cols = [{ key: 'n', label: '数量', type: 'number' }];
  assert.equal(T.computeTable({}, { columns: cols, rows: [{ n: 1 }], totals: [] }).totals.length, 0);
  assert.equal(T.computeTable({}, { columns: cols, rows: [{ n: 1 }], summary: false }).totals.length, 0);
  assert.equal(T.computeTable({}, { columns: cols, rows: [{ n: 1 }] }).totals.length, 1);
});

test('行公式能用 rows / col() 做跨行判断（如「占全表比重」）', () => {
  const def = {
    columns: [
      { key: 'n', label: '数量', type: 'number' },
      { key: 'share', label: '占比', formula: 'pct(n, sum(col("n")))' },
    ],
  };
  const t = T.computeTable(def, [{ n: 1 }, { n: 3 }]);
  assert.equal(t.rows[0].values.share, 25);
  assert.equal(t.rows[1].values.share, 75);
});

// —— 落盘 / 读回（service 层）——

async function setupTemplate(id = 'work') {
  await templates.addTemplate({ id, title: '工作', fields: [{ key: 'name', label: '名称', type: 'text', group: 'main' }] });
  await templates.updateTemplate(id, { 'add-field': DEF });
}

