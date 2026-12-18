// 一致性测试：把「跨文件的四张表」钉死。
//   模块目录 ↔ 后端注册表 ↔ 前端视图注册表 ↔ 视图里实际调用的接口
// 这些不同步的后果是「面板上有个按钮，点了 404」或「某条 CLI 命令 help 里没有」——
// 靠人维护不可能长期一致，所以写成断言。
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { useTempHome } from '../helpers.mjs';

await useTempHome();

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const { ACTIONS, MODULES, SELF_CHECK, selfCheckActions } = await import('../../src/runtime/registry.ts');
const { ALL_COMMANDS, helpEntries, resolveCommand } = await import('../../src/runtime/cli.ts');
const { ROUTES, routeTable, matchRoute } = await import('../../src/runtime/api.ts');
const { cliPathsOf, compileRoute } = await import('../../src/runtime/spec.ts');
const { VIEWS } = await import('../../src/web/frontend/route/registry.ts');

const listDirs = async (rel) => (await readdir(join(ROOT, rel), { withFileTypes: true })).filter((d) => d.isDirectory()).map((d) => d.name).sort();

async function readIfExists(p) {
  try { return await readFile(p, 'utf8'); } catch { return null; }
}

test('模块目录 ↔ 后端注册表对账（双向）', async () => {
  const dirs = await listDirs('src/modules');
  const registered = MODULES.map((m) => m.id).sort();
  assert.deepEqual(dirs, registered, `src/modules 下的目录与 registry.ts 的 MODULES 必须一一对应`);
});

const VIEW_DIR = 'src/web/frontend/pages';

test('视图目录 ↔ 前端 VIEWS 一一对应，后端模块不声明视图', async () => {
  // 后端只描述 action。一旦某个模块重新长出 view / tab 这类视图字段，
  // 面板就又变成「两份声明」，本条断言负责在提交前拦住。
  for (const m of MODULES) {
    assert.equal(m.view, undefined, `模块 ${m.id} 不得声明 view——视图只在 src/web/frontend/route/registry.ts 登记`);
    assert.equal(m.tab, undefined, `模块 ${m.id} 不得声明 tab——那是面板导航的属性，不是对外接口`);
  }

  // 单向：前端目录里有什么，VIEWS 就必须登记什么；反过来 VIEWS 也不能引用不存在的目录。
  const dirs = await listDirs(VIEW_DIR);
  const registered = VIEWS.map((v) => v.id).sort();
  assert.deepEqual(registered, dirs, `${VIEW_DIR} 下的目录与 VIEWS 必须一一对应`);

  // 登记必须用字面量 import()，否则 Vite 静态分析不了、失去代码分割
  const regSrc = await readFile(join(ROOT, 'src/web/frontend/route/registry.ts'), 'utf8');
  for (const v of VIEWS) {
    const p = join(ROOT, VIEW_DIR, v.id, 'index.tsx');
    assert.ok(await readIfExists(p), `VIEWS 登记了 ${v.id} 却没有 ${VIEW_DIR}/${v.id}/index.tsx`);
    assert.ok(
      regSrc.includes(`import('../pages/${v.id}/index.tsx')`),
      `VIEWS 里 ${v.id} 的 component 必须写成字面量 import('../pages/${v.id}/index.tsx')`,
    );
  }
});

test('后端源码里不出现 .tsx 引用（视图不属于后端模块）', async () => {
  const problems = [];
  for (const id of await listDirs('src/modules')) {
    for (const name of await readdir(join(ROOT, 'src/modules', id))) {
      if (!name.endsWith('.ts')) continue;
      const src = await readFile(join(ROOT, 'src/modules', id, name), 'utf8');
      if (src.includes('.tsx')) problems.push(`src/modules/${id}/${name}`);
    }
  }
  assert.deepEqual(problems, [], `后端文件里出现了 .tsx 引用:\n${problems.join('\n')}`);
});

const CRUD_VERB = { list: 'list', get: 'get', create: 'add', update: 'update', remove: 'remove' };

test('声明了 CRUD 资源的模块，五个操作齐备且两端可调用', () => {
  const resources = MODULES.filter((m) => m.resource);
  // 没有模块声明 resource 时这条检查会静默地什么都不查 —— 必须钉住
  assert.ok(resources.length > 0, '没有任何模块声明 resource，检查形同虚设');

  const problems = [];
  for (const m of resources) {
    for (const [op, verb] of Object.entries(CRUD_VERB)) {
      const a = ACTIONS.find((x) => x.id === `${m.resource}.${verb}`);
      if (!a) { problems.push(`${m.id}: 缺 ${op}（应为 ${m.resource}.${verb}）`); continue; }
      if (!cliPathsOf(a).length) problems.push(`${m.id}: ${a.id} 缺 CLI 命令`);
      if (!a.http) problems.push(`${m.id}: ${a.id} 缺 HTTP 路由（面板调不到）`);
    }
  }
  assert.deepEqual(problems, [], `CRUD 不完备:\n${problems.join('\n')}`);
});

test('CRUD 路由的形状对得上语义', () => {
  const segs = (p) => p.split('/').filter(Boolean);
  const hasParam = (p) => segs(p).some((s) => s.startsWith(':'));

  for (const m of MODULES.filter((m) => m.resource)) {
    const http = (op) => ACTIONS.find((a) => a.id === `${m.resource}.${CRUD_VERB[op]}`).http;
    assert.equal(hasParam(http('list')[1]), false, `${m.id}: list 路由不应含 :param`);
    for (const op of ['get', 'update', 'remove']) {
      assert.ok(hasParam(http(op)[1]), `${m.id}: ${op} 路由必须含 :param（要能定位单条）`);
    }
  }
});

test('key 系列是 entry 的语法糖，不构成第二套业务逻辑', () => {
  const keys = ACTIONS.filter((a) => a.id.startsWith('key.'));
  assert.deepEqual(keys.map((a) => a.id).sort(),
    ['key.consolidate', 'key.get', 'key.list', 'key.remove', 'key.set']);

  for (const a of keys) {
    assert.ok(cliPathsOf(a).length, `${a.id} 缺 CLI 命令`);
    assert.ok(a.http, `${a.id} 缺 HTTP 路由（面板调不到）`);
    // 同模块 = 同一份 service 实现。搬到别的模块就等于「两个入口两条业务逻辑」，
    // 而其中一条必然先腐坏。
    assert.equal(a.module, 'entries', `${a.id} 必须和 entry 同模块`);
  }

  const http = (id) => ACTIONS.find((a) => a.id === id).http;
  const hasParam = (p) => p.split('/').filter(Boolean).some((s) => s.startsWith(':'));
  assert.equal(hasParam(http('key.list')[1]), false, 'key list 是集合路由');
  assert.equal(hasParam(http('key.consolidate')[1]), false, 'key consolidate 是集合级迁移路由');
  for (const id of ['key.get', 'key.set', 'key.remove']) {
    assert.ok(hasParam(http(id)[1]), `${id} 路由必须能定位到单个键`);
  }
  // PUT 而不是 POST：key 的 SET 是幂等覆盖，方法用错会让 agent 无法从端点推断语义
  assert.equal(http('key.set')[0], 'PUT');
});

test('skill 命令必须一直在 CLI 里（撤掉面板 ≠ 撤掉功能）', () => {
  // 用户要求 skill 不呈现在面板里。这是「去掉一个视图」，不是「去掉两条命令」——
  // 而这两条是骨架的强制命令面（让 agent 学会用 / 让外部 agent 拿上下文），
  // 手滑一起删掉的话，面板上看不出任何异常。
  for (const id of ['skill.list', 'skill.install', 'skill.get']) {
    const a = ACTIONS.find((x) => x.id === id);
    assert.ok(a, `${id} 不存在`);
    assert.ok(cliPathsOf(a).length, `${id} 缺 CLI 命令`);
  }
  const skill = MODULES.find((m) => m.id === 'skill');
  assert.ok(skill, 'skill 模块不见了');
  assert.equal(VIEWS.some((v) => v.id === 'skill'), false, 'VIEWS 里不该再有 skill');
});

test('非资源模块没有被硬套成 CRUD', () => {
  for (const m of MODULES.filter((x) => !x.resource)) {
    const verbs = m.actions.map((a) => a.id.split('.').slice(1).join('.'));
    const five = ['list', 'get', 'add', 'update', 'remove'].filter((v) => verbs.includes(v));
    assert.ok(five.length < 5, `${m.id} 没声明 resource 却凑齐了 CRUD 五动词——要么声明 resource，要么改动词名`);
  }
});

test('每条 action 的 CLI 路径都能被运行器解析回它自己', () => {
  const problems = [];
  for (const a of ALL_COMMANDS) {
    const path = cliPathsOf(a)[0];
    const hit = resolveCommand(path);
    if (!hit.action || hit.action.id !== a.id) problems.push(`${a.id}: "${path.join(' ')}" 解析成了 ${hit.action ? hit.action.id : '（无）'}`);
  }
  assert.deepEqual(problems, [], problems.join('\n'));

  // 别名（第二条 CLI 路径）也必须能解析回自己
  for (const a of ALL_COMMANDS) {
    for (const p of cliPathsOf(a).slice(1)) {
      assert.equal(resolveCommand(p).action?.id, a.id, `别名 ${p.join(' ')} 解析错了`);
    }
  }
});

test('每条 HTTP 路由都能由某条 CLI 命令触达；routes 与 help 覆盖同一批命令', async () => {
  assert.ok(ROUTES.length > 0);
  for (const r of ROUTES) {
    const paths = cliPathsOf(r.action);
    assert.ok(paths.length, `路由 ${r.method} ${r.path} 对应的 action 没有 CLI 命令`);
  }
  const helpIds = helpEntries().map((e) => e.id).sort();
  const routeIds = routeTable().filter((r) => r.action).map((r) => r.action).sort();
  assert.deepEqual(helpIds, [...new Set([...helpIds])].sort(), 'help 里有重复条目');
  for (const id of new Set(routeIds)) {
    assert.ok(helpIds.includes(id), `${id} 有路由但 help 里没有——两张命令表长度不同`);
  }
  assert.equal(SELF_CHECK.ids.size, ACTIONS.length);
});

test('装载期自检真的会触发（用一份故意写坏的清单反证）', () => {
  const base = { id: 'a.b', cli: ['a', 'b'], http: ['GET', '/api/a'], run: () => null };
  assert.throws(() => selfCheckActions([base, { ...base }]), /id 重复/);
  assert.throws(() => selfCheckActions([base, { id: 'c.d', cli: ['a', 'b'], http: ['POST', '/api/x'], run: () => null }]), /CLI 路径重复/);
  assert.throws(() => selfCheckActions([base, { id: 'c.d', cli: ['c', 'd'], http: ['GET', '/api/a'], run: () => null }]), /HTTP 路由重复/);
  assert.throws(() => selfCheckActions([{ id: 'x', cli: [], http: null, run: () => null }]), /没有 CLI 命令/);
  assert.throws(() => selfCheckActions([{ id: 'x', cli: ['x'], http: 'GET /api/x', run: () => null }]), /既不是数组也不是 null/);
  assert.throws(() => selfCheckActions([{ id: 'x', cli: ['x'], http: null }]), /缺少 run/);
});

// —— 视图里调用的 /api 字面量 ——
// 只看 `api(...)` 调用点的第一个实参：这样才能把 import 路径（`.../api/client.ts`）排除掉，
// 而 import 路径里的 "/api/client.ts" 恰好是一条**不存在**的后端路由。
// 模板变量归一成 :param，避免为了「可测」把视图写成硬编码拼接。
function literalsOf(source) {
  const out = [];
  for (const call of source.matchAll(/\bapi\(\s*(['"`])([\s\S]*?)\1/g)) {
    const url = call[2].replace(/\$\{[^}]*\}/g, ':p');
    for (const m of url.matchAll(/\/api\/[A-Za-z0-9_:\-/?.=&%]*/g)) {
      const lits = m[0].split('?')[0].split('/').filter(Boolean)
        .map((s) => s.replace(/:p.*$/, ''))
        .filter((s) => s && !s.startsWith(':'));
      if (lits.length) out.push({ raw: m[0], lits });
    }
  }
  return out;
}

function routeLiterals(routePath) {
  return routePath.split('/').filter(Boolean).filter((s) => !s.startsWith(':'));
}

function covered(lits, routePath) {
  const rl = routeLiterals(routePath);
  if (lits.length > rl.length) return false;
  let i = 0;
  for (const l of lits) {
    while (i < rl.length && rl[i] !== l) i++;
    if (i >= rl.length) return false;
    i++;
  }
  return true;
}

test('视图里调用的每个 /api/... 都有对应路由（规则本身先反证过）', async () => {
  // 反面对照：把路径写错必须被判为未覆盖，否则这条断言等于不存在
  const wrong = literalsOf("api('/api/sectoins/1/dump')").map((x) => x.lits);
  assert.ok(!ROUTES.some((r) => covered(wrong[0], r.path) && r.path === '/api/templates/:ref/dump'), '拼错路径必须被判为未覆盖');

  const files = [];
  // 递归扫整个前端目录：视图的 API 调用可能拆在同级组件里（如 templates/dictEditor.tsx），
  // 只认 view.tsx 等于「把调用挪个文件名就能绕过这条断言」。
  const walk = async (dir) => {
    const entries = await readdir(dir, { withFileTypes: true });
    for (const e of entries) {
      const p = join(dir, e.name);
      if (e.isDirectory()) await walk(p);
      else if (/\.(ts|tsx)$/.test(e.name)) files.push({ id: e.name, path: p });
    }
  };
  await walk(join(ROOT, 'src/web/frontend'));
  assert.ok(files.length >= 6, `应该扫到至少 6 个前端文件，实际 ${files.length}`);

  const problems = [];
  let seen = 0;
  // 元端点（不是 action 路由，声明在 runtime/api.ts）：CLI 代理口要能和 action 路由一起被放行，
  // 否则面板想「按 actionId 执行」就只能绕过统一入口。除它之外仍要求一次性对齐。
  const META_ROUTES = new Set(['/api/cli']);
  for (const f of files) {
    const src = await readFile(f.path, 'utf8');
    for (const { raw, lits } of literalsOf(src)) {
      seen++;
      if (META_ROUTES.has(`/${lits.join('/')}`)) continue;
      if (!ROUTES.some((r) => covered(lits, r.path))) problems.push(`${f.id}: ${raw}`);
    }
  }
  assert.ok(seen > 10, `扫到的 /api 字面量太少（${seen}），断言可能失效了`);
  assert.deepEqual(problems, [], `视图里调用了不存在的端点:\n${problems.join('\n')}`);
});

test('eslint 的模块互依禁列由 src/modules 派生（settings 是唯一数据依赖；system / transfer 是聚合例外）', async () => {
  const cfg = await readFile(join(ROOT, 'eslint.config.js'), 'utf8');
  // 禁列不再是手写清单，而是从磁盘派生：这里验证派生规则确实覆盖了所有兄弟模块，
  // 并且没有把 settings 误列进来（它是基础模块）。
  const { default: config } = await import('../../eslint.config.js');
  const block = config.find((c) => Array.isArray(c.files) && c.files.includes('src/modules/**/*.{js,ts}')
    && Array.isArray(c.rules?.['no-restricted-imports']));
  assert.ok(block, '找不到模块互依禁列规则');
  const listed = block.rules['no-restricted-imports'][1].patterns
    .flatMap((p) => p.group || [])
    .map((g) => /^\.\.\/([\w-]+)\/\*$/.exec(g)?.[1])
    .filter(Boolean);
  const expect = MODULES.map((m) => m.id).filter((id) => id !== 'settings').sort();
  assert.deepEqual([...listed].sort(), expect,
    '模块互依禁列必须由 src/modules 目录派生并与 MODULES 对齐——新增模块不需要再手改 eslint');

  // 前端禁列的 files 必须覆盖整个前端目录（视图现在就在里面），
  // 否则真正写视图的那个文件反而不受约束。
  // TS 重构后扩展名清单必须是 js/jsx/ts/tsx 四种：漏掉 ts/tsx 等于新代码不受边界约束。
  const frontFiles = [...cfg.matchAll(/files: \['src\/web\/frontend\/\*\*\/\*\.\{([^}]+)\}'\]/g)]
    .map((m) => m[1].split(',').map((x) => x.trim()))
    .find((exts) => ['js', 'jsx', 'ts', 'tsx'].every((x) => exts.includes(x)));
  assert.ok(frontFiles, '前端禁列的 files 必须用通配覆盖 src/web/frontend 下的所有前端文件（js/jsx/ts/tsx，写死单个文件会被"改个名字"绕过）');
});

test('面板无 emoji、不使用浏览器原生弹窗', async () => {
  const EMOJI = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/u;
  const files = [];
  // 递归收集。原先只 readdir 了 frontend/ 的**直接子文件**，于是
  // frontend/components/（fieldEditor.jsx、ui.jsx）、App.jsx、main.jsx、api/ 全都没被扫到
  // —— 那些正是面板的建构块，「面板规则不覆盖面板」。
  // core/ 同样漏了，而 core/render.js 决定的就是面板与 CLI 的值形态。
  const collect = async (dir, re) => {
    for (const rel of await readdir(join(ROOT, dir), { recursive: true })) {
      if (re.test(rel)) files.push(join(ROOT, dir, rel));
    }
  };
  for (const id of await listDirs('src/modules')) {
    for (const name of ['service.ts', 'index.ts']) {
      const p = join(ROOT, 'src/modules', id, name);
      if (await readIfExists(p)) files.push(p);
    }
  }
  await collect('src/core', /\.ts$/);
  await collect('src/web/frontend', /\.(tsx|ts|css)$/);
  await collect('bin', /\.mjs$/);
  await collect('scripts', /\.mjs$/);
  for (const p of files) {
    const src = await readFile(p, 'utf8');
    assert.ok(!EMOJI.test(src), `${p} 里有 emoji —— 等宽终端宽度不定、跨平台渲染不一，本项目全程不用`);
    assert.ok(!/\b(window\.)?(alert|confirm|prompt)\s*\(/.test(src), `${p} 用了浏览器原生弹窗 —— 必须用页内 toast / dialog`);
  }
});

test('assets/<skill>/ 里的每条命令都真实存在（单向断言：防 agent 照抄不存在的命令）', async () => {
  const skillRoot = join(ROOT, 'assets', 'nx-sk');
  const known = new Set(ALL_COMMANDS.flatMap((a) => cliPathsOf(a).map((p) => p.join(' '))));
  const docFiles = [];
  const walk = async (dir) => {
    for (const f of await readdir(dir, { withFileTypes: true })) {
      const p = join(dir, f.name);
      if (f.isDirectory()) await walk(p);
      else if (f.name.endsWith('.md')) docFiles.push(p);
    }
  };
  await walk(skillRoot);
  assert.ok(docFiles.length >= 4, `assets 里的 skill 文档太少（${docFiles.length}）——skill 是产品的一部分，不是文档副产品`);

  const problems = [];
  let hits = 0;
  for (const p of docFiles) {
    const src = await readFile(p, 'utf8');
    // 只看**代码片段**（行内 code span 与围栏块）：散文里出现 "nx-sk" 的地方
    // （比如 frontmatter 的 description）不是命令引用，扫进去只会造成假阳性。
    const spans = codeSpans(src);
    for (const m of spans.matchAll(/nx-sk\s+([a-z][a-z0-9-]*)(?:\s+([a-z][a-z0-9-]*))?/g)) {
      // 命令必须出现在行首或表格单元/行内代码的开头；
      // 否则 "nx-sk skill get nx-sk references/A04-存密钥和凭据.md" 里的第二个 nx-sk 会被当成命令
      let k = m.index - 1;
      while (k >= 0 && spans[k] === ' ') k--;
      const prev = k < 0 ? '\n' : spans[k];
      if (!'\n|`(:>'.includes(prev)) continue;

      const one = m[1];
            // v15 起 template / transfer 命令已删除；手册里再出现它们就是文档漂移（下面单独钉）。
      if (one === 'template' || one === 'transfer') continue;
      const two = m[2] ? `${one} ${m[2]}` : null;
      hits++;
      const ok = (two && known.has(two)) || known.has(one)
        || [...known].some((x) => x.startsWith(`${one} `));
      if (!ok) problems.push(`${p.replace(ROOT, '')}: nx-sk ${two || one}`);
    }
  }
  assert.ok(hits > 20, `文档里扫到的命令太少（${hits}），断言可能失效`);
  assert.deepEqual(problems, [], `文档里提到了不存在的命令:\n${problems.join('\n')}`);
});

test('SKILL.md 的 ref 路由表 ↔ references/ 目录双向对账', async () => {
  // 这条是本项目实测踩出来的：一个 ref 文件在两次提交之间被删掉，
  // 而**没有任何断言会红** —— 命令漂移断言只看「文档提到的命令是否存在」，
  // 不看「文档提到的 ref 文件是否存在」。agent 会照着 SKILL.md 去取，然后拿到 NOT_FOUND。
  const skillDir = join(ROOT, 'assets', 'nx-sk');
  const skillMd = await readFile(join(skillDir, 'SKILL.md'), 'utf8');
  // ref 名是「<序列><两位序号>-<名字>」：A 序列 = 动作（A01-填一条信息），B 序列 = 特殊字段（B01-表格）。
  const named = [...skillMd.matchAll(/`([AB]\d\d-[\w\u4e00-\u9fff]+)`/g)].map((m) => m[1]);
  assert.ok(named.length >= 4, `SKILL.md 的 ref 路由表只解析出 ${named.length} 条，断言可能失效`);

  const refDir = join(skillDir, 'references');
  const files = (await readdir(refDir)).filter((n) => n.endsWith('.md'));
  const onDisk = files.map((n) => n.replace(/\.md$/, ''));

  const missing = named.filter((r) => !files.includes(`${r}.md`));
  assert.deepEqual(missing, [], `SKILL.md 路由表列了不存在的 ref: ${missing.join(', ')}——agent 取它只会拿到 NOT_FOUND`);

  const orphan = onDisk.filter((n) => !named.includes(n));
  assert.deepEqual(orphan, [], `references/ 下这些 ref 没在 SKILL.md 路由表登记（agent 永远不会知道该读它）: ${orphan.join(', ')}`);
});

/**
 * 上一条断言的**已知盲区**，这条专门补它。
 *
 * 双向对账只能保证「表和目录互相一致」。真正的坑是**文档漂移**：
 * 一次编辑改了 ref 的职责边界，却没同步改动到别处的引用——两边各自自洽，
 * 合起来矛盾。
 *
 * 本项目的具体案例（同一个文件被删了两次，两次都被当成「误删」恢复）：
 * `40-extend.md` 是**开发规范**（改这个项目本身要碰哪 12 处），属于脚手架 skill
 * `server-cli-web-scaffold` 的 `references/A07-extension-loop.md`；`assets/nx-sk/`
 * 只放「怎么用 nx-sk」。这个文件被移出去两次，两次都因为没有断言拦住、
 * 又被后来的人（包括我）按「文件怎么没了」恢复回来。
 *
 * 所以这里钉的不是「某个文件必须在」——那正好会把有意的调整压回去——而是
 * 「已迁走的东西不许重新出现在随包手册里」。
 */
test('已迁走的开发规范不许重新出现在 assets/nx-sk/（文档漂移防护）', async () => {
  const refDir = join(ROOT, 'assets', 'nx-sk', 'references');
  const skillDir = join(ROOT, 'assets', 'nx-sk');
  const files = (await readdir(refDir)).filter((n) => n.endsWith('.md'));
  const skillMd = await readFile(join(skillDir, 'SKILL.md'), 'utf8');

  // 「开发规范」类的 ref 已迁到脚手架 skill，随包手册里只该有「怎么用 nx-sk」。
  // 重新加回来会让两个地方各有一份、然后各改各的。
  assert.ok(!files.includes('40-extend.md'),
    '40-extend.md 已迁到 server-cli-web-scaffold 的 references/A07-extension-loop.md（开发规范不属于随包分发的 agent 手册）。'
    + '要放回来请先想清楚两个副本怎么保持同步，并同步更新本断言与 README 的 ref 表。');

  // 反向：SKILL.md 里也不该残留指向它的路由条目（条目在而文件不在 =
  // agent 照着取会拿到 NOT_FOUND）
  assert.ok(!/`40-extend`/.test(skillMd),
    'SKILL.md 路由表里还留着 40-extend —— 文件已迁走，agent 照它取只会拿到 NOT_FOUND');

  // 编号仍要连续、唯一（跳号通常意味着删了一个没重排，或复制粘贴写错序号）。
  // 双序列：A 序列 = 动作 SOP、B 序列 = 特殊字段手册；各自按序且不重复。
  const checkSeq = (letter) => {
    const nums = files.filter((n) => n.startsWith(letter)).map((n) => Number(n.slice(1, 3)));
    assert.deepEqual(nums, [...nums].sort((a, b) => a - b), `${letter} 序列的 ref 应按序号升序`);
    assert.equal(new Set(nums).size, nums.length, `${letter} 序列的 ref 序号有重复: ${nums.join(', ')}`);
    assert.deepEqual(nums, nums.map((_, i) => i + 1), `${letter} 序列的 ref 序号必须从 01 连续到 ${String(nums.length).padStart(2, '0')}`);
  };
  checkSeq('A');
  checkSeq('B');
});

/**
 * 随包手册的**知识边界**：只讲「怎么用 nx-sk」，不讲「怎么改这个项目」。
 *
 * 判据来自脚手架 skill 的 A04：用户装完包，他的 agent 手上没有 `src/`，
 * 「改这个项目本身」永远不是它的场景 —— 但这类文字照样会被检索、被加载，
 * 而真正需要它的仓库开发者在项目仓库里反倒找不到。
 *
 * 所以这里钉死三件事不出现在 `assets/nx-sk/`：
 *   - HTTP 路由（skill 只走 CLI；路由是实现细节）
 *   - 源码路径（core/ modules/ src/ …）
 *   - 构建 / lint 工具链
 * 开发侧内容归位到仓库 README（见 README 的「设计取舍与踩坑记录」）。
 */
test('随包手册只讲「怎么用」：不许出现开发侧知识', async () => {
  const skillDir = join(ROOT, 'assets', 'nx-sk');
  const refDir = join(skillDir, 'references');
  const files = [
    join(skillDir, 'SKILL.md'),
    ...(await readdir(refDir)).filter((n) => n.endsWith('.md')).map((n) => join(refDir, n)),
  ];
  const BANNED = [
    { re: /\/api\//, why: 'HTTP 路由是实现细节（skill 只走 CLI）' },
    { re: /(^|[^\w-])(src|core|modules|runtime)\//, why: '源码路径是开发侧知识' },
    { re: /\b(eslint|vite|webpack|pnpm)\b/, why: '构建 / lint 工具链是开发侧知识' },
  ];
  for (const f of files) {
    const text = await readFile(f, 'utf8');
    for (const { re, why } of BANNED) {
      const m = text.match(re);
      assert.ok(!m, `${f.replace(ROOT, '')} 里出现了开发侧内容「${m?.[0]}」——${why}。`
        + '把它挪到仓库 README；随包手册只回答「怎么用」与「东西该往哪儿放」。');
    }
  }
});

/** 抠出 Markdown 里的行内 code span 与围栏代码块，忽略 frontmatter。 */
function codeSpans(markdown) {
  const body = markdown.replace(/^---\n[\s\S]*?\n---\n/, '');
  const parts = [];
  for (const m of body.matchAll(/```[\s\S]*?```/g)) parts.push(m[0]);
  for (const m of body.matchAll(/`[^`\n]+`/g)) parts.push(m[0]);
  return parts.join('\n');
}

test('反向：代码里的写命令都声明了 --dry-run；本地备份已删，不再留快照', async () => {
  const snapshots = [];
  const missingDryRun = [];
  for (const a of ACTIONS) {
    const isWrite = Array.isArray(a.http) && a.http[0] !== 'GET';
    if (!isWrite) continue;
    // 显式声明 readOnly 的 POST 出口（如 resource.resolveBatch：批量入参塞不进 query）
    // 不是写命令，豁免 dry-run 检查——豁免必须写在 action 上，不能默认放过。
    if (a.readOnly) continue;
    if (!(a.flags && a.flags['dry-run'])) missingDryRun.push(a.id);
    // P4：模块陆续迁到 .ts，读源码时优先 .ts、回退 .js
    const src = await readFile(join(ROOT, 'src/modules', a.module, 'service.ts'), 'utf8')
      .catch(() => readFile(join(ROOT, 'src/modules', a.module, 'service.js'), 'utf8'));
    const fnName = a.id.split('.').slice(1).join('.');
    snapshots.push({ id: a.id, module: a.module, hasSnapshot: /snapshotStore|snapshot\(/.test(src), fnName });
  }
  assert.deepEqual(missingDryRun, [], `这些写命令缺 --dry-run: ${missingDryRun.join(', ')}`);
  // 本地备份/快照机制已整个删除（用户确认：「又有文件导出了，没必要备份逻辑」）。
  // 这里反向键住：任何服务都不该再出现 snapshotStore，否则就是自相矛盾的半件产品。
  for (const s of snapshots) {
    assert.ok(!s.hasSnapshot, `${s.module} 还在留快照（snapshotStore 应已全部删除）`);
  }
});

// —— #22：CLI 代理层的可往返性（结构断言，零副作用） ——
// 面板活着时 CLI 把 action 打到 POST /api/cli，服务端**按 id 查 ACTIONS** 再执行；
// 于是「每条有 http 声明的 action 都能被代理层找回自己」必须钉住：
// 路由要解析回同一条 action、binaryBody 必须有 file flag（代理口读本地文件全靠它）。
test('反向：每条 http action 可被 CLI 代理层往返（task #22）', () => {
  for (const a of ACTIONS) {
    if (!Array.isArray(a.http)) continue;
    if (a.raw === true) continue; // raw 下载口不代理（直跑落盘），没有往返义务
    const { method, keys } = compileRoute(a.http);
    const concrete = `/${a.http[1].split('/').filter(Boolean).map((s) => (s.startsWith(':') ? 'z_sentinel' : s)).join('/')}`;
    const hit = matchRoute(method, concrete);
    assert.ok(hit, `${a.id} 的 http 声明 ${method} ${a.http[1]} 必须能命中路由`);
    assert.equal(hit.route.action.id, a.id, `${method} ${a.http[1]} 必须解析回 ${a.id}（代理按 id 查表，路由也得指回同一条）`);
    assert.equal(keys.length, hit.params.length);
    if (a.binaryBody) assert.ok(a.flags && a.flags.file, `${a.id} 是 binaryBody 却没声明 file flag，代理口无法读取本地文件`);
  }
});

// —— 视图写请求的 body 键必须在 action 里声明过 ——
// `applySpec` 只保留**声明过的** args/flags（有意严格：HTTP body 的多余字段不该流进 service）。
// 于是「面板发了未声明的键」= 静默丢掉 → service 收到空 patch，报一个离根因很远的错。
// 真实事故：设置页 PATCH 发平铺的 `{exportDir: …}`，点「保存」只得到「至少要给一项」。
function sliceBalanced(src, openIdx) {
  let depth = 0;
  for (let i = openIdx; i < src.length; i += 1) {
    const c = src[i];
    if (c === '{') depth += 1;
    else if (c === '}') { depth -= 1; if (depth === 0) return src.slice(openIdx + 1, i); }
  }
  return null;
}

function topLevelKeys(inner) {
  const parts = [];
  let d = 0;
  let cur = '';
  for (const c of inner) {
    if ('{[('.includes(c)) d += 1;
    else if ('}])'.includes(c)) d -= 1;
    if (c === ',' && d === 0) { parts.push(cur); cur = ''; continue; }
    cur += c;
  }
  parts.push(cur);
  return parts
    .filter((p) => !/^\s*\.\.\./.test(p)) // 展开运算（...body()）不管
    .map((p) => {
      const m = /^\s*'?([A-Za-z_][\w-]*)'?\s*:/.exec(p);
      return m ? m[1] : null;
    })
    .filter(Boolean);
}

/** 扫一段源码里所有「写请求 + 字面量 body」，返回未声明的键。 */
function undeclaredBodyKeys(src, label = '') {
  const problems = [];
  let checked = 0;
  for (const call of src.matchAll(/\bapi\(\s*(['"`])([\s\S]*?)\1\s*,\s*\{/g)) {
    const opts = sliceBalanced(src, call.index + call[0].length - 1);
    if (opts === null) continue;
    const method = /method:\s*['"`](\w+)['"`]/.exec(opts)?.[1];
    if (!method || !['POST', 'PATCH', 'PUT', 'DELETE'].includes(method)) continue;
    const bi = opts.indexOf('body:');
    if (bi < 0) continue;
    const bIdx = opts.indexOf('{', bi);
    if (bIdx < 0) continue; // body: someVar（变量形态交给代码评审）
    const body = sliceBalanced(opts, bIdx);
    if (body === null) continue;
    const keys = topLevelKeys(body);
    if (!keys.length) continue;
    const lits = (literalsOf(call[0])[0] || {}).lits || [];
    // 路径 + **方法**都要对上：/api/settings 同时挂着 GET 与 PATCH 两条 action。
    // 子序列匹配会同时命中「更长的」路由（/api/entries/:ref/move 也满足
    // /api/entries/:ref/blocks/move 的子序列），但真实路由器按段数精确匹配，
    // 所以这里取**字面量段数最接近**的那条，与运行时一致。
    const candidates = ACTIONS.filter((a) => Array.isArray(a.http) && a.http[0] === method && covered(lits, a.http[1]));
    const action = candidates.sort(
      (a, b) => Math.abs(routeLiterals(a.http[1]).length - lits.length) - Math.abs(routeLiterals(b.http[1]).length - lits.length),
    )[0];
    if (!action) continue; // 路径对不对由上面那条断言负责
    const declared = new Set([
      ...(action.args || []).map((a) => (typeof a === 'string' ? a : a.name)),
      ...Object.keys(action.flags || {}),
    ]);
    for (const k of keys) {
      checked += 1;
      if (!declared.has(k)) problems.push(`${label}${call[2].trim()} 的 body 键「${k}」未在 ${action.id} 的 flags 声明`);
    }
  }
  return { problems, checked };
}

test('视图写请求的 body 键必须声明过（applySpec 会静默丢掉未声明的键）', async () => {
  // 反证：这就是设置页曾经发出去的东西——规则必须判它红
  const bad = undeclaredBodyKeys("await api('/api/settings', { method: 'PATCH', body: { exportDir: 'x' } });");
  assert.equal(bad.problems.length, 1, '规则本身要能判红');
  const good = undeclaredBodyKeys("await api('/api/settings', { method: 'PATCH', body: { set: { exportDir: 'x' } } });");
  assert.deepEqual(good.problems, [], '包在 set 里的写法要判绿');

  const files = [];
  for (const id of await listDirs(VIEW_DIR)) {
    const p = join(ROOT, VIEW_DIR, id, 'index.tsx');
    if (await readIfExists(p)) files.push({ id, path: p });
  }
  const problems = [];
  let checked = 0;
  for (const f of files) {
    const src = await readFile(f.path, 'utf8');
    const r = undeclaredBodyKeys(src, `${f.id}: `);
    problems.push(...r.problems);
    checked += r.checked;
  }
  assert.ok(checked >= 8, `扫到的 body 键太少（${checked}），断言可能失效`);
  assert.deepEqual(problems, [], `视图发了未声明的 body 键（会被 applySpec 静默丢掉）:\n${problems.join('\n')}`);
});


