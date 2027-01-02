// 任务 #99 回归：v21 迁移（命名空间多成员）**可重跑**。
//
// 场景照搬 tests/web-hub-repair.mjs 的做法：服务跑起来 → 造数据 → 停服 → 把
// meta.schema_version 退回 20（存量形状重放）→ 再起服务。此时 v21 会**再跑一遍**：
//   - 联接表已存在 → CREATE TABLE IF NOT EXISTS 空转；
//   - entries 已经没有 namespace_id 列 → 探测后跳过搬数据与删列。
// 结果必须是：不炸、条目一条不少、成员关系一条不少、接口照常工作。
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const BIN = join(ROOT, 'bin', 'nx-sk.mjs');

async function waitUp(base) {
  for (let i = 0; i < 160; i += 1) {
    try { const r = await fetch(`${base}/api/bootstrap`); if (r.ok) return; } catch { /* up soon */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`服务没起来: ${base}`);
}

function startServe(port, env) {
  const child = spawn(process.execPath, [BIN, 'serve', '--port', String(port), '--no-open'], { env, cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
  const log = [];
  child.stdout.on('data', (c) => log.push(String(c)));
  child.stderr.on('data', (c) => log.push(String(c)));
  return { child, log };
}

async function stopServe(child) {
  if (!child || child.exitCode !== null) return;
  await new Promise((resolve) => {
    child.once('exit', resolve);
    child.kill();
    setTimeout(resolve, 3000);
  });
}

/** 把版本退回 20（模拟「存量形状重放」：迁移会再跑一遍 v21）。 */
function rewindTo20(dbPath) {
  const db = new DatabaseSync(dbPath);
  db.prepare("UPDATE meta SET value = '20' WHERE key = 'schema_version'").run();
  db.exec('PRAGMA user_version = 20');
  db.close();
}

/** 端口只在 7900-7999 里挑（绝不碰 7866 与别人的实例）。 */
async function freePortInRange(from, to) {
  const { createServer } = await import('node:net');
  for (let p = from; p <= to; p += 1) {
    const ok = await new Promise((resolve) => {
      const srv = createServer();
      srv.once('error', () => resolve(false));
      srv.listen(p, '127.0.0.1', () => srv.close(() => resolve(true)));
    });
    if (ok) return p;
  }
  throw new Error(`${from}-${to} 段没有空闲端口`);
}

test('v21 迁移跑两遍不炸：条目与成员关系一条不少', { timeout: 120_000 }, async () => {
  const home = await mkdtemp(join(tmpdir(), 'nx-sk-ns-rerun-'));
  const dbPath = join(home, 'nxsk.db');
  const env = { ...process.env, NX_SK_HOME: home, NX_SK_STORE_DB: dbPath };
  delete env.NX_SK_PASSPHRASE;
  let port = await freePortInRange(7900, 7999);
  let base = `http://127.0.0.1:${port}`;
  let serve = startServe(port, env);
  try {
    await waitUp(base);
    const api = (path, method = 'GET', body) => fetch(`${base}${path}`, {
      method, headers: body ? { 'content-type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    }).then(async (r) => { const j = await r.json(); if (!j.ok) throw new Error(`${method} ${path}: ${j.error}`); return j.data; });

    const e1 = await api('/api/entries', 'POST', { title: '迁移用例甲' });
    await api('/api/entries', 'POST', { title: '迁移用例乙' });
    const ns = await api('/api/namespaces', 'POST', { name: '资料' });
    await api(`/api/entries/${e1.id}`, 'PATCH', { 'add-namespace': [ns.id] });

    const before = await api('/api/namespaces');
    const beforeCount = before.namespaces.find((n) => n.id === ns.id).count;
    assert.equal(beforeCount, 1, '成员关系先建起来');

    // 停服 → 版本退回 20 → 再起服务（v21 再跑一遍）
    await stopServe(serve.child);
    rewindTo20(dbPath);
    port = await freePortInRange(7900, 7999);
    base = `http://127.0.0.1:${port}`;
    serve = startServe(port, env);
    await waitUp(base);

    const after = await api('/api/namespaces');
    const custom = after.namespaces.find((n) => n.id === ns.id);
    assert.ok(custom, '重跑之后空间还在');
    assert.equal(custom.count, 1, '重跑不丢成员关系');
    const entries = await api('/api/entries');
    assert.equal(entries.count, 2, '重跑不丢条目');
    const got = await api(`/api/entries/${e1.id}`);
    assert.ok((got.namespaceIds || []).includes(ns.id), '条目仍在那个空间里');
    assert.ok((got.namespaceIds || []).includes('ns_default'), '条目仍在默认空间里');
  } catch (e) {
    throw new Error(`${e?.message || e}\n服务端日志:\n${serve.log.join('')}`);
  } finally {
    await stopServe(serve.child);
  }
});
