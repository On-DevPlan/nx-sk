// 端到端冒烟：真起服务、真跑 CLI、真发 HTTP。
// 全部在临时 NX_SK_HOME 里跑 —— 绝不碰用户真实的 ~/nx-sk/store.json。
// 破坏性路径用 --dry-run 覆盖，最后一步才真删（删的是测试自己造的那条）。
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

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

function cli(args, { expectFail = false, extraEnv = null } = {}) {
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

async function cliJson(args) {
  const { out } = await cli([...args, '--json']);
  return JSON.parse(out);
}

/** 期望失败的命令：`--json` 下错误是 stdout 上的单个 JSON 值（agent 的解析协议）。 */
async function cliError(args) {
  const { out, err } = await cli([...args, '--json'], { expectFail: true });
  try {
    return JSON.parse(out);
  } catch {
    return { code: null, error: `${out}\n${err}`.trim() };
  }
}

/** 裸 HTTP：用来测 Origin 头这类浏览器侧行为（fetch 对某些头有额外处理）。 */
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

// ── 1. CLI 全链路 ────────────────────────────────────────────
process.stdout.write('\n[1] CLI\n');

const boot = await cliJson(['bootstrap']);
step('bootstrap 给出上下文', boot.app.name === 'nx-sk' && boot.counts.templates >= 1);
// 播种不再是那一堆场景条目模板，而是**一个**「字段样例」条目模板（连示例条目一起）：
// 第一屏是说明书，不是别人的表格。场景条目模板要用 `template add --preset` 自己建（下面就有）。
step('播种的是「字段样例」模板 + 示例条目', boot.templates.filter((s) => !s.blank).length === 1
  && boot.templates.filter((s) => !s.blank)[0].id === 'demo' && boot.templates.filter((s) => !s.blank)[0].title === '字段样例',
  `${boot.templates.filter((s) => !s.blank).length} 个模板 · ${boot.counts.entries} 条条目`);
step('存储落在隔离的临时目录', boot.storePathRaw.startsWith(home), boot.storePath);

// 场景条目模板按模板建回来（后面条目 / 传输 / 附件的步骤都作用在它上面）
await cli(['template', 'add', 'job', '--title', '求职', '--preset', 'job']);
await cli(['template', 'add', 'projects', '--title', '项目经历', '--preset', 'projects']);
await cli(['template', 'add', 'internships', '--title', '实习', '--preset', 'internships']);
const jobBoot = await cliJson(['bootstrap']);
step('template add --preset 建出场景条目模板', ['job', 'projects', 'internships'].every((id) => jobBoot.templates.some((s) => s.id === id)), `${jobBoot.templates.length} 个条目模板`);

const tree = await cliJson(['template', 'tree']);
const demoNode = tree.templates.find((s) => s.id === 'demo');
step('template tree 给出条目模板 + 条目索引', Array.isArray(tree.templates) && demoNode.entryList.length === 1
  && demoNode.entryList[0].title === '示例条目', `${tree.count} 个条目模板`);
step('样例表格读出来就有合计（播种的示例数据直接可算）', await (async () => {
  const got = await cliJson(['entry', 'table', '示例条目', '--field', '样例表格']);
  return got.table.count === 2 && got.table.totals.some((x) => x.label === '合计');
})(), '计算列 + 表尾统计');

const ver = await cli(['version']);
step('version 裸输出', /^\d+\.\d+\.\d+$/.test(ver.out), ver.out);

const help = await cli(['help']);
step('help 由声明生成且含模块分组', help.out.includes('entry') && help.out.includes('条目模板'));

const templates = await cliJson(['template', 'presets']);
step('template presets 列出内置预置',
  ['job', 'secret', 'projects', 'internships', 'campus', 'deploy'].every((id) => templates.presets.some((t) => t.id === id)),
  `${templates.presets.length} 个预置`);

const fields = await cliJson(['entry', 'fields', '--template', 'job']);
const fieldKeys = new Set(fields.templates[0].fields.map((f) => f.key));
step('字段字典含关键字段', ['name', 'phone', 'targetPosition', 'expectCities'].every((k) => fieldKeys.has(k)), `${fieldKeys.size} 个字段`);
step('字段字典标注了密文字段', fields.templates[0].fields.every((f) => f.sensitive === false));

const added = await cliJson(['entry', 'add', '--template', 'job', '--set', '姓名=冒烟测试', '--set', '电话=13800000000', '--set', '期望城市=北京、上海']);
step('entry add 自动取名并算完整度', added.created === true && added.title === '冒烟测试', `完整度 ${added.completeness.ratio}%`);

const got = await cliJson(['entry', 'get', '冒烟测试']);
step('entry get 用名字定位', got.values.name === '冒烟测试' && got.template === 'job');
step('tags 字段被强转成数组', Array.isArray(got.values.expectCities) && got.values.expectCities.length === 2);

const dup = await cliError(['entry', 'add', '--template', 'job', '--set', '姓名=冒烟测试']);
step('重复 add 报 CONFLICT（不静默 upsert）', dup.code === 'CONFLICT');

const noArg = await cliError(['entry', 'add', '--template', 'job']);
step('缺参数报错带「用法:」锚点', noArg.code === 'INVALID_INPUT' && noArg.error.includes('用法:'));

const autoField = await cliJson(['entry', 'update', '冒烟测试', '--set', '技术博客=https://example.com', '--set', '是否有offer=否']);
step('字典里没有的字段**直接写**（自动登记，不再报错）', autoField.status === 'ok' && autoField.newFields.includes('技术博客'), autoField.newFields.join(','));
const afterAuto = await cliJson(['entry', 'get', '冒烟测试']);
step('自动登记的字段立刻可读', afterAuto.values['技术博客'] === 'https://example.com');
step('自动登记时推断 bool（是/否 不存成文本）', afterAuto.values['是否有offer'] === false);
const ledger = await cliJson(['entry', 'fields', '--template', 'job']);
step('新字段进了台账（已知字段 = 模板建议 + 写过的）', ledger.templates[0].fields.some((f) => f.key === '技术博客'));
step('中文键直接可用（不必记英文别名）', ledger.templates[0].fields.some((f) => f.key === '是否有offer'));

// ─── 条目模板 ZIP 导出 / 导入 ─────────────────────────────────────
const zipPath = join(home, 'job-export.zip');
const exp = await cliJson(['transfer', 'export', 'job', '--out', zipPath]);
step('transfer export 打出条目模板 ZIP', exp.bytes > 0 && exp.entries >= 1, `${exp.entries} 条目 / ${exp.bytes}B`);

const zpv = await cliJson(['transfer', 'import', 'jobcopy', '--file', zipPath, '--dry-run']);
step('transfer import --dry-run 只预览、不建条目模板', zpv.status === 'preview' && zpv.template.willCreate === true && zpv.entries.total === exp.entries);

const zimp = await cliJson(['transfer', 'import', 'jobcopy', '--file', zipPath]);
step('transfer import 新建条目模板并导入条目', zimp.template.created === true && zimp.entries.added === exp.entries, `新增 ${zimp.entries.added}`);

const zgot = await cliJson(['entry', 'get', '冒烟测试', '--template', 'jobcopy']);
step('导入后的条目可读（字段与值都在）', zgot.values.name === '冒烟测试' && zgot.values.phone === '13800000000');

const zskip = await cliJson(['transfer', 'import', 'jobcopy', '--file', zipPath, '--on-conflict', 'skip']);
step('重复导入默认跳过冲突', zskip.entries.skipped === exp.entries && zskip.entries.added === 0);

// 副本条目测完就删：0.43 删模板不删条目，留着会污染后续按名字定位
await cliJson(['entry', 'remove', zgot.id]);
const zrm = await cliJson(['template', 'remove', 'jobcopy']);
step('清理导入测试的副本条目模板', zrm.status === 'ok');

// 精确导出 + 零配置导入
const pickZip = join(home, 'job-pick.zip');
const pexp = await cliJson(['transfer', 'export', 'job', '--entries', '冒烟测试', '--out', pickZip]);
step('transfer export --entries 只导出选中条目', pexp.entries === 1, `${pexp.entries}/${pexp.available}`);

const pnew = await cliJson(['transfer', 'import-new', '--file', pickZip]);
step('零配置导入按包内结构新建条目模板', pnew.template.created === true && pnew.template.id !== 'job', pnew.template.id);
const psec = await cliJson(['template', 'get', pnew.template.id]);
step('导入的条目模板结构完整', psec.fields > 0 && psec.groups > 0, `${psec.fields} 字段`);
const pList = await cliJson(['entry', 'list', '--template', pnew.template.id]);
for (const e of pList.entries) await cliJson(['entry', 'remove', e.id]);
await cliJson(['template', 'remove', pnew.template.id]);

// 全局多条目模板包
const bzip = join(home, 'bundle.zip');
const bexp = await cliJson(['transfer', 'bundle-export', '--templates', 'job,projects', '--out', bzip]);
step('bundle export 打出多条目模板包', bexp.templates === 2 && bexp.entries >= 1, `${bexp.templates} 条目模板 / ${bexp.entries} 条目`);

const bprev = await cliJson(['transfer', 'bundle-import', '--file', bzip, '--dry-run']);
step('bundle import --dry-run 汇总条目模板数', bprev.status === 'preview' && bprev.totals.templates === 2);

const bimp = await cliJson(['transfer', 'bundle-import', '--file', bzip, '--on-conflict', 'skip']);
step('bundle import 默认跳过冲突', bimp.totals.skipped >= 1 && bimp.totals.added === 0);

// 口令加密：导出带口令 → 缺口令/错口令被拒 → 对口令才能进
const encZip = join(home, 'bundle-enc.zip');
const eexp = await cliJson(['transfer', 'bundle-export', '--templates', 'job', '--out', encZip, '--passphrase', 'S1cau!@#']);
step('加密导出标记 encrypted', eexp.encrypted === true);
const eno = await cli(['transfer', 'bundle-import', '--file', encZip, '--dry-run'], { expectFail: true });
step('加密包缺口令被拒（exit!=0）', eno.code !== 0, JSON.stringify(eno.json || {}).slice(0, 90));

const encHead = await readFile(encZip);
step('加密包外层仍是 ZIP（PK 头，系统压缩文件夹能打开）', encHead[0] === 0x50 && encHead[1] === 0x4b);
const eprev = await cliJson(['transfer', 'bundle-import', '--file', encZip, '--dry-run', '--passphrase', 'S1cau!@#']);
step('加密包对口令可预览', eprev.status === 'preview' && eprev.encrypted === true);
const ebad = await cli(['transfer', 'bundle-import', '--file', encZip, '--dry-run', '--passphrase', 'wrong'], { expectFail: true });
step('错口令被拒', ebad.code !== 0);

const updated = await cliJson(['entry', 'update', '冒烟测试', '--set', '目标岗位=后端开发', '--set', '是否应届生=是', '--unset', '电话']);
step('entry update 是 PATCH 语义', updated.changed.includes('targetPosition') && updated.changed.includes('-phone'));

const afterUnset = await cliJson(['entry', 'get', '冒烟测试']);
step('--unset 真的清空', afterUnset.values.phone === null && afterUnset.values.targetPosition === '后端开发');
step('bool 字段被强转', afterUnset.values.isFreshGraduate === true);

const dryRemove = await cliJson(['entry', 'remove', '冒烟测试', '--dry-run']);
step('remove --dry-run 不落盘', dryRemove.status === 'skipped' && dryRemove.dryRun === true);
const stillThere = await cliJson(['entry', 'get', '冒烟测试']);
step('试运行后条目还在', stillThere.id === got.id);

// 密钥 = 普通条目模板里的一个安全 list<kv> 字段：名称列 + 密文值列。
// 播种不再自带密钥条目模板：**第一次 key set** 自动补建（读命令不建——读不到就是读不到）。
const kvFirst = await cliJson(['key', 'set', 'KV_PROBE', 'sk-probe']);
step('没有密钥条目模板时 key set 自动补建（播种不再自带密钥条目模板）', kvFirst.createdTemplate === true
  && kvFirst.createdEntry === true
  && (await cliJson(['bootstrap'])).templates.some((s) => s.id === 'secret' && s.kv === undefined));

const secFields = await cliJson(['entry', 'fields', '--template', 'secret']);
const keysField = secFields.templates[0].fields.find((f) => f.key === 'keys');
step('密钥是普通 entrylist 字段：名称明文 + 值加密，不再是单字段模板',
  keysField?.type === 'entrylist'
  && keysField.fields.find((f) => f.key === 'value')?.sensitive === true
  && secFields.templates[0].titleField === null,
  `${secFields.templates[0].fields.length} 个字段`);

const secList = await cliJson(['template', 'list']);
step('模板列表不再有 kv 特例标记',
  secList.templates.find((s) => s.id === 'secret')?.kv === undefined
  && secList.templates.find((s) => s.id === 'job')?.kv === undefined);
const kvProbe = await cliJson(['key', 'list']);
step('key list 报出承载条目与字段模式', kvProbe.template === 'secret' && kvProbe.mode === 'field' && kvProbe.count === 1);
const byTemplate = await cliJson(['key', 'list', '--template', 'secret']);
step('key list --template 可指定密钥条目模板', byTemplate.count === kvProbe.count);
await cliJson(['key', 'remove', 'KV_PROBE']);
const afterKvRemove = await cliJson(['key', 'list']);
step('key remove 只删清单里的一行，不删承载条目',
  afterKvRemove.count === 0 && afterKvRemove.entry === '密钥');

const kvShape = await cliJson(['entry', 'get', '密钥', '--template', 'secret']);
step('承载条目仍在，只是 keys 字段被清空', kvShape.values.keys === null);
const stillOne = await cliJson(['entry', 'fields', '--template', 'secret']);
// 密钥模板的字段：keys + value + 原始资料袋（source；它不占组，袋子自己就是一块 UI）。
// v11 起布局/排序是 entries.ext 列，不再是字段——这里不再有 ext/extGroup。
step('删行没有动字段结构', stillOne.templates[0].fields.length === 3);

const set1 = await cliJson(['key', 'set', 'SMOKE_KEY', 'sk-smoke-1234567890abcdef']);
step('key set 创建', set1.status === 'ok' && set1.created === true && set1.name === 'SMOKE_KEY');

const set2 = await cliJson(['key', 'set', 'SMOKE_KEY', 'sk-smoke-1234567890abcdef']);
step('key set 同值幂等（status=skipped，不重写密文）', set2.status === 'skipped' && set2.unchanged === true);

const set3 = await cliJson(['key', 'set', 'SMOKE_KEY', 'sk-smoke-NEW-0987654321fedcba']);
step('key set 是覆盖语义（同一行的 SET）', set3.status === 'ok' && set3.created === false && set3.replaced === true);

const shown = await cliJson(['key', 'get', 'SMOKE_KEY']);
step('key get 默认给原文（本机自己用，不拦自己）', shown.value === 'sk-smoke-NEW-0987654321fedcba');

const maskedOut = await cliJson(['key', 'get', 'SMOKE_KEY', '--mask']);
step('key get --mask 才打码', maskedOut.value === 'sk-s******dcba', maskedOut.value);
step('打码结果里读不到明文', !JSON.stringify(maskedOut).includes('0987654321fedcba'));

const keyList = await cliJson(['key', 'list']);
step('key list 默认给原文', keyList.count === 1 && keyList.keys[0].value === 'sk-smoke-NEW-0987654321fedcba');
const keyListMasked = await cliJson(['key', 'list', '--mask']);
step('key list --mask 打码', keyListMasked.keys[0].value === 'sk-s******dcba');

// 落盘防护看**库文件字节**（SQLite 把 TEXT 原样存进页里；CLI 子进程退出时 WAL 已
// checkpoint 回主库，但 -wal 也一并读上，绝不给明文留藏身角落）。
const dbBytes = (await readFile(join(home, 'nxsk.db'), 'latin1'))
  + await readFile(join(home, 'nxsk.db-wal'), 'latin1').catch(() => '');
step('nxsk.db 里没有密钥明文', !dbBytes.includes('sk-smoke'), '只有 AES-GCM 密文对象');
// SQLite 里 values 是紧凑 JSON（无缩进空格），正则兼容两种排版。
step('nxsk.db 里落的是密文对象', /"alg":\s*"aes-256-gcm"/.test(dbBytes));

const refuseMask = await cliError(['key', 'set', 'SMOKE_KEY', 'sk-x******zzzz']);
step('拒绝把打码串当新密钥写回', refuseMask.error.includes('打码'));

const keepMask = await cliJson(['key', 'set', 'SMOKE_KEY', 'sk-s******dcba']);
step('写入「当前值的掩码」视为未改动（不把掩码存成新值）', keepMask.status === 'skipped' && keepMask.unchanged === true);
const keepMaskGet = await cliJson(['key', 'get', 'SMOKE_KEY']);
step('明文仍是原值', keepMaskGet.value === 'sk-smoke-NEW-0987654321fedcba');

const missKey = await cliError(['key', 'get', 'NO_SUCH_KEY']);
step('不存在的密钥报 NOT_FOUND', missKey.code === 'NOT_FOUND');
const emptyVal = await cliError(['key', 'set', 'EMPTY_ONE', '   ']);
step('空值被拒绝', emptyVal.code === 'INVALID_INPUT');
const dashVal = await cliJson(['key', 'set', 'DASH_ONE', '--value=--weird-key--']);
step('值以 - 开头时用 --value=<值>（显式 flag 覆盖位置参数）', dashVal.status === 'ok');
await cliJson(['key', 'remove', 'DASH_ONE']);

const dryKeyRemove = await cliJson(['key', 'remove', 'SMOKE_KEY', '--dry-run']);
step('key remove --dry-run 不落盘', dryKeyRemove.status === 'skipped' && (await cliJson(['key', 'list'])).count === 1);

const dump = await cliJson(['template', 'dump', 'job']);
step('template dump 给全量（字段 + 条目 + 未填清单）', dump.fields.length > 50 && dump.entries.length >= 1 && dump.entries[0].missing.length > 0);

// ── 头部导航分组（settings.navGroups，设置页可配）────────────
const groupsSet = await cliJson(['setting', 'set', '--set',
  'navGroups=[{"title":"求职域","templates":["projects","internships"]}]']);
step('setting set navGroups 落盘并归一',
  groupsSet.status === 'ok' && groupsSet.set.navGroups[0].templates.length === 2);
const bootGroups = await cliJson(['bootstrap']);
step('bootstrap 带出导航分组（前端头部据此收拢）', bootGroups.settings.navGroups[0].title === '求职域');
const badGroup = await cliError(['setting', 'set', '--set', 'navGroups=[{"title":"X","templates":["no_such"]}]']);
step('navGroups 里的条目模板不存在会明确报错', badGroup.code === 'INVALID_INPUT');
const dupGroup = await cliError(['setting', 'set', '--set',
  'navGroups=[{"title":"A","templates":["projects"]},{"title":"B","templates":["projects"]}]']);
step('一个条目模板进了两个分组会明确报错', dupGroup.code === 'INVALID_INPUT');
await cliJson(['setting', 'set', '--set', 'navGroups=[]']);
step('清空 navGroups = 恢复平铺', (await cliJson(['setting', 'get'])).settings.navGroups.length === 0);

// ── 一个 file 字段挂多个附件（值 = 附件 id 的列表）────────────
await writeFile(join(home, 'r1.pdf'), 'resume-one');
await writeFile(join(home, 'r2.pdf'), 'resume-two');
const mf1 = await cliJson(['file', 'add', '--path', join(home, 'r1.pdf')]);
const mf2 = await cliJson(['file', 'add', '--path', join(home, 'r2.pdf')]);
await cliJson(['entry', 'update', '冒烟测试', '--set', `resumeFile=${mf1.id},${mf2.id}`]);
const multi = await cliJson(['entry', 'get', '冒烟测试', '--template', 'job']);
step('一个字段挂多个附件：值是数组（哪怕单个也存数组）',
  Array.isArray(multi.values.resumeFile) && multi.values.resumeFile.length === 2);
step('两个附件都解析出名称与路径', multi.files[mf1.id]?.name === 'r1.pdf' && multi.files[mf2.id]?.name === 'r2.pdf');
const multiHuman = await cli(['entry', 'get', '冒烟测试', '--template', 'job']);
step('CLI 人类模式：多个附件各占一行',
  multiHuman.out.includes('r1.pdf') && multiHuman.out.includes('r2.pdf'));
const mf2Detail = await cliJson(['file', 'get', mf2.id]);
step('第二个附件也反查到「被引用」', mf2Detail.usedBy.some((u) => u.fieldKey === 'resumeFile'));
const bySecond = await cliJson(['entry', 'list', '--template', 'job', '--q', 'r2.pdf']);
step('按第二个附件的名字也能搜到条目', bySecond.entries.some((e) => e.title === '冒烟测试'));

// 可读导出（JSON / Markdown）已删除：备份与它都是「往本机目录留副本」，
// 与 transfer 的 ZIP 导出重复。这里钉住**命令确实没了**，别哪天又被加回来。
const goneExport = await cliError(['export', 'run']);
step('export run 已删除（导出只剩 transfer 一条路径）', /未知命令/.test(goneExport.error || ''), goneExport.error);
const goneList = await cliError(['export', 'list']);
step('export list 已删除', /未知命令/.test(goneList.error || ''), goneList.error);
const goneBackup = await cliError(['backup', 'export']);
step('backup export 已删除', /未知命令/.test(goneBackup.error || ''), goneBackup.error);

// 导出导入页仍挂在导航里，且 transfer 五条命令都在
const tRoutes = await cliJson(['routes']);
step('transfer 五条命令都还在', ['transfer export', 'transfer import', 'transfer bundle-export', 'transfer bundle-import', 'transfer import-new']
  .every((c) => tRoutes.entries.some((r) => r.command === `nx-sk ${c}`)));

// ── 加密备份 + 跨机器口令解开 ────────────────────────────────
// 关键回归：A 机 export --password 出的 .nxskbak 在 B 机（换了 vaultkey）
// ─── 跨机器：ZIP 导入后密文用本机密钥重新落盘 ────────────────────────────
// 关键回归：A 机导出的包（secret 已解成明文）在 B 机（换过 vaultkey）导入后，
// 敏感字段必须用 **B 机** 的 vaultKey 重新加密——否则「密文落盘」这条不变量就漏了。
const crossZip = join(home, 'cross-machine.zip');
const xExp = await cliJson(['transfer', 'bundle-export', '--templates', 'secret', '--out', crossZip]);
step('跨机导出：secret 条目模板打进 ZIP', xExp.templates === 1 && xExp.entries >= 1);

const homeB = await mkdtemp(join(tmpdir(), 'nx-sk-smoke-B-'));
const envB = { ...process.env, NX_SK_HOME: homeB, NX_SK_STORE: join(homeB, 'store.json'), NX_SK_STORE_DB: join(homeB, 'nxsk.db') };
delete envB.NX_SK_PASSPHRASE;
function cliB(args, { expectFail = false } = {}) {
  return new Promise((resolve) => {
    const child = spawn(NODE, [BIN, ...args], { env: envB, cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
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
async function cliJsonB(args) {
  const { out } = await cliB([...args, '--json']);
  return JSON.parse(out);
}

// 触发 B 机 .vaultkey 生成，再删掉——模拟「B 机用户从没见过 A 机的旧 key」
await cliB(['bootstrap']);
try { await rm(join(homeB, '.vaultkey')); } catch { /* 不存在也行 */ }

// 零配置导入：B 机没有 secret 条目模板，按包内结构新建
const xImp = await cliJsonB(['transfer', 'import-new', '--file', crossZip]);
step('B 机零配置导入成功（全局包）', xImp.status === 'ok' && xImp.totals.added >= 1, JSON.stringify(xImp.totals));

const gotB = await cliJsonB(['key', 'get', 'SMOKE_KEY']);
step('B 机导入后 key get 能解出明文（与原机密钥无关）',
  gotB.value === 'sk-smoke-NEW-0987654321fedcba', String(gotB.value));

// 落盘后必须**仍是密文对象**（落盘防护不丢），且解得开说明用的就是 B 机密钥。
// 0.36 起读 B 机的 nxsk.db（B 机 CLI 子进程都已退出、WAL 已 checkpoint，只读打开安全）。
// v3：entries 的 values 列退役——值逐键在 field_data（这是存储布局探针，必须跟着 schema 走）。
const { openRaw } = await import('../src/core/db/driver.ts');
const dbB = openRaw(join(homeB, 'nxsk.db'), { readOnly: true });
let entryB = null;
try {
  const row = dbB.get(`SELECT fd.value AS v FROM entries e
    JOIN entry_fields ef ON ef.entry_id = e.id
    JOIN field_data fd ON fd.entry_field_id = ef.id
    WHERE e.template_id = 'secret' AND ef.key = 'keys' LIMIT 1`);
  const parsed = row ? JSON.parse(row.v) : null;
  entryB = Array.isArray(parsed) ? parsed[0]?.value ?? null : null;
} finally { dbB.close(); }
function isCipher(v) { return !!v && typeof v === 'object' && typeof v.ct === 'string' && typeof v.iv === 'string'; }
step('导入后 secret 落盘仍是密文（已用本机 vaultKey 重新加密）',
  !!entryB && isCipher(entryB));

const skillGet = await cliJson(['skill', 'get', 'nx-sk', 'A01-填一条信息', '--dry-run']);
step('skill get --json 是四元', skillGet.skillName === 'nx-sk' && skillGet.ref === 'references/A01-填一条信息.md'
  && skillGet.contentBytes > 1000 && typeof skillGet.install.status === 'string');

const skillHuman = await cli(['skill', 'get', 'nx-sk', '--dry-run']);
step('skill get 人类模式是三段拼接', skillHuman.out.startsWith('# === nx-sk skill context ===')
  && skillHuman.out.includes('begin skill content') && skillHuman.out.includes('-- install 状态 --'));

const refEscape = await cliError(['skill', 'get', 'nx-sk', '../package.json']);
step('skill get 拒绝路径穿越', refEscape.code === 'INVALID_INPUT');

// 合并后的单一 skill：A 序列（场景 SOP）+ B 序列（格式与字段），脚本随包走。
// 钉住「只有一个 skill + 两序列 ref 取得到 + 脚本真的在」——拆散或改名都会在这里红。
const skillList = await cliJson(['skill', 'list']);
step('assets 下只有一个可分发的 skill', skillList.skills.length === 1 && skillList.skills[0].name === 'nx-sk',
  `skills: ${skillList.skills.map((s) => s.name).join(', ')}`);

const pdfGet = await cliJson(['skill', 'get', 'nx-sk', 'A07-把PDF转成图文SOP', '--dry-run']);
step('A 序列可单独取（PDF SOP）', pdfGet.skillName === 'nx-sk' && pdfGet.ref === 'references/A07-把PDF转成图文SOP.md'
  && pdfGet.contentBytes > 1000);

const { existsSync } = await import('node:fs');
const scriptDir = join(ROOT, 'assets', 'nx-sk', 'scripts');
step('A07 的抽取脚本与论文模板随包存在',
  existsSync(join(scriptDir, 'pdf_probe.py')) && existsSync(join(scriptDir, 'pdf_extract.py'))
    && existsSync(join(ROOT, 'assets', 'nx-sk', 'templates', '毕业论文模板-设计开发类.docx')));

const bRef = await cliJson(['skill', 'get', 'nx-sk', 'B02-字段类型与格式', '--dry-run']);
step('B 序列可单独取（字段格式）', bRef.ref === 'references/B02-字段类型与格式.md' && bRef.contentBytes > 1000);

// 软链模式（shim）：目标是项目源码的软链，改完立刻生效；三态照旧
const linkDir = join(home, 'skills-link');
const linkDry = await cliJson(['skill', 'install', '--mode', 'symlink', '--to', linkDir, '--dry-run']);
step('skill install --mode symlink --dry-run 只报计划', linkDry.status === 'skipped' && linkDry.wouldInstall?.mode === 'symlink');
const link1 = await cliJson(['skill', 'install', '--mode', 'symlink', '--to', linkDir]);
step('软链装上了（mode=symlink，指向项目源码）',
  link1.status === 'ok' && link1.mode === 'symlink' && link1.target.endsWith('assets/nx-sk'), link1.path);
const link2 = await cliJson(['skill', 'install', '--mode', 'symlink', '--to', linkDir]);
step('软链幂等：已指向源就跳过（不静默改）', link2.status === 'ok' && link2.skipped === true && link2.mode === 'symlink');
const linkFiles = await readFile(join(linkDir, 'nx-sk', 'SKILL.md'), 'utf8');
step('软链能读到源的内容', linkFiles.includes('nx-sk'));
const copyOntoLink = await cliJson(['skill', 'install', '--to', linkDir]);
step('copy 模式遇到指向源的同款软链 → 已是最新（不重复装、不报错）',
  copyOntoLink.status === 'ok' && copyOntoLink.skipped === true);

const routes = await cliJson(['routes']);
step('routes 与 help 覆盖同一批命令', routes.total === boot.counts.commands);
const backRoute = await cliJson(['routes', '--http', 'POST /api/entries']);
step('routes 支持反向查找', backRoute.entries.some((e) => e.command === 'nx-sk entry add'));

const dryTemplate = await cliJson(['template', 'add', 'probe', '--preset', 'job', '--dry-run']);
step('template add --dry-run 不落盘', dryTemplate.status === 'skipped' && !(await cliJson(['template', 'list'])).templates.some((s) => s.id === 'probe'));

// ── 2. HTTP + 静态 ───────────────────────────────────────────
process.stdout.write('\n[2] HTTP API 与静态页\n');

const serve = spawn(NODE, [BIN, 'serve', '--no-open', '--json', '--port', '0'], { env, cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
const first = await new Promise((resolve, reject) => {
  let buf = '';
  const t = setTimeout(() => reject(new Error('serve 启动超时')), 15000);
  serve.stdout.on('data', (c) => {
    buf += c;
    const nl = buf.indexOf('\n');
    if (nl >= 0) { clearTimeout(t); resolve(buf.slice(0, nl)); }
  });
  serve.once('exit', (code) => reject(new Error(`serve 提前退出: ${code}`)));
});
const info = JSON.parse(first);
step('serve --json 打出地址', /^http:\/\/127\.0\.0\.1:\d+$/.test(info.url), info.url);

// ── #22：serve 在跑 → CLI 走面板代理（portfile 指路，本进程不碰库） ──
const PROXY_DEBUG = { NX_SK_CLI_PROXY_DEBUG: '1' };
const proxied = await cli(['template', 'list', '--json'], { extraEnv: PROXY_DEBUG });
step('serve 在跑：CLI 经面板代理执行（stderr 观测行带真实端口）',
  proxied.err.includes('经面板代理') && proxied.err.includes(`:${info.port}`), proxied.err);
const proxiedJson = JSON.parse(proxied.out);
const directRun = await cli(['template', 'list', '--json', '--direct'], { extraEnv: PROXY_DEBUG });
step('--direct 跳过代理（本进程直跑）', !directRun.err.includes('经面板代理'));
step('代理与直跑输出等价（同库同数据）',
  JSON.stringify(proxiedJson.templates.map((s) => s.id).sort()) === JSON.stringify(JSON.parse(directRun.out).templates.map((s) => s.id).sort()));
const portfile = JSON.parse(await readFile(join(home, 'serve.json'), 'utf8'));
step('serve 写了端口档案（port + pid）', portfile.port === info.port && portfile.pid > 0, JSON.stringify(portfile));

const j = async (path, opts = {}) => {
  const res = await fetch(info.url + path, {
    method: opts.method || 'GET',
    headers: opts.body ? { 'content-type': 'application/json' } : undefined,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  let body = null;
  try { body = await res.json(); } catch { body = null; }
  return { status: res.status, body, contentType: res.headers.get('content-type') || '' };
};

const apiBoot = await j('/api/bootstrap');
step('GET /api/bootstrap', apiBoot.status === 200 && apiBoot.body.ok && apiBoot.body.data.app.name === 'nx-sk');

const apiTemplates = await j('/api/templates/presets');
step('字面量路由不被 :ref 遮蔽（/templates/presets）', apiTemplates.status === 200 && Array.isArray(apiTemplates.body.data.presets));

// 拖动排序的落盘入口：整份 ids 一次 POST；GET /api/templates 返回的 order 必须跟着变。
const apiTplList = await j('/api/templates');
const apiTplIds = apiTplList.body.data.templates.map((t) => t.id);
const apiReorderIds = [apiTplIds[1], apiTplIds[0]];
const apiReorder = await j('/api/templates/reorder', { method: 'POST', body: { ids: apiReorderIds } });
const apiTplAfter = await j('/api/templates');
step('POST /api/templates/reorder（拖动排序落盘）',
  apiReorder.status === 200
  && apiReorder.body.data.count === apiTplIds.length
  && apiTplAfter.body.data.templates.slice(0, 2).map((t) => t.id).join(',') === apiReorderIds.join(','),
  JSON.stringify(apiReorder.body));

const apiFields = await j('/api/entries/fields');
step('字面量路由不被 :ref 遮蔽（/entries/fields）', apiFields.status === 200 && Array.isArray(apiFields.body.data.templates));

const apiKeyPut = await j('/api/keys/HTTP_KEY', { method: 'PUT', body: { value: 'sk-http-abcdefghijklmn' } });
step('PUT /api/keys/:name 写入密钥', apiKeyPut.status === 200 && apiKeyPut.body.data.created === true);

const apiKeyGet = await j('/api/keys/HTTP_KEY');
step('GET /api/keys/:name 默认给原文', apiKeyGet.status === 200 && apiKeyGet.body.data.value === 'sk-http-abcdefghijklmn', apiKeyGet.body.data.value);

const apiKeyGetMasked = await j('/api/keys/HTTP_KEY?mask=1');
step('GET /api/keys/:name?mask=1 打码', apiKeyGetMasked.body.data.value === 'sk-h******klmn');

const apiKeyList = await j('/api/keys');
step('GET /api/keys 列表', apiKeyList.status === 200 && apiKeyList.body.data.keys.some((k) => k.name === 'HTTP_KEY'));

const apiKeyDel = await j('/api/keys/HTTP_KEY', { method: 'DELETE', body: {} });
step('DELETE /api/keys/:name', apiKeyDel.status === 200 && apiKeyDel.body.data.removed.title === 'HTTP_KEY');

const apiKeyMissing = await j('/api/keys/NO_SUCH_KEY_HTTP');
step('不存在的密钥报 404', apiKeyMissing.status === 404 && apiKeyMissing.body.code === 'NOT_FOUND');

const apiAdd = await j('/api/entries', { method: 'POST', body: { template: 'job', set: { 姓名: 'HTTP造的数据' } } });
step('POST /api/entries', apiAdd.status === 200 && apiAdd.body.data.created === true);

const apiPatch = await j(`/api/entries/${apiAdd.body.data.id}`, { method: 'PATCH', body: { set: { 目标岗位: '全栈开发' } } });
step('PATCH /api/entries/:ref（PATCH 语义）', apiPatch.status === 200 && apiPatch.body.data.status === 'ok');

// 0.43：删条目模板不删条目，不再因为「模板下有条目」拒绝
await cliJson(['template', 'add', 'api-unbind', '--title', 'API删除', '--preset', 'demo']);
const apiUnbindEntry = await j('/api/entries', { method: 'POST', body: { template: 'api-unbind', title: '待删除模板条目', set: { name: 'x' } } });
const apiUnbind = await j('/api/templates/api-unbind', { method: 'DELETE', body: {} });
step('非空条目模板可删除（条目保留）',
  apiUnbind.status === 200 && apiUnbind.body.data.unbound === 1,
  JSON.stringify(apiUnbind.body));
const apiUnboundEntry = await j(`/api/entries/${apiUnbindEntry.body.data.id}`);
step('删除后条目还在，并回落到空白模板',
  apiUnboundEntry.status === 200 && apiUnboundEntry.body.data.template === '__blank__');
await j(`/api/entries/${apiUnbindEntry.body.data.id}`, { method: 'DELETE', body: {} });

// ── 条目模板结构：面板「改分组 / 改字段」走的就是这几个 PATCH ──
// 面板过去只能加字段、连分组都建不了；现在结构能自己搭，冒烟必须钉住这条链路，
// 不然「后端有、面板接口没有」这种错只有点开面板才知道。
const apiAddGroup = await j('/api/templates/job', { method: 'PATCH', body: { 'add-group': { id: 'smokeg', title: '冒烟分组' } } });
step('PATCH 加分组（面板的「＋ 添加分组」）', apiAddGroup.status === 200 && apiAddGroup.body.data.ops[0].includes('新增分组 smokeg'));
const apiSecGroups = await j('/api/templates/job');
step('分组进了 groupList（面板据此渲染结构）', apiSecGroups.body.data.groupList.some((g) => g.id === 'smokeg'));
const apiRmBusy = await j('/api/templates/job', { method: 'PATCH', body: { 'remove-group': 'contact' } });
step('非空分组不给删（409 BLOCKED，并报出是哪个字段）', apiRmBusy.status === 409 && apiRmBusy.body.code === 'BLOCKED' && apiRmBusy.body.error.includes('phone'), apiRmBusy.body?.error);
const apiRmGroup = await j('/api/templates/job', { method: 'PATCH', body: { 'remove-group': 'smokeg' } });
step('空分组可删', apiRmGroup.status === 200 && apiRmGroup.body.data.ops[0].includes('删除分组 smokeg'));
const apiSetField = await j('/api/templates/job', { method: 'PATCH', body: { 'set-field': { key: 'phone', label: '手机号(改)' } } });
step('改字段标签（key 不动，已填的值不丢）', apiSetField.status === 200 && apiSetField.body.data.ops[0].includes('手机号(改)'));
const apiFieldBack = await j('/api/templates/job');
step('改的是 label，key 仍是 phone', apiFieldBack.body.data.fieldList.some((f) => f.key === 'phone' && f.label === '手机号(改)'));

// ── 正文版式（块布局）：面板拖完块回写的就是这条 PATCH ──
// 版式与字段字典**分开存**（template.layout），字段增删后要能自愈。这条链路最容易
// 「后端存进去了、面板读不回来」，所以 HTTP 与 CLI 两头都钉一下。
const layoutPatch = await j('/api/templates/job', {
  method: 'PATCH',
  body: { layout: { mode: 'grid', panels: ['basic'], groups: { basic: { layouts: { lg: [{ i: 'name', x: 0, y: 0, w: 8, h: 2 }] } } } } },
});
step('PATCH 写版式（面板拖块后回写的就是它）', layoutPatch.status === 200 && layoutPatch.body.data.changed.includes('layout'));
const layoutDump = await j('/api/templates/job/dump');
const lgItems = layoutDump.body.data.layout.groups.basic.layouts.lg;
step('dump 带出版式，并按当前字段补齐了块', lgItems.length > 1 && lgItems[0].i === 'name' && lgItems[0].w === 8);
const layoutCli = await cliJson(['template', 'get', 'job']);
step('CLI 读到的版式与面板同源', layoutCli.layout.mode === 'grid' && layoutCli.layout.groups.basic.layouts.lg[0].w === 8);
const apiRmLayoutField = await j('/api/templates/job', { method: 'PATCH', body: { 'remove-field': 'qq' } });
const layoutAfterRm = (await j('/api/templates/job/dump')).body.data.layout.groups.contact.layouts.lg;
step('删字段后版式自愈（不留孤儿块）', apiRmLayoutField.status === 200 && !layoutAfterRm.some((x) => x.i === 'qq'));
const cliClearLayout = await cliJson(['template', 'update', 'job', '--clear-layout']);
const layoutCleared = (await cliJson(['template', 'get', 'job'])).layout.groups.basic.layouts.lg;
step('CLI --clear-layout 回到默认编排', cliClearLayout.changed.includes('layout') && layoutCleared[0].w === 6 && layoutCleared[0].y === 0);

// ── 条目自己的版式（entries.ext 列，schema v11）：面板拖块写的是**这一条**，不是条目模板 ──
// 版式与排序住在条目自己的 entries.ext 列里（落库），同模板的另一条不受影响。
const extEntry = await j('/api/entries', { method: 'POST', body: { template: 'job', title: '版式条目', set: { name: '甲' } } });
const extId = extEntry.body.data.id;
const extPatch = await j(`/api/entries/${extId}`, {
  method: 'PATCH',
  body: { layout: { mode: 'grid', panels: ['basic'], groups: { basic: { layouts: { lg: [{ i: 'name', x: 0, y: 0, w: 4, h: 2 }] } } } } },
});
step('PATCH 写条目自己的版式（写进 entries.ext 列）', extPatch.status === 200 && extPatch.body.data.layoutChanged === true);
const extGet = await j(`/api/entries/${extId}`);
step('条目读回自己的 ext 版式与顺序', !!extGet.body.data.ext
  && extGet.body.data.ext.order.groups.basic[0] === 'name'
  && extGet.body.data.ext.layout.groups.basic.layouts.lg[0].w === 4);
step('布局不是字段：fieldTypes 里没有 ext，未填清单里也没有它',
  !extGet.body.data.missing.some((m) => m.key === 'ext') && extGet.body.data.fieldTypes.ext === undefined);
const extOther = await j('/api/entries', { method: 'POST', body: { template: 'job', title: '版式条目二', set: { name: '乙' } } });
step('同模板的另一条不被牵连（改一条不动全部）',
  (await j(`/api/entries/${extOther.body.data.id}`)).body.data.ext === null);
const extClear = await cliJson(['entry', 'update', extId, '--clear-layout']);
step('CLI --clear-layout 清掉这一条自己的版式', extClear.layoutChanged === true
  && (await j(`/api/entries/${extId}`)).body.data.ext === null);
// 这两条是本段自己造的，删掉——后面的断言要按「job 模板里只有两条」数。
await j(`/api/entries/${extId}`, { method: 'DELETE' });
await j(`/api/entries/${extOther.body.data.id}`, { method: 'DELETE' });

const apiNotFound = await j('/api/entries/不存在的东西');
step('不存在的条目报 404 NOT_FOUND', apiNotFound.status === 404 && apiNotFound.body.code === 'NOT_FOUND');

const apiUnknown = await j('/api/nope');
step('未知接口报 404', apiUnknown.status === 404 && apiUnknown.body.ok === false);

const apiBadOrigin = await rawRequest(info.url, '/api/entries', {
  method: 'POST',
  headers: { 'content-type': 'application/json', origin: 'http://evil.example' },
  body: JSON.stringify({ template: 'job', set: { name: 'x' } }),
});
step('跨站 Origin 的写操作被拒', apiBadOrigin.status === 403, `HTTP ${apiBadOrigin.status}`);

const readOrigin = await rawRequest(info.url, '/api/bootstrap', { headers: { origin: 'http://evil.example' } });
step('跨站 Origin 的读操作仍放行', readOrigin.status === 200);

const localOrigin = await rawRequest(info.url, '/api/entries', {
  method: 'POST',
  headers: { 'content-type': 'application/json', origin: 'http://127.0.0.1:7866' },
  body: JSON.stringify({ template: 'job', set: { 姓名: '本机面板造的' } }),
});
step('本机 Origin 的写操作放行', localOrigin.status === 200);

const staticRes = await fetch(info.url + '/');
const staticText = await staticRes.text();
if (staticRes.status === 200) {
  step('静态面板可访问', staticText.includes('nx-sk') && staticRes.headers.get('content-type').includes('text/html'));
} else {
  step('未构建时给可操作的提示（503）', staticRes.status === 503 && staticText.includes('pnpm build'), `HTTP ${staticRes.status}`);
}

const spa = await fetch(info.url + '/whatever/deep/path');
step('SPA 回退到 index.html 或提示', [200, 503].includes(spa.status));

serve.kill('SIGTERM');
await new Promise((r) => setTimeout(r, 300));

// #22 反向路径：面板没了（Windows 硬杀留下的陈旧 portfile 由 pid 校验兜底）→ CLI 直跑
const afterKill = await cli(['template', 'list', '--json'], { extraEnv: PROXY_DEBUG });
step('serve 不在跑：CLI 直跑（无代理观测行，结果照常）',
  !afterKill.err.includes('经面板代理') && JSON.parse(afterKill.out).templates.length > 0);

// ── 3. 收尾：真删（只删测试自己造的那条） ───────────────────
process.stdout.write('\n[3] 真删\n');
const removed = await cliJson(['entry', 'remove', '冒烟测试']);
step('entry remove 成功', removed.removed.title === '冒烟测试');
step('entry remove 不再返回快照（本地备份已移除）', removed.snapshot === undefined);

const gone = await cliError(['entry', 'get', '冒烟测试']);
step('删除后 get 报 NOT_FOUND', gone.code === 'NOT_FOUND');

const finalList = await cliJson(['entry', 'list', '--template', 'job']);
const titles = finalList.entries.map((e) => e.title).sort();
step('CLI 与 HTTP 写进的是同一份数据', finalList.count === 2 && titles.join('|') === 'HTTP造的数据|本机面板造的', titles.join(' / '));

process.stdout.write(`\n冒烟通过：${passed} 项断言，全部在临时目录 ${home} 内完成\n`);


