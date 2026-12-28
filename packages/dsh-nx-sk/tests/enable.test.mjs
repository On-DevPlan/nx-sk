// @nx-sk/dsh-nx-sk · 启用脚本测试：在临时 DSH_HOME 里真跑 enable.mjs（不碰 ~/.dsh）。
//
// 钉三件事：
//   1. 首次启用：按 web 模板建 profile、装插件，profile 的 dependencies 与 bundles
//      都含 @nx-sk/dsh-nx-sk，dump-config 出现 `- id: nx-sk-dsh`；
//   2. 幂等复跑：识别已装并跳过 add，验证仍然通过；
//   3. --dry-run 只打印、不落盘。
// 本机没有 dsh（DSH_BIN_JS / .tool/dsh / PATH）或没有 pnpm 时跳过——这是集成测试。
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const PKG_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const REPO_ROOT = resolve(PKG_ROOT, '..', '..');
const ENABLE = join(PKG_ROOT, 'scripts', 'enable.mjs');
const PLUGIN = '@nx-sk/dsh-nx-sk';

function onPath(cmd) {
  const probe = process.platform === 'win32'
    ? spawnSync('where', [cmd], { encoding: 'utf8', windowsHide: true })
    : spawnSync('which', [cmd], { encoding: 'utf8' });
  return probe.status === 0;
}

function dshAvailable() {
  const fromEnv = process.env.DSH_BIN_JS;
  if (fromEnv && existsSync(fromEnv)) return true;
  const local = join(REPO_ROOT, '.tool', 'dsh', 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js');
  if (existsSync(local)) return true;
  return onPath('dsh');
}

function runEnable(home, args = []) {
  return spawnSync(process.execPath, [ENABLE, '--profile', 'nxsk-enable-test', '--dsh-home', home, ...args], {
    encoding: 'utf8',
    timeout: 170_000,
    windowsHide: true,
    env: { ...process.env, DSH_HOME: home },
  });
}

test('enable：临时 DSH_HOME 首次启用 + 幂等复跑 + dry-run 不落盘', { timeout: 200_000 }, async (t) => {
  if (!dshAvailable()) {
    t.skip('本机没有 dsh 0.4（DSH_BIN_JS / .tool/dsh / PATH）');
    return;
  }
  if (!onPath('pnpm')) {
    t.skip('dsh plugin add 需要 PATH 上的 pnpm');
    return;
  }

  const home = await mkdtemp(join(tmpdir(), 'nx-sk-dsh-enable-'));
  try {
    const dry = runEnable(home, ['--dry-run']);
    assert.equal(dry.status, 0, `dry-run 失败：\n${dry.stdout}\n${dry.stderr}`);
    assert.equal(existsSync(join(home, 'profiles')), false, 'dry-run 不应创建 profile');

    const first = runEnable(home);
    assert.equal(first.status, 0, `首次启用失败：\n${first.stdout}\n${first.stderr}`);
    assert.match(first.stdout, /已安装/, '首次应真的执行安装');
    assert.match(first.stdout, /id: nx-sk-dsh/, 'dump-config 验证应通过');

    const pkg = JSON.parse(await readFile(join(home, 'profiles', 'nxsk-enable-test', 'package.json'), 'utf8'));
    assert.ok(pkg.dependencies[PLUGIN], 'profile 依赖应含本包');
    assert.ok(pkg.dsh.profile.bundles.includes(PLUGIN), 'profile bundles 应含本包');

    const second = runEnable(home);
    assert.equal(second.status, 0, `幂等复跑失败：\n${second.stdout}\n${second.stderr}`);
    assert.match(second.stdout, /跳过 add/, '已装时应跳过 add');
    assert.match(second.stdout, /配置确认无误/, '复跑应确认配置');
  } finally {
    await rm(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
  }
});
