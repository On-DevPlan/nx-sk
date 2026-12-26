// rive / blender（从 nx-ft 迁移的两种二进制资产字段）契约：
//   ① 值模型：自描述 JSON（多资产 × 多风格 × 编辑历史 + base64 资产引用），脏输入不把条目打挂；
//   ② 纯算子：新增 / 替换 / 风格 / 历史回滚 / 改名，空操作不落盘、替换进历史（最近 5 条）；
//   ③ 预览文档：.riv 走 Rive CDN、.glb 走 three CDN、.blend 如实降级；
//   ④ 行为与 CLI/HTTP 全链路：coerce / format / 元数据不泄露 base64 / get --out 导出原件。
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const BIN = join(ROOT, 'bin', 'nx-sk.mjs');

const {
  BINARY_ASSET_SCHEMAS, BINARY_DATA_MAX, BINARY_HISTORY_KEEP,
  parseAssetRef, encodeAssetRef, assetRefMeta, parseBinaryAsset,
  binaryAssetHasContent, binaryAssetSummary, formatBinaryAsset,
} = await import('../../src/shared/binary-asset.ts');
const ops = await import('../../src/shared/binary-asset-ops.ts');
const { buildRivePreview, buildBlenderPreview, binaryAssetPreviewDocument } = await import('../../src/shared/binary-asset-preview.ts');
const { FIELD_TYPES } = await import('../../src/shared/fields/types.ts');
const { FIELD_MANIFESTS, FIELD_TYPE_LABELS } = await import('../../src/shared/fields/spec.ts');
const { behaviorOf } = await import('../../src/core/fields/registry.ts');
const riveShared = await import('../../src/shared/fields/rive/index.ts');
const blenderShared = await import('../../src/shared/fields/blender/index.ts');

const ref = (filename, data = 'AAAA', size = 3) => ({
  format: 'base64', filename, mime: filename.endsWith('.riv') ? 'application/x-riv' : 'model/gltf-binary', size, dataBase64: data,
});

test('词汇表 / 规格 / 描述三种机械表都覆盖 rive 与 blender', () => {
  assert.deepEqual(FIELD_TYPES.slice(-2), ['rive', 'blender']);
  for (const k of ['rive', 'blender']) {
    assert.ok(FIELD_MANIFESTS[k].short.length >= 40);
    assert.ok(FIELD_MANIFESTS[k].long.includes('##'));
    assert.ok(FIELD_TYPE_LABELS[k].includes(k === 'rive' ? 'Rive' : 'Blender'));
    assert.ok(behaviorOf(k).describe.subcommands.some((s) => s.cli === `${k} put`));
  }
});

test('parseAssetRef / encodeAssetRef：扩展名、大小上限、编解码往返', () => {
  const encoded = encodeAssetRef('QUJD', 3, 'spin.riv', 'application/x-riv');
  assert.deepEqual(parseAssetRef(encoded, 'rive'), ref('spin.riv', 'QUJD', 3));
  assert.throws(() => parseAssetRef(JSON.stringify(ref('bad.txt')), 'rive'), /\.riv/);
  assert.throws(() => parseAssetRef(JSON.stringify(ref('big.riv', 'A'.repeat(BINARY_DATA_MAX + 1))), 'rive'), /资产过大/);
  assert.equal(parseAssetRef(JSON.stringify(ref('scene.blend')), 'blender').filename, 'scene.blend');
  assert.equal(assetRefMeta(null).size, 0);
});

test('parseBinaryAsset / formatBinaryAsset：脏输入收口、摘要不泄露 base64', () => {
  const blank = parseBinaryAsset('not json', 'rive');
  assert.equal(blank.schema, BINARY_ASSET_SCHEMAS.rive);
  assert.equal(binaryAssetHasContent(blank), false);
  assert.deepEqual(parseBinaryAsset({ schema: BINARY_ASSET_SCHEMAS.blender }, 'rive'), blank);

  const doc = parseBinaryAsset({
    title: '动效库',
    items: [{ name: 'spin', styles: [{ name: 'default', ref: ref('spin.riv', 'QUJDREVG', 5) }] }],
  }, 'rive');
  assert.equal(binaryAssetHasContent(doc), true);
  assert.equal(binaryAssetSummary(doc), '1 个动画 · 1 套风格');
  const lines = formatBinaryAsset(doc);
  assert.ok(lines.join('\n').includes('spin.riv'));
  assert.equal(lines.join('\n').includes('QUJDREVG'), false);
});

test('纯算子：新增 / 替换 / 历史回滚 / 风格增删 / 改名删除，返回新文档', () => {
  let res = ops.assetAddItem(parseBinaryAsset(null, 'rive'), { name: 'spin', label: '旋转', tags: ['ui'] }, 'rive');
  assert.equal(res.status, 'ok');
  const doc0 = res.doc;
  assert.equal(ops.assetAddItem(doc0, { name: 'spin' }, 'rive').status, 'skipped');

  res = ops.assetPutRef(doc0, { item: 'spin', ref: ref('v1.riv', 'QQ==', 1) }, 'rive');
  assert.equal(res.status, 'ok');
  const doc1 = res.doc;
  assert.equal(res.historyCount, 0, '首版没有改动前资产，不进历史');
  assert.equal(doc0.items[0].styles[0].ref, null, '算子不改入参');

  res = ops.assetPutRef(doc1, { item: 'spin', ref: ref('v2.riv', 'Qg==', 2) }, 'rive');
  assert.equal(res.status, 'ok');
  assert.equal(res.historyCount, 1);
  assert.equal(ops.assetPutRef(res.doc, { item: 'spin', ref: ref('v2.riv', 'Qg==', 2) }, 'rive').status, 'skipped');
  const doc2 = res.doc;
  const snap = doc2.items[0].styles[0].history[0].id;

  res = ops.assetRestoreHistory(doc2, { item: 'spin', snapshot: snap });
  assert.equal(res.status, 'ok');
  assert.equal(res.doc.items[0].styles[0].ref.filename, 'v1.riv');
  assert.equal(res.historyCount, 1, '回滚把当前状态也推入历史');

  res = ops.assetAddStyle(res.doc, { item: 'spin', style: 'alt', copyFrom: 'default' });
  assert.equal(res.status, 'ok');
  assert.equal(res.doc.items[0].activeStyle, 'alt');
  assert.equal(res.doc.items[0].styles[1].ref.filename, 'v1.riv');
  assert.equal(ops.assetSwitchStyle(res.doc, { item: 'spin', style: 'default' }).doc.items[0].activeStyle, 'default');
  assert.equal(ops.assetRemoveStyle(res.doc, { item: 'spin', style: 'alt' }).doc.items[0].styles.length, 1);

  const renamed = ops.assetUpdateItem(res.doc, { item: 'spin', to: 'pulse', tags: ['hero'] });
  assert.equal(renamed.doc.items[0].name, 'pulse');
  assert.deepEqual(renamed.doc.items[0].tags, ['hero']);
  assert.equal(ops.assetRemoveItem(renamed.doc, 'pulse').doc.items.length, 0);
  assert.equal(BINARY_HISTORY_KEEP, 5);
});

test('预览文档：.riv 播放、.glb 真 3D、.blend 降级、空资产不加载 CDN', () => {
  const riv = buildRivePreview(ref('spin.riv', 'QUJD'));
  assert.ok(riv.includes('@rive-app/canvas@2.61.0'));
  assert.ok(riv.includes('new rive.Rive'));
  assert.ok(riv.includes('"QUJD"'));

  const glb = buildBlenderPreview(ref('scene.glb', 'QUJD'));
  assert.ok(glb.includes('three@0.160.0'));
  assert.ok(glb.includes('GLTFLoader'));
  assert.ok(glb.includes('OrbitControls'));

  const blend = binaryAssetPreviewDocument('blender', ref('scene.blend', 'QUJD'));
  assert.ok(blend.includes('.blend'));
  assert.ok(!blend.includes('three@0.160.0'));
  assert.ok(!buildRivePreview(null).includes('@rive-app/canvas'));
});

test('字段行为：coerce / reveal / format 与 rive / blender 各自 schema', () => {
  for (const k of ['rive', 'blender']) {
    const b = behaviorOf(k);
    assert.equal(b.cell, false);
    assert.equal(b.coerce({ key: 'f', label: '库', type: k }, ''), null);
    assert.equal(b.coerce({ key: 'f', label: '库', type: k }, { schema: BINARY_ASSET_SCHEMAS[k] }), null);
    const doc = b.coerce({ key: 'f', label: '库', type: k }, {
      items: [{ name: 'a', styles: [{ name: 'default', ref: ref(k === 'rive' ? 'a.riv' : 'a.glb', 'QUJD') }] }],
    });
    assert.equal(doc.schema, BINARY_ASSET_SCHEMAS[k]);
    const lines = b.format({ key: 'f', label: '库', type: k }, doc, {});
    assert.ok(lines.join('\n').includes(k === 'rive' ? 'a.riv' : 'a.glb'));
    assert.equal(lines.join('\n').includes('QUJD'), false);
  }
  assert.equal(riveShared.parseRive(null).schema, BINARY_ASSET_SCHEMAS.rive);
  assert.equal(blenderShared.parseBlender(null).schema, BINARY_ASSET_SCHEMAS.blender);
});

function runCli(args, env) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [BIN, ...args], {
      cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = '';
    let err = '';
    child.stdout.on('data', (c) => { out += c; });
    child.stderr.on('data', (c) => { err += c; });
    child.on('close', (code) => {
      let data = null;
      try { data = JSON.parse(out.trim()); } catch { /* 非 JSON 输出 */ }
      resolve({ code, data, out: out.trim(), err: err.trim() });
    });
  });
}test('CLI / HTTP 同源全链路：add → put → style → history → get --out → rm', async () => {
  const home = await mkdtemp(join(tmpdir(), 'nx-sk-binary-asset-'));
  const env = {
    ...process.env,
    NX_SK_HOME: home,
    NX_SK_STORE: join(home, 'store.json'),
    NX_SK_STORE_DB: join(home, 'nxsk.db'),
  };
  delete env.NX_SK_PASSPHRASE;
  const cli = (args) => runCli([...args, '--json'], env);
  try {
    const created = await cli(['entry', 'add', '--title', '动效与模型', '--desc', '一条二进制资产测试条目']);
    assert.equal(created.code, 0, created.err);
    const entry = created.data.id;
    const fRive = await cli(['entry', 'block-add', entry, '--type', 'rive', '--name', '动画']);
    assert.equal(fRive.code, 0, fRive.err);
    const fBlender = await cli(['entry', 'block-add', entry, '--type', 'blender', '--name', '模型']);
    assert.equal(fBlender.code, 0, fBlender.err);

    const fileV1 = join(home, 'v1.riv');
    const fileV2 = join(home, 'v2.riv');
    const glb = join(home, 'scene.glb');
    await writeFileSync(fileV1, Buffer.from('RIVE1'));
    await writeFileSync(fileV2, Buffer.from('RIVE22'));
    await writeFileSync(glb, Buffer.from('GLB1'));

    const add = await cli(['rive', 'add', '--entry', entry, '--field', '动画', '--item', 'spin', '--label', '旋转', '--file', fileV1]);
    assert.equal(add.code, 0, add.err);
    assert.equal(add.data.status, 'ok');
    assert.equal(add.data.item.display, '旋转');

    const put = await cli(['rive', 'put', '--entry', entry, '--field', '动画', '--item', 'spin', '--file', fileV2]);
    assert.equal(put.code, 0, put.err);
    assert.equal(put.data.status, 'ok');
    assert.equal(put.data.meta.filename, 'v2.riv');

    const hist = await cli(['rive', 'history', 'list', '--entry', entry, '--field', '动画', '--item', 'spin']);
    assert.equal(hist.data.history.length, 1);
    const restore = await cli(['rive', 'history', 'restore', '--entry', entry, '--field', '动画', '--item', 'spin', '--snapshot', hist.data.history[0].id]);
    assert.equal(restore.data.status, 'ok');

    const st = await cli(['rive', 'style', 'add', '--entry', entry, '--field', '动画', '--item', 'spin', '--style', 'alt', '--copy-from', 'default']);
    assert.equal(st.data.status, 'ok');
    assert.ok(st.data.styles.includes('alt'));
    const sw = await cli(['rive', 'style', 'switch', '--entry', entry, '--field', '动画', '--item', 'spin', '--style', 'alt']);
    assert.equal(sw.data.activeStyle, 'alt');
    const rmStyle = await cli(['rive', 'style', 'rm', '--entry', entry, '--field', '动画', '--item', 'spin', '--style', 'alt']);
    assert.equal(rmStyle.data.status, 'ok');

    const out = join(home, 'exported.riv');
    const getOut = await cli(['rive', 'get', '--entry', entry, '--field', '动画', '--item', 'spin', '--out', out]);
    assert.equal(getOut.code, 0, getOut.err);
    assert.equal(readFileSync(out, 'utf8'), 'RIVE1');

    const list = await cli(['rive', 'list', '--entry', entry, '--field', '动画']);
    assert.equal(list.data.total, 1);
    assert.equal(list.out.includes('dataBase64'), false, '列表输出不得含 base64 本体');

    const bAdd = await cli(['blender', 'add', '--entry', entry, '--field', '模型', '--item', 'scene', '--file', glb]);
    assert.equal(bAdd.code, 0, bAdd.err);
    const bGet = await cli(['blender', 'get', '--entry', entry, '--field', '模型', '--item', 'scene']);
    assert.equal(bGet.data.meta.filename, 'scene.glb');

    const rm = await cli(['rive', 'rm', '--entry', entry, '--field', '动画', '--item', 'spin']);
    assert.equal(rm.data.status, 'ok');
    assert.ok(rm.out.includes('spin'));
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});
