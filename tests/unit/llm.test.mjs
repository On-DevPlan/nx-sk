// LLM 基础设施（src/core/llm）的契约：分层、连接解析、错误分类、用例的端口注入。
//
// 这一组不联网：用注入的假 SDK / 假端口跑用例，验证
// ① 只有 infrastructure 那一个文件 import ai / @ai-sdk/*；
// ② 设置 → 连接的映射（默认值、环境变量优先）；
// ③ SDK 错误 → domain reason 的分类；
// ④ 用例在没 key 时不发请求就抛 no-key。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, basename, dirname } from 'node:path';

const {
  LlmError, llmErrorMessage, reasonOfStatus, isLlmProvider, DEFAULT_BASE_URLS, DEFAULT_MODELS,
} = await import('../../src/core/llm/domain/types.ts');
const { streamChat, collectChat } = await import('../../src/core/llm/application/chat.ts');
const { classifySdkError, createSdkModelPort, DEFAULT_TIMEOUT_MS } = await import('../../src/core/llm/infrastructure/ai-sdk.ts');
const { connectionFromSettings, ENV_LLM_API_KEY } = await import('../../src/core/llm/infrastructure/settings-port.ts');
const { createLlmDeps } = await import('../../src/core/llm/index.ts');

const LLM_DIR = fileURLToPath(new URL('../../src/core/llm/', import.meta.url));

function walk(dir) {
  const out = [];
  for (const ent of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, ent.name);
    if (ent.isDirectory()) out.push(...walk(p));
    else if (ent.name.endsWith('.ts')) out.push(p);
  }
  return out;
}

test('分层：只有 infrastructure/ai-sdk.ts 静态 import ai / @ai-sdk/*', () => {
  const files = walk(LLM_DIR);
  assert.ok(files.length >= 5, 'llm 目录结构应该存在');
  const offenders = [];
  for (const f of files) {
    const src = readFileSync(f, 'utf8');
    // 允许注释里提 SDK 名字；只看真正的 import / require 语句。
    const imports = [...src.matchAll(/^\s*(?:import|export)[^\n]*from\s+['"]([^'"]+)['"]/gm)].map((m) => m[1]);
    const dynamic = [...src.matchAll(/import\(\s*['"]([^'"]+)['"]\s*\)/g)].map((m) => m[1]);
    const hits = [...imports, ...dynamic].filter((m) => m === 'ai' || m.startsWith('@ai-sdk/'));
    const isAdapter = basename(f) === 'ai-sdk.ts' && basename(dirname(f)) === 'infrastructure';
    if (hits.length && !isAdapter) {
      offenders.push(`${f}: ${hits.join(', ')}`);
    }
  }
  assert.deepEqual(offenders, [], `SDK 只能出现在 infrastructure/ai-sdk.ts：\n${offenders.join('\n')}`);
});

test('domain：reasonOfStatus 把 HTTP 状态归到可读的 reason', () => {
  assert.equal(reasonOfStatus(401), 'http-401');
  assert.equal(reasonOfStatus(402), 'http-402');
  assert.equal(reasonOfStatus(403), 'http-403');
  assert.equal(reasonOfStatus(404), 'http-404');
  assert.equal(reasonOfStatus(429), 'http-429');
  assert.equal(reasonOfStatus(418), 'http-4xx');
  assert.equal(reasonOfStatus(500), 'http-5xx');
  assert.equal(reasonOfStatus(302), 'bad-shape');
});

test('domain：LlmError 带 reason，llmErrorMessage 给用户能照做的中文', () => {
  const e = new LlmError('no-key', 'x');
  assert.equal(e.reason, 'no-key');
  const msg = llmErrorMessage(e, { provider: 'openai-compatible', baseUrl: 'http://x', model: 'm' });
  assert.match(msg, /key/i);
  assert.match(llmErrorMessage(new LlmError('timeout', 't')), /超时/);
  assert.match(llmErrorMessage(new LlmError('connection', 'c')), /连不上/);
  assert.match(llmErrorMessage(new LlmError('http-401', 'x')), /401/);
  assert.match(llmErrorMessage(new LlmError('http-429', 'x')), /限流/);
});

test('domain：isLlmProvider 只认两个平台；默认值按平台给', () => {
  assert.equal(isLlmProvider('openai-compatible'), true);
  assert.equal(isLlmProvider('anthropic'), true);
  assert.equal(isLlmProvider('gemini'), false);
  assert.match(DEFAULT_BASE_URLS['openai-compatible'], /^https:\/\//);
  assert.match(DEFAULT_BASE_URLS.anthropic, /anthropic/);
  assert.ok(DEFAULT_MODELS['openai-compatible']);
  assert.ok(DEFAULT_MODELS.anthropic);
});

test('settings → connection：空设置给平台默认，模型/地址/key 可覆盖', () => {
  const empty = connectionFromSettings({});
  assert.equal(empty.provider, 'openai-compatible');
  assert.equal(empty.baseUrl, DEFAULT_BASE_URLS['openai-compatible']);
  assert.equal(empty.model, DEFAULT_MODELS['openai-compatible']);
  assert.equal(empty.apiKey, '');

  const custom = connectionFromSettings({
    llmProvider: 'anthropic', llmBaseUrl: 'https://gw.example/v1', llmModel: 'claude-x', llmApiKey: 'sk-1',
  });
  assert.deepEqual(
    { provider: custom.provider, baseUrl: custom.baseUrl, model: custom.model, apiKey: custom.apiKey },
    { provider: 'anthropic', baseUrl: 'https://gw.example/v1', model: 'claude-x', apiKey: 'sk-1' },
  );

  // 平台不认识时回退到默认平台，不抛（读侧不能因为一个脏设置把面板打挂）
  assert.equal(connectionFromSettings({ llmProvider: 'nope' }).provider, 'openai-compatible');
});

test('settings → connection：环境变量 key 优先于设置表', () => {
  const prev = process.env[ENV_LLM_API_KEY];
  process.env[ENV_LLM_API_KEY] = 'sk-from-env';
  try {
    assert.equal(connectionFromSettings({ llmApiKey: 'sk-from-settings' }).apiKey, 'sk-from-env');
  } finally {
    if (prev === undefined) delete process.env[ENV_LLM_API_KEY];
    else process.env[ENV_LLM_API_KEY] = prev;
  }
});

test('infrastructure：SDK 错误分类（超时 / 连接 / 状态码 / 形状）', () => {
  assert.equal(classifySdkError(Object.assign(new Error('x'), { name: 'AbortError' })).reason, 'aborted');
  assert.equal(classifySdkError(Object.assign(new Error('timed out'), { name: 'TimeoutError' })).reason, 'timeout');
  assert.equal(classifySdkError(new Error('fetch failed')).reason, 'connection');
  assert.equal(classifySdkError(Object.assign(new Error('unauthorized'), { statusCode: 401 })).reason, 'http-401');
  assert.equal(classifySdkError(Object.assign(new Error('boom'), { statusCode: 500 })).reason, 'http-5xx');
  assert.equal(classifySdkError(new Error('weird')).reason, 'bad-shape');
  // 已经是 LlmError 的原样返回（不重复分类）
  const kept = new LlmError('http-429', 'slow down');
  assert.equal(classifySdkError(kept), kept);
});

test('用例：没有 key 时不发请求就抛 no-key（连端口都不碰）', async () => {
  let touched = false;
  const deps = {
    connection: { resolve: async () => ({ provider: 'openai-compatible', baseUrl: 'http://x', model: 'm', apiKey: '' }) },
    model: { async *stream() { touched = true; yield { type: 'done', text: '' }; } },
  };
  await assert.rejects(() => collectChat(deps, { prompt: 'hi' }), (e) => e instanceof LlmError && e.reason === 'no-key');
  assert.equal(touched, false);
});

test('用例：事件流被收成完整文本（delta 拼接，done 收尾）', async () => {
  const deps = {
    connection: { resolve: async () => ({ provider: 'openai-compatible', baseUrl: 'http://x', model: 'm', apiKey: 'k' }) },
    model: {
      async *stream() {
        yield { type: 'delta', text: '你' };
        yield { type: 'delta', text: '好' };
        yield { type: 'done', text: '你好' };
      },
    },
  };
  const out = await collectChat(deps, { prompt: 'hi' });
  assert.equal(out.text, '你好');
  assert.equal(out.connection.model, 'm');
});

test('用例：error 事件转成抛出的 LlmError（reason 保留）', async () => {
  const deps = {
    connection: { resolve: async () => ({ provider: 'openai-compatible', baseUrl: 'http://x', model: 'm', apiKey: 'k' }) },
    model: { async *stream() { yield { type: 'error', error: new LlmError('http-429', 'too many') }; } },
  };
  await assert.rejects(() => collectChat(deps, { prompt: 'hi' }), (e) => e.reason === 'http-429');
});

test('用例：streamChat 原样转发事件（SSE 出口要的就是这个）', async () => {
  const deps = {
    connection: { resolve: async () => ({ provider: 'openai-compatible', baseUrl: 'http://x', model: 'm', apiKey: 'k' }) },
    model: { async *stream() { yield { type: 'delta', text: 'a' }; yield { type: 'done', text: 'a' }; } },
  };
  const events = [];
  for await (const ev of streamChat(deps, { prompt: 'hi' })) events.push(ev.type);
  assert.deepEqual(events, ['delta', 'done']);
});

test('infrastructure：注入的假 SDK 也能跑通（不 import 真 SDK）', async () => {
  const port = createSdkModelPort({
    timeoutMs: 1000,
    sdkFactory: async () => ({
      streamText: () => ({ textStream: (async function* () { yield 'hi'; })() }),
    }),
  });
  const events = [];
  for await (const ev of port.stream(
    { provider: 'openai-compatible', baseUrl: 'http://x', model: 'm', apiKey: 'k' },
    { prompt: 'p' },
    {},
  )) events.push(ev);
  assert.deepEqual(events.at(-1), { type: 'done', text: 'hi' });
  assert.equal(DEFAULT_TIMEOUT_MS >= 10_000, true);
});

test('组合根：createLlmDeps 给出可用的 deps（模型端口延迟加载 SDK）', () => {
  const deps = createLlmDeps();
  assert.equal(typeof deps.model.stream, 'function');
  assert.equal(typeof deps.connection.resolve, 'function');
});
