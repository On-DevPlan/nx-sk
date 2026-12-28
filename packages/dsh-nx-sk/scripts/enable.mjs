// @nx-sk/dsh-nx-sk · 一条命令启用：把 nx-sk 插件装进某个 dsh profile 并自检
//
// 回答「如何启用」：不用记安装/验证步骤，跑一遍就知道哪一步不满足。
//
// 用法（仓库根）：
//   pnpm run enable:dsh                       # 默认装进 profile「web」（$DSH_HOME 或 ~/.dsh）
//   pnpm run enable:dsh -- --profile nxsk     # 别的 profile（不存在会按 web 模板建）
//   pnpm run enable:dsh -- --dry-run          # 只打印要做什么，不动手
//
// 步骤（幂等）：
//   1. dsh 版本满足本包 engines.dsh（>=0.4.0-0 <0.5.0）；
//   2. profile 不存在时按 web 模板建出来；
//   3. dsh plugin --profile <name> add -w <本包>（依赖里已有就跳过）；
//   4. dsh --profile <name> --dump-config 里出现 `- id: nx-sk-dsh`；
//   5. 仓库 dist/web 前端里含 dsh 桥（data-dsh-send）——没有就先 pnpm build；
//   6. PATH 上有 nx-sk CLI（autoStart 靠它拉起 nx-sk serve）。
//
// 只写 $DSH_HOME/profiles/<name>，不动 nx-sk 数据；装完重启 dsh web 生效。
import { existsSync } from 'node:fs';
import { readFile, readdir } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { homedir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const PKG_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const REPO_ROOT = resolve(PKG_ROOT, '..', '..');
const PLUGIN_NAME = '@nx-sk/dsh-nx-sk';

function parseArgs(argv) {
  const out = {
    profile: 'web',
    dryRun: false,
    help: false,
    dshHome: process.env.DSH_HOME || join(homedir(), '.dsh'),
  };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--profile') out.profile = argv[++i];
    else if (a === '--dsh-home') out.dshHome = argv[++i];
    else if (a === '--dry-run') out.dryRun = true;
    else if (a === '--help' || a === '-h') out.help = true;
    else throw new Error(`未知参数：${a}`);
  }
  if (!out.profile) throw new Error('--profile 不能为空');
  if (!out.dshHome) throw new Error('--dsh-home 不能为空');
  return out;
}

/** dsh 定位与调用：DSH_BIN_JS → 仓库 .tool/dsh → PATH；PATH 上的 .cmd 在 Windows 需 shell。 */
function makeDsh() {
  const fromEnv = process.env.DSH_BIN_JS;
  if (fromEnv && existsSync(fromEnv)) {
    return { argv: (a) => [process.execPath, fromEnv, ...a], shell: false, label: fromEnv };
  }
  const local = join(REPO_ROOT, '.tool', 'dsh', 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js');
  if (existsSync(local)) {
    return { argv: (a) => [process.execPath, local, ...a], shell: false, label: local };
  }
  return { argv: (a) => ['dsh', ...a], shell: process.platform === 'win32', label: 'dsh（PATH）' };
}

function shellQuote(token) {
  const s = String(token);
  return /[\s"&|<>^]/.test(s) ? `"${s.replace(/"/g, '\\"')}"` : s;
}

function run(dsh, args, env) {
  const full = dsh.argv(args);
  const opts = { env, encoding: 'utf8', timeout: 180_000, cwd: REPO_ROOT, windowsHide: true };
  // 已知 bin.js 走 node；PATH 上的 dsh 在 Windows 是 .cmd，必须拼成一条命令行交给 shell。
  if (dsh.shell) return spawnSync(full.map(shellQuote).join(' '), { ...opts, shell: true });
  return spawnSync(full[0], full.slice(1), opts);
}

/** 粗略 semver 比较（只支持 x.y.z(-pre)，够判 engines.dsh 的范围）。 */
function parseVersion(v) {
  const m = String(v).match(/^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/);
  if (!m) return null;
  return { major: Number(m[1]), minor: Number(m[2]), patch: Number(m[3]), pre: m[4] ?? null };
}

function cmp(a, b) {
  for (const key of ['major', 'minor', 'patch']) {
    if (a[key] !== b[key]) return a[key] - b[key];
  }
  if (a.pre === b.pre) return 0;
  if (a.pre === null) return 1;
  if (b.pre === null) return -1;
  return a.pre < b.pre ? -1 : 1;
}

/** 引擎范围形如 '>=0.4.0-0 <0.5.0'：逐条比较。 */
function satisfies(version, range) {
  const parsed = parseVersion(version);
  if (!parsed) return false;
  for (const clause of String(range).split(/\s+/).filter(Boolean)) {
    const m = clause.match(/^(>=|<=|>|<|=)?\s*(.+)$/);
    if (!m) return false;
    const op = m[1] || '=';
    const bound = parseVersion(m[2]);
    if (!bound) return false;
    const diff = cmp(parsed, bound);
    if (op === '>=' && diff < 0) return false;
    if (op === '<=' && diff > 0) return false;
    if (op === '>' && diff <= 0) return false;
    if (op === '<' && diff >= 0) return false;
    if (op === '=' && diff !== 0) return false;
  }
  return true;
}

/** dist/web/public/assets 里有没有 dsh 桥标记（前端没重新构建的话按钮不会出现）。 */
async function distHasDshBridge() {
  const assetsDir = join(REPO_ROOT, 'dist', 'web', 'public', 'assets');
  if (!existsSync(assetsDir)) return null;
  const names = (await readdir(assetsDir)).filter((f) => /\.js$/i.test(f));
  for (const name of names) {
    const text = await readFile(join(assetsDir, name), 'utf8');
    // 前端里没有字面量 `embed=dsh`（是 URLSearchParams.get('embed') === 'dsh' 拼出来的），
    // 认「交给 DSH」按钮的标记属性 data-dsh-send。
    if (text.includes('data-dsh-send')) return true;
  }
  return false;
}

/** autoStart 默认用 PATH 上的 nx-sk CLI 拉起 serve；只探测存在性。 */
function cliOnPath(env) {
  const probe = process.platform === 'win32'
    ? spawnSync('where', ['nx-sk'], { env, encoding: 'utf8', windowsHide: true })
    : spawnSync('which', ['nx-sk'], { env, encoding: 'utf8' });
  return probe.status === 0;
}

function log(kind, text) {
  const tag = { ok: '✔', warn: '⚠', fail: '✘', info: '·' }[kind];
  process.stdout.write(`${tag} ${text}\n`);
}

function fail(text) {
  log('fail', text);
  process.exitCode = 1;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    process.stdout.write('用法：node packages/dsh-nx-sk/scripts/enable.mjs [--profile web] [--dsh-home <dir>] [--dry-run]\n');
    return;
  }

  const profileDir = join(opts.dshHome, 'profiles', opts.profile);
  const profilePkgPath = join(profileDir, 'package.json');
  const env = { ...process.env, DSH_HOME: opts.dshHome };
  const dsh = makeDsh();
  const restart = `dsh ${opts.profile === 'web' ? 'web' : `--profile ${opts.profile} web`}`;

  if (opts.dryRun) {
    log('info', `dsh = ${dsh.label}；DSH_HOME = ${opts.dshHome}；目标 profile = ${opts.profile}`);
    log('info', '将执行：版本核对 → 必要时按 web 模板建 profile → dsh plugin add -w <本包> → dump-config 验证 → 查前端桥与 nx-sk CLI');
    log('info', `装完重启：${restart}（默认 http://127.0.0.1:3080）`);
    return;
  }

  log('info', `dsh = ${dsh.label}；DSH_HOME = ${opts.dshHome}；目标 profile = ${opts.profile}`);

  // ── 1. dsh 版本 ────────────────────────────────────────────────────────────
  const verRes = run(dsh, ['--version'], env);
  if (verRes.status !== 0) {
    fail(`找不到可用的 dsh（${dsh.label}）：${(verRes.stderr || verRes.stdout || '').trim() || `exit ${verRes.status}`}`);
    return;
  }
  const version = String(verRes.stdout || '').trim().split(/\s+/).pop() || '';
  const manifest = JSON.parse(await readFile(join(PKG_ROOT, 'package.json'), 'utf8'));
  const engine = manifest.engines?.dsh || '';
  if (satisfies(version, engine)) {
    log('ok', `dsh ${version} 满足 engines.dsh（${engine}）`);
  } else {
    log('warn', `dsh ${version} 不满足本包 engines.dsh（${engine}），插件可能加载失败；仍继续，请自行确认兼容性。`);
  }

  // ── 2. profile 存在性 ──────────────────────────────────────────────────────
  if (existsSync(profilePkgPath)) {
    log('ok', `profile「${opts.profile}」已存在（${profileDir}）`);
  } else {
    log('info', `profile「${opts.profile}」不存在，按 web 模板新建：dsh --profile ${opts.profile} --from-default-profile web --help`);
    const res = run(dsh, ['--profile', opts.profile, '--from-default-profile', 'web', '--help'], env);
    if (res.status !== 0 || !existsSync(profilePkgPath)) {
      fail(`建 profile 失败：\n${String(res.stdout || '').slice(-1500)}\n${String(res.stderr || '').slice(-1500)}`);
      return;
    }
    log('ok', `profile「${opts.profile}」已按 web 模板建好`);
  }

  // ── 3. 装插件（幂等） ──────────────────────────────────────────────────────
  const profilePkg = JSON.parse(await readFile(profilePkgPath, 'utf8'));
  const already = profilePkg.dependencies?.[PLUGIN_NAME];
  let installed = false;
  if (already) {
    log('ok', `${PLUGIN_NAME} 已装在 profile「${opts.profile}」（${already}），跳过 add`);
  } else {
    log('info', `安装 ${PLUGIN_NAME}：dsh plugin --profile ${opts.profile} add -w ${PKG_ROOT}`);
    const res = run(dsh, ['plugin', '--profile', opts.profile, 'add', '-w', PKG_ROOT], env);
    if (res.status !== 0) {
      fail(`dsh plugin add 失败：\n${String(res.stdout || '').slice(-1500)}\n${String(res.stderr || '').slice(-1500)}`);
      return;
    }
    installed = true;
    log('ok', `${PLUGIN_NAME} 已安装`);
  }

  // ── 4. dump-config 验证 ────────────────────────────────────────────────────
  const dump = run(dsh, ['--profile', opts.profile, '--dump-config'], env);
  if (dump.status !== 0) {
    fail(`dump-config 失败（插件可能没挂上）：\n${String(dump.stdout || '').slice(-1500)}\n${String(dump.stderr || '').slice(-1500)}`);
    return;
  }
  if (String(dump.stdout || '').includes('- id: nx-sk-dsh')) {
    log('ok', 'dump-config 里已出现 `- id: nx-sk-dsh`（插件挂载成功）');
  } else {
    fail('dump-config 里没找到 `- id: nx-sk-dsh`，插件没挂上，检查上面的 add 输出');
    return;
  }

  // ── 5. 前端桥（改过 nx-sk 前端却没重新构建时，按钮不会出现） ───────────────
  const bridge = await distHasDshBridge();
  if (bridge === true) {
    log('ok', '仓库 dist/web 前端已含 dsh 桥（data-dsh-send 按钮标记）');
  } else if (bridge === false) {
    log('warn', '仓库 dist/web 前端里没找到 dsh 桥标记：先跑 `pnpm build`，否则面板里不会有「交给 DSH」按钮');
  } else {
    log('info', '仓库还没有 dist/web（用 npm 全局安装的 nx-sk，或先 `pnpm build`）；确认前端含 dsh 桥即可');
  }

  // ── 6. nx-sk CLI（autoStart 默认靠它拉起 serve） ──────────────────────────
  if (cliOnPath(env)) {
    log('ok', 'PATH 上能解析 nx-sk CLI（autoStart 可直接拉起 nx-sk serve）');
  } else {
    log('warn', 'PATH 上没有 nx-sk CLI：autoStart 会拉不起来，请在 profile 的 cordis.patch.yml 里给 nx-sk-dsh 配 `nxSkBin`（bin/nx-sk.mjs 绝对路径）');
  }

  log('info', `${installed ? '启用完成。' : '配置确认无误。'}重启 dsh Web 生效：${restart}（默认 http://127.0.0.1:3080）`);
  log('info', '打开后侧栏有 nx-sk 入口，默认落在 nx-sk 面板；nx-sk 服务没起时插件会自动拉起 nx-sk serve（http://127.0.0.1:7866）。');
  log('info', '用法：打开条目 → 原始资料 → 选一条待领取命令 → 「交给 DSH 处理」。');
}

main().catch((error) => {
  process.stderr.write(`enable 失败：${error?.stack || error}\n`);
  process.exitCode = 1;
});
