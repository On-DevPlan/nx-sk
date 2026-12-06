import assert from 'node:assert/strict';
import { test } from 'node:test';
import { useTempHome } from '../helpers.mjs';

await useTempHome();

const { applySpec, argSpecsOf, cliPathsOf, compileRoute, compareRoutes, flagSpecsOf, usageOf } = await import('../../src/runtime/spec.ts');

const FAKE = {
  id: 'x.y',
  cli: ['x', 'y'],
  args: ['ref', { name: 'opt', required: false }],
  flags: {
    name: { type: 'string' },
    count: { type: 'number', default: 3 },
    flag: { type: 'boolean' },
    list: { type: 'array' },
    set: { type: 'kv' },
    mode: { type: 'string', enum: ['a', 'b'] },
  },
  run: () => null,
};

test('usageOf 生成完整用法串，布尔 flag 不取值、enum 展开为候选项', () => {
  const u = usageOf(FAKE);
  assert.match(u, /^nx-sk x y <ref> \[opt\]/);
  assert.match(u, /\[--flag\]/);
  assert.match(u, /\[--mode <a\|b>\]/);
  assert.doesNotMatch(u, /\[--flag </, '布尔 flag 不该带取值占位符');
});

test('applySpec：位置参数按 args 顺序具名，多余/缺失都报错并带用法锚点', () => {
  const ctx = applySpec(FAKE, { ref: 'abc' });
  assert.equal(ctx.ref, 'abc');
  assert.equal(ctx.count, 3, '写命令的 default 应被注入');

  assert.throws(() => applySpec(FAKE, {}), (e) => e.code === 'INVALID_INPUT' && e.message.includes('用法:'));
  const withOptional = applySpec(FAKE, { ref: 'a', opt: 'b' });
  assert.equal(withOptional.opt, 'b', '可空位置参数应能绑上');
});

test('applySpec：强转与 enum 校验', () => {
  const ctx = applySpec(FAKE, { ref: 'a', count: '7', flag: 'true', list: 'x,y', set: ['k=v', 'k2=v2'] });
  assert.equal(ctx.count, 7);
  assert.equal(ctx.flag, true);
  assert.deepEqual(ctx.list, ['x', 'y']);
  assert.deepEqual(ctx.set, { k: 'v', k2: 'v2' });
  assert.throws(() => applySpec(FAKE, { ref: 'a', count: 'abc' }), /需要数字/);
  assert.throws(() => applySpec(FAKE, { ref: 'a', mode: 'zzz' }), /只能是/);
});

test('applySpec：未声明的键被丢弃（HTTP body 里的多余字段不该流进 service）', () => {
  const ctx = applySpec(FAKE, { ref: 'a', somethingElse: 'leak' });
  assert.equal('somethingElse' in ctx, false);
});

test('flagSpecsOf / argSpecsOf 归一化字符串写法', () => {
  assert.deepEqual(argSpecsOf({ args: ['a'] }), [{ name: 'a', required: true }]);
  assert.equal(flagSpecsOf({ flags: { f: { type: 'boolean' } } })[0].type, 'boolean');
  assert.deepEqual(cliPathsOf({ cli: [['a', 'b'], ['c', 'd']] }), [['a', 'b'], ['c', 'd']]);
  assert.deepEqual(cliPathsOf({ cli: ['a', 'b'] }), [['a', 'b']]);
});

test('compileRoute：路径占位符进 keys，正则能匹配实例', () => {
  const r = compileRoute(['DELETE', '/api/entries/:ref']);
  assert.equal(r.method, 'DELETE');
  assert.deepEqual(r.keys, ['ref']);
  assert.ok(r.regex.test('/api/entries/e_abc123'));
  assert.ok(!r.regex.test('/api/entries/a/b'), '不能跨段匹配');
});

test('compareRoutes：字面量段优先，声明顺序不影响匹配（遮蔽是静默 bug）', () => {
  const literal = { ...compileRoute(['GET', '/api/templates/presets']) };
  const param = { ...compileRoute(['GET', '/api/templates/:ref']) };
  const longer = { ...compileRoute(['GET', '/api/templates/:ref/dump']) };

  const sorted = [param, literal, longer].sort(compareRoutes);
  assert.equal(sorted[0].path, '/api/templates/presets', '字面量必须排最前');
  assert.ok(sorted.indexOf(longer) < sorted.indexOf(param), '段数多的更具体的排在笼统的之前');

  // 反面对照：按声明顺序匹配的话，先声明的 :ref 会把 templates 吃掉
  const naive = [param, literal].find((r) => r.regex.test('/api/templates/presets'));
  assert.equal(naive.path, '/api/templates/:ref', '这就是不加排序会踩的坑');
});

