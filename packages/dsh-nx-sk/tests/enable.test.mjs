// dsh-nx-sk · 启用脚本测试：在临时 DSH_HOME 里真跑 enable.mjs（不碰 ~/.dsh）。
//
// 钉四件事：
//   1. 首次启用：按 web 模板建 profile、装插件，profile 的 dependencies 与 bundles
//      都含 dsh-nx-sk，dump-config 出现且只出现一条 `- id: nx-sk-dsh`；
//   2. 幂等复跑：识别已装并跳过 add，验证仍然通过；
//   3. --dry-run 只打印、不落盘；
//   4. 旧包名迁移：profile 里装着 @nx-sk/dsh-nx-sk 时，enable 会先 remove 旧包再装新包
//      （package.json 留 .bak 备份），dump-config 恰好一条 `- id: nx-sk-dsh`；
//   5. --auto（build 链路）：没 profile / 没装过 → 跳过不落盘；已 link 本仓库 → 快路径跳过。
// 本机没有 dsh（DSH_BIN_JS / .tool/dsh / PATH）或没有 pnpm 时跳过——这是集成测试。
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const PKG_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const REPO_ROOT = resolve(PKG_ROOT, '..', '..');
const ENABLE = join(PKG_ROOT, 'scripts', 'enable.mjs');
const PLUGIN = 'dsh-nx-sk';
const LEGACY_PLUGIN = '@nx-sk/dsh-nx-sk';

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
    assert.match(first.stdout, /恰好一条 `- id: nx-sk-dsh`/, 'dump-config 验证应通过');

    const pkg = JSON.parse(await readFile(join(home, 'profiles', 'nxsk-enable-test', 'package.json'), 'utf8'));
    assert.ok(pkg.dependencies[PLUGIN], 'profile 依赖应含本包');
    assert.ok(pkg.dsh.profile.bundles.includes(PLUGIN), 'profile bundles 应含本包');
    assert.equal(pkg.dependencies[LEGACY_PLUGIN], undefined, '不应残留旧包名');

    const second = runEnable(home);
    assert.equal(second.status, 0, `幂等复跑失败：\n${second.stdout}\n${second.stderr}`);
    assert.match(second.stdout, /跳过 add/, '已装时应跳过 add');
    assert.match(second.stdout, /配置确认无误/, '复跑应确认配置');
  } finally {
    await rm(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
  }
});

test('enable：装着旧包名 @nx-sk/dsh-nx-sk 的 profile 会被迁移到 dsh-nx-sk', { timeout: 240_000 }, async (t) => {
  if (!dshAvailable()) {
    t.skip('本机没有 dsh 0.4（DSH_BIN_JS / .tool/dsh / PATH）');
    return;
  }
  if (!onPath('pnpm')) {
    t.skip('dsh plugin add/remove 需要 PATH 上的 pnpm');
    return;
  }

  const home = await mkdtemp(join(tmpdir(), 'nx-sk-dsh-migrate-'));
  try {
    // 用旧包名先装一遍（装的还是本仓库的目录，但 profile 依赖里记的是旧名）
    const seed = runEnable(home);
    assert.equal(seed.status, 0, `种子安装失败：\n${seed.stdout}\n${seed.stderr}`);

    // 手工把 profile 改回旧包名形态（模拟 #184/#185 时代的 profile）
    const profileDir = join(home, 'profiles', 'nxsk-enable-test');
    const pkgPath = join(profileDir, 'package.json');
    const pkg = JSON.parse(await readFile(pkgPath, 'utf8'));
    const migrated = {
      ...pkg,
      dependencies: { [LEGACY_PLUGIN]: pkg.dependencies[PLUGIN] },
      dsh: { ...pkg.dsh, profile: { ...pkg.dsh.profile, bundles: pkg.dsh.profile.bundles.map((b) => (b === PLUGIN ? LEGACY_PLUGIN : b)) } },
    };
    await writeFile(pkgPath, `${JSON.stringify(migrated, null, 2)}\n`, 'utf8');
    // 旧名在 node_modules 里已不存在（目录还是那个目录），把 node_modules 里的旧名目录补上，
    // 让 dsh plugin remove 有东西可摘（它只是 pnpm remove，按名字走，目录在不在都行——这里保证真实）。
    const legacyDir = join(profileDir, 'node_modules', '@nx-sk', 'dsh-nx-sk');
    await mkdir(legacyDir, { recursive: true });
    await writeFile(join(legacyDir, 'package.json'), JSON.stringify({ name: LEGACY_PLUGIN, version: '0.1.0', dsh: { bundle: { patch: './cordis.patch.yml' } } }, null, 2), 'utf8');

    const migrate = runEnable(home);
    assert.equal(migrate.status, 0, `迁移失败：\n${migrate.stdout}\n${migrate.stderr}`);
    assert.match(migrate.stdout, /迁移 @nx-sk\/dsh-nx-sk/, '应识别旧包名并迁移');
    assert.match(migrate.stdout, /已从 profile 移除 @nx-sk\/dsh-nx-sk/, '应真的执行 remove');

    const after = JSON.parse(await readFile(pkgPath, 'utf8'));
    assert.ok(after.dependencies[PLUGIN], '迁移后应装上新包名');
    assert.equal(after.dependencies[LEGACY_PLUGIN], undefined, '迁移后不应残留旧包名');
    assert.ok(after.dsh.profile.bundles.includes(PLUGIN), 'bundles 应含新包名');
    assert.equal(after.dsh.profile.bundles.includes(LEGACY_PLUGIN), false, 'bundles 不应残留旧包名');
    assert.equal(existsSync(`${pkgPath}.bak`), true, '迁移前应备份 package.json');
    assert.match(migrate.stdout, /恰好一条 `- id: nx-sk-dsh`/, '迁移后 dump-config 应恰好一条插件 entry');
  } finally {
    await rm(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
  }
});

test('enable --auto（build 链路）：没 profile 跳过；已 link 快路径跳过；都不落盘', { timeout: 60_000 }, async (t) => {
  if (!dshAvailable()) {
    t.skip('本机没有 dsh 0.4（DSH_BIN_JS / .tool/dsh / PATH）');
    return;
  }

  const home = await mkdtemp(join(tmpdir(), 'nx-sk-dsh-auto-'));
  try {
    // 没有 profile：--auto 应跳过且不创建
    const none = runEnable(home, ['--auto']);
    assert.equal(none.status, 0, `--auto（无 profile）失败：\n${none.stdout}\n${none.stderr}`);
    assert.match(none.stdout, /跳过/, '无 profile 应跳过');
    assert.equal(existsSync(join(home, 'profiles')), false, '--auto 不应创建 profile');

    // 手工造一个「已 link 到本仓库」的 profile（不动 dsh，只写文件）
    const profileDir = join(home, 'profiles', 'nxsk-enable-test');
    await mkdir(profileDir, { recursive: true });
    const linked = {
      name: 'dsh-profile-nxsk-enable-test',
      private: true,
      dependencies: { [PLUGIN]: `link:${PKG_ROOT.replace(/\\/g, '/')}` },
      dsh: { profile: { bundles: ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app', PLUGIN] } },
    };
    await writeFile(join(profileDir, 'package.json'), `${JSON.stringify(linked, null, 2)}\n`, 'utf8');
    // pnpm add -w 只在 workspace 里跑；dsh 初始化的 profile 都带这份清单，手工造的也要补
    await writeFile(join(profileDir, 'pnpm-workspace.yaml'), 'packages:\n  - .\n\nnodeLinker: hoisted\nautoInstallPeers: false\n', 'utf8');

    const linkedRun = runEnable(home, ['--auto']);
    assert.equal(linkedRun.status, 0, `--auto（已 link）失败：\n${linkedRun.stdout}\n${linkedRun.stderr}`);
    assert.match(linkedRun.stdout, /已 link 到本仓库/, '已 link 应走快路径');
    const after = JSON.parse(await readFile(join(profileDir, 'package.json'), 'utf8'));
    assert.deepEqual(after, linked, '已 link 时 profile 应保持原样');

    // 半成品 profile（缺 pnpm-workspace.yaml）：--auto 应跳过而不是让 pnpm 报错
    const halfBakedDir = join(home, 'profiles', 'nxsk-half-baked');
    await mkdir(halfBakedDir, { recursive: true });
    const halfPkg = { name: 'half-baked', private: true, dependencies: { [PLUGIN]: '0.1.0' }, dsh: { profile: { bundles: [PLUGIN] } } };
    await writeFile(join(halfBakedDir, 'package.json'), `${JSON.stringify(halfPkg, null, 2)}\n`, 'utf8');
    const halfBaked = runEnable(home, ['--profile', 'nxsk-half-baked', '--auto']);
    assert.equal(halfBaked.status, 0, `--auto（半成品 profile）失败：\n${halfBaked.stdout}\n${halfBaked.stderr}`);
    assert.match(halfBaked.stdout, /缺 pnpm-workspace\.yaml/, '半成品 profile 应跳过');
    const halfAfter = await readFile(join(halfBakedDir, 'package.json'), 'utf8');
    assert.equal(JSON.parse(halfAfter).dependencies[PLUGIN], '0.1.0', '半成品 profile 应保持原样');
    assert.equal(existsSync(join(halfBakedDir, 'pnpm-workspace.yaml')), false, '不应替半成品 profile 补清单');

    // 装过但不是 link（registry 形态）：--auto 应动手改指本仓库
    const registry = {
      ...linked,
      dependencies: { [PLUGIN]: '0.1.0' },
    };
    await writeFile(join(profileDir, 'package.json'), `${JSON.stringify(registry, null, 2)}\n`, 'utf8');
    if (!onPath('pnpm')) {
      t.skip('dsh plugin add 需要 PATH 上的 pnpm（registry→link 分支）');
      return;
    }
    const relink = runEnable(home, ['--auto']);
    assert.equal(relink.status, 0, `--auto（registry→link）失败：\n${relink.stdout}\n${relink.stderr}`);
    const afterRelink = JSON.parse(await readFile(join(profileDir, 'package.json'), 'utf8'));
    assert.match(String(afterRelink.dependencies[PLUGIN]), /^link:/, 'registry 形态应被改回 link');
  } finally {
    await rm(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
  }
});
