// 任务 #66：侧边栏目录首次展示默认展开还是收起（设置项 sidebarDefaultExpand）。
//
// 钉住三件事：
//   ① 默认必须是「开」（展开）——不改变现有用户的观感；
//   ② 进设置清单与 schema（boolean 型），面板设置页与 CLI `setting set` 共用同一份；
//   ③ 可经 `setting set` 写关/写开，读回一致。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { useTempHome } from '../helpers.mjs';

await useTempHome('nx-sk-sbexpand-');

const { defaultSettings } = await import('../../src/core/store-shape.ts');
const { SETTING_KEYS, getSettings, updateSettings, settingsSchema } = await import('../../src/modules/settings/service.ts');

test('偏好：sidebarDefaultExpand 默认开（展开）、进设置清单、可经 setting set 写', async () => {
  assert.equal(defaultSettings().sidebarDefaultExpand, true, '默认必须是展开（保持现状观感）');
  assert.ok(SETTING_KEYS.includes('sidebarDefaultExpand'));
  const item = settingsSchema().find((x) => x.key === 'sidebarDefaultExpand');
  assert.ok(item, '设置 schema 里应有这一项');
  assert.equal(item.type, 'boolean');

  await updateSettings({ set: { sidebarDefaultExpand: false } });
  assert.equal((await getSettings()).settings.sidebarDefaultExpand, false);
  await updateSettings({ set: { sidebarDefaultExpand: true } });
  assert.equal((await getSettings()).settings.sidebarDefaultExpand, true);
});
