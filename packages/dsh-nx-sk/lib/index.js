// dsh-nx-sk · DeepSeek Harness（dsh）插件 —— Host 半边（0.4.x）
//
// 这一半只做三件事（零外部依赖，只用 Node 内置模块）：
//   1. 把 nx-sk 面板要用的运行时信息放在一个同源路由上：GET /nx-sk-plugin/info
//      （nx-sk 的 Web 地址、CLI 名、进程状态、错误原因）。浏览器半边（lib/client.js）
//      在 iframe 加载前读它。
//   2. 绑定 nx-sk 的生命周期：探测 nxSkUrl 是否可达；不可达且 autoStart 为真时，
//      拉起 `nx-sk serve --port <port> --no-open`（插件卸载时回收子进程）。
//   3. 不碰 DSH 的会话/执行链路——按钮触发后由浏览器半边走 dsh 自己的
//      remote.session.create + remote.session.prompt，Host 这半不参与。
//
// 浏览器半边同包：package.json 的 dsh.client + exports["./client"] → lib/client.js。
// 安装：dsh plugin --profile web add ./packages/dsh-nx-sk
//
// 配置（package 的 cordis.patch.yml 行 config，或用 profile 的 cordis.patch.yml 覆盖）：
//   nxSkUrl      string  nx-sk Web 地址，默认 http://127.0.0.1:7866
//   cli          string  PATH 上的 nx-sk CLI 名，默认 "nx-sk"（提示词里告诉 agent 的命令）
//   autoStart    boolean 地址不可达时是否自动拉起 nx-sk serve，默认 true
//   nxSkBin      string  可选：nx-sk 的 bin/nx-sk.mjs 绝对路径（.mjs/.js 用当前 node 跑）
//   nxSkHome     string  可选：自动拉起时传给 nx-sk 的 NX_SK_HOME（隔离数据目录）
//   workDir      string  可选：交给 DSH 的会话默认工作目录（session.create 的 cwd）。
//                        留空 = nx-sk 的工作目录：nx-sk 仓库根（bin/nx-sk.mjs 所在目录），
//                        装成 npm 包时退回 nxSkHome / NX_SK_HOME / ~/nx-sk
//   startTimeoutMs number 自动拉起的就绪等待上限，默认 15000
import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const name = 'nx-sk-dsh';

/** Web 路由依赖 dsh-host-webserver 的 ctx.webServer。 */
export const inject = ['webServer'];

const INFO_PATH = '/nx-sk-plugin/info';

/** 本包所在目录（packages/dsh-nx-sk）与仓库根（packages/dsh-nx-sk → 上两级）。 */
const PKG_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PLUGIN_REPO_ROOT = resolve(PKG_ROOT, '..', '..');

const DEFAULTS = {
  nxSkUrl: 'http://127.0.0.1:7866',
  cli: 'nx-sk',
  autoStart: true,
  nxSkBin: '',
  nxSkHome: '',
  workDir: '',
  startTimeoutMs: 15000,
};

/** 展开 `~` / `~/x` / `~\x`，其余原样返回（相对路径由 resolve 按 Host 进程 cwd 解析）。 */
function expandHome(input) {
  const raw = String(input || '').trim();
  if (raw === '~') return homedir();
  if (raw.startsWith('~/') || raw.startsWith('~\\')) return join(homedir(), raw.slice(2));
  return raw;
}

function toAbsolute(input) {
  const expanded = expandHome(input);
  return expanded ? resolve(expanded) : '';
}

/** 某个目录是不是 nx-sk 仓库/安装根（判据：存在 bin/nx-sk.mjs）。 */
function isNxSkRoot(dir) {
  if (!dir) return false;
  try { return existsSync(join(dir, 'bin', 'nx-sk.mjs')); } catch { return false; }
}

/**
 * 解析交给 DSH 的会话工作目录（session.create 的 cwd），优先级：
 *   1. 插件配置 `workDir`（显式覆写，支持 `~` 与相对路径）；
 *   2. `nxSkBin`（如 .../nx-sk/bin/nx-sk.mjs）上两级的 nx-sk 仓库根；
 *   3. 本插件位置推导出的仓库根（仅当它真的含 bin/nx-sk.mjs；npm 包安装形态下不成立，不会误判）；
 *   4. nx-sk 数据根目录：`nxSkHome` → `NX_SK_HOME` → `~/nx-sk`（与 nx-sk 自身 appHome() 一致）。
 * @param {typeof DEFAULTS} cfg 合并缺省后的配置
 * @param {string} [pluginRoot] 本插件所在仓库根（测试注入用；缺省为按本文件位置推导）
 * @returns {string} 绝对路径
 */
export function resolveWorkDir(cfg, pluginRoot = PLUGIN_REPO_ROOT) {
  const explicit = toAbsolute(cfg && cfg.workDir);
  if (explicit) return explicit;
  const bin = String((cfg && cfg.nxSkBin) || '').trim();
  if (bin) {
    const candidate = resolve(dirname(toAbsolute(bin)), '..');
    if (isNxSkRoot(candidate)) return candidate;
  }
  if (isNxSkRoot(pluginRoot)) return pluginRoot;
  const nxHome = String((cfg && cfg.nxSkHome) || '').trim() || String(process.env.NX_SK_HOME || '').trim();
  if (nxHome) return toAbsolute(nxHome);
  return join(homedir(), 'nx-sk');
}

function normalizeBase(input) {
  const raw = String(input || DEFAULTS.nxSkUrl).trim().replace(/\/+$/, '');
  try {
    const u = new URL(raw);
    return `${u.protocol}//${u.host}`;
  } catch {
    return DEFAULTS.nxSkUrl;
  }
}

function sendJson(res, status, body) {
  const text = JSON.stringify(body);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  });
  res.end(text);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * @param {import('@deepseek-ai/cordis').Context} ctx dsh Host 的 Cordis 上下文
 * @param {Partial<typeof DEFAULTS>} [config] 行配置（可缺省）
 */
export function apply(ctx, config = {}) {
  const cfg = { ...DEFAULTS, ...(config && typeof config === 'object' ? config : {}) };
  const baseUrl = normalizeBase(cfg.nxSkUrl);
  const workDir = resolveWorkDir(cfg);
  let child = null;
  let starting = null;
  let lastError = null;
  let shellSpawned = false;

  const probe = async () => {
    try {
      const res = await fetch(`${baseUrl}/api/bootstrap`, { signal: AbortSignal.timeout(1500) });
      return res.ok;
    } catch {
      return false;
    }
  };

  const spawnServer = () => {
    const port = new URL(baseUrl).port || (baseUrl.startsWith('https:') ? '443' : '80');
    const args = ['serve', '--port', port, '--no-open'];
    const bin = String(cfg.nxSkBin || '').trim();
    let cmd;
    let argv;
    if (bin) {
      if (/\.(mjs|cjs|js)$/i.test(bin)) {
        cmd = process.execPath;
        argv = [bin, ...args];
      } else {
        cmd = bin;
        argv = args;
      }
    } else {
      cmd = String(cfg.cli || 'nx-sk').trim() || 'nx-sk';
      argv = args;
    }
    const env = { ...process.env };
    if (cfg.nxSkHome) {
      env.NX_SK_HOME = String(cfg.nxSkHome);
      env.NX_SK_STORE_DB = join(String(cfg.nxSkHome), 'nxsk.db');
    }
    const wireChild = (proc) => {
      proc.stdout?.on('data', (chunk) => ctx.logger?.debug?.(`nx-sk-dsh: ${String(chunk).trimEnd()}`));
      proc.stderr?.on('data', (chunk) => ctx.logger?.debug?.(`nx-sk-dsh: ${String(chunk).trimEnd()}`));
      proc.on('error', (error) => { lastError = `spawn ${cmd} 失败：${error.message}`; });
      proc.on('exit', () => { if (child === proc) child = null; });
      return proc;
    };
    // .cmd / .bat 在 Windows 上必须经 shell 才能 spawn；已知 .mjs 走 node 不需要。
    // shell: true 时把整条命令拼成一个字符串传（避免 Node 的 DEP0190 警告；参数都是本插件给的简单 token）。
    const useShell = process.platform === 'win32' && (bin === '' || /\.(cmd|bat)$/i.test(cmd));
    shellSpawned = useShell;
    if (useShell) {
      const line = [`"${cmd}"`, ...argv].join(' ');
      return wireChild(spawn(line, { env, stdio: ['ignore', 'pipe', 'pipe'], shell: true, windowsHide: true }));
    }
    return wireChild(spawn(cmd, argv, { env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }));
  };

  /** @returns {Promise<'running' | 'stopped' | 'error'>} */
  const ensureStarted = async () => {
    if (await probe()) return 'running';
    if (cfg.autoStart !== true) return 'stopped';
    if (starting) return starting;
    starting = (async () => {
      try {
        lastError = null;
        child = spawnServer();
        const deadline = Date.now() + Number(cfg.startTimeoutMs || DEFAULTS.startTimeoutMs);
        while (Date.now() < deadline) {
          if (await probe()) return 'running';
          if (!child) break; // 子进程已经退出（命令不存在 / 启动参数错）
          await sleep(250);
        }
        if (!lastError) lastError = `nx-sk 在 ${cfg.startTimeoutMs || DEFAULTS.startTimeoutMs}ms 内没有就绪（${baseUrl}）`;
        return 'error';
      } catch (error) {
        lastError = error?.message || String(error);
        return 'error';
      } finally {
        starting = null;
      }
    })();
    return starting;
  };

  const stopChild = () => {
    const proc = child;
    child = null;
    if (!proc) return;
    // Windows 上经 shell 拉起时 proc 是 cmd.exe 包装：只 kill 它会把真正的 node 留在后台
    // （还占着 nx-sk 端口与继承的 stdio 管道），必须按进程树杀。
    if (process.platform === 'win32' && shellSpawned && proc.pid) {
      try { spawnSync('taskkill', ['/pid', String(proc.pid), '/T', '/F'], { windowsHide: true }); } catch { /* 已经退出 */ }
    }
    if (!proc.killed) {
      try { proc.kill(); } catch { /* 已经退出 */ }
    }
  };
  // 进程退出（含宿主被直接杀掉）时也回收自动拉起的 nx-sk；正常卸载走下面的 ctx.effect disposer。
  const onProcessExit = () => stopChild();
  process.once('exit', onProcessExit);

  ctx.effect(() => () => {
    process.removeListener('exit', onProcessExit);
    stopChild();
  }, 'nx-sk-dsh: stop auto-started nx-sk serve');

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    auth: 'required',
    path: INFO_PATH,
    handler: async (req, res, peer) => {
      if (peer?.principal?.kind !== 'owner') {
        sendJson(res, 403, { code: 'forbidden', message: 'owner access required' });
        return;
      }
      if (req.method !== 'GET') {
        res.writeHead(405, { allow: 'GET', 'content-type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ code: 'method-not-allowed', message: 'GET only' }));
        return;
      }
      const status = await ensureStarted();
      sendJson(res, 200, {
        name: 'dsh-nx-sk',
        url: baseUrl,
        cli: String(cfg.cli || 'nx-sk'),
        status,
        error: lastError,
        workDir,
        hostCwd: process.cwd(),
      });
    },
  }), `nx-sk-dsh: GET ${INFO_PATH}`);
}
