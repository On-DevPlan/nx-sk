// 退役设置键：旧导航配置（navGroups / navHidden / navOrder / navTree 等）在
// normalize 与 loadStore 之后都不应再出现在 settings 里。
//
// 机制在 src/core/store-shape.ts 的 normalize：读边界把名单里的键 delete 掉。
// loadStore 只做内存收口；库里的行在下一次写（writeStore 全量重写 settings）时消失。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { useTempHome } from '../helpers.mjs';

await useTempHome('nx-sk-retired-settings-');

const { normalize } = await import('../../src/core/store-shape.ts');
const { loadStore, mutateStore } = await import('../../src/core/store.ts');
const { dbFile } = await import('../../src/core/paths.ts');

const RETIRED = ['navTree', 'navGroups', 'navHidden', 'navOrder', 'defaultEntry'];
const AT = '2026-12-15T00:00:00.000Z';

function insertNavTreeRow(value) {
  const db = new DatabaseSync(dbFile());
  db.prepare('INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES (?,?,?)').run('navTree', value, AT);
  db.close();
}

function navTreeRowCount() {
  const db = new DatabaseSync(dbFile(), { readOnly: true });
  const row = db.prepare("SELECT COUNT(*) AS n FROM settings WHERE key = 'navTree'").get();
  db.close();
  return Number(row.n);
}

test('normalize：退役设置键被删掉，无关键保留', () => {
  const store = normalize({
    settings: {
      navTree: [{ id: 's_legacy', title: '旧导航' }],
      navGroups: [],
      navHidden: ['x'],
      navOrder: ['y'],
      defaultEntry: 'e_legacy',
      autoSaveFields: true,
    },
  });
  for (const key of RETIRED) assert.equal(key in store.settings, false, `${key} 应已退役`);
  assert.equal(store.settings.autoSaveFields, true, '无关设置项不能被误删');
});

test('loadStore 后 settings 不再有 navTree；下一次写入物理删掉该行', async () => {
  await loadStore(); // 建临时库
  insertNavTreeRow(JSON.stringify([{ id: 's_legacy', title: '旧导航' }]));
  assert.equal(navTreeRowCount(), 1, '前置：库里应有一行 navTree');

  const store = await loadStore();
  assert.equal('navTree' in store.settings, false, '加载后 settings 里不应再有 navTree');

  // 任意一次写入都会全量重写 settings，把退役键从库里带走。
  await mutateStore((s) => {
    s.settings.autoSaveFields = false;
    return true;
  });
  assert.equal(navTreeRowCount(), 0, '写入后库里不应再有 navTree 行');
  const reloaded = await loadStore();
  assert.equal('navTree' in reloaded.settings, false, '重载后仍不应有 navTree');
});