// 当前 tab 的解析规则（activeView.ts）。
//
// 为什么值得单独测：这里出过的错都**不报错、只是落在错的地方**。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LEGACY_VIEW, normalizeViewId, resolveActiveView } from '../../src/web/frontend/route/activeView.ts';

const V = (id) => ({ id, kind: 'view' });
const tabs = [V('entries'), V('files'), V('settings')];

test('显式选择优先于兜底', () => {
  assert.equal(resolveActiveView('files', tabs).id, 'files');
});

test('没选过 → 落在第一个 tab（条目）', () => {
  assert.equal(resolveActiveView('', tabs).id, 'entries');
});

test('失效 id → 优雅降到第一个 tab（不报错、不空白）', () => {
  assert.equal(resolveActiveView('deleted-template', tabs).id, 'entries');
});

test('boot 之前绝不兜底（否则深链会被第一个工具页顶掉）', () => {
  assert.equal(resolveActiveView('', [V('files'), V('settings')], { booted: false }), null);
  // 但显式选择在 boot 前也认：深链要能直接生效
  assert.equal(resolveActiveView('files', [V('files')], { booted: false }).id, 'files');
});

test('旧别名仍可解析（#/backup → 设置：备份模块已删，落到设置页）', () => {
  assert.equal(LEGACY_VIEW.backup, 'settings');
  assert.equal(normalizeViewId('backup'), 'settings');
  assert.equal(normalizeViewId(''), '');
  assert.equal(resolveActiveView('backup', [V('settings')]).id, 'settings');
});