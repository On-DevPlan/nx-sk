// Jev API key 的存放口径：**在库里**（meta 表的密文），不在「设置表」里。
//
// 任务 #101 的来由：随包手册曾写着「key 只从环境变量读，不进 settings、不进仓库」——
// 那是任务 #96 早期版本的说明，后来 key 存储已改成「加密存本机库的 meta 表」，
// 但手册没同步，用户看到旧截图后问「为什么 token 不放 db 里」。
//
// 这里把口径钉成可机检的三条：
//   ① 手册（assets/nx-sk）不许再出现「只从环境变量读 / 不进仓库」这类**过时**说法；
//   ② 手册要明确 `route key set` 与 meta 密文，并解释「为什么不放设置表」（设置表明文）；
//   ③ 代码侧：key 存 meta（secret:routeApiKey），不进 settings 对象（route.test.mjs 已钉，这里只做文档侧）。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const read = (p) => readFileSync(new URL(p, `file://${ROOT}/`), 'utf8');

const A16 = 'assets/nx-sk/references/A16-按需求定位条目.md';
const SKILL = 'assets/nx-sk/SKILL.md';

test('手册不再声称 Jev key「只从环境变量读 / 不进仓库」', () => {
  for (const p of [A16, SKILL]) {
    const text = read(p);
    for (const stale of ['只从环境变量读', '不进仓库', '不进 settings', '不进 /api/bootstrap']) {
      assert.ok(!text.includes(stale), `${p} 仍有过时说法「${stale}」——key 现已加密存本机库（meta 表）`);
    }
  }
});

test('手册讲清 key 存哪里，并回答「为什么不放设置表」', () => {
  const text = read(A16);
  assert.match(text, /route key set/, '手册要给出 `route key set` 的存 key 命令');
  assert.match(text, /meta/, '手册要点明 key 存在 meta 表（而不是 settings 表）');
  assert.match(text, /明文/, '手册要解释「设置表是明文，所以不放 key」');
  assert.match(text, /环境变量[^\n]*优先|优先[^\n]*环境变量/, '手册要说明环境变量优先于库里的值');
});

test('设置页确实提供了 Jev key 的存 / 清入口（不只是环境变量）', () => {
  const settings = read('src/web/frontend/pages/settings/index.tsx');
  assert.match(settings, /\/api\/route\/key/, '设置页没有调用 route key 的存取接口');
  assert.match(settings, /保存 key/, '设置页缺少「保存 key」按钮');
  assert.match(settings, /清除/, '设置页缺少「清除」key 的入口');
});
