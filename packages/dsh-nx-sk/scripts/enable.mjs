// dsh-nx-sk · 一条命令启用：把 nx-sk 插件装进某个 dsh profile 并自检
//
// 回答「如何启用」：不用记安装/验证步骤，跑一遍就知道哪一步不满足。
//
// 用法（仓库根）：
//   pnpm run enable:dsh                       # 默认装进 profile「web」（$DSH_HOME 或 ~/.dsh）
//   pnpm run enable:dsh -- --profile nxsk     # 别的 profile（不存在会按 web 模板建）
//   pnpm run enable:dsh -- --dry-run          # 只打印要做什么，不动手
//   pnpm run enable:dsh -- --auto             # build 链路：只维护装过本插件的 profile（指回本仓库），不建新 profile
//
// 步骤（幂等）：
//   1. dsh 版本满足本包 engines.dsh（>=0.4.0-0 <0.5.0）；
//   2. profile 不存在时按 web 模板建出来；
//   3. profile 里若还是旧包名 @nx-sk/dsh-nx-sk，先备份 package.json 再移除；
//   4. dsh plugin --profile <name> add -w <本包>（已 link 到本仓库就跳过）；
//   5. dsh --profile <name> --dump-config 里**恰好一条** `- id: nx-sk-dsh`；
//   6. 仓库 dist/web 前端里含 dsh 桥（data-dsh-send）——没有就先 pnpm build；
//   7. PATH 上有 nx-sk CLI（autoStart 靠它拉起 nx-sk serve）。
//
// 只写 $DSH_HOME/profiles/<name>，不动 nx-sk 数据；装完重启 dsh web 生效。
import { existsSync } from 'node:fs';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { homedir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const PKG_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const REPO_ROOT = resolve(PKG_ROOT, '..', '..');
const PLUGIN_NAME = 'dsh-nx-sk';
// 旧包名：两个包名会各插一条 `- id: nx-sk-dsh`，dsh 启动时重复 entry 直接报错，
// 所以 profile 里发现旧的必须先摘掉再装新的。
const LEGACY_PLUGIN_NAMES = ['@nx-sk/dsh-nx-sk'];

let AUTO = false;

function parseArgs(argv) {
  const out = {
    profile: 'web',
    dryRun: false,
    auto: false,
    help: false,
    dshHome: process.env.DSH_HOME || join(homedir(), '.dsh'),
  };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--profile') out.profile = argv[++i];
    else if (a === '--dsh-home') out.dshHome = argv[++i];
    else if (a === '--dry-run') out.dryRun = true;
    else if (a === '--auto') out.auto = true;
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

/** 路径等同性：分隔符归一；Windows 下大小写不敏感（profile 里的 link: 与 PKG_ROOT 写法不一定一致）。 */
function samePath(a, b) {
  const norm = (p) => resolve(String(p)).replace(/\\/g, '/').replace(/\/+$/, '');
  const x = norm(a);
  const y = norm(b);
  return process.platform === 'win32' ? x.toLowerCase() === y.toLowerCase() : x === y;
}

function isLinkedToRepo(spec) {
  return typeof spec === 'string' && spec.startsWith('link:') && samePath(spec.slice(5), PKG_ROOT);
}

/**
 * --auto（build 链路）的决策：只在 profile 已存在、且装过本插件时动手；
 * 已经 link 到本仓库时走快路径（只读文件，不调 dsh，build 不额外变慢）。
 */
async function autoDecision(opts, profileDir, profilePkgPath) {
  if (!existsSync(profilePkgPath)) {
    return { proceed: false, level: 'info', text: `没有 profile「${opts.profile}」（${profilePkgPath}），跳过；首次安装跑 pnpm run enable:dsh` };
  }
  let pkg;
  try {
    pkg = JSON.parse(await readFile(profilePkgPath, 'utf8'));
  } catch {
    return { proceed: false, level: 'info', text: `读不动 ${profilePkgPath}，跳过` };
  }
  const legacy = LEGACY_PLUGIN_NAMES.filter((name) => pkg.dependencies?.[name]);
  const current = pkg.dependencies?.[PLUGIN_NAME];
  if (!legacy.length && isLinkedToRepo(current)) {
    return { proceed: false, level: 'ok', text: `profile「${opts.profile}」已 link 到本仓库（${current}），无需改动` };
  }
  if (!legacy.length && !current) {
    return { proceed: false, level: 'info', text: `profile「${opts.profile}」没装过 ${PLUGIN_NAME}，跳过；要装跑 pnpm run enable:dsh` };
  }
  // pnpm add -w 只能在 workspace 里跑：dsh 初始化的 profile 都带 pnpm-workspace.yaml；
  // 手工造的半成品 profile 缺它，pnpm 直接拒绝（实测）。缺了就跳过（半成品不属于本脚本管辖）。
  if (!existsSync(join(profileDir, 'pnpm-workspace.yaml'))) {
    return { proceed: false, level: 'info', text: `profile「${opts.profile}」缺 pnpm-workspace.yaml（不是 dsh 初始化出来的完整 profile），跳过；要装跑 pnpm run enable:dsh` };
  }
  const why = [current ? `当前 ${current}` : '当前未装', legacy.length ? `旧包名 ${legacy.join(', ')}` : ''].filter(Boolean).join('，');
  return { proceed: true, text: `把 profile「${opts.profile}」的 ${PLUGIN_NAME} 指回本仓库（${why}）` };
}

function log(kind, text) {
  const tag = { ok: '✔', warn: '⚠', fail: '✘', info: '·' }[kind];
  process.stdout.write(`${tag} ${text}\n`);
}

function fail(text) {
  // --auto（build 链路）永远不挡构建：失败降级成警告，真正的启用由 pnpm run enable:dsh 来做。
  log(AUTO ? 'warn' : 'fail', text);
  if (!AUTO) process.exitCode = 1;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  AUTO = opts.auto;
  if (opts.help) {
    process.stdout.write('用法：node packages/dsh-nx-sk/scripts/enable.mjs [--profile web] [--dsh-home <dir>] [--dry-run] [--auto]\n');
    return;
  }

  const profileDir = join(opts.dshHome, 'profiles', opts.profile);
  const profilePkgPath = join(profileDir, 'package.json');
  const env = { ...process.env, DSH_HOME: opts.dshHome };
  const dsh = makeDsh();
  const restart = `dsh ${opts.profile === 'web' ? 'web' : `--profile ${opts.profile} web`}`;

  if (opts.auto) {
    const decision = await autoDecision(opts, profileDir, profilePkgPath);
    log(decision.level, `--auto：${decision.text}`);
    if (!decision.proceed) return;
  }

  if (opts.dryRun) {
    log('info', `dsh = ${dsh.label}；DSH_HOME = ${opts.dshHome}；目标 profile = ${opts.profile}`);
    log('info', '将执行：版本核对 → 必要时按 web 模板建 profile → 必要时迁移旧包名 → dsh plugin add -w <本包> → dump-config 验证（恰好一条）→ 查前端桥与 nx-sk CLI');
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

  // ── 3. 迁移：旧包名、或同名但不是本仓库 link 的形态 ────────────────────────
  // 两类都要先 remove 再 add：
  //   · 旧包名 @nx-sk/dsh-nx-sk：与新包各插一条 `- id: nx-sk-dsh`，重复 entry dsh 启动即报错；
  //   · 同名 registry/tarball 形态（如 0.1.0）：pnpm add <本地目录> 遇到 package.json 里已有的
  //     同名依赖会把 spec 当 registry 名去拉 → ERR_PNPM_FETCH_404（实测），必须先摘掉。
  const beforePkg = JSON.parse(await readFile(profilePkgPath, 'utf8'));
  const legacy = LEGACY_PLUGIN_NAMES.filter((name) => beforePkg.dependencies?.[name]);
  const mislinked = beforePkg.dependencies?.[PLUGIN_NAME] !== undefined && !isLinkedToRepo(beforePkg.dependencies[PLUGIN_NAME]);
  if (legacy.length || mislinked) {
    const backupPath = `${profilePkgPath}.bak`;
    if (!existsSync(backupPath)) {
      await writeFile(backupPath, `${JSON.stringify(beforePkg, null, 2)}\n`, 'utf8');
    }
    const what = [...legacy, ...(mislinked ? [`${PLUGIN_NAME}（${beforePkg.dependencies[PLUGIN_NAME]}，非本仓库 link）`] : [])];
    log('info', `迁移 ${what.join('、')} → ${PLUGIN_NAME} link 本仓库（原 profile 已备份到 ${backupPath}）`);
    for (const name of [...legacy, ...(mislinked ? [PLUGIN_NAME] : [])]) {
      const res = run(dsh, ['plugin', '--profile', opts.profile, 'remove', name], env);
      if (res.status !== 0) {
        fail(`移除 ${name} 失败：\n${String(res.stdout || '').slice(-1500)}\n${String(res.stderr || '').slice(-1500)}`);
        return;
      }
      log('ok', `已从 profile 移除 ${name}`);
    }
  }

  // ── 4. 装插件（幂等；没 link 到本仓库就（重）装） ─────────────────────────
  const profilePkg = JSON.parse(await readFile(profilePkgPath, 'utf8'));
  const stale = LEGACY_PLUGIN_NAMES.filter((name) => profilePkg.dependencies?.[name]);
  if (stale.length) {
    fail(`旧包名仍留在 profile 依赖里（${stale.join(', ')}），迁移没生效，检查上面的 remove 输出`);
    return;
  }
  const already = profilePkg.dependencies?.[PLUGIN_NAME];
  let installed = false;
  if (isLinkedToRepo(already)) {
    log('ok', `${PLUGIN_NAME} 已 link 到本仓库（${already}），跳过 add`);
  } else {
    log('info', `${already ? `把 ${PLUGIN_NAME}（${already}）改指本仓库` : `安装 ${PLUGIN_NAME}`}：dsh plugin --profile ${opts.profile} add -w ${PKG_ROOT}`);
    const res = run(dsh, ['plugin', '--profile', opts.profile, 'add', '-w', PKG_ROOT], env);
    if (res.status !== 0) {
      fail(`dsh plugin add 失败：\n${String(res.stdout || '').slice(-1500)}\n${String(res.stderr || '').slice(-1500)}`);
      return;
    }
    installed = true;
    log('ok', `${PLUGIN_NAME} 已安装`);
  }

  // ── 5. dump-config 验证（必须恰好一条） ───────────────────────────────────
  const dump = run(dsh, ['--profile', opts.profile, '--dump-config'], env);
  if (dump.status !== 0) {
    fail(`dump-config 失败（插件可能没挂上）：\n${String(dump.stdout || '').slice(-1500)}\n${String(dump.stderr || '').slice(-1500)}`);
    return;
  }
  const entries = String(dump.stdout || '').match(/- id: nx-sk-dsh/g)?.length ?? 0;
  if (entries === 1) {
    log('ok', 'dump-config 里恰好一条 `- id: nx-sk-dsh`（插件挂载成功）');
  } else if (entries === 0) {
    fail('dump-config 里没找到 `- id: nx-sk-dsh`，插件没挂上，检查上面的 add 输出');
    return;
  } else {
    fail(`dump-config 里有 ${entries} 条 \`- id: nx-sk-dsh\`（重复挂载）：检查 profile 里是否还留着旧包名 ${LEGACY_PLUGIN_NAMES.join(', ')}`);
    return;
  }

  // ── 6. 前端桥（改过 nx-sk 前端却没重新构建时，按钮不会出现） ───────────────
  const bridge = await distHasDshBridge();
  if (bridge === true) {
    log('ok', '仓库 dist/web 前端已含 dsh 桥（data-dsh-send 按钮标记）');
  } else if (bridge === false) {
    log('warn', '仓库 dist/web 前端里没找到 dsh 桥标记：先跑 `pnpm build`，否则面板里不会有「交给 DSH」按钮');
  } else {
    log('info', '仓库还没有 dist/web（用 npm 全局安装的 nx-sk，或先 `pnpm build`）；确认前端含 dsh 桥即可');
  }

  // ── 7. nx-sk CLI（autoStart 默认靠它拉起 serve） ──────────────────────────
  if (cliOnPath(env)) {
    log('ok', 'PATH 上能解析 nx-sk CLI（autoStart 可直接拉起 nx-sk serve）');
  } else {
    log('warn', 'PATH 上没有 nx-sk CLI：autoStart 会拉不起来，请在 profile 的 cordis.patch.yml 里给 nx-sk-dsh 配 `nxSkBin`（bin/nx-sk.mjs 绝对路径）');
  }

  log('info', `${installed ? '启用完成。' : '配置确认无误。'}重启 dsh Web 生效：${restart}（默认 http://127.0.0.1:3080）`);
  if (!opts.auto) {
    log('info', '打开后侧栏有 nx-sk 入口，默认落在 nx-sk 面板；nx-sk 服务没起时插件会自动拉起 nx-sk serve（http://127.0.0.1:7866）。');
    log('info', '用法：打开条目 → 原始资料 → 选一条待领取命令 → 「交给 DSH 处理」。');
  }
}

main().catch((error) => {
  process.stderr.write(`enable 失败：${error?.stack || error}\n`);
  process.exitCode = AUTO ? 0 : 1;
});
