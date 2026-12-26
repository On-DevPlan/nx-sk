// 侧栏数据整理（#175 从 index.tsx 拆出）：第二行副标题判定与路径拼接。
import assert from 'node:assert/strict';
import { test } from 'node:test';

const { buildSubLines, fmtUpdated } = await import('../../src/web/frontend/components/appSidebar/sbTreeData.ts');

test('fmtUpdated：ISO → 本地 YYYY-MM-DD；无效 / 缺失 → 空串', () => {
  assert.equal(fmtUpdated('2026-12-26T08:30:00'), '2026-12-26');
  assert.equal(fmtUpdated('2026-01-05T00:00:00'), '2026-01-05');
  assert.equal(fmtUpdated(''), '');
  assert.equal(fmtUpdated(undefined), '');
  assert.equal(fmtUpdated('not-a-date'), '');
});

test('buildSubLines：短且不撞前缀的条目不补副标题；长标题 / 同前缀兄弟才补', () => {
  const tree = [
    { id: 'short', parent: null, title: '短标题' },
    { id: 'p', parent: null, title: '父目录', updatedAt: '2026-12-20T00:00:00' },
    { id: 'long', parent: 'p', title: '一个很长很长很长的条目标题', updatedAt: '2026-12-26T09:00:00' },
    { id: 's1', parent: 'p', title: '项目甲乙丙' },
    { id: 's2', parent: 'p', title: '项目甲乙丁' },
    { id: 'lonely', parent: null, title: '无日期长标题超过九个字' },
  ];
  const subs = buildSubLines(tree);
  assert.equal(subs.has('short'), false, '短且唯一前缀不需要副标题');
  assert.equal(subs.get('long'), '父目录 · 2026-12-26', '长标题补 所属路径 · 更新时间');
  assert.equal(subs.get('s1'), '父目录', '同前缀兄弟哪怕很短也要靠路径区分');
  assert.equal(subs.get('s2'), '父目录');
  assert.equal(subs.get('lonely'), '根条目', '既没路径也没日期的长标题退到「根条目」');
  assert.equal(subs.has('p'), false, '父目录自身短标题不补副标题');
});

test('buildSubLines：没有路径 / 更新时间时退到 tags / 子条目数，且防环', () => {
  const tree = [
    { id: 'a', parent: null, title: '一个超过九个字的长标题', tags: ['x', 'y', 'z'] },
    { id: 'b', parent: null, title: '一个超过九个字的长标题二', childCount: 3 },
    { id: 'c1', parent: 'c2', title: '一个超过九个字的长标题三' },
    { id: 'c2', parent: 'c1', title: '环' },
  ];
  const subs = buildSubLines(tree);
  assert.equal(subs.get('a'), '#x #y', '无路径无日期时取前两个 tag');
  assert.equal(subs.get('b'), '3 个子条目');
  assert.equal(subs.get('c1'), '环', '父子成环时只带上一级，不死循环');
});
