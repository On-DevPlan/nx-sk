// a2ui（A2UI 组件面）契约：值解析、消息流兼容、根组件检查、转官方消息、coerce/format，
// 以及示例 surface 真的能被官方 @a2ui/web_core 的 MessageProcessor 解析出 0 错误。
import assert from 'node:assert/strict';
import { test } from 'node:test';

const { FIELD_TYPES, FIELD_TYPE_LABELS, FIELD_MANIFESTS } = await import('../../src/core/fields/registry.ts');
const {
  A2UI_BASIC_CATALOG_ID, A2UI_SCHEMA, A2UI_DEFAULT_SURFACE_ID, A2UI_BASIC_COMPONENTS,
  parseA2ui, a2uiHasContent, a2uiComponentNames, a2uiRootProblem, a2uiCatalogId,
  a2uiSummary, formatA2ui, a2uiToMessages,
} = await import('../../src/shared/fields/a2ui/index.ts');
const { behavior } = await import('../../src/core/fields/a2ui/index.ts');
const { manifest } = await import('../../src/shared/fields/a2ui/manifest.ts');
const { DEMO_A2UI } = await import('../../src/web/frontend/components/fields/a2ui/demo.ts');

const DEF = { key: 'f_a2ui', label: '确认单', type: 'a2ui' };

test('词汇表：a2ui 插在 mindmap 与 visualize 之间，标签 / 规格齐全', () => {
  const i = FIELD_TYPES.indexOf('a2ui');
  assert.ok(i > 0, 'FIELD_TYPES 缺 a2ui');
  // 刻意不放在尾部：既有断言钉住 visualize / hub / rive / blender 的尾段顺序。
  assert.equal(FIELD_TYPES[i - 1], 'mindmap');
  assert.equal(FIELD_TYPES[i + 1], 'visualize');
  assert.equal(FIELD_TYPE_LABELS.a2ui, 'A2UI 组件面（声明式 UI）');
  assert.equal(manifest.type, 'a2ui');
  assert.ok(FIELD_MANIFESTS.a2ui.long.includes('B22'), '长描述应来自 B22 手册');
  assert.ok(FIELD_MANIFESTS.a2ui.long.includes('A2UI 组件面'));
  assert.deepEqual(manifest.subcommands, []);
  assert.equal(manifest.scenario, null);
});

test('parseA2ui：脏输入收口成空文档，字符串 JSON 能读回来', () => {
  const blank = parseA2ui(null);
  assert.equal(blank.schema, A2UI_SCHEMA);
  assert.deepEqual(blank.components, []);
  assert.equal(a2uiHasContent(blank), false);
  for (const bad of ['not json', { bad: true }, [1, 2], 42]) {
    assert.deepEqual(parseA2ui(bad), blank);
  }

  const doc = parseA2ui(JSON.stringify({
    title: '确认单',
    summary: '说明',
    surfaceId: 's1',
    components: [
      { id: 'root', component: 'Column', children: ['t1'] },
      { id: 't1', component: 'Text', text: 'hi' },
    ],
    dataModel: { owner: '陈墨' },
  }));
  assert.equal(doc.title, '确认单');
  assert.equal(doc.summary, '说明');
  assert.equal(doc.surfaceId, 's1');
  assert.equal(doc.components.length, 2);
  assert.equal(doc.dataModel.owner, '陈墨');
  assert.equal(a2uiHasContent(doc), true);
});

test('parseA2ui：组件必须有 id 与 component、按 id 去重、上限 400', () => {
  const doc = parseA2ui({
    components: [
      { id: 'root', component: 'Column' },
      { id: 'root', component: 'Row' }, // 重复 id 丢弃（先到先得）
      { id: '', component: 'Text' },
      { id: 'x', component: '' },
      null,
      { id: 't', component: 'Text', text: 'ok' },
    ],
  });
  assert.deepEqual(doc.components.map((c) => c.id), ['root', 't']);
  assert.equal(doc.components[0].component, 'Column');

  const many = Array.from({ length: 500 }, (_, i) => ({ id: `n${i}`, component: 'Text' }));
  assert.equal(parseA2ui({ components: many }).components.length, 400);
});

test('parseA2ui：也接受官方 v1.0 消息流（createSurface → updateComponents → updateDataModel）', () => {
  const doc = parseA2ui({
    title: '消息流',
    messages: [
      { version: '1.0', createSurface: { surfaceId: 'chat', catalogId: A2UI_BASIC_CATALOG_ID } },
      {
        version: '1.0',
        updateComponents: {
          surfaceId: 'chat',
          components: [
            { id: 'root', component: 'Column', children: ['name'] },
            { id: 'name', component: 'TextField', label: '名字', value: { '@path': '/user/name' } },
          ],
        },
      },
      { version: '1.0', updateDataModel: { surfaceId: 'chat', path: '/', value: { user: { name: '陈墨' } } } },
    ],
  });
  assert.equal(doc.surfaceId, 'chat');
  assert.equal(doc.catalogId, A2UI_BASIC_CATALOG_ID);
  assert.equal(doc.components.length, 2);
  assert.equal(doc.dataModel.user.name, '陈墨');

  // 非根路径的 updateDataModel 按 JSON Pointer 写进数据模型
  const doc2 = parseA2ui({
    messages: [
      { version: '1.0', createSurface: { surfaceId: 's', catalogId: A2UI_BASIC_CATALOG_ID } },
      { version: '1.0', updateComponents: { surfaceId: 's', components: [{ id: 'root', component: 'Text', text: 'hi' }] } },
      { version: '1.0', updateDataModel: { surfaceId: 's', path: '/user/name', value: '陈墨' } },
    ],
  });
  assert.equal(doc2.dataModel.user.name, '陈墨');
});

test('辅助函数：组件名、root 检查、catalog 判断、摘要与格式化', () => {
  const noRoot = parseA2ui({
    title: 'T',
    components: [
      { id: 'a', component: 'Text' },
      { id: 'b', component: 'Text' },
      { id: 'c', component: 'Button' },
    ],
  });
  assert.match(a2uiRootProblem(noRoot), /root/);
  assert.match(a2uiRootProblem(parseA2ui({})), /还没有组件/);
  assert.deepEqual(a2uiComponentNames(noRoot), ['Text', 'Button']);
  assert.equal(a2uiSummary(noRoot), 'T · 3 组件');
  assert.equal(a2uiSummary(parseA2ui({})), '未命名 a2ui · 0 组件');
  assert.ok(formatA2ui(noRoot).some((l) => l.includes('注意')));

  const root = parseA2ui({ components: [{ id: 'root', component: 'Text', text: 'hi' }], dataModel: { a: 1 } });
  assert.equal(a2uiRootProblem(root), '');
  assert.equal(a2uiCatalogId(root), A2UI_BASIC_CATALOG_ID);
  assert.equal(
    a2uiCatalogId(parseA2ui({ catalogId: 'https://example.com/custom.json', components: [{ id: 'root', component: 'Text' }] })),
    null,
  );
  assert.ok(formatA2ui(root).some((l) => l.includes('数据模型')));
});

test('a2uiToMessages：快照 → createSurface → updateComponents →（有数据模型时）updateDataModel', () => {
  const doc = parseA2ui({ surfaceId: 's1', components: [{ id: 'root', component: 'Text', text: 'x' }] });
  const msgs = a2uiToMessages(doc);
  assert.equal(msgs.length, 2);
  assert.equal(msgs[0].version, '1.0');
  assert.deepEqual(msgs[0].createSurface, { surfaceId: 's1', catalogId: A2UI_BASIC_CATALOG_ID });
  assert.equal(msgs[1].updateComponents.components.length, 1);

  const d2 = parseA2ui({ components: [{ id: 'root', component: 'Text', text: 'x' }], dataModel: { k: 'v' } });
  const m2 = a2uiToMessages(d2);
  assert.equal(m2[0].createSurface.surfaceId, A2UI_DEFAULT_SURFACE_ID);
  assert.equal(m2.length, 3);
  assert.deepEqual(m2[2].updateDataModel, { surfaceId: A2UI_DEFAULT_SURFACE_ID, path: '/', value: { k: 'v' } });

  // 未注册 catalog：面板会报「未注册」，消息本身仍走 basic（别让 MessageProcessor 先炸）
  const d3 = parseA2ui({ catalogId: 'https://example.com/x.json', components: [{ id: 'root', component: 'Text' }] });
  assert.equal(a2uiToMessages(d3)[0].createSurface.catalogId, A2UI_BASIC_CATALOG_ID);
});

test('behavior.coerce：空文档不落盘；有组件按 doc 落盘；format 给人读行', () => {
  assert.equal(behavior.coerce(DEF, ''), null);
  assert.equal(behavior.coerce(DEF, null), null);
  assert.equal(behavior.coerce(DEF, { title: '', summary: '', components: [] }), null);

  const doc = behavior.coerce(DEF, {
    title: '确认单',
    components: [
      { id: 'root', component: 'Column', children: ['b'] },
      { id: 'b', component: 'Button', child: 'l', action: { event: { name: 'go' } } },
      { id: 'l', component: 'Text', text: '走' },
    ],
    dataModel: { n: 1 },
  });
  assert.equal(doc.schema, A2UI_SCHEMA);
  assert.equal(doc.components.length, 3);
  const lines = behavior.format(DEF, doc, {});
  assert.ok(Array.isArray(lines) && lines.length > 0);
  assert.ok(lines[0].includes('确认单'));
  assert.equal(behavior.format(DEF, null, {}), null);
});

test('示例 surface：有 root、全用 basic catalog 的组件，且官方 MessageProcessor 解析 0 错误', async () => {
  assert.equal(DEMO_A2UI.schema, A2UI_SCHEMA);
  assert.equal(a2uiRootProblem(DEMO_A2UI), '');
  const names = a2uiComponentNames(DEMO_A2UI);
  for (const want of ['Text', 'Divider', 'Card', 'Column', 'Row', 'TextField', 'ChoicePicker', 'Slider', 'DateTimeInput', 'CheckBox', 'Button', 'Tabs', 'List']) {
    assert.ok(names.includes(want), `示例少了 ${want}`);
  }
  assert.ok(DEMO_A2UI.components.every((c) => A2UI_BASIC_COMPONENTS.includes(c.component)), '示例用了 basic catalog 之外的组件');

  const { MessageProcessor } = await import('@a2ui/web_core');
  const { basicCatalog } = await import('@a2ui/web_core/catalogs/basic/v1');
  const errors = [];
  const processor = new MessageProcessor([basicCatalog], () => {}, {
    version: '1.0',
    reportErrorsOnly: true,
    errorHandler: (e) => errors.push(e),
  });
  try {
    processor.processMessages(a2uiToMessages(DEMO_A2UI));
    assert.deepEqual(errors, [], `官方 MessageProcessor 报了校验错误：${JSON.stringify(errors.slice(0, 3))}`);
    const surface = processor.model.surfacesMap.get(DEMO_A2UI.surfaceId);
    assert.ok(surface, '官方 MessageProcessor 没建出 surface');
    assert.equal(surface.rootId, 'root');
    assert.equal(surface.componentsModel.components.size, DEMO_A2UI.components.length);
    assert.equal(surface.dataModel.get('/owner'), '陈墨');
    assert.deepEqual(surface.dataModel.get('/env'), ['staging']);
  } finally {
    processor.dispose();
  }
});