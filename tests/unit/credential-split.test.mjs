// 凭据分工（任务 #102）：**Jev 的 key 与条目里的「密钥」字段是两套东西**。
//
// 用户口径：「密钥那个字段只是存储取用给其他系统，不是给自己系统用的」。
// 于是：
//   · 条目里的 `secret` 字段 / `key set` 清单 = 给别的系统取用的凭据仓库；
//   · Jev 的 API key（nx-sk 自己用）= 设置表 `settings.routeApiKey`。
//
// 这条测试钉两件事：
//   ① **同一个名字两处都存时，nx-sk 读的是设置表那一份**（不偷偷从密钥条目取）；
//   ② `route key set` **不会**在条目里造出 / 改写任何密钥行（不往别人的仓库里写自己的凭据）；
//   ③ 代码侧：读 Jev key 的入口只有设置表这一条（`routeApiKey` 的读者清单可枚举）。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { useTempHome } from '../helpers.mjs';

await useTempHome('nx-sk-cred-split-');

const ROOT = fileURLToPath(new URL('../../', import.meta.url));

const entries = await import('../../src/modules/entries/service.ts');
const { routeKeySet, routeKeyClear } = await import('../../src/modules/route/service.ts');
const { resolveApiKey } = await import('../../src/modules/route/backends/jev.ts');

test('route key set 不往条目里写：密钥条目里不会冒出 Jev 的 key', async () => {
  await routeKeyClear();
  const plain = 'sk-own-system-credential-123456';
  await routeKeySet({ value: plain });
  try {
    // 条目侧看不到它（不建承载条目、不写 keys 清单）
    const all = await entries.listEntries({ limit: 1000 }).catch(() => null);
    const text = JSON.stringify(all ?? {});
    assert.ok(!text.includes(plain), 'route key set 把 key 写进了条目');
    // 反向：密钥清单里没有它
    const keys = await entries.keyList({}).catch(() => null);
    assert.ok(!JSON.stringify(keys ?? {}).includes(plain), 'key 清单里出现了 nx-sk 自己的凭据');
    assert.ok(!JSON.stringify(keys ?? {}).includes('routeApiKey'), 'key 清单里出现了 routeApiKey');
  } finally {
    await routeKeyClear();
  }
});

test('同名两处都有：nx-sk 只读设置表那一份，不偷偷用密钥条目', async () => {
  await routeKeyClear();
  // 在「密钥」清单里放一个同名条目——模拟用户把 Jev key 也存进了密钥条目（给别的系统用）
  await entries.keySet('routeApiKey', 'sk-from-keys-entry-should-not-win', {}).catch(() => {});
  await routeKeySet({ value: 'sk-from-settings-should-win' });
  try {
    const eff = await resolveApiKey();
    assert.equal(eff.key, 'sk-from-settings-should-win', 'nx-sk 读到了密钥条目里的值');
    assert.equal(eff.source, 'db');
  } finally {
    await routeKeyClear();
    await entries.keyRemove('routeApiKey', {}).catch(() => {});
  }
});

test('读 Jev key 的入口可枚举：只有 settings 的实现 + route 模块（后端与 key 命令）', async () => {
  // 静态断言：`readSecretSetting` 的调用点只允许落在 settings（实现）与 route（用 key 的模块）。
  // 新增第三个模块调用它时这条会红——提醒想清楚「这是不是又一条凭据泄漏路径」。
  const hits = [];
  const walk = async (dir) => {
    for (const e of await readdir(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isDirectory()) { await walk(p); continue; }
      if (!/\.(ts|tsx)$/.test(e.name)) continue;
      const src = readFileSync(p, 'utf8');
      if (src.includes('readSecretSetting')) hits.push(p.replace(ROOT, '').replace(/\\/g, '/'));
    }
  };
  await walk(join(ROOT, 'src'));
  assert.deepEqual(hits.sort(), [
    'src/modules/route/backends/jev.ts',
    'src/modules/route/service.ts',
    'src/modules/settings/service.ts',
  ], `readSecretSetting 的调用点变了：${hits.join(', ')}`);
});
