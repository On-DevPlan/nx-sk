// Jev API key 的存放口径：**在设置表里**（`settings.routeApiKey` 这一行），值是密文对象。
//
// 沿革（别把两个版本的口径搞混）：
//   · 任务 #96 / #101：key 存 meta 表的 `secret:routeApiKey`，**不进 settings**；
//   · 任务 #102（当前）：用户要求「setting 表里要看得见我的 jev token」——
//     key 成为设置表的正式一项 `routeApiKey`，但值是 AES-256-GCM 密文对象，
//     明文不进设置表、不进 /api/bootstrap、不进 /api/settings，只有 `route key get`（CLI）给原文。
//
// 同时钉住凭据分工（用户口径）：条目里的「密钥」字段 / `key set` 清单是**给别的系统取用**的，
// nx-sk 自己用的 Jev key 不走那条路。
//
// 这里只做**文档侧**断言；代码侧的落盘/出口由 tests/unit/route.test.mjs 钉。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const read = (p) => readFileSync(new URL(p, `file://${ROOT}/`), 'utf8');

const A16 = 'assets/nx-sk/references/A16-按需求定位条目.md';
const SKILL = 'assets/nx-sk/SKILL.md';

test('手册不再出现过时说法（「只从环境变量读 / 不进仓库 / 不进设置」）', () => {
  for (const p of [A16, SKILL]) {
    const text = read(p);
    for (const stale of ['只从环境变量读', '不进仓库', '不进 settings', '不进 /api/bootstrap', '不进设置']) {
      assert.ok(!text.includes(stale), `${p} 仍有过时说法「${stale}」`);
    }
  }
});

test('手册讲清 key 在设置表里、值是密文、看原文用 route key get', () => {
  const text = read(A16);
  assert.match(text, /route key set/, '手册要给出 `route key set` 的存 key 命令');
  assert.match(text, /route key get/, '手册要给出「看原文」的命令（route key get）');
  assert.match(text, /设置表/, '手册要点明 key 存在设置表里（用户要求「setting 表里看得见」）');
  assert.match(text, /routeApiKey/, '手册要点名那一行是 settings.routeApiKey');
  assert.match(text, /密文/, '手册要说明值是密文（不是明文）');
  assert.match(text, /环境变量[^\n]*优先|优先[^\n]*环境变量/, '手册要说明环境变量优先于库里的值');
});

test('手册讲清凭据分工：密钥条目是给别的系统用的，Jev key 不是', () => {
  const text = read(A16);
  assert.match(text, /给别的系统/, '手册要说明「密钥」条目是给别的系统取用的');
  assert.match(text, /自己/, '手册要说明 nx-sk 自己的凭据（Jev key）不走密钥条目');
});

test('设置页确实提供了 Jev key 的存 / 显示 / 清入口', () => {
  const settings = read('src/web/frontend/pages/settings/index.tsx');
  assert.match(settings, /\/api\/route\/key/, '设置页没有调用 route key 的存取接口');
  assert.match(settings, /\/api\/route\/key\/value/, '设置页缺少「显示（打码值）」入口');
  assert.match(settings, /保存 key/, '设置页缺少「保存 key」按钮');
  assert.match(settings, /清除/, '设置页缺少「清除」key 的入口');
});
