// 装饰式 action 的**新鲜度对账**：`actions/` 与 `_manifest.generated.ts` 不许漂移。
//
// 为什么必须有这条：清单是生成的静态 import，运行时不会去扫目录——所以「新建了
// action 文件却忘了跑 pnpm gen」在运行期是完全静默的（命令不在 help 里、路由 404）。
// 这里跑一次 `gen-actions.mjs --check`：它重算清单、与磁盘逐字节比对，过期即退出 1。
//
// 同时钉住「装饰式 action 与手写对象是同一个形状」：registry 里的 settings 两条
// action 必须带齐 id / cli / http / run / render，且 CLI 路径与 HTTP 路由能被解析回自己
// （consistency.test.mjs 另有全量断言；这里只守住这条新通道不漏字段）。
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const exec = promisify(execFile);
const ROOT = fileURLToPath(new URL('../..', import.meta.url));

test('action 清单与 actions/ 目录一致（改了 actions/ 必须跑 pnpm gen）', async () => {
  try {
    await exec(process.execPath, ['--import', 'tsx', 'scripts/gen-actions.mjs', '--check'], { cwd: ROOT });
  } catch (e) {
    assert.fail(`action 清单过期或生成失败：\n${e.stderr || e.stdout || e.message}`);
  }
});

test('装饰式 action 收进注册表后形状与手写对象一致', async () => {
  const { ACTIONS } = await import('../../src/runtime/registry.ts');
  const { cliPathsOf } = await import('../../src/runtime/spec.ts');
  for (const id of ['setting.get', 'setting.set']) {
    const a = ACTIONS.find((x) => x.id === id);
    assert.ok(a, `${id} 没有进注册表（settings 模块的装饰式装配漏了）`);
    assert.ok(cliPathsOf(a).length, `${id} 缺 CLI 命令`);
    assert.ok(Array.isArray(a.http) && a.http.length === 2, `${id} 缺 HTTP 路由`);
    assert.equal(typeof a.run, 'function', `${id} 缺 run`);
    assert.equal(typeof a.render, 'function', `${id} 缺 render`);
    assert.equal(a.module, 'settings', `${id} 的 module 归属不对`);
  }
});

test('全模块 action 都走「装饰器类 + 容器注入」：index.ts 不再手写 plain-object actions 数组', () => {
  const dir = join(ROOT, 'src/modules');
  const modules = readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
  let total = 0;
  for (const id of modules) {
    const index = readFileSync(join(dir, id, 'index.ts'), 'utf8');
    assert.equal(/actions\s*:\s*\[/.test(index), false, `${id}/index.ts 仍手写 actions 数组（必须走装饰器类 + createActions）`);
    assert.match(index, /new Container<[\w]+Deps>\(\)/, `${id}/index.ts 缺每模块依赖容器`);
    assert.match(index, /actions:\s*createActions\(ACTIONS,\s*\w+Container\)/, `${id}/index.ts 应使用 createActions(ACTIONS, 容器)`);
    const manifestPath = join(dir, id, 'actions/_manifest.generated.ts');
    assert.ok(existsSync(manifestPath), `${id} 缺 actions/_manifest.generated.ts（先跑 pnpm gen）`);
    const manifest = readFileSync(manifestPath, 'utf8');
    const classes = [...manifest.matchAll(/^\s+(\w+Action),$/gm)].map((m) => m[1]);
    assert.ok(classes.length > 0, `${id} 的 action 清单为空`);
    total += classes.length;
  }
  assert.equal(total, 137, '全模块 action 类总数变了？确认后同步本断言');
  for (const legacy of ['src/core/hub-actions.ts', 'src/modules/entries/task-actions.ts']) {
    assert.equal(existsSync(join(ROOT, legacy)), false, `旧式手写 action 文件应已删除：${legacy}`);
  }
});
