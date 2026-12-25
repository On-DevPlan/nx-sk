// mindmap（思维导图）契约：shared 解析 / 计数 / Markdown 往返 + behavior 八个钩子。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  MINDMAP_SCHEMA, formatMindMap, markdownToMindMap, mindMapDepth, mindMapHasContent,
  mindMapNodeCount, mindMapSummary, mindMapTitle, mindMapToMarkdown, parseMindMap,
} from '../../src/shared/fields/mindmap/index.ts';
import { behavior } from '../../src/core/fields/mindmap/index.ts';
import { inferFieldType } from '../../src/core/fields/policy.ts';
import { FIELD_BEHAVIOR } from '../../src/core/fields/registry.ts';
import { FIELD_TYPES } from '../../src/shared/fields/types.ts';
import { FIELD_TYPE_LABELS } from '../../src/shared/fields/spec.ts';

const DEF = { key: 'f_mm', label: '导图', type: 'mindmap' };

test('词汇表与注册表覆盖 mindmap（追加在尾部、标签齐全）', () => {
  // mindmap 之后只允许**追加**新类型（顺序是可见行为），不许插队改它的位置。
  assert.ok(FIELD_TYPES.includes('mindmap'));
  assert.ok(FIELD_TYPES.indexOf('mindmap') < FIELD_TYPES.indexOf('visualize'));
  assert.equal(FIELD_TYPE_LABELS.mindmap, '思维导图（可拖拽画布）');
  assert.equal(FIELD_BEHAVIOR.mindmap, behavior);
  assert.equal(behavior.cell, false);
});

test('parseMindMap：空值 / 脏值安全收口，宽输入归一为稳定文档', () => {
  const blank = parseMindMap(null);
  assert.equal(blank.schema, MINDMAP_SCHEMA);
  assert.equal(mindMapHasContent(blank), false);
  assert.equal(mindMapNodeCount(blank), 1); // 只有空根
  assert.deepEqual(parseMindMap('   '), blank);
  assert.deepEqual(parseMindMap({ bad: true }), blank);
  assert.deepEqual(parseMindMap('{bad json'), blank);

  // MindElixirData（无 schema / 无 v）：补 id、topic，透传扩展键
  const fromMind = parseMindMap({
    nodeData: { id: 'root', topic: '中心', children: [{ topic: '子节点', note: '备注' }] },
    direction: 2,
    arrows: [{ id: 'a1' }],
  });
  assert.equal(fromMind.nodeData.id, 'root');
  assert.equal(fromMind.nodeData.children[0].id, 'n1');
  assert.equal(fromMind.nodeData.children[0].note, '备注');
  assert.equal(fromMind.direction, 2);
  assert.deepEqual(fromMind.arrows, [{ id: 'a1' }]);
  // 循环 parent 不落盘
  const cyclic = { id: 'r', topic: '中心' };
  cyclic.parent = cyclic;
  assert.equal(parseMindMap({ nodeData: cyclic }).nodeData.parent, undefined);
});

test('Markdown 大纲 ↔ 节点树：标题 / 缩进列表 / 标题下接列表，往返稳定', () => {
  const md = '# 根\n## 一\n- 甲\n  - 甲1\n## 二\n- 乙\n';
  const doc = markdownToMindMap(md);
  assert.equal(doc.nodeData.topic, '根');
  assert.equal(doc.nodeData.children.length, 2);
  assert.equal(doc.nodeData.children[0].topic, '一');
  assert.equal(doc.nodeData.children[0].children[0].topic, '甲');
  assert.equal(doc.nodeData.children[0].children[0].children[0].topic, '甲1');
  assert.equal(mindMapNodeCount(doc), 6);
  assert.equal(mindMapDepth(doc), 4);
  assert.equal(mindMapSummary(doc), '6 个节点 · 4 层');
  assert.equal(mindMapTitle(doc), '根');
  assert.equal(mindMapToMarkdown(doc), '# 根\n- 一\n  - 甲\n    - 甲1\n- 二\n  - 乙\n');

  // 再导入导出的 Markdown：节点数与层级保持一致
  const again = markdownToMindMap(mindMapToMarkdown(doc));
  assert.equal(mindMapNodeCount(again), mindMapNodeCount(doc));
  assert.equal(mindMapDepth(again), mindMapDepth(doc));

  // 多个顶层项时自动包一层根
  const multi = markdownToMindMap('- A\n- B\n', '总览');
  assert.equal(multi.nodeData.topic, '总览');
  assert.equal(multi.nodeData.children.length, 2);
  assert.equal(parseMindMap(md).nodeData.topic, '根', 'parseMindMap 字符串默认按 Markdown 大纲读');
});

test('format：人读标题 + 缩进大纲', () => {
  const doc = markdownToMindMap('# 主题\n- 分支');
  assert.deepEqual(formatMindMap(doc), ['主题 · 2 个节点 · 2 层', '# 主题', '  - 分支']);
  assert.equal(behavior.format(DEF, null, {}), null);
  assert.equal(behavior.format(DEF, { bad: true }, {}), null);
});

test('behavior 八钩子：coerce / reveal / refs / remap / sensitive / subFields / normalizeDef', () => {
  assert.equal(behavior.coerce(DEF, null), null);
  assert.equal(behavior.coerce(DEF, ''), null);
  assert.equal(behavior.coerce(DEF, { nodeData: { topic: '' } }), null);
  const coerced = behavior.coerce(DEF, markdownToMindMap('# A\n- B'));
  assert.equal(coerced.schema, MINDMAP_SCHEMA);
  assert.equal(coerced.nodeData.children[0].topic, 'B');
  assert.deepEqual(behavior.reveal(DEF, coerced, {}), coerced);
  assert.equal(behavior.reveal(DEF, null, {}), null);
  assert.deepEqual(behavior.refs(DEF, coerced), []);
  assert.equal(behavior.remap(DEF, coerced, new Map()), coerced);
  assert.equal(behavior.sensitive(DEF), false);
  assert.equal(behavior.sensitive({ ...DEF, sensitive: true }), true);
  assert.deepEqual(behavior.subFields(DEF), []);
  const def = { ...DEF };
  behavior.normalizeDef({}, def);
  assert.equal(def.direction, undefined);
  behavior.normalizeDef({ direction: 99 }, def);
  assert.equal(def.direction, undefined);
  // 探针：空值不抛
  assert.doesNotThrow(() => {
    behavior.sensitive(DEF); behavior.subFields(DEF); behavior.refs(DEF, null);
    behavior.format(DEF, null, {}); behavior.reveal(DEF, null, {});
  });
});

test('inferFieldType：认思维导图文档，不误伤普通行对象 / table / grill / quick / dbdesign', () => {
  assert.equal(inferFieldType({ schema: MINDMAP_SCHEMA, nodeData: { id: 'r', topic: '根' } }), 'mindmap');
  assert.equal(inferFieldType({ nodeData: { topic: '根', children: [] } }), 'mindmap');
  assert.equal(inferFieldType({ root: { topic: '根' } }), 'mindmap');
  assert.equal(inferFieldType({ topic: '根', children: [{ topic: '一' }] }), 'mindmap');
  assert.equal(inferFieldType({ a: 1, b: 2 }), 'text');
  assert.equal(inferFieldType({ tables: [{ name: 't' }] }), 'dbdesign');
  assert.equal(inferFieldType({ questions: [] }), 'grill');
  assert.equal(inferFieldType({ prompt: 'x', turns: [] }), 'quick');
});
