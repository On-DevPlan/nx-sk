// 字段自描述（任务 #169）：每个字段实现类在代码层面提供短描述 / 长描述 / 专属子命令，
// 并由 `nx-sk field describe` / `field list` 统一暴露给 agent。
//
// 钉住五件事：
//   ① 24 种字段都有非空 describe.short / describe.long 与 subcommands 数组（启动自检也会查）；
//   ② 长描述来自随包手册 B 序列的生成物，生成物必须新鲜（--check 不红）；
//   ③ 每种字段登记的专属子命令都真实存在于 CLI 命令表；
//   ④ describeField / listFields 的形状与 render 输出包含短描述、长描述、子命令；
//   ⑤ 未知类型要报可读错误，而不是静默退到 text。
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { useTempHome } from '../helpers.mjs';

await useTempHome('nx-sk-fielddesc-');

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const { FIELD_TYPES, FIELD_TYPE_LABELS } = await import('../../src/shared/fields/types.ts');
const { FIELD_BEHAVIOR } = await import('../../src/core/fields/registry.ts');
const { ACTIONS } = await import('../../src/runtime/registry.ts');
const { cliPathsOf } = await import('../../src/runtime/spec.ts');
const {
  listFields, describeField, renderFieldList, renderFieldDescribe,
} = await import('../../src/modules/fields/service.ts');

const knownCommands = new Set(ACTIONS.flatMap((a) => cliPathsOf(a).map((p) => p.join(' '))));

test('每种字段实现类都自带 describe：短描述 / 长描述非空 + subcommands 是数组', () => {
  for (const type of FIELD_TYPES) {
    const d = FIELD_BEHAVIOR[type].describe;
    assert.ok(d && typeof d === 'object', `${type} 缺 describe`);
    assert.equal(typeof d.short, 'string', `${type}.describe.short 必须是字符串`);
    assert.ok(d.short.trim().length >= 6, `${type} 的短描述太短（要能定位字段）: ${d.short}`);
    assert.equal(typeof d.long, 'string', `${type}.describe.long 必须是字符串`);
    assert.ok(d.long.trim().length >= 30, `${type} 的长描述太短（应是 B 序列手册正文）`);
    assert.ok(Array.isArray(d.subcommands), `${type}.describe.subcommands 必须是数组`);
    for (const s of d.subcommands) {
      assert.equal(typeof s.cli, 'string', `${type} 子命令缺 cli`);
      assert.equal(typeof s.summary, 'string', `${type} 子命令缺 summary`);
      assert.ok(knownCommands.has(s.cli), `${type} 登记的子命令不存在：${s.cli}`);
    }
  }
});

test('describe 的 short 覆盖全部字段类型（没有一条是空壳）', () => {
  const list = listFields();
  assert.equal(list.count, FIELD_TYPES.length);
  assert.equal(list.fields.length, FIELD_TYPES.length);
  const byType = new Map(list.fields.map((f) => [f.type, f]));
  for (const type of FIELD_TYPES) {
    const f = byType.get(type);
    assert.ok(f, `field list 缺 ${type}`);
    assert.equal(f.label, FIELD_TYPE_LABELS[type]);
    assert.ok(f.short.trim().length >= 6);
  }
});

test('长描述生成物新鲜：scripts/gen-field-describe.mjs --check 通过', () => {
  // 改了 B 序列手册或 FIELD_TYPES 却忘了重新生成 → 这里红。
  execFileSync(process.execPath, ['scripts/gen-field-describe.mjs', '--check'], { cwd: ROOT, stdio: 'pipe' });
});

test('长描述取自 B 序列：特殊字段的 long 含对应手册的标志文字', () => {
  const table = describeField('table');
  assert.match(table.long, /B01/);
  assert.match(table.long, /表格/);
  const vs = describeField('visualize');
  assert.match(vs.long, /B17/);
  const svgHub = describeField('svg-hub');
  assert.match(svgHub.long, /B18/);
  assert.match(svgHub.long, /SVG 演示库/);
  const htmlHub = describeField('html-hub');
  assert.match(htmlHub.long, /B19/);
  assert.match(htmlHub.long, /HTML 原型库/);
  // 标量字段没有独立 B 篇，但有简短的代码内长描述
  assert.ok(describeField('text').long.includes('单行文本'));
});

test('describeField：返回短描述 + 长描述 + 子命令 + 三层落点；render 文本包含四块', () => {
  const d = describeField('html-hub');
  assert.equal(d.type, 'html-hub');
  assert.equal(d.label, FIELD_TYPE_LABELS['html-hub']);
  assert.ok(d.short.includes('HTML 原型库'));
  assert.ok(d.long.includes('html-hub'));
  assert.ok(d.subcommands.some((s) => s.cli === 'html-hub put'));
  assert.equal(d.layers.behavior, 'src/core/fields/html-hub/index.ts');
  assert.equal(d.layers.control, 'src/web/frontend/components/fields/html-hub/');
  assert.ok(Array.isArray(d.hooks) && d.hooks.includes('coerce'));

  const text = renderFieldDescribe(d);
  assert.ok(text.includes('字段类型：html-hub'));
  assert.ok(text.includes('短描述：'));
  assert.ok(text.includes('nx-sk html-hub put'));
  assert.ok(text.includes('—— 长描述（B 序列手册正文）——'));
  assert.ok(text.includes('HTML 原型库'));

  // 别名收口：htmlhub / html_hub 与 html-hub 同一份
  assert.equal(describeField('htmlhub').type, 'html-hub');
  assert.equal(describeField('html_hub').type, 'html-hub');
});

test('field list 的总览输出带整体架构 + 全部短描述；未知类型报可读错误', () => {
  const list = listFields();
  const text = renderFieldList(list);
  assert.ok(text.includes('字段系统总览'));
  assert.ok(text.includes('三层结构'));
  assert.ok(text.includes('FIELD_BEHAVIOR'));
  assert.ok(text.includes('Peek 子页'));
  for (const type of FIELD_TYPES) assert.ok(text.includes(type), `总览缺 ${type}`);

  assert.throws(() => describeField('no-such-field'), /未知字段类型/);
  assert.equal(list.architecture.layers.length, 3);
});
