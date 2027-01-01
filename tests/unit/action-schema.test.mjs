// action 入参的 zod 契约层（action-schema.ts + spec.applySpec）。
//
// 这里钉的不是某个业务命令，而是**声明到校验的映射规则**：
//   args / flags 声明 → zod schema（归一化 transform + enum + optional/default）；
//   缺必填 → 聚合点名 + details.missing；类型/枚举/契约错 → 同一条 safeParse 出口；
//   未声明键被 strip（严格过滤，HTTP body 的多余字段不漏进 service）；
//   声明了 schema 的 action：归一化之后 pipe 给业务契约。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';

const { applySpec } = await import('../../src/runtime/spec.ts');
const { zodSchemaOf, formatIssues } = await import('../../src/runtime/action-schema.ts');

/** 造一个最小 action：只关心声明面（run 不会被调用）。 */
function actionOf(extra) {
  return { id: 'demo.x', cli: ['demo', 'x'], http: null, run: () => null, ...extra };
}

const typed = actionOf({
  args: ['ref'],
  flags: {
    depth: { type: 'number', default: 3 },
    loud: { type: 'boolean' },
    tags: { type: 'array' },
    set: { type: 'kv' },
    data: { type: 'json' },
    side: { type: 'string', enum: ['ours', 'theirs'] },
  },
});

test('缺必填项聚合点名：一次说清缺什么，并带 details.missing', () => {
  const a = actionOf({ args: ['ref'], flags: { summary: { type: 'string', required: true } } });
  assert.throws(
    () => applySpec(a, {}),
    (err) =>
      err.code === 'INVALID_INPUT' &&
      /缺少必填参数: <ref> --summary/.test(err.message) &&
      /^用法: /m.test(err.message) &&
      JSON.stringify(err.details.missing) === JSON.stringify(['<ref>', '--summary']),
  );
});

test('number：字符串归一成数字；非数字报「需要数字」（文案与迁移前一致）', () => {
  assert.equal(applySpec(typed, { ref: 'r', depth: '5' }).depth, 5);
  assert.throws(
    () => applySpec(typed, { ref: 'r', depth: 'abc' }),
    (err) => err.code === 'INVALID_INPUT' && /--depth 需要数字，收到 "abc"/.test(err.message),
  );
});

test('boolean：true/false/0/1/yes/no 都能归一化，其余报「需要是/否」', () => {
  assert.equal(applySpec(typed, { ref: 'r', loud: 'false' }).loud, false);
  assert.equal(applySpec(typed, { ref: 'r', loud: 'yes' }).loud, true);
  assert.throws(
    () => applySpec(typed, { ref: 'r', loud: 'maybe' }),
    (err) => /--loud 需要是\/否/.test(err.message),
  );
});

test('array：逗号切分 + 去空白 + 重复 flag 合并', () => {
  assert.deepEqual(applySpec(typed, { ref: 'r', tags: 'a, b' }).tags, ['a', 'b']);
  assert.deepEqual(applySpec(typed, { ref: 'r', tags: ['a,b', 'c'] }).tags, ['a', 'b', 'c']);
});

test('kv：k=v 列表归一成对象；缺等号报「需要 key=value 形式」', () => {
  assert.deepEqual(applySpec(typed, { ref: 'r', set: ['a=1', 'b=2'] }).set, { a: '1', b: '2' });
  assert.throws(
    () => applySpec(typed, { ref: 'r', set: ['bad'] }),
    (err) => /--set 需要 key=value 形式/.test(err.message),
  );
});

test('json：@文件读 JSON；非 JSON 报错并带原因', () => {
  const dir = mkdtempSync(join(tmpdir(), 'nx-sk-schema-'));
  const ok = join(dir, 'ok.json');
  writeFileSync(ok, JSON.stringify({ a: 1 }));
  assert.deepEqual(applySpec(typed, { ref: 'r', data: '@' + ok }).data, { a: 1 });
  assert.throws(
    () => applySpec(typed, { ref: 'r', data: '{bad' }),
    (err) => /--data 不是合法 JSON/.test(err.message),
  );
});

test('enum：不合法取值点名候选（归一化之后比较）', () => {
  assert.equal(applySpec(typed, { ref: 'r', side: 'ours' }).side, 'ours');
  assert.throws(
    () => applySpec(typed, { ref: 'r', side: 'both' }),
    (err) => /--side 只能是 ours \/ theirs，收到 "both"/.test(err.message),
  );
});

test('default 在没给时补上；可选 flag 没给就不落进 ctx（与旧行为一致）', () => {
  const ctx = applySpec(typed, { ref: 'r' });
  assert.equal(ctx.depth, 3);
  assert.equal('loud' in ctx, false);
  assert.equal('tags' in ctx, false);
});

test('未声明的键被 strip（严格过滤：HTTP body 的多余字段不漏进 service）', () => {
  const ctx = applySpec(typed, { ref: 'r', extra: 'x', __body: Buffer.from('x') });
  assert.equal('extra' in ctx, false);
  assert.equal('__body' in ctx, false);
});

test('rest 位置参数：单值也归一成数组（help 多词主题要靠它）', () => {
  const a = actionOf({ args: [{ name: 'topic', rest: true, required: false }] });
  assert.deepEqual(applySpec(a, { topic: 'entry' }).topic, ['entry']);
  assert.deepEqual(applySpec(a, { topic: ['entry', 'add'] }).topic, ['entry', 'add']);
  assert.equal('topic' in applySpec(a, {}), false);
});

test('声明了 schema 的 action：归一化后 pipe 进来，业务校验与默认值生效', () => {
  const a = actionOf({
    flags: { min: { type: 'number' }, max: { type: 'number' } },
    schema: z
      .object({ min: z.number(), max: z.number() })
      .refine((v) => v.min <= v.max, { message: 'min 不能大于 max', path: ['min'] }),
  });
  assert.deepEqual(applySpec(a, { min: '1', max: '2' }), { min: 1, max: 2 });
  assert.throws(
    () => applySpec(a, { min: '3', max: '2' }),
    (err) => /min: min 不能大于 max/.test(err.message),
  );
});

test('zodSchemaOf 按 action 缓存（声明不变就不重建）', () => {
  assert.equal(zodSchemaOf(typed), zodSchemaOf(typed));
});

test('formatIssues：自带 --x / <x> 前缀的照旧，其余补字段路径', () => {
  const text = formatIssues([
    { code: 'custom', message: '--a 需要数字', path: [] },
    { code: 'custom', message: '必填', path: ['b'] },
  ]);
  assert.equal(text, '--a 需要数字；b: 必填');
});
