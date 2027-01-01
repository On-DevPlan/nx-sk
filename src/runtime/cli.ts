// 通用 CLI 运行器：解析 → 匹配 → 校验 → 渲染 → help。
// 命令表由 action 声明派生，所以「Web 上能做的 CLI 都能做」是结构保证，不靠人记。
import { readFileSync } from 'node:fs';
import { resolve as resolvePath } from 'node:path';
import type { Server } from 'node:http';
import { APP_NAME, DEFAULT_PORT, ENV_STORE_DB, VERSION } from '../core/paths.ts';
import { badInput, external, toErrorShape } from '../core/errors.ts';
import { parseDataArg, parseStdinValue } from '../core/argsafe.ts';
import { clearPanelPortfile, discoverPanelPort, isPidAlive, readPanelPortfile, writePanelPortfile } from '../core/panel-port.ts';
import { isEnvTruthy } from '../core/serve-port.ts';
import { PROXY_DEBUG_ENV, proxyRun } from './cli-proxy.ts';
import { ACTIONS, MODULES, MODULE_TITLES, commandEntry, type CommandEntry } from './registry.ts';
import { applySpec, argSpecsOf, cliPathsOf, flagSpecsOf, usageOf } from './spec.ts';
import type { Action, ActionContext, ResolvedFlag } from './spec.ts';

// `--json` 需要被 serve 这类长驻命令看到，所以用一个模块级开关而不是往 meta 里塞字段
// （meta 的契约只有 { transport }，别把两端形态差异以外的东西塞进去）。
let OUTPUT_JSON = false;

async function cmdServe(ctx: ActionContext) {
  const { startServer } = await import('./server.ts');
  const { openBrowser } = await import('../core/open.ts');
  const { loadStore, storePathInUse } = await import('../core/store.ts');
  const { appHome, displayPath, PROJECT_ROOT } = await import('../core/paths.ts');
  const { CURRENT_SCHEMA_VERSION } = await import('../core/db/version.ts');
  const { autoOpenEnabled, resolvePortConflict, describeOccupant } = await import('../core/serve-port.ts');

  // 自报家门要放在 loadStore() **之前**：npx 缓存错位（跑的是旧发布版、库却是新构建写的）
  // 会在 loadStore 这里被拒，用户第一眼必须能看到「本进程到底是哪份代码」——
  // 真实复发场景：D:\DevCache\npm-cache\_npx 里的发布版 dist（schema 15）撞上本地构建的库（schema 16）。
  const selfLine = `程序:   ${PROJECT_ROOT}（schema v${CURRENT_SCHEMA_VERSION}）`;
  const banner = (s: string) => (OUTPUT_JSON ? process.stderr : process.stdout).write(s + '\n');
  banner(selfLine);

  await loadStore(); // 触发首次播种：面板一打开就该有「求职」条目模板
  const host = '127.0.0.1';
  // --port 0 = 让 OS 挑一个空闲端口（测试用），所以这里不能用 DEFAULT_PORT 兜底
  const desiredPort = ctx.port as number;
  // --no-open 与 NX_SERVE_NO_OPEN 走同一个开关：任一为真就不开浏览器
  const canOpen = autoOpenEnabled(ctx['no-open'] === true);
  // --json 分支的字段形状：正常启动与复用旧实例共用一份，避免两条路径漂移
  const jsonLine = (u: string, p: number) => JSON.stringify({
    url: u, port: p, host, pid: process.pid,
    storePath: displayPath(storePathInUse()), storePathRaw: storePathInUse(), home: displayPath(appHome()),
  }) + '\n';
  // --json 模式下 stdout 只能有 JSON，人类可读的行改走 stderr
  const say = (s: string) => (OUTPUT_JSON ? process.stderr : process.stdout).write(s + '\n');

  let server: Server;
  try {
    server = await startServer({ port: desiredPort });
  } catch (e) {
    const err = e as NodeJS.ErrnoException;
    if (!err || err.code !== 'EADDRINUSE') throw external(`启动服务失败: ${err && err.message ? err.message : String(err)}`);
    // 端口被占：先问一句「上面跑的是不是我」。
    const decision = await resolvePortConflict(desiredPort, APP_NAME, host);
    if (decision.action === 'reuse') {
      // 自己的面板已经在跑：不重复启动，直接把浏览器指过去。
      const runningUrl = `http://${host}:${desiredPort}`;
      // 复用也要有端口档案（#22）：只在档案缺失/指向死进程/端口不对时补写（pid 拿不到记 null，
      // 发现侧靠探测兜底）；活实例自己写的档案**不能覆盖**，否则 pid 校验就名存实亡了。
      const cur = readPanelPortfile();
      if (!cur || cur.port !== desiredPort || (cur.pid !== null && !isPidAlive(cur.pid))) {
        writePanelPortfile(desiredPort, null);
      }
      say(APP_NAME + ' 已在运行：' + runningUrl);
      say('直接打开浏览器（不重复启动）；如需重启请先停掉旧实例');
      if (OUTPUT_JSON) process.stdout.write(jsonLine(runningUrl, desiredPort));
      if (canOpen) await openBrowser(runningUrl);
      return { status: 'reused', url: runningUrl, port: desiredPort, host, pid: process.pid };
    }
    // 别人占的：顺延到下一个空闲端口，再起自己的面板。
    say(`端口 ${desiredPort} 已被占用（占用者: ${describeOccupant(decision.occupant)}），改用 ${decision.port}`);
    server = await startServer({ port: decision.port });
  }
  // --port 0 = 让 OS 挑一个空闲端口（测试用），所以真实端口要回读，不能信入参
  const addr = server.address();
  const realPort = addr && typeof addr === 'object' ? addr.port : desiredPort;
  // #22：记下真实端口——CLI 代理与后续 serve 复用都先读这份档案，
  // 顺延过端口（7866 被占→7867…）时才不会「探不到面板就退回直连开库」。
  writePanelPortfile(realPort, process.pid);
  const url = `http://127.0.0.1:${realPort}`;
  if (OUTPUT_JSON) {
    process.stdout.write(jsonLine(url, realPort));
  } else {
    process.stdout.write([
      `面板:   ${url}`,
      `存储:   ${displayPath(storePathInUse())}`,
      '退出:   Ctrl-C',
      '机器可读: nx-sk serve --json（先打一行 JSON，再继续常驻）',
    ].join('\n') + '\n');
  }
  if (canOpen) await openBrowser(url);

  await new Promise<void>((done) => {
    let closed = false;
    const stop = () => {
      if (closed) return;
      closed = true;
      clearPanelPortfile(); // #22：档案随实例走；被 taskkill 硬杀留下的陈旧档案由发现侧的 pid 校验兜底
      server.close(() => done());
      setTimeout(done, 800).unref?.();
    };
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
  });
  return { status: 'ok', stopped: true, url };
}

const BUILTINS: (Action & { module: string })[] = [
  {
    id: 'serve',
    module: 'system',
    cli: ['serve'],
    http: null,
    summary: '启动 Web 面板（默认 :7866；--port N 改端口；--no-open 不开浏览器；端口上已有本面板则直接打开它；NX_SERVE_NO_OPEN=1 全局不开浏览器）',
    flags: { port: { type: 'number', default: DEFAULT_PORT }, 'no-open': { type: 'boolean' } },
    run: (ctx) => cmdServe(ctx),
    render: () => '',
  },
  {
    id: 'help',
    module: 'system',
    cli: ['help'],
    http: null,
    summary: '命令表；可带主题（模块 id / 命令组 / 命令路径 / action id）',
    args: [{ name: 'topic', required: false, rest: true }],
    run: (ctx) => helpEntries(ctx.topic),
    render: (_d, ctx) => renderTopicView(helpTopicTokens(ctx.topic)),
  },
  {
    id: 'version',
    module: 'system',
    cli: ['version'],
    http: null,
    summary: '输出版本号（裸输出，便于 V=$(nx-sk version)）',
    run: () => VERSION,
    render: (v) => v,
  },
];

export const ALL_COMMANDS = [...BUILTINS, ...ACTIONS];

// 转出去给 system 模块用：它必须在**函数体内**动态 import 这里（静态 import registry 会成环）。
// 不转这一行，system 就得去静态 import registry —— 那正是分层规则要禁止的环。
export { commandEntry };

/** 帮助主题归一成 token 列表：`'entry add'` / `['entry','add']` / `undefined` 同一口径。 */
export function helpTopicTokens(topic?: unknown): string[] {
  if (topic === undefined || topic === null) return [];
  if (Array.isArray(topic)) return topic.map(String).map((s) => s.trim()).filter(Boolean);
  const s = String(topic).trim();
  return s ? s.split(/\s+/) : [];
}

export function helpEntries(topic?: unknown): CommandEntry[] {
  const all = ALL_COMMANDS.map(commandEntry);
  const tokens = helpTopicTokens(topic);
  if (!tokens.length) return all;
  const t = tokens.join(' ');
  if (tokens.length === 1 && MODULES.some((m) => m.id === t)) return all.filter((e) => e.module === t);
  // 完整命令路径优先于组名：`help entry add` 指的是那一条，不是整个 entry
  const exact = all.filter((e) => e.command === `${APP_NAME} ${t}`);
  if (exact.length) return exact;
  const byRoot = all.filter((e) => e.command.split(' ')[1] === t);
  if (byRoot.length) return byRoot;
  const byAlias = all.filter((e) => e.aliases.includes(`${APP_NAME} ${t}`));
  if (byAlias.length) return byAlias;
  const byId = all.filter((e) => e.id === t);
  if (byId.length) return byId;
  throw badInput(`未知帮助主题: ${t}（可用模块: ${MODULES.map((m) => m.id).join(' / ')}；或命令组如 entry / fields）`);
}

export interface HelpTarget {
  kind: 'overview' | 'command' | 'group';
  action?: Action;
  entries?: CommandEntry[];
  label?: string;
}

/** 主题 → 该渲染什么：空 = 概览；命令路径/别名/id = 单条；模块/命令组 = 分组表。 */
export function findHelpTarget(tokens: readonly string[]): HelpTarget {
  if (!tokens.length) return { kind: 'overview' };
  const hit = resolveCommand([...tokens]);
  if (hit.action && hit.rest.length === 0) return { kind: 'command', action: hit.action };
  const label = tokens.join(' ');
  const entries = helpEntries(label);
  if (entries.length === 1) {
    const action = ALL_COMMANDS.find((a) => a.id === entries[0].id);
    if (action) return { kind: 'command', action };
  }
  return { kind: 'group', entries, label };
}

/** 单条命令详情：用法 + 参数表（必填/可选）+ 选项表（必填/可选/默认）+ 别名 + 路由。 */
export function renderCommandDetail(action: Action & { module?: string }): string {
  const paths = cliPathsOf(action);
  const lines = [`用法: ${usageOf(action)}`];
  if (action.summary) lines.push('', action.summary);
  const args = argSpecsOf(action);
  if (args.length) {
    lines.push('', '参数:');
    for (const a of args) {
      const label = a.rest ? `${a.name}...` : a.name;
      const note = a.rest
        ? a.required ? '必填，可多个' : '可选，可多个'
        : a.required ? '必填' : '可选';
      lines.push(`  ${a.required ? `<${label}>` : `[${label}]`}  ${note}`);
    }
  }
  const flags = flagSpecsOf(action);
  if (flags.length) {
    lines.push('', '选项:');
    for (const f of flags) {
      const value = f.enum ? f.enum.join('|') : '值';
      const sig = f.type === 'boolean' ? `--${f.name}` : `--${f.name} <${value}>`;
      const notes = [f.hint, f.required ? '必填' : '可选'];
      if (f.default !== undefined) notes.push(`默认: ${String(f.default)}`);
      lines.push(`  ${sig}  ${notes.filter(Boolean).join(' · ')}`);
    }
  }
  const aliases = paths.slice(1).map((p) => `${APP_NAME} ${p.join(' ')}`);
  if (aliases.length) lines.push('', '别名: ' + aliases.join('  ·  '));
  if (Array.isArray(action.http)) lines.push('对应路由: ' + action.http.join(' '));
  lines.push('所属模块: ' + (action.module || 'platform'));
  return lines.join('\n');
}

/** 按主题 token 渲染帮助：概览 / 单条详情 / 分组表三选一。 */
export function renderTopicView(tokens: readonly string[]): string {
  const target = findHelpTarget(tokens);
  if (target.kind === 'overview') return renderHelp(helpEntries());
  if (target.kind === 'command') return renderCommandDetail(target.action!);
  return renderHelp(target.entries!, target.label);
}

export function renderHelp(entries: CommandEntry[], topic?: unknown): string {
  const lines = [`${APP_NAME} v${VERSION} · 本机个人资源管理器`, ''];
  if (topic) lines.push(`主题: ${topic}`, '');
  lines.push('用法: nx-sk <命令组> <子命令> [参数] [--flags]　　任何命令都支持 --json', '');
  const groups = new Map();
  for (const e of entries) {
    if (!groups.has(e.module)) groups.set(e.module, []);
    groups.get(e.module).push(e);
  }
  for (const [mod, list] of groups) {
    lines.push(`【${MODULE_TITLES[mod] || mod}】`);
    for (const e of list) {
      lines.push(`  ${e.command}`);
      lines.push(`      ${e.summary}`);
      if (e.usage !== e.command) lines.push(`      用法: ${e.usage}`);
      if (e.http) lines.push(`      接口: ${e.http}`);
    }
    lines.push('');
  }
  lines.push('常用姿势：');
  lines.push('  nx-sk status                                    库概览 + 提示词（agent 首选入口；命令显式带条目）');
  lines.push('  nx-sk bootstrap --json                          一次拿齐上下文（版本 / 字段类型 / 目录树 / 命令表）');
  lines.push('  nx-sk entry add --title 张三 --set 姓名=张三     新建条目（字段直接长在条目上）');
  lines.push('  nx-sk entry add --from 某条目 --title 副本       复制结构（不复制值）');
  lines.push('  nx-sk entry get 张三 --json                      看结构 + 完整度 + 未填清单');
  lines.push('  nx-sk entry update 张三 --set 微信=zhangsan      改一个字段（PATCH 语义）');
  lines.push('  nx-sk serve                                     打开 Web 面板');
  return lines.join('\n');
}

/**
 * 最长前缀匹配：命令路径里可以含 flag（那是一条命令路径，不是「带 flag 的命令」）。
 * 导出是为了让一致性测试能「只走匹配、零副作用」地验证每条 action 都能被解析回自己。
 */
export function resolveCommand(tokens: string[], commands: Action[] = ALL_COMMANDS) {
  let best: Action | null = null;
  let bestLen = -1;
  for (const action of commands) {
    for (const path of cliPathsOf(action)) {
      if (path.length <= bestLen || path.length > tokens.length) continue;
      if (path.every((seg, i) => tokens[i] === seg)) { best = action; bestLen = path.length; }
    }
  }
  if (!best) return { action: null, rest: [], tried: tokens.slice(0, 2) };
  return { action: best, rest: tokens.slice(bestLen), tried: tokens.slice(0, bestLen) };
}

function pushFlag(raw: Record<string, unknown>, name: string, value: unknown, spec: ResolvedFlag) {
  if (spec.type === 'array' || spec.type === 'kv') {
    raw[name] = raw[name] === undefined ? [value] : ([] as unknown[]).concat(raw[name], value);
  } else {
    raw[name] = value;
  }
}

// 导出让单测能直接钉「多键 --data 别被 KV 逻辑误伤」这类边界：
// 它们只在解析层出错，跑业务测试反而绕开了真正的发生点。
export function parseArgs(action: Action, tokens: string[]): Record<string, unknown> {
  const flagSpecs = new Map(flagSpecsOf(action).map((s) => [s.name, s]));
  const argSpecs = argSpecsOf(action);
  const flags: Record<string, unknown> = {};
  const positional: string[] = [];

  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t === '--') { positional.push(...tokens.slice(i + 1)); break; }
    if (t.startsWith('--')) {
      const eq = t.indexOf('=');
      const name = eq >= 0 ? t.slice(2, eq) : t.slice(2);
      const spec = flagSpecs.get(name);
      if (!spec) throw badInput(`用法: ${usageOf(action)} —— 未知参数 --${name}`);
      if (eq >= 0) { pushFlag(flags, name, t.slice(eq + 1), spec); continue; }
      if (spec.type === 'boolean') { pushFlag(flags, name, true, spec); continue; }
      const next = tokens[i + 1];
      if (next === undefined || next.startsWith('--')) {
        // 注意：`--depth` 无值时报错，不要静默转换——Number(true) 会变成「深度 1」这种另一个合法值
        throw badInput(`用法: ${usageOf(action)} —— 参数 --${name} 缺少取值`);
      }
      i++;
      pushFlag(flags, name, next, spec);
      continue;
    }
    if (t.startsWith('-') && t.length > 1) {
      throw badInput(`用法: ${usageOf(action)} —— 未知参数 ${t}（本 CLI 只使用 --长参数）`);
    }
    positional.push(t);
  }

  const restIdx = argSpecs.findIndex((a) => a.rest === true);
  if (restIdx < 0 && positional.length > argSpecs.length) {
    throw badInput(`用法: ${usageOf(action)} —— 多余的位置参数: ${positional.slice(argSpecs.length).join(' ')}`);
  }
  const raw: Record<string, unknown> = {};
  for (let i = 0; i < positional.length; i++) {
    const spec = restIdx >= 0 && i >= restIdx ? argSpecs[restIdx] : argSpecs[i];
    if (spec.rest) {
      // 尾部收参：剩余全部位置参数收成数组（`help entry add` 两段都要收）
      if (raw[spec.name] === undefined) raw[spec.name] = [];
      (raw[spec.name] as string[]).push(positional[i]);
    } else {
      raw[spec.name] = positional[i];
    }
  }
  // 显式 flag 覆盖位置参数：`key set K --value=<值>` 与 `key set K <值>` 必须等价，
  // 而后者在值以 `-` 开头时会被当成 flag（那时只能走前者）。
  // 位置参数与 flag 一起交给展开函数：`key set K -` 的 `-` 是位置参数，
  // 不能因为它「看起来像 flag」就漏掉。
  return expandSafeArgs(
    { ...raw, ...flags },
    {
      hasValueArg: argSpecs.some((s) => s.name === 'value'),
      // `file: true` 的 string flag 可以在 CLI 里写 `@文件` / `-`（stdin）：
      // 长 SQL / 长文本走命令行会被启动器 shim 截断（见下面的注释）。
      fileFlags: flagSpecsOf(action).filter((s) => s.file === true).map((s) => s.name),
    },
  );
}

/**
 * 安全通道展开 —— CLI 独有的「通道知识」全部集中在这一个函数里。
 *
 * Windows 上值经命令行参数进来时，启动器 shim（Volta / npm 的 .cmd）会把换行
 * 当命令分隔符截断，而命令**报成功**——一次性凭据就这么静默丢掉大半（真实事故）。
 * 文件与 stdin 不受影响，所以这里把 `--data @文件` / `-` 在进 applySpec 之前
 * 换成真正的值。放这里而不是 spec.js：那边的 coerce() 是 CLI 与 HTTP 共用的
 * 纯净解码器，而 HTTP 没有「命令行通道」这回事。
 */
function expandSafeArgs(
  raw: Record<string, unknown>,
  { hasValueArg = false, fileFlags = [] }: { hasValueArg?: boolean; fileFlags?: string[] } = {},
): Record<string, unknown> {
  const out: Record<string, unknown> = { ...raw };
  let stdinUsed = false;
  // stdin 只能被消费一次：两个参数都写 `-` 的话第二个读到的是空，
  // 静默读空比报错危险，所以显式拒绝。
  const takeStdin = () => {
    if (stdinUsed) throw badInput('stdin 只能被一个参数使用（已经有一个参数用 - 读过了）');
    stdinUsed = true;
    return readFileSync(0, 'utf8');
  };

  // --data 统一在这里解析成对象：spec.coerce 的 json 分支对「已是对象」的值直接返回，
  // 所以两处不会各解析一遍，`-`（stdin）这条新通道也自然被 coerce 认作合法输入。
  //
  // 注意顺序：**先**解析 --data，再处理 `-`。反过来的话 `--data -` 会在 data 还没读 stdin
  // 时就被判定成「value 也是 stdin」，把两次消费搅在一起（真实踩到的顺序 bug）。
  if (typeof out.data === 'string') out.data = parseDataArg(out.data, takeStdin);

  // `--data` 是位置参数 value 的替代给法（旧单值密钥模板只有一个值字段，语义确定），
  // 所以给了 data 就不该再因为缺 value 而报用法错。
  // 取 value 键；没有 value 键时取对象里唯一那个键。
  //
  // **只有声明了 value 参数的 action 才做这条推导**（目前只有 `key set <name> <value>`）。
  // 其他 action 的 `--data` 是「整份值对象」（entry add/update），多键才是常态 ——
  // 这里曾无差别执行，于是 `entry add --data @item.json`（5 个字段）直接报
  // 「--data 需要含 value 键，或只含一个键」：文档写着「整份 JSON」，实际只收单键。
  //
  // 位置参数 `-` 要**先于**这里的提取被认出来，否则 `key set K -` 的 `-` 会被
  // 当成字面值 `-`。所以 stdin 判定放在 data 提取之后、用「value 是否还等于 -」判断。
  if (hasValueArg && out.value === undefined && out.data && typeof out.data === 'object' && !Array.isArray(out.data)) {
    const data = out.data as Record<string, unknown>;
    const keys = Object.keys(data);
    if (data.value !== undefined) out.value = data.value;
    else if (keys.length === 1) out.value = data[keys[0]];
    else throw badInput(`--data 需要含 value 键，或只含一个键（收到 ${keys.length} 个: ${keys.join(', ')}）`);
  }

  if (typeof out.value === 'string' && parseStdinValue(out.value)) out.value = takeStdin();

  // `file: true` 的 string flag：`--sql @dump.sql` 读文件、`--sql -` 读 stdin。
  // 和 --data 同一理由（长 SQL 走命令行会被 shim 截断），但值是**原文**不是 JSON。
  for (const name of fileFlags) {
    const v = out[name];
    if (typeof v !== 'string' || !v) continue;
    if (v === '-' || v === '@-') { out[name] = takeStdin(); continue; }
    if (v.startsWith('@')) {
      const p = v.slice(1);
      try {
        out[name] = readFileSync(p, 'utf8');
      } catch (e) {
        // 与 --data 的报错同一口径：把 Windows 路径形式写出来，省掉一轮排查。
        throw badInput(`--${name} 读取文件失败: ${p}（${(e as Error).message}）—— Windows 上请用 C:/Users/... 形式的路径`);
      }
    }
  }

  // 注意：这里**没有**「值含换行就报错」的检测，因为做不到。
  // 实测（Windows 11 / Volta）：损坏后的值里 CR 是被**删掉**而不是保留，
  // 所以「含 CR」既抓不到损坏（零真阳性），又会拦住用 --data 写入的合法
  // CRLF 多行值（高假阳性）。而 LF 截断后与合法单行值完全不可区分。
  // 能做的只有：① 给出可靠通道（--data / stdin，本函数）；② 让通道本身不再损坏
  // （scripts/link-local.mjs 的转发器直连 node.exe）。
  return out;
}

const STATUS_NOTE = {
  skipped: '（未做改动——目标已是期望状态，或用 --dry-run 试运行）',
  conflict: '（需要你决策后才能继续，不要自动重试）',
  blocked: '（被业务规则挡住：先去满足前置条件）',
};

async function emit(action: { render?: (data: unknown, ctx: ActionContext) => unknown }, data: unknown, ctx: ActionContext, out: (s: string) => void = (s) => { process.stdout.write(s); }) {
  if (OUTPUT_JSON) {
    out(JSON.stringify(data === undefined ? null : data) + '\n');
    return;
  }
  let text: unknown;
  if (typeof action.render === 'function') text = await action.render(data, ctx);
  else text = typeof data === 'string' ? data : JSON.stringify(data, null, 2);
  if (text === undefined || text === null || text === '') return;
  const status = data && typeof data === 'object' ? (data as Record<string, unknown>).status : undefined;
  if (status && status !== 'ok') text = `${text}\n状态: ${status} ${STATUS_NOTE[status as keyof typeof STATUS_NOTE] || ''}`.trimEnd();
  out(`${text}\n`);
}

export interface CliIO {
  out: (s: string) => void;
  err: (s: string) => void;
}

export async function runCli(argv: string[], io: Partial<CliIO> = {}) {
  const out: (s: string) => void = io.out ?? ((s) => { process.stdout.write(s); });
  const err: (s: string) => void = io.err ?? ((s) => { process.stderr.write(s); });
  const opts: { json: boolean; store: string | null; direct: boolean } = { json: false, store: null, direct: false };
  const tokens: string[] = [];
  let wantHelp = false;
  // `--help` 只认 `--` 分隔符**之前**的：之后是位置参数（正文里写 --help 很常见）。
  const sepAt = argv.indexOf('--');
  for (let i = 0; i < argv.length; i++) {
    const t = argv[i];
    if (t === '--json') { opts.json = true; continue; }
    if ((t === '--help' || t === '-h') && (sepAt < 0 || i < sepAt)) { wantHelp = true; continue; }
    if (t === '--direct') { opts.direct = true; continue; } // #22 逃生口：跳过面板代理，本进程直跑
    if (t === '--store') {
      const v = argv[++i];
      if (v === undefined) { err('nx-sk: --store 缺少取值\n'); process.exitCode = 1; return; }
      opts.store = v;
      continue;
    }
    if (t.startsWith('--store=')) { opts.store = t.slice('--store='.length); continue; }
    tokens.push(t);
  }
  // 全局 flag 先摘掉再匹配命令；--store 通过环境变量下传，服务层就不必到处接一个路径参数。
  // 0.36 起存储是 SQLite：--store 指向 nxsk.db 的路径（旧 store.json 的导入来源仍走 NX_SK_STORE）。
  if (opts.store) process.env[ENV_STORE_DB] = resolvePath(opts.store);
  OUTPUT_JSON = opts.json;

  // help 词（不带 --）也是求助，而且**可以出现在中间**：
  //   `nx-sk entry help`         ≡ `entry --help`
  //   `nx-sk entry help add`     ≡ `entry add --help`（多词主题）
  // 判据只有一条：help **之前**的 token 解析不出「收位置参数的命令」时才当求助词——
  // 否则 `entry get help` 里的 help 是条目名，`entry add help` 里的 help 是标题。
  let helpWord: string[] | null = null;
  if (!wantHelp) {
    const at = tokens.indexOf('help');
    if (at > 0) {
      const prefixHit = resolveCommand(tokens.slice(0, at));
      const takesPositional = prefixHit.action ? argSpecsOf(prefixHit.action).length > 0 : false;
      if (!prefixHit.action || !takesPositional) {
        helpWord = [...tokens.slice(0, at), ...tokens.slice(at + 1)];
      }
    }
  }

  // 三级帮助同一份渲染：`nx-sk help [主题…]` / `nx-sk <组> --help` / `nx-sk <命令> --help`。
  // 主题 = 去掉求助词之后的全部 token（开头的入口词 help 与中间的 help 词都摘掉）。
  if (wantHelp || helpWord) {
    const topic = helpWord ?? (tokens[0] === 'help' ? tokens.slice(1) : tokens);
    try {
      out(renderTopicView(topic) + '\n');
    } catch (caught) {
      const e = toErrorShape(caught);
      if (opts.json) out(JSON.stringify({ ok: false, error: e.message, code: e.code }) + '\n');
      else err(`${APP_NAME}: ${e.message}\n`);
      process.exitCode = 1;
    }
    return;
  }

  let lastAction: Action | null = null;
  try {
    if (!tokens.length) {
      out(renderHelp(helpEntries()) + '\n');
      return;
    }
    const { action, rest, tried } = resolveCommand(tokens);
    if (!action) {
      // 已知命令组 / 模块 / 单条命令但没带齐参数（如 `nx-sk entry`）：
      // 不当作「未知命令」直接拒绝，直接给出该命令（组）的 --help 结果，
      // 并说清缺什么：命令组缺子命令；单条缺哪些必填、哪些可选。退出码仍为 1。
      const label = tokens.join(' ');
      let entries: CommandEntry[] | null = null;
      try { entries = helpEntries(tokens); } catch { /* 未知主题 → 下面的「未知命令」 */ }
      if (entries && entries.length) {
        const entry = entries.length === 1 ? entries[0] : undefined;
        const asCommand = !!entry && (
          entry.command === `${APP_NAME} ${label}` || entry.id === label || entry.aliases.includes(`${APP_NAME} ${label}`)
        );
        if (asCommand) {
          const target = ALL_COMMANDS.find((a) => a.id === entry.id)!;
          const required = [
            ...argSpecsOf(target).filter((a) => a.required).map((a) => (a.rest ? `<${a.name}...>` : `<${a.name}>`)),
            ...flagSpecsOf(target).filter((f) => f.required).map((f) => `--${f.name}`),
          ];
          const optional = [
            ...argSpecsOf(target).filter((a) => !a.required).map((a) => (a.rest ? `[${a.name}...]` : `[${a.name}]`)),
            ...flagSpecsOf(target).filter((f) => !f.required).map((f) => `[--${f.name}]`),
          ];
          const optText = optional.length ? optional.join(' ') : '无';
          const message = required.length
            ? `缺少必填参数: ${required.join(' ')}（必填: ${required.join(' ')}；可选: ${optText}）`
            : `需要子命令或参数: ${label}（必填: 无；可选: ${optText}）`;
          if (opts.json) {
            out(JSON.stringify({ ok: false, error: message, code: 'INVALID_INPUT', details: { topic: label, required, optional } }) + '\n');
          } else {
            out(message + '\n\n' + renderCommandDetail(target) + '\n');
          }
          process.exitCode = 1;
          return;
        }
        const message = `缺少子命令: ${label} —— ${label} 下必须选择一个子命令（共 ${entries.length} 条）；<参数> 为必填，[参数] 为可选，[选项] 为可选开关。`;
        if (opts.json) {
          out(JSON.stringify({
            ok: false, error: message, code: 'INVALID_INPUT',
            details: { topic: label, subcommands: entries.map((e) => ({ id: e.id, command: e.command })) },
          }) + '\n');
        } else {
          out(message + '\n\n' + renderHelp(entries, label) + '\n');
        }
        process.exitCode = 1;
        return;
      }
      throw badInput(`未知命令: ${tried.join(' ')} —— 用 nx-sk help 看全部命令`);
    }
    lastAction = action;
    const ctx = applySpec(action, parseArgs(action, rest));
    // #22：面板（serve）活着且认的是**同一个库**时，凡有 http 声明的 action 改走 HTTP 代理执行——
    // 本进程不再打开 SQLite，根治 Windows 双进程开库冲突。
    // 不代理：--direct / --store 指库 / 无 http 声明（help/version/serve）/ raw 下载口（直跑落盘）。
    // 面板在跑但代理失败 → 报错，**不静默回退直连**（那等于把撞库藏进重试）。
    let data: unknown;
    const proxyable = Array.isArray(action.http) && action.raw !== true && !opts.direct && !opts.store;
    const port = proxyable ? await discoverPanelPort() : null;
    if (port !== null) {
      if (isEnvTruthy(process.env[PROXY_DEBUG_ENV])) {
        err(`${APP_NAME}: 经面板代理 :${port} ${action.id}\n`);
      }
      data = await proxyRun(action, ctx, port);
    } else {
      data = await action.run(ctx, { transport: 'cli' });
    }
    await emit(action, data, ctx, out);
  } catch (caught) {
    const e = toErrorShape(caught);
    // 参数/用法类错误必须带完整用法串——agent 靠「用法:」这个锚点判断「该改参数而不是重试」。
    // 放在运行器里统一补，比要求每个 service 自己记得写更可靠。
    if (e.code === 'INVALID_INPUT' && !e.message.includes('用法:') && lastAction) {
      e.message += `\n用法: ${usageOf(lastAction)}`;
    }
    if (opts.json) {
      const payload: Record<string, unknown> = { ok: false, error: e.message, code: e.code };
      if (e.details !== undefined) payload.details = e.details;
      out(JSON.stringify(payload) + '\n');
    } else {
      err(`${APP_NAME}: ${e.message}\n`);
      // 缺必填参数时把该命令的详情（参数/选项表：必填 · 可选 · 默认）补打到 stderr。
      const missing = (e.details as { missing?: unknown } | undefined)?.missing;
      if (Array.isArray(missing) && lastAction) {
        err('\n' + renderCommandDetail(lastAction) + '\n');
      }
    }
    process.exitCode = 1;
  }
}
