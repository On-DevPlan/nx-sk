// 任务 #215：dsh 全局任务台的提示词构造（src/shared/dshGlobalTask.ts）。
//
// 钉五件事：
//   ① 段序固定：任务 → 配置字段 → 当前上下文 → 目录树 → 怎么做 → 纪律；
//   ② 各模式的配置字段预填（env 只有键名、值留空；tree 三条默认约束）；
//   ③ 目录树大纲：缩进表达层级、带 id / sort，超上限截断并给读全量的命令；
//   ④ 凭据边界：设置只读白名单，routeApiKey / llmApiKey 的原文一个字不进提示词；
//   ⑤ 脏值不产生 undefined / null；全局会话 key 固定（宿主按 entryId 复用会话）。
import assert from 'node:assert/strict';
import { test } from 'node:test';

const {
  DSH_GLOBAL_MODES,
  DSH_GLOBAL_SESSION_KEY,
  DSH_SAFE_SETTING_KEYS,
  DSH_TREE_LIMIT,
  buildDshGlobalPrompt,
  presetDshConfig,
  treeOutlineLines,
} = await import('../../src/shared/dshGlobalTask.ts');

// 与 core/tree.ts 的 buildTree 同形（扁平、深度优先、带 parent / sort / childCount）。
const TREE = [
  { id: 'e_root', title: '资料', parent: null, sort: 0, tags: [], childCount: 1, hasChildren: true },
  { id: 'e_kid', title: '笔记', parent: 'e_root', sort: 1, tags: [], childCount: 0, hasChildren: false },
  { id: 'e_other', title: '工作', parent: null, sort: 2, tags: [], childCount: 0, hasChildren: false },
];

const CTX = { home: '/home/me/nx-sk', storePath: '/home/me/nx-sk/nxsk.db', tree: TREE, counts: { entries: 3 } };

test('提示词骨架：段序固定，任务与 CLI 口径都在', () => {
  const text = buildDshGlobalPrompt({ mode: 'tree', task: '把「笔记」挂到「资料」下', config: presetDshConfig('tree'), context: CTX });
  const heads = ['—— 任务 ——', '—— 配置字段', '—— 当前上下文', '—— 目录树', '—— 怎么做', '—— 纪律 ——'];
  let last = -1;
  for (const head of heads) {
    const at = text.indexOf(head);
    assert.ok(at > last, `段顺序应递增（${head}）：\n${text}`);
    last = at;
  }
  assert.match(text, /把「笔记」挂到「资料」下/);
  assert.match(text, /entry move/);
  assert.match(text, /—— 怎么做/);
  assert.equal(DSH_GLOBAL_MODES.length, 3, '三种模式：目录结构 / 环境与设置 / 自由任务');
});

test('配置字段：只列填了值的行；env 预填只有键名、值留空', () => {
  const env = presetDshConfig('env');
  assert.deepEqual(env.map((row) => row.key), [...DSH_SAFE_SETTING_KEYS]);
  assert.deepEqual(env.map((row) => row.value), DSH_SAFE_SETTING_KEYS.map(() => ''), 'env 的值留空（当前值只在上下文段）');
  const tree = presetDshConfig('tree');
  assert.equal(tree.length, 3, '目录结构预填三条约束');
  assert.ok(tree.some((row) => row.key === '约束'));

  const text = buildDshGlobalPrompt({
    mode: 'env',
    task: '把条数上限改成 8',
    config: [{ key: 'entryScopeLimit', value: '8' }, { key: 'historyCount', value: '' }],
  });
  assert.match(text, /- entryScopeLimit → 8/);
  assert.equal(text.includes('historyCount →'), false, '留空的行不该进提示词');
  assert.match(text, /setting set/);
  assert.match(text, /NX_SK_HOME/, '环境变量只给改法（进程级）');
});

test('目录树大纲：缩进表达层级、带 id 与 sort；超上限截断并给读全量的命令', () => {
  const lines = treeOutlineLines(TREE);
  assert.match(lines[0], /^- 资料（id=e_root · 根 · sort=0 · 子 1）$/);
  assert.match(lines[1], /^  - 笔记（id=e_kid · 父=e_root · sort=1）$/, '子条目应缩进两格');
  assert.match(lines[2], /^- 工作（id=e_other · 根 · sort=2）$/);

  const capped = treeOutlineLines(TREE, 2);
  assert.equal(capped.length, 3);
  assert.match(capped[2], /另有 1 条.*entry tree --json/);
  assert.deepEqual(treeOutlineLines([]), ['（库里还没有条目）']);
  assert.ok(DSH_TREE_LIMIT >= 50, '上限不能卡得太小，否则大纲没意义');
});

test('凭据不进提示词：routeApiKey / llmApiKey 的原文一个都不出现', () => {
  const settings = {
    entryScopeLimit: 5,
    defaultViewMode: 'card',
    routeApiKey: 'sk-live-should-not-leak',
    llmApiKey: 'sk-llm-should-not-leak',
    llmBaseUrl: 'https://example.invalid/v1',
  };
  const text = buildDshGlobalPrompt({
    mode: 'env',
    task: '看下设置',
    config: [],
    context: { settings, envOverrides: { NX_SK_PASSPHRASE: '已设置（口令模式）', NX_SK_HOME: null } },
  });
  assert.equal(text.includes('sk-live-should-not-leak'), false, 'Jev key 不能进提示词');
  assert.equal(text.includes('sk-llm-should-not-leak'), false, '大模型 key 不能进提示词');
  assert.equal(/routeApiKey=/.test(text), false);
  assert.equal(/llmApiKey=/.test(text), false);
  assert.match(text, /entryScopeLimit=5/);
  assert.match(text, /NX_SK_PASSPHRASE=已设置/, '环境变量覆盖只报状态，不报手持值');
});

test('脏值不产生 undefined / null；全局会话 key 固定', () => {
  const text = buildDshGlobalPrompt({ mode: 'custom', task: '', config: [{ key: '', value: '' }], context: {} });
  assert.equal(/undefined|null/.test(text), false, `提示词里漏了空值：\n${text}`);
  assert.match(text, /（任务正文没填/);
  assert.match(text, /（未知）/);
  assert.equal(DSH_GLOBAL_SESSION_KEY, 'nx-sk:dsh:global');
});
