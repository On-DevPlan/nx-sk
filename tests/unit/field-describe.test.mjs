// 字段自描述（任务 #169；任务 #170 反馈「短描述就一个词、长描述就一句话」后收紧口径）：
// 每个字段实现类在代码层面提供短描述 / 长描述 / 专属子命令，并由
// `nx-sk field describe` / `field list` 统一暴露给 agent。
//
// 钉住六件事：
//   ① 24 种字段都有「一段话」短描述与「分小节手册」长描述（长度 + 小节结构，启动自检也会查）；
//   ② 长描述生成物必须新鲜（--check 不红）；
//   ③ 每种字段登记的专属子命令都真实存在于 CLI 命令表；
//   ④ describeField / listFields 的形状与 render 输出包含短描述、长描述、子命令；
//   ⑤ 未知类型要报可读错误，而不是静默退到 text；
//   ⑥ 标量字段（没有 B 篇）也要有完整手册：值形状 / 写入 / 读取 / 常见错，不是一句话。
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { useTempHome } from '../helpers.mjs';

await useTempHome('nx-sk-fielddesc-');

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const { FIELD_TYPES, FIELD_TYPE_LABELS, FIELD_BEHAVIOR, DESCRIBE_MIN } = await import('../../src/core/fields/registry.ts');
const { ACTIONS } = await import('../../src/runtime/registry.ts');
const { cliPathsOf } = await import('../../src/runtime/spec.ts');
const {
  listFields, describeField, renderFieldList, renderFieldDescribe,
} = await import('../../src/modules/fields/service.ts');

const knownCommands = new Set(ACTIONS.flatMap((a) => cliPathsOf(a).map((p) => p.join(' '))));
/** 没有独立 B 篇、长描述来自各自目录 long-description.md 的标量字段。 */
const SCALAR_TYPES = ['text', 'textarea', 'number', 'date', 'month', 'bool', 'select', 'tags'];

test('每种字段实现类都自带 describe：短描述是定位段落 + 长描述是分小节手册 + subcommands 是数组', () => {
  for (const type of FIELD_TYPES) {
    const d = FIELD_BEHAVIOR[type].describe;
    assert.ok(d && typeof d === 'object', `${type} 缺 describe`);
    assert.equal(typeof d.short, 'string', `${type}.describe.short 必须是字符串`);
    assert.ok(d.short.trim().length >= DESCRIBE_MIN.short,
      `${type} 的短描述太短（至少 ${DESCRIBE_MIN.short} 字，要讲清放什么、值形状与相邻边界）: ${d.short}`);
    // 短描述不能只是类型标签的词复述
    assert.ok(d.short.length > FIELD_TYPE_LABELS[type].length + 20,
      `${type} 的短描述不能只是标签复述: ${d.short}`);
    assert.equal(typeof d.long, 'string', `${type}.describe.long 必须是字符串`);
    assert.ok(d.long.trim().length >= DESCRIBE_MIN.long,
      `${type} 的长描述太短（至少 ${DESCRIBE_MIN.long} 字，应是分小节的完整手册），实际 ${d.long.trim().length}`);
    assert.match(d.long, /\n##\s/, `${type} 的长描述缺少 \`##\` 小节`);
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
    assert.ok(f.short.trim().length >= DESCRIBE_MIN.short);
  }
});

test('长描述生成物新鲜：scripts/gen-field-describe.mjs --check 通过', () => {
  // 改了 B 序列手册、标量 long-description.md 或目录 manifest 却忘了重新生成 → 这里红。
  execFileSync(process.execPath, ['--import', 'tsx', 'scripts/gen-field-describe.mjs', '--check'], { cwd: ROOT, stdio: 'pipe' });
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
  const rive = describeField('rive');
  assert.match(rive.long, /B20/);
  assert.match(rive.long, /Rive 动画/);
  const blender = describeField('blender');
  assert.match(blender.long, /B21/);
  assert.match(blender.long, /Blender 建模/);
  const a2ui = describeField('a2ui');
  assert.match(a2ui.long, /B22/);
  assert.match(a2ui.long, /A2UI 组件面/);
  // 标量字段没有独立 B 篇，但有自己的分小节完整手册
  assert.match(describeField('text').long, /单行文本/);
});

test('标量字段的长描述是完整手册（不是一句话）：值形状 / 写入 / 读取 / 常见错 + 边界', () => {
  for (const type of SCALAR_TYPES) {
    const long = describeField(type).long;
    assert.ok(long.length >= 500, `${type} 的标量手册太短（${long.length} 字）`);
    for (const section of ['值形状', '什么时候用', '写入', '读取', '面板', '常见错']) {
      assert.ok(long.includes(section), `${type} 的手册缺「${section}」小节`);
    }
    assert.ok(long.includes('```bash'), `${type} 的手册缺可执行命令块`);
  }
});

test('describeField：返回短描述 + 长描述 + 子命令；输出不讲源码知识（无 src 路径 / 钩子 / 三层落点）', () => {
  const d = describeField('html-hub');
  assert.equal(d.type, 'html-hub');
  assert.equal(d.label, FIELD_TYPE_LABELS['html-hub']);
  assert.ok(d.short.includes('HTML 原型库'));
  assert.ok(d.long.includes('html-hub'));
  assert.ok(d.subcommands.some((s) => s.cli === 'html-hub put'));
  assert.equal('layers' in d, false, 'CLI 自描述不暴露源码目录落点');
  assert.equal('hooks' in d, false, 'CLI 自描述不暴露实现钩子名');
  assert.equal('architecture' in d, false);

  const text = renderFieldDescribe(d);
  assert.ok(text.includes('字段类型：html-hub'));
  assert.ok(text.includes('短描述：'));
  assert.ok(text.includes('nx-sk html-hub put'));
  assert.ok(text.includes('—— 长描述（完整字段手册）——'));
  assert.ok(text.includes('HTML 原型库'));
  assert.doesNotMatch(text, /src\/|三层落点|FIELD_BEHAVIOR|hooks/i, 'describe 输出不应讲解源码知识');

  // 二进制资产字段的子命令（迁移自 nx-ft 的 rive / blender）
  const riveD = describeField('rive');
  assert.ok(riveD.short.includes('Rive'));
  assert.ok(riveD.subcommands.some((s) => s.cli === 'rive put'));
  const blenderD = describeField('blender');
  assert.ok(blenderD.short.includes('Blender'));
  assert.ok(blenderD.subcommands.some((s) => s.cli === 'blender put'));

  // 别名收口：htmlhub / html_hub 与 html-hub 同一份
  assert.equal(describeField('htmlhub').type, 'html-hub');
  assert.equal(describeField('html_hub').type, 'html-hub');
});

test('field list 的总览输出：用户视角字段系统总览 + 全部短描述，不讲源码知识；未知类型报可读错误', () => {
  const list = listFields();
  const text = renderFieldList(list);
  assert.ok(text.includes('字段系统总览'));
  assert.ok(text.includes('Peek 子页'));
  assert.ok(text.includes('通用 CLI'));
  for (const type of FIELD_TYPES) assert.ok(text.includes(type), `总览缺 ${type}`);
  // 任务 #190：field list 是给用户/agent 看的命令，不讲解源码结构（目录 / 注册表 / 钩子）。
  assert.doesNotMatch(text, /src\/|FIELD_|注册表|三层结构|hooks|core\/fields|components\/fields/);
  assert.deepEqual(Object.keys(list.architecture).sort(), ['cli', 'model', 'peek']);

  assert.throws(() => describeField('no-such-field'), /未知字段类型/);
});
