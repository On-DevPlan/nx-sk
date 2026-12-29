// 端到端冒烟（v15：条目是唯一内容节点，没有条目模板）：真起 CLI、真发 HTTP。
// 全部在临时 NX_SK_HOME 里跑 —— 绝不碰用户真实数据。
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { freePort } from './helpers.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const BIN = join(ROOT, 'bin', 'nx-sk.mjs');
const NODE = process.execPath;

const home = await mkdtemp(join(tmpdir(), 'nx-sk-smoke-'));
const env = { ...process.env, NX_SK_HOME: home, NX_SK_STORE: join(home, 'store.json'), NX_SK_STORE_DB: join(home, 'nxsk.db') };
delete env.NX_SK_PASSPHRASE;

let passed = 0;
const step = (name, ok, extra = '') => {
  passed++;
  process.stdout.write(`  ok ${String(passed).padStart(2)} · ${name}${extra ? `　${extra}` : ''}\n`);
  if (!ok) throw new Error(`断言失败: ${name}`);
};

function run(args, { expectFail = false, extraEnv = null } = {}) {
  return new Promise((resolve) => {
    const child = spawn(NODE, [BIN, ...args], { env: extraEnv ? { ...env, ...extraEnv } : env, cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    child.stdout.on('data', (c) => { out += c; });
    child.stderr.on('data', (c) => { err += c; });
    child.on('close', (code) => {
      if (!expectFail) assert.equal(code, 0, `CLI 失败: nx-sk ${args.join(' ')}\nstdout: ${out}\nstderr: ${err}`);
      resolve({ code, out: out.trim(), err: err.trim() });
    });
  });
}
async function json(args) {
  const { out } = await run([...args, '--json']);
  return JSON.parse(out);
}
async function jsonError(args) {
  const { out, err } = await run([...args, '--json'], { expectFail: true });
  try { return JSON.parse(out); } catch { return { code: null, error: `${out}\n${err}`.trim() }; }
}

function rawRequest(base, path, { method = 'GET', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(path, base);
    const h = { ...headers };
    if (body) h['content-length'] = Buffer.byteLength(body);
    const req = http.request({ hostname: u.hostname, port: u.port, path: u.pathname + u.search, method, headers: h }, (res) => {
      let data = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { data += c; });
      res.on('end', () => resolve({ status: res.statusCode, body: data }));
    });
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

// ── 1. CLI ────────────────────────────────────────────────
process.stdout.write('\n[1] CLI\n');

const boot = await json(['bootstrap']);
step('bootstrap 给出上下文', boot.app.name === 'nx-sk');
step('bootstrap 不再下发模板/预置', !('templates' in boot) && !('presets' in boot) && !('templates' in boot.counts));
step('存储落在隔离的临时目录', boot.storePathRaw.startsWith(home), boot.storePath);

const created = await json(['entry', 'add', '--title', '冒烟条目', '--desc', '一条冒烟测试条目',
  '--set', '名称=冒烟测试', '--set', '数量=3', '--set', '完成=是']);
step('entry add 建出条目', created.created === true && created.title === '冒烟条目', created.id);

const got = await json(['entry', 'get', '冒烟条目']);
// v16：values 的键是系统哈希；人读按**名称**认字段——从 structure 里按名称取 key。
const keyOf = (d, label) => d.structure.find((n) => n.label === label)?.key;
step('entry get 用名字定位', got.values[keyOf(got, '名称')] === '冒烟测试' && !('template' in got));
step('bool 推断为是/否', got.values[keyOf(got, '完成')] === true);
step('完整度可算', typeof got.completeness.ratio === 'number');

const dup = await jsonError(['entry', 'add', '--title', '冒烟条目']);
step('同库重名报 CONFLICT', dup.code === 'CONFLICT');

const addedField = await json(['entry', 'add-field', created.id, '--name', '备注', '--type', 'text', '--value', '初值']);
step('entry add-field 添加扩展字段', addedField.addedField.label === '备注' && addedField.valueSet === true);

const auto = await json(['entry', 'update', created.id, '--set', '技术博客=https://example.com']);
step('未知键自动登记为扩展字段', auto.status === 'ok' && auto.newFields.includes('技术博客'));

const cloned = await json(['entry', 'add', '--from', created.id, '--title', '克隆条目']);
const cloneGot = await json(['entry', 'get', cloned.id]);
step('--from 复制结构', !!keyOf(cloneGot, '名称') && !!keyOf(cloneGot, '技术博客'));
step('--from 不复制值', cloneGot.values[keyOf(cloneGot, '名称')] === null);

const doc = await json(['entry', 'update', created.id, '--view-mode', 'doc']);
step('文档模式落库', doc.viewMode === 'doc');
const docGot = await json(['entry', 'get', created.id]);
step('文档模式读回', docGot.viewMode === 'doc');

const fields = await json(['entry', 'fields', '--entry', created.id]);
step('entry fields 列条目自己的字段', fields.count === 1 && fields.entries[0].id === created.id);

const searched = await json(['entry', 'search', '--q', '冒烟']);
step('entry search 命中', searched.total >= 1 && searched.hits.some((h) => h.id === created.id));

const list = await json(['entry', 'list']);
step('entry list 不再有模板过滤参数也能列', list.count >= 2 && list.total >= 2);

const setRes = await json(['setting', 'set', '--set', 'entryScopeLimit=3']);
step('设置 status 上下文条数上限', setRes.status === 'ok' && setRes.set.entryScopeLimit === 3);

const status = await json(['status']);
step('status 给库概览（没有默认条目）', status.status === 'ok' && status.entries.length >= 1 && !('defaultEntry' in status));

const tableErr = await jsonError(['entry', 'table', created.id]);
step('没有表格字段时 entry table 明确报错', tableErr.code === 'NOT_FOUND');

// dbdesign（数据库设计）：建字段 → 整份写入（2 表 + 1 外键 + 评论）→ 追加评论 → 导出 DDL。
const ddField = await json(['entry', 'block-add', created.id, '--type', 'dbdesign', '--name', '设计']);
step('block-add 建出 dbdesign 字段', ddField.structure.some((n) => n.label === '设计'));
const ddDoc = {
  dialect: 'postgresql', title: '冒烟设计',
  tables: [
    { id: 't1', name: 'users', x: 0, y: 0, columns: [{ id: 't1.c1', name: 'id', type: 'bigserial', pk: true }] },
    { id: 't2', name: 'posts', x: 320, y: 0, columns: [
      { id: 't2.c1', name: 'id', type: 'bigserial', pk: true },
      { id: 't2.c2', name: 'user_id', type: 'bigint', ref: { table: 't1', column: 't1.c1' } },
    ] },
  ],
  notes: [{ id: 'n1', tableId: 't2', columnId: 't2.c2', text: '要加索引' }],
};
const ddSet = await json(['dbdesign', 'set', '--entry', created.id, '--field', '设计', '--data', JSON.stringify(ddDoc)]);
step('dbdesign set 写入设计', ddSet.status === 'ok' && ddSet.problems === 0);
const ddNote = await json(['dbdesign', 'note', '--entry', created.id, '--field', '设计', '--table', 't2', '--text', '外键要有索引']);
step('dbdesign note 追加评论', ddNote.status === 'ok' && ddNote.total === 2);
const ddGet = await json(['dbdesign', 'get', '--entry', created.id, '--field', '设计']);
step('dbdesign get 读回图与评论', ddGet.tables.length === 2 && ddGet.notes.length === 2);
const ddSql = await json(['dbdesign', 'export', '--entry', created.id, '--field', '设计', '--dialect', 'mysql']);
step('dbdesign export 出 MySQL DDL', /CREATE TABLE `users`/.test(ddSql.sql) && /FOREIGN KEY/.test(ddSql.sql));

// mindmap（思维导图）：建字段 → Markdown 大纲导入 → 读回节点树 → 整份 set → 导出 Markdown。
const mmField = await json(['entry', 'block-add', created.id, '--type', 'mindmap', '--name', '导图']);
step('block-add 建出 mindmap 字段', mmField.structure.some((n) => n.label === '导图'));
const mmOutline = '# AI 路线\n## 基础\n- Python\n## 应用\n- RAG\n  - 检索';
const mmImport = await json(['mindmap', 'import', '--entry', created.id, '--field', '导图', '--markdown', mmOutline]);
step('mindmap import 从 Markdown 导入', mmImport.status === 'ok' && mmImport.nodeCount === 6 && mmImport.depth === 4, `${mmImport.nodeCount} 节点 / ${mmImport.depth} 层`);
const mmGet = await json(['mindmap', 'get', '--entry', created.id, '--field', '导图']);
step('mindmap get 读回节点树', mmGet.doc.nodeData.topic === 'AI 路线' && mmGet.doc.nodeData.children.length === 2);
const mmDoc = { title: '改写后的图', direction: 2, nodeData: { id: 'root', topic: '新中心', children: [{ id: 'c1', topic: '分支一' }] } };
const mmSet = await json(['mindmap', 'set', '--entry', created.id, '--field', '导图', '--data', JSON.stringify(mmDoc)]);
step('mindmap set 整份写回', mmSet.status === 'ok' && mmSet.nodeCount === 2 && mmSet.depth === 2);
const mmExport = await json(['mindmap', 'export', '--entry', created.id, '--field', '导图']);
step('mindmap export 导出 Markdown 大纲', mmExport.markdown === '# 新中心\n- 分支一\n');

// 字段自描述 + 演示库字段（svg-hub / html-hub，任务 #169）。
const fdInfo = await json(['field', 'describe', 'html-hub']);
step('field describe 给出短/长描述与子命令', fdInfo.type === 'html-hub' && fdInfo.short.includes('HTML 原型库') && fdInfo.long.includes('html-hub') && fdInfo.subcommands.some((x) => x.cli === 'html-hub put'));
const fl = await json(['field', 'list']);
step('field list 覆盖全部字段类型', fl.count === 27 && fl.fields.some((x) => x.type === 'svg-hub') && fl.fields.some((x) => x.type === 'html-hub') && fl.fields.some((x) => x.type === 'rive') && fl.fields.some((x) => x.type === 'blender') && fl.fields.some((x) => x.type === 'a2ui'));
const hubField = await json(['entry', 'block-add', created.id, '--type', 'html-hub', '--name', '原型库']);
step('block-add 建出 html-hub 字段', hubField.structure.some((n) => n.label === '原型库'));
const hubAdd = await json(['html-hub', 'add', '--entry', created.id, '--field', '原型库', '--demo', 'login-btn', '--label', '登录按钮', '--style', 'minimal', '--code-html', '<button>登录</button>']);
step('html-hub add 新建演示', hubAdd.status === 'ok' && hubAdd.demo.name === 'login-btn');
const hubPut = await json(['html-hub', 'put', '--entry', created.id, '--field', '原型库', '--demo', 'login-btn', '--style', 'minimal', '--code-html', '<button>登录中</button>']);
step('html-hub put 保存并进历史', hubPut.status === 'ok' && hubPut.historyCount === 1);
const hubSt = await json(['html-hub', 'style', 'add', '--entry', created.id, '--field', '原型库', '--demo', 'login-btn', '--style', 'dark', '--copy-from', 'minimal']);
step('html-hub style add 新增风格', hubSt.status === 'ok' && hubSt.styles.includes('dark'));
const hubHist = await json(['html-hub', 'history', 'list', '--entry', created.id, '--field', '原型库', '--demo', 'login-btn', '--style', 'minimal']);
const hubRestore = await json(['html-hub', 'history', 'restore', '--entry', created.id, '--field', '原型库', '--demo', 'login-btn', '--style', 'minimal', '--snapshot', hubHist.history[0].id]);
step('html-hub history restore 回滚', hubRestore.status === 'ok' && hubRestore.historyCount === 2);
const hubList = await json(['html-hub', 'list', '--entry', created.id, '--field', '原型库']);
step('html-hub list 读回演示', hubList.total === 1 && hubList.demos[0].name === 'login-btn');

const ver = await run(['version']);
step('version 裸输出', /^\d+\.\d+\.\d+$/.test(ver.out), ver.out);

const help = await run(['help']);
step('help 由声明生成且不再有模板命令组', help.out.includes('entry') && !help.out.includes('template add'));

// ── 2. HTTP ───────────────────────────────────────────────
process.stdout.write('\n[2] HTTP\n');

const port = await freePort();
const server = spawn(NODE, [BIN, 'serve', '--port', String(port), '--no-open'], {
  env, cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'],
});
const base = `http://127.0.0.1:${port}`;
try {
  // 等服务起来
  let up = false;
  for (let i = 0; i < 80; i += 1) {
    try {
      const r = await rawRequest(base, '/api/bootstrap');
      if (r.status === 200) { up = true; break; }
    } catch { /* not yet */ }
    await new Promise((r) => setTimeout(r, 150));
  }
  step('serve 起来', up);

  const apiBoot = JSON.parse((await rawRequest(base, '/api/bootstrap')).body);
  step('GET /api/bootstrap 不再带 templates', !('templates' in apiBoot.data) && !('templates' in apiBoot.data.counts));

  const apiList = JSON.parse((await rawRequest(base, '/api/entries')).body);
  step('GET /api/entries 列条目', Array.isArray(apiList.data.entries) && apiList.data.entries.length >= 2);

  const apiOne = JSON.parse((await rawRequest(base, `/api/entries/${encodeURIComponent(created.id)}`)).body);
  const apiNameKey = apiOne.data.structure.find((n) => n.label === '名称')?.key;
  step('GET /api/entries/:id 读单条', apiOne.data.id === created.id && apiOne.data.values[apiNameKey] === '冒烟测试');

  const post = await rawRequest(base, '/api/entries', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ title: 'HTTP 新建条目', set: { 名称: 'HTTP' } }),
  });
  step('POST /api/entries 新建', post.status === 200 || post.status === 201, `status ${post.status}`);

  const bad = await rawRequest(base, `/api/templates/demo/dump`);
  step('模板路由已消失', bad.status === 404);

  const apiDd = JSON.parse((await rawRequest(base, `/api/dbdesign?entry=${encodeURIComponent(created.id)}&field=${encodeURIComponent('设计')}`)).body);
  step('GET /api/dbdesign 读设计', apiDd.ok && apiDd.data.tables.length === 2 && apiDd.data.notes.length === 2);
  const apiDdl = JSON.parse((await rawRequest(base, `/api/dbdesign/ddl?entry=${encodeURIComponent(created.id)}&field=${encodeURIComponent('设计')}`)).body);
  step('GET /api/dbdesign/ddl 导出 DDL', apiDdl.ok && /CREATE TABLE "users"/.test(apiDdl.data.sql));
  const apiFd = JSON.parse((await rawRequest(base, '/api/fields/describe?type=svg-hub')).body);
  step('GET /api/fields/describe 读字段说明', apiFd.ok && apiFd.data.short.includes('SVG 演示库') && apiFd.data.long.includes('svg-hub'));
  const apiHub = JSON.parse((await rawRequest(base, `/api/html-hub?entry=${encodeURIComponent(created.id)}&field=${encodeURIComponent('原型库')}`)).body);
  step('GET /api/html-hub 读演示库', apiHub.ok && apiHub.data.total === 1 && apiHub.data.demos[0].name === 'login-btn');
  const apiHubPut = JSON.parse((await rawRequest(base, '/api/html-hub/code', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ entry: created.id, field: '原型库', demo: 'login-btn', style: 'minimal', 'code-css': '.btn{padding:8px}' }),
  })).body);
  step('POST /api/html-hub/code 保存源码', apiHubPut.ok && apiHubPut.data.status === 'ok' && apiHubPut.data.historyCount === 3);
  const apiMind = JSON.parse((await rawRequest(base, `/api/mindmap?entry=${encodeURIComponent(created.id)}&field=${encodeURIComponent('导图')}`)).body);
  step('GET /api/mindmap 读导图', apiMind.ok && apiMind.data.nodeCount === 2 && apiMind.data.doc.nodeData.topic === '新中心');
  const apiMindMd = JSON.parse((await rawRequest(base, `/api/mindmap/markdown?entry=${encodeURIComponent(created.id)}&field=${encodeURIComponent('导图')}`)).body);
  step('GET /api/mindmap/markdown 导出大纲', apiMindMd.ok && apiMindMd.data.markdown.includes('- 分支一'));
} finally {
  server.kill();
  await new Promise((r) => setTimeout(r, 200));
}

await rm(home, { recursive: true, force: true });
process.stdout.write(`\n全部通过：${passed} 项\n`);