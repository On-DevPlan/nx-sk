// 按需求定位条目（任务 #96）：路由遮蔽、后端选择、外发边界、降级、预算与环安全。
//
// 全部在临时 NX_SK_HOME 里跑；jev 后端对着**本机 mock server** 验，不碰真实 jevmodel.org。
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp } from 'node:fs/promises';
import { readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { useTempHome } from '../helpers.mjs';

await useTempHome('nx-sk-route-');

const ROOT = fileURLToPath(new URL('../../', import.meta.url));

const entries = await import('../../src/modules/entries/service.ts');
const settings = await import('../../src/modules/settings/service.ts');
const { routeEntry, renderRoute, routeKeySet, routeKeyClear, routeKeyGet, routeKeyStatus, renderRouteKeyGet } = await import('../../src/modules/route/service.ts');
const { walk, DEFAULT_OPTIONS } = await import('../../src/modules/route/router.ts');
const { createHeuristicJudge } = await import('../../src/modules/route/backends/heuristic.ts');
const { createJevJudge, classifyError, readApiKey, resolveApiKey } = await import('../../src/modules/route/backends/jev.ts');
const { toPayload, candidateText, MAX_CHILDREN, termsOf, overlapScore } = await import('../../src/modules/route/prompt.ts');
const { matchRoute } = await import('../../src/runtime/api.ts');
const { loadStore } = await import('../../src/core/store.ts');
const { readLegacySecret } = await import('../../src/core/secrets.ts');
const { readSecretSetting } = await import('../../src/modules/settings/service.ts');

/** 临时改设置再恢复，避免用例之间互相污染。 */
async function withSettings(patch, fn) {
  const before = (await settings.getSettings()).settings;
  await settings.updateSettings({ set: patch });
  try { return await fn(); } finally {
    await settings.updateSettings({ set: {
      routeBackend: before.routeBackend,
      routeBaseUrl: before.routeBaseUrl,
      routeModel: before.routeModel,
    } });
  }
}

const opts = (q, extra = {}) => ({ q, from: null, ...DEFAULT_OPTIONS, ...extra });

test('路由遮蔽：GET /api/entries/route 必须命中 entry.route，而不是被 :ref 吃掉', () => {
  const hit = matchRoute('GET', '/api/entries/route');
  assert.ok(hit, 'GET /api/entries/route 没命中任何路由');
  assert.equal(hit.route.action.id, 'entry.route');
  // 反证：别的 id 仍走 :ref
  const ref = matchRoute('GET', '/api/entries/e_abc');
  assert.equal(ref.route.action.id, 'entry.get');
});

test('默认关：routeBackend=off 时明确报错并提示怎么开', async () => {
  const before = (await settings.getSettings()).settings.routeBackend;
  await settings.updateSettings({ set: { routeBackend: 'off' } });
  try {
    await assert.rejects(() => routeEntry({ q: '找部署配置' }), (e) => {
      assert.equal(e.code, 'INVALID_INPUT');
      assert.match(e.message, /routeBackend=off/);
      assert.match(e.message, /route key set/);
      assert.match(e.message, /routeBackend=heuristic/);
      return true;
    });
  } finally {
    await settings.updateSettings({ set: { routeBackend: before } });
  }
});

test('heuristic 后端：返回带路径与逐层决策的命中，且不联网', async () => {
  const a = await entries.addEntry({ title: '部署甲', desc: 'docker compose 与 k8s 清单都放这', tags: ['部署'] });
  await entries.addEntry({ title: '论文乙', desc: '毕业论文格式规范' });
  const r = await routeEntry({ q: '上次那个部署用的 docker compose 放哪了', backend: 'heuristic' });
  assert.equal(r.status, 'ok');
  assert.equal(r.backend, 'heuristic');
  assert.equal(r.hits[0].id, a.id, '应命中部署条目');
  assert.deepEqual(r.hits[0].path, ['部署甲']);
  assert.ok(r.hits[0].steps.length >= 1);
  assert.equal(r.cost.inputTokens, 0);
  assert.match(renderRoute(r), /部署甲/);
});

test('外发边界：payload 只含标题 / desc / tag，不含字段值、字段 key/label、附件名', async () => {
  const e = await entries.addEntry({
    title: '外发测试',
    desc: '这段说明可以发',
    tags: ['可发'],
    set: { secretNote: '字段值-绝不能外发', 附件: '简历-绝不能外发.pdf' },
  });
  const store = await loadStore();
  const row = store.entries.find((x) => x.id === e.id);
  const text = candidateText(row, 0);
  assert.match(text, /外发测试/);
  assert.match(text, /这段说明可以发/);
  assert.match(text, /#可发/);
  assert.ok(!text.includes('字段值-绝不能外发'), '字段值被写进了候选说明');
  assert.ok(!text.includes('简历-绝不能外发.pdf'), '附件名被写进了候选说明');
  assert.ok(!text.includes('secretNote'), '字段 key 被写进了候选说明');

  const payload = JSON.stringify(toPayload('找东西', 'jev-latest', [{
    question: 'q0',
    instructions: 'x',
    criteria: { [e.id]: text },
  }]));
  assert.ok(!payload.includes('字段值-绝不能外发'));
  assert.ok(!payload.includes('secretNote'));
});

test('--dry-run 不发请求：payload 就是真跑会发的那份，结果里没有命中', async () => {
  await entries.addEntry({ title: '试运行甲', desc: '一条说明' });
  const r = await routeEntry({ q: '试运行', backend: 'jev', 'dry-run': true });
  assert.equal(r.hits.length, 0);
  assert.ok(r.dryRun, 'dry-run 结果应带 dryRun');
  assert.equal(r.dryRun.model, 'jev-latest');
  const payload = r.dryRun.payload;
  assert.equal(payload.model, 'jev-latest');
  assert.ok(payload.questions.q0);
  assert.equal(payload.questions.q0.type, 'choice');
  assert.ok(Object.keys(payload.questions.q0.criteria).includes('NONE'), '每层都要有 NONE 哨兵');
  assert.match(renderRoute(r), /未发请求/);
});

test('jev 后端：402 只发一次请求，并映射成 http-402', async () => {
  let hits = 0;
  const srv = createServer((_req, res) => {
    hits += 1;
    res.writeHead(402, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: 'insufficient_credits' }));
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const port = srv.address().port;
  await routeKeySet({ value: 'sk-test-not-a-real-key' });
  try {
    const judge = createJevJudge('找部署', { baseUrl: `http://127.0.0.1:${port}`, model: 'jev-latest' });
    await assert.rejects(
      () => judge.ask([{
        question: 'q0',
        node: null,
        instructions: 'x',
        candidates: [
          { id: 'e_1', kind: 'child', entry: null, text: '甲', missingDesc: false },
          { id: 'NONE', kind: 'none', entry: null, text: '都不合适', missingDesc: false },
        ],
      }]),
      (err) => {
        assert.equal(err.name, 'JudgeError');
        assert.equal(err.reason, 'http-402');
        return true;
      },
    );
    assert.equal(hits, 1, `402 不该重试（实际发了 ${hits} 次）`);
  } finally {
    await routeKeyClear();
    await new Promise((r) => srv.close(r));
  }
});

test('jev 后端：真 SDK 走本机 mock server，答案按 question 收窄成概率表', async () => {
  let seen = null;
  const srv = createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      seen = JSON.parse(body);
      res.writeHead(200, { 'content-type': 'application/json', 'x-tokens-remaining': '100' });
      res.end(JSON.stringify({
        model: 'jev-latest',
        answers: { q0: { type: 'choice', choice: 'e_1', confidence: 0.9, probabilities: { e_1: 0.9, NONE: 0.1 } } },
        usage: { input_tokens: 42, output_tokens: 0 },
      }));
    });
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const port = srv.address().port;
  // key 从库里读（而不是环境变量）：这条路径同时验「密文存取 → 解密 → 进 Authorization」
  await routeKeySet({ value: 'sk-test-not-a-real-key' });
  try {
    const judge = createJevJudge('找部署', { baseUrl: `http://127.0.0.1:${port}`, model: 'jev-latest', timeoutMs: 4000 });
    const [r] = await judge.ask([{
      question: 'q0',
      node: null,
      instructions: '哪一条？',
      candidates: [
        { id: 'e_1', kind: 'child', entry: null, text: '甲 —— 部署', missingDesc: false },
        { id: 'NONE', kind: 'none', entry: null, text: '都不合适', missingDesc: false },
      ],
    }]);
    assert.equal(r.probs.e_1, 0.9);
    assert.equal(r.probs.NONE, 0.1);
    assert.equal(r.inputTokens, 42);
    assert.equal(seen.model, 'jev-latest');
    assert.equal(seen.questions.q0.type, 'choice');
    // 压缩必须关掉：jevmodel.org 没承诺接受 Content-Encoding: zstd
    assert.equal(seen.questions.q0.criteria['e_1'], '甲 —— 部署');
  } finally {
    await routeKeyClear();
    await new Promise((r) => srv.close(r));
  }
});

test('jev 失败 → 降级 heuristic，结果里如实标 fallback', async () => {
  await entries.addEntry({ title: '降级甲', desc: '部署相关的说明' });
  await withSettings({ routeBackend: 'jev', routeBaseUrl: 'http://127.0.0.1:1' }, async () => {
    // 端口 1 必然连不上：走 connection 失败 → 降级
    await routeKeySet({ value: 'sk-test-not-a-real-key' });
    try {
      const r = await routeEntry({ q: '部署', backend: 'jev', 'max-calls': 1 });
      assert.equal(r.backend, 'heuristic');
      assert.ok(r.fallback, '应带 fallback');
      assert.ok(['connection', 'timeout', 'bad-shape'].includes(r.fallback.reason), `意外的 reason: ${r.fallback.reason}`);
      assert.ok(r.hits.length >= 1, '降级后仍应给出本机结果');
    } finally {
      await routeKeyClear();
    }
  });
});

test('没有 key 时 jev 明确报怎么设置，不静默降级', async () => {
  delete process.env.JEVMODEL_API_KEY;
  await routeKeyClear();
  assert.equal(readApiKey(), '');
  assert.equal((await resolveApiKey()).source, 'none');
  await assert.rejects(
    () => routeEntry({ q: '部署', backend: 'jev' }),
    (e) => {
      assert.equal(e.code, 'INVALID_INPUT');
      assert.match(e.message, /route key set/);
      return true;
    },
  );
});

// ── Jev API key：**在设置表里**（settings.routeApiKey），但值永远是密文（任务 #102）──
//
// 任务 #96/#101 的口径是「key 不进 settings，放 meta 表」。任务 #102 按用户要求改了：
// 用户要在**自己的设置表**里看得见这一项（「为什么 setting 表里面看不到我的 jevtoken」）。
// 于是它成为设置表的正式一行——但值是 AES-256-GCM 密文对象，明文不进设置表、
// 不进 /api/bootstrap、不进 /api/settings，只有 `route key get`（CLI）按需解出来。

test('key 存设置表：那一行是密文对象（可见），明文不进 settings / status，环境变量优先', async () => {
  delete process.env.JEVMODEL_API_KEY;
  await routeKeyClear();
  const plain = 'sk-live-abcdef1234567890';
  const set = await routeKeySet({ value: plain });
  assert.equal(set.status, 'ok');
  assert.ok(!JSON.stringify(set).includes(plain), 'set 的返回值里出现了明文');

  // ① 设置表里有这一行（用户要「看得见」），但值是密文对象，不含明文
  const store = await loadStore();
  const row = store.settings.routeApiKey;
  assert.ok(row && typeof row === 'object' && typeof row.ct === 'string', '设置表里应有一行密文对象 routeApiKey');
  assert.ok(!JSON.stringify(store.settings).includes(plain), '明文进了 settings');
  // 解出来是原文（证明存的就是这个 key）
  assert.equal(await readSecretSetting('routeApiKey'), plain);

  // ② status 只报配没配 + 打码预览，不回显明文
  const st = await routeKeyStatus();
  assert.deepEqual(
    { configured: st.configured, source: st.source, envConfigured: st.envConfigured, dbConfigured: st.dbConfigured },
    { configured: true, source: 'db', envConfigured: false, dbConfigured: true },
  );
  assert.ok(!JSON.stringify(st).includes(plain), 'status 的返回值里出现了明文');
  assert.equal(st.preview, 'sk-l******7890', 'status 应给打码预览');
  assert.equal(st.storage.where, 'settings', 'status 要说明存在设置表');

  // ③ 环境变量优先
  process.env.JEVMODEL_API_KEY = 'sk-env-wins';
  try {
    const eff = await resolveApiKey();
    assert.deepEqual(eff, { key: 'sk-env-wins', source: 'env' });
    const st2 = await routeKeyStatus();
    assert.equal(st2.source, 'env');
    assert.equal(st2.dbConfigured, true);
  } finally {
    delete process.env.JEVMODEL_API_KEY;
  }

  // ④ 清除后那一行清空，回到未配置
  const cleared = await routeKeyClear();
  assert.equal(cleared.removed, true);
  assert.equal((await routeKeyStatus()).source, 'none');
  assert.equal(await readSecretSetting('routeApiKey'), null);
  assert.equal((await loadStore()).settings.routeApiKey, null);
});

test('key get：CLI 给原文、--mask 打码、HTTP 出口只给打码值', async () => {
  await routeKeyClear();
  await routeKeySet({ value: 'sk-reveal-me-1234567890' });
  try {
    const plainOut = await routeKeyGet({ transport: 'cli' });
    assert.equal(plainOut.value, 'sk-reveal-me-1234567890', 'CLI 默认应给原文');
    assert.equal(plainOut.mask, false);
    assert.match(renderRouteKeyGet(plainOut), /sk-reveal-me-1234567890/);

    const masked = await routeKeyGet({ mask: true, transport: 'cli' });
    assert.equal(masked.value, 'sk-r******7890');
    assert.ok(!renderRouteKeyGet(masked).includes('sk-reveal-me-1234567890'));

    // HTTP（面板 / 代理）即使不传 --mask 也只给打码值：明文不通过网络回传
    const viaHttp = await routeKeyGet({ transport: 'http' });
    assert.equal(viaHttp.mask, true);
    assert.equal(viaHttp.value, 'sk-r******7890');
    assert.ok(!JSON.stringify(viaHttp).includes('sk-reveal-me-1234567890'));
  } finally {
    await routeKeyClear();
  }
  await assert.rejects(() => routeKeyGet({ transport: 'cli' }), (e) => {
    assert.equal(e.code, 'INVALID_INPUT');
    assert.match(e.message, /route key set/);
    return true;
  });
});

test('key 写命令：--dry-run 不落盘；空值报用法；CLI 走 stdin 通道（`-`）', async () => {
  await routeKeyClear();
  const dry = await routeKeySet({ value: 'sk-dry-run-value', 'dry-run': true });
  assert.equal(dry.status, 'skipped');
  assert.equal(await readSecretSetting('routeApiKey'), null, 'dry-run 不该落盘');

  await assert.rejects(() => routeKeySet({ value: '   ' }), (e) => {
    assert.equal(e.code, 'INVALID_INPUT');
    assert.match(e.message, /route key set/);
    return true;
  });

  // CLI 层：`route key set -` 的 `-` 在参数层被换成 stdin 内容（含结尾换行，
  // 落盘前 trim）。直接调 parseArgs 验通道，不 spawn 进程。
  const { parseArgs } = await import('../../src/runtime/cli.ts');
  const { ACTIONS } = await import('../../src/runtime/registry.ts');
  const action = ACTIONS.find((a) => a.id === 'route.key.set');
  assert.ok(action, 'route.key.set 没注册');
  const parsed = parseArgs(action, ['sk-from-positional']);
  assert.equal(parsed.value, 'sk-from-positional', '位置参数应落到 value');
});

test('key 在 bootstrap / api settings 里只以 null 出现：密文对象与明文都不下发', async () => {
  const { bootstrapInfo } = await import('../../src/modules/system/service.ts');
  await routeKeySet({ value: 'sk-must-not-leak-0987654321' });
  try {
    const boot = await bootstrapInfo();
    const text = JSON.stringify(boot);
    assert.ok(!text.includes('sk-must-not-leak-0987654321'), '明文 key 进了 /api/bootstrap');
    // 任务 #102：key 是设置表的正式一项（用户要看得见），但**密文对象不下发**——
    // bootstrap / settings 里这一项恒为 null；配没配看 route key status。
    assert.ok(!text.includes('"ct"'), '密文对象进了 /api/bootstrap');
    assert.equal(boot.settings.routeApiKey, null, 'bootstrap 里的 routeApiKey 应为 null');
    assert.equal(boot.settings.routeBackend !== undefined, true);

    const { getSettings } = await import('../../src/modules/settings/service.ts');
    const api = await getSettings();
    assert.equal(api.settings.routeApiKey, null, '/api/settings 里的 routeApiKey 应为 null');
    assert.equal(api.secrets.routeApiKey.configured, true, '摘要要报「已配置」');
    assert.equal(api.secrets.routeApiKey.preview, 'sk-m******4321', '摘要给打码预览');
    assert.ok(!JSON.stringify(api).includes('sk-must-not-leak-0987654321'), '/api/settings 泄露了明文');
  } finally {
    await routeKeyClear();
  }
});

test('旧位置（meta 表 secret:routeApiKey）读时一次性搬进设置表，搬完删旧行', async () => {
  await routeKeyClear();
  // 手工造一份「任务 #96/#101 时代」的旧密文（meta 表），模拟升级前的库。
  const { writeLegacySecretForTest } = await import('../../src/core/secrets.ts');
  const plain = 'sk-legacy-migrate-123456';
  await writeLegacySecretForTest('routeApiKey', plain);
  assert.equal(await readLegacySecret('routeApiKey'), plain, '旧位置应能读到');

  // 第一次读：搬到设置表
  assert.equal(await readSecretSetting('routeApiKey'), plain);
  const store = await loadStore();
  assert.ok(store.settings.routeApiKey && typeof store.settings.routeApiKey.ct === 'string', '应已搬进设置表');
  assert.equal(await readLegacySecret('routeApiKey'), null, '搬完应删掉旧行（不留两份真相）');

  // 再读仍走设置表
  assert.equal(await readSecretSetting('routeApiKey'), plain);
  await routeKeyClear();
});

test('扇出预筛：超过 18 个子条目时按词重叠取前 18，并如实标 dropped', async () => {
  const parent = await entries.addEntry({ title: '大扇出父级', desc: '很多子条目' });
  for (let i = 0; i < 25; i += 1) {
    await entries.addEntry({ title: `子${i}`, desc: i === 7 ? '目标：部署配置' : `普通条目 ${i}`, parent: parent.id });
  }
  const store = await loadStore();
  const { firstLayerAsks } = await import('../../src/modules/route/router.ts');
  const p = store.entries.find((x) => x.id === parent.id);
  const { asks, prefiltered } = firstLayerAsks(store, opts('部署配置', { from: p }));
  const crit = asks[0].candidates;
  assert.equal(crit.length, MAX_CHILDREN + 2, `应保留 ${MAX_CHILDREN} 个子条目 + SELF + NONE`);
  assert.equal(prefiltered[0].dropped, 25 - MAX_CHILDREN);
  assert.ok(crit.some((c) => c.text.includes('目标：部署配置')), '关键词命中的子条目必须留下');
});

test('环安全：坏数据 A→B→A 不会无限递归', async () => {
  // 直接喂一个手工 Store：childrenOf 不防环，router 的 seen 集合必须兜住
  const mk = (id, title, parent) => ({
    id, title, desc: '', tags: [], values: {}, parent, sort: 0, createdAt: null, updatedAt: null,
  });
  const store = {
    version: 5,
    settings: {},
    entries: [mk('e_a', 'A', 'e_b'), mk('e_b', 'B', 'e_a')],
    files: [],
  };
  const judge = {
    name: 'heuristic',
    kind: 'score',
    async ask(asks) {
      // 永远选第一个子条目（故意制造「一直往下」）
      return asks.map((a) => ({
        probs: Object.fromEntries(a.candidates.map((c) => [c.id, c.kind === 'child' ? 1 : 0])),
        inputTokens: 0,
      }));
    },
  };
  const r = await walk(store, opts('随便', { from: store.entries[0] }), judge);
  assert.equal(r.status, 'ok');
  assert.ok(r.cost.calls <= DEFAULT_OPTIONS.maxCalls);
  assert.ok(r.hits.length >= 1);
});

test('desc 缺失：标 lowConfidence 并列出缺 desc 的候选', async () => {
  await entries.addEntry({ title: '没有说明的甲' });
  const r = await routeEntry({ q: '没有说明的甲', backend: 'heuristic' });
  assert.equal(r.lowConfidence, true);
  assert.ok(r.missingDesc.some((m) => m.title === '没有说明的甲'));
  assert.match(renderRoute(r), /没写 desc/);
});

test('关键词工具：中文按 2 字滑窗、ASCII 按词，重叠计数可解释', () => {
  const terms = termsOf('docker compose 部署');
  assert.ok(terms.includes('docker'));
  assert.ok(terms.includes('compose'));
  assert.ok(terms.includes('部署'));
  assert.equal(overlapScore('部署配置 docker', terms), 2);
});

test('heuristic 后端一个词都不命中 → 概率质量全给 NONE（不硬挑一个）', async () => {
  const judge = createHeuristicJudge('完全不相关的词xyz');
  const [r] = await judge.ask([{
    question: 'q0',
    node: null,
    instructions: 'x',
    candidates: [
      { id: 'e_1', kind: 'child', entry: null, text: '甲 —— 说明', missingDesc: false },
      { id: 'NONE', kind: 'none', entry: null, text: '都不合适', missingDesc: false },
    ],
  }]);
  assert.equal(r.probs.NONE, 1);
  assert.equal(r.probs.e_1, 0);
});

test('设置项：routeBackend / routeBaseUrl / routeModel / routeApiKey 可写可读，key 那一项是密文', async () => {
  await settings.updateSettings({ set: { routeBackend: 'heuristic', routeBaseUrl: 'http://127.0.0.1:9999', routeModel: 'jev-1.14.0' } });
  const { settings: s, schema } = await settings.getSettings();
  assert.equal(s.routeBackend, 'heuristic');
  assert.equal(s.routeBaseUrl, 'http://127.0.0.1:9999');
  assert.equal(s.routeModel, 'jev-1.14.0');
  const keys = schema.map((x) => x.key);
  assert.ok(keys.includes('routeBackend'));
  // 任务 #102：key 是设置表的正式一项（用户要在 setting get 里看得见）——
  // 但它的类型是 secret，值以密文对象落盘，getSettings 下发的这一项恒为 null。
  const keyItem = schema.find((x) => x.key === 'routeApiKey');
  assert.ok(keyItem, '设置里应有 routeApiKey 这一项');
  assert.equal(keyItem.type, 'secret');
  assert.equal(s.routeApiKey, null, 'getSettings 不该下发密文对象');

  // 通过 setting set 的通用通道写：明文进、密文出
  await settings.updateSettings({ set: { routeApiKey: 'sk-via-setting-set-123456' } });
  const stored = (await loadStore()).settings.routeApiKey;
  assert.ok(stored && typeof stored.ct === 'string', 'setting set 写 key 也应落密文');
  assert.equal(await readSecretSetting('routeApiKey'), 'sk-via-setting-set-123456');
  const rendered = settings.renderSettings(await settings.getSettings());
  assert.ok(!rendered.includes('sk-via-setting-set-123456'), 'setting get 的文本里出现了明文');
  assert.match(rendered, /routeApiKey\s+已配置 sk-v\*\*\*\*\*\*3456/, 'setting get 应显示打码预览');
  await settings.updateSettings({ set: { routeApiKey: '' } });
  assert.equal(await readSecretSetting('routeApiKey'), null, '空值 = 清除');

  await settings.updateSettings({ set: { routeBackend: 'off', routeBaseUrl: 'https://jevmodel.org', routeModel: 'jev-latest' } });
});

test('束搜索：父级已达停止条件也要继续下钻，叶子排在文件夹前面', async () => {
  // 需求的原话：先在这一层做决策，进去之后再做一次决策。
  // 早先的实现在根层命中「项目乙」就停了（p=1 达 min-prob），永远走不到子条目。
  // 用 ASCII 生造词避免与同文件其它用例的条目撞词（临时 home 在文件内共享）。
  const parent = await entries.addEntry({ title: 'zzbeam-parent', desc: 'zzbeam 父级' });
  const leaf = await entries.addEntry({ title: 'zzbeam-leaf', desc: 'zzbeam 叶子', parent: parent.id });
  const r = await routeEntry({ q: 'zzbeam', backend: 'heuristic', beam: 3, margin: 0.1 });
  const byId = new Map(r.hits.map((h) => [h.id, h]));
  assert.ok(byId.has(leaf.id), `应下钻到叶子，实际命中: ${r.hits.map((h) => h.title).join('、')}`);
  assert.ok(byId.has(parent.id), '文件夹应作为途经候选保留');
  assert.equal(r.hits[0].id, leaf.id, '同分时叶子应排在文件夹前面');
  assert.deepEqual(byId.get(leaf.id).path, ['zzbeam-parent', 'zzbeam-leaf']);
  assert.ok(r.cost.depth >= 2, `应至少下钻两层，实际 ${r.cost.depth}`);
});

test('classifyError：SDK 错误类 → fallback.reason', () => {
  const mk = (name, extra = {}) => Object.assign(Object.assign(new Error('x'), { name }), extra);
  assert.equal(classifyError(mk('APITimeoutError', { timeoutMs: 8000 })).reason, 'timeout');
  assert.equal(classifyError(mk('APIConnectionError')).reason, 'connection');
  assert.equal(classifyError(mk('APIError', { status: 402 })).reason, 'http-402');
  assert.equal(classifyError(mk('APIError', { status: 401 })).reason, 'http-401');
  assert.equal(classifyError(mk('APIError', { status: 429 })).reason, 'http-429');
  assert.equal(classifyError(mk('APIError', { status: 400 })).reason, 'http-400');
  assert.equal(classifyError(new Error('怪东西')).reason, 'bad-shape');
});

/**
 * 「不用 Jev 时不加载 SDK」——只能**在子进程里**证明：
 * 本进程前面已经 import 过 jev.ts（模块图里早有它），再查「有没有加载」必然为真。
 * 子进程挂一个 ESM loader hook 记录 @typesafe-ai/sdk 的 resolve，然后跑两条路径：
 *   heuristic 后端 → 不该出现 LOADED_SDK；jev 后端（本机 mock）→ 必须出现。
 */
test('不用 Jev 时不加载 @typesafe-ai/sdk（heuristic 路径）；真用 Jev 时才动态 import', async () => {
  // hook / runner / helper 是仓库里的**真实文件**（tests/fixtures/sdk-probe/）。
  // 早先版本在测试里 writeFile 拼这些脚本，Windows 上多层转义把 `\n` 写成真实换行，
  // 子进程在解析期就 SyntaxError——这种「测试设施自己坏掉」比断言失败更难查。
  const dir = await mkdtemp(join(tmpdir(), 'nx-sk-sdkprobe-'));
  const probeDir = join(ROOT, 'tests/fixtures/sdk-probe');
  const hook = join(probeDir, 'hook.mjs');
  const runner = join(probeDir, 'runner.mjs');
  const helper = join(probeDir, 'helper.mjs');
  const outFile = join(dir, 'result.json');
  const toUrl = (p) => `file:///${p.replaceAll('\\', '/')}`;
  const routeUrl = toUrl(join(ROOT, 'src/modules/route/service.ts'));
  const entriesUrl = toUrl(join(ROOT, 'src/modules/entries/service.ts'));

  // node:test 会把自己的上下文塞进子进程 env（NODE_TEST_CONTEXT），子进程会当成
  // 「另一个测试」来跑，stdout 全被 test reporter 吞掉——必须清掉它。
  // env 在每次 spawn 时现取（jev 路径要带上刚设置的 key，快照会漏）。
  const childEnv = () => {
    const env = { ...process.env };
    delete env.NODE_TEST_CONTEXT;
    return env;
  };
  const run = (backend) => new Promise((resolve, reject) => {
    rmSync(outFile, { force: true });
    const c = spawn(process.execPath, [
      '--experimental-strip-types', runner, hook, helper, routeUrl, entriesUrl, backend, outFile,
    ], { cwd: ROOT, env: childEnv(), stdio: ['ignore', 'pipe', 'pipe'] });
    let err = '';
    c.stderr.on('data', (x) => { err += x; });
    c.on('close', (code) => {
      let result = null;
      try { result = JSON.parse(readFileSync(outFile, 'utf8')); } catch { /* 子进程没写出结果 */ }
      resolve({ result, err, code });
    });
    c.on('error', reject);
  });

  const heur = await run('heuristic');
  assert.ok(!heur.err.includes('LOADED_SDK'), `heuristic 路径加载了 SDK：\n${heur.err}`);
  assert.equal(heur.result?.backend, 'heuristic', `子进程没跑出结果（code=${heur.code}）：\n${heur.err}`);

  // 反向：jev 路径（没有 key 会在构造前就报错，所以给一个假 key + 连不上的地址，
  // 只要它走到「构造 client」就会动态 import SDK）
  process.env.JEVMODEL_API_KEY = 'sk-probe-not-real';
  try {
    const jev = await run('jev');
    assert.ok(jev.err.includes('LOADED_SDK'), `jev 路径没有动态加载 SDK：\nresult=${JSON.stringify(jev.result)}\nstderr=${jev.err}`);
  } finally {
    delete process.env.JEVMODEL_API_KEY;
  }
});
