// visualize（可视化卡片）契约：值解析、coerce、沙箱文档、以及「卡片写法的纪律」是否真的写进了提示词。
//
// 这条测试守的是本字段最要紧的三件事：
//   ① 值是 JSON，脏输入不把条目打挂；
//   ② 沙箱文档真的带 CSP、真的把片段当**载荷**塞（不会提前结束 script）；
//   ③ 场景提示词里写明了沙箱纪律与「和 artifact 怎么分工」——不然模型会写出一张白屏的卡。
import assert from 'node:assert/strict';
import { test } from 'node:test';

const { FIELD_TYPES } = await import('../../src/shared/fields/types.ts');
const { FIELD_TYPE_LABELS } = await import('../../src/shared/fields/spec.ts');
const {
  parseVisualize, visualizeHasContent, visualizeSummary, formatVisualize, visualizeHasScript,
  visualizeSandboxDocument, VISUALIZE_CSP, VISUALIZE_SCHEMA,
} = await import('../../src/shared/fields/visualize/index.ts');
const { behavior } = await import('../../src/core/fields/visualize/index.ts');
const { scenario } = await import('../../src/shared/fields/visualize/scenario.ts');

const DEF = { key: 'f_vz', label: '卡片', type: 'visualize' };

test('词汇表：visualize 追加在尾部（其后只有后续新增的 hub 类型），标签齐全', () => {
  // 顺序是可见行为：新增类型只能追加到尾部；#169 追加了 svg-hub / html-hub。
  assert.deepEqual(FIELD_TYPES.slice(-5), ['visualize', 'svg-hub', 'html-hub', 'rive', 'blender']);
  assert.equal(FIELD_TYPE_LABELS.visualize, '可视化卡片（HTML 沙箱）');
});

test('parseVisualize：脏输入收口成空文档，字符串 JSON 能读回来', () => {
  const blank = parseVisualize(null);
  assert.equal(blank.schema, VISUALIZE_SCHEMA);
  assert.equal(blank.html, '');
  assert.equal(visualizeHasContent(blank), false);
  assert.deepEqual(parseVisualize('not json'), blank);
  assert.deepEqual(parseVisualize({ bad: true }), blank);
  assert.deepEqual(parseVisualize([1, 2]), blank);

  const doc = parseVisualize(JSON.stringify({ title: 'T', summary: 'S', html: '<div>hi</div>' }));
  assert.equal(doc.title, 'T');
  assert.equal(doc.summary, 'S');
  assert.equal(doc.html, '<div>hi</div>');
  assert.equal(visualizeHasContent(doc), true);
  assert.equal(visualizeSummary(doc), 'T · 卡片 13 字符');
  assert.ok(formatVisualize(doc).some((l) => l.includes('13 字符')));
});

test('visualizeHasScript：片段里有没有可执行脚本', () => {
  assert.equal(visualizeHasScript('<div>纯标记</div>'), false);
  assert.equal(visualizeHasScript('<script>alert(1)</script>'), true);
});

test('behavior.coerce：空卡片不落盘；有片段按 doc 落盘；format 给人读行', () => {
  assert.equal(behavior.coerce(DEF, ''), null);
  assert.equal(behavior.coerce(DEF, null), null);
  assert.equal(behavior.coerce(DEF, { title: '', summary: '', html: '  ' }), null);
  const doc = behavior.coerce(DEF, { title: 'T', html: '<div>x</div>' });
  assert.equal(doc.schema, VISUALIZE_SCHEMA);
  assert.equal(doc.html, '<div>x</div>');
  const lines = behavior.format(DEF, doc, {});
  assert.ok(Array.isArray(lines) && lines.length > 0);
  assert.ok(lines[0].includes('T'));
});

test('片段长度不被标题上限截断（回归：曾按 2000 字符截，保存后卡片脚本被切断）', () => {
  const long = '<div>' + 'x'.repeat(6000) + '</div>';
  const doc = behavior.coerce(DEF, { title: 'T', html: long });
  assert.equal(doc.html.length, long.length, `片段被截成 ${doc.html.length} 字符`);
  assert.equal(parseVisualize(doc).html.length, long.length, '往返后又短了');
});

test('沙箱文档：带 CSP、片段走 JSON 载荷、闭合标签被转义', () => {
  const html = '<div>ok</div><script>var a = "</scr" + "ipt>";</script>';
  const doc = visualizeSandboxDocument({ html, runtime: '/*runtime*/', presetCss: '.x{}', title: '标题' });
  assert.ok(doc.includes(VISUALIZE_CSP));
  assert.ok(doc.includes("connect-src 'none'"));
  assert.ok(doc.includes('default-src'));
  // 只放开 https 网页嵌入；http / localhost / data / blob 仍被拦。
  assert.ok(VISUALIZE_CSP.includes("frame-src https:"), `frame-src 应放行 https：${VISUALIZE_CSP}`);
  assert.ok(VISUALIZE_CSP.includes("child-src https:"), `child-src 应与 frame-src 同口径：${VISUALIZE_CSP}`);
  assert.ok(!VISUALIZE_CSP.includes("frame-src 'none'"));
  assert.ok(!/frame-src[^;]*http:/.test(VISUALIZE_CSP), '不该放行 http: iframe');
  // 片段里的 </script> 不能提前结束载荷所在的 script 标签
  assert.ok(!doc.includes('"</scr" + "ipt>";</script>'));
  assert.ok(doc.includes('<\\/' + 'script>'));
  // 运行时与样式预设都进文档
  assert.ok(doc.includes('/*runtime*/'));
  assert.ok(doc.includes('.x{}'));
});

test('场景提示词写明了沙箱纪律与 artifact 分工', () => {
  const parts = scenario({ entryId: 'e1', key: 'f_vz', label: '卡片', type: 'visualize' });
  assert.match(parts.locator, /nx-sk resource resolve nx-sk:\/\/field\/e1\/f_vz --json/);
  const text = parts.info.join('\n');
  assert.ok(text.includes('artifact'));
  assert.ok(text.includes('CSS 变量'));
  assert.ok(text.includes('connect-src'));
  assert.ok(text.includes('viz-chart'));
  assert.ok(text.includes('minimax.setWidgetState'));
  // 场景提示词要教模型「可以嵌 https 网页」以及三条边界（http 被拦、opaque origin、对方拒嵌）。
  assert.ok(text.includes('frame-src') || text.includes('iframe'), '场景提示词没提 iframe 嵌入');
  assert.ok(text.includes('https:'));
  assert.ok(text.includes('X-Frame-Options'));
  assert.ok(text.includes('opaque origin'));
});
