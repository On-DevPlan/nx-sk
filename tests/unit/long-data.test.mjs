// 任务 #180 / #181：内置长数据区 field_data_long + html-hub 紧凑字段值（long-data 链接）契约。
//
// 粒度（任务 #181 反馈第 2 轮）：**一张入口卡片（一个演示 / 展示入口页）= 一条 long-data**，
// 链接挂在演示上（demo.data），payload 装该演示下全部风格的 slots + 历史。
//
// 钉住：
//   ① 定位符 long-data:<id> 的解析 / 规范化；
//   ② html-hub 字段 JSON 只留卡片 / 风格元数据 + 演示级 data 链接（slots / history 进 field_data_long），
//      一个演示一条 long-data，field_data_id = 该字段值行；
//   ③ 列表只读 ext 元信息（各风格 sizes / historyCount）、按 field_data_id 分页；get 才带 value；
//   ④ html-hub get 按链接 hydrate（--all-styles 读整张卡片）；字段历史存完整快照，恢复能还原源码；
//   ⑤ v17 迁移把存量 html-hub 大值搬进 long-data 并保持可读；
//   ⑥ 纯紧凑回写不覆盖原长记录；删风格只改 payload、删演示删那一行；
//   ⑦ v17 第一版（按风格分片）的存量在写入时折叠成卡片级一条，不丢内容；
//   ⑧ 任务 #182：丢了 data 链接的演示按 ext.name 认领归属下同名的卡片级长记录（v18 修复迁移），
//      写前版本闸拒绝比程序新的库被旧形状回写。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { useTempHome } from '../helpers.mjs';

await useTempHome('nx-sk-longdata-');

const sharedLong = await import('../../src/shared/long-data.ts');
const { openRaw } = await import('../../src/core/db/driver.ts');
const { migrate, schemaVersion, setMeta } = await import('../../src/core/db/migrator.ts');
const { CURRENT_SCHEMA_VERSION } = await import('../../src/core/db/version.ts');
const { readStore, writeStore } = await import('../../src/core/db/repo.ts');
const { fieldDataId, entryFieldId } = await import('../../src/core/db/identity.ts');
const {
  findLongData, findLongDataMeta, getLongData, listLongData, saveLongData,
} = await import('../../src/core/long-data.ts');
const { compactHtmlHubValue, hydrateHtmlHubDoc } = await import('../../src/core/hub-long.ts');
const { addEntry, addEntryField, getEntry, listEntries, restoreFieldVersion } = await import('../../src/modules/entries/service.ts');
const htmlHub = await import('../../src/modules/html-hub/service.ts');
const longData = await import('../../src/modules/long-data/service.ts');

test('定位符：long-data:<id> / nx-sk://long-data/<id> / 裸 id 归一；脏输入返回 null', () => {
  assert.equal(sharedLong.parseLongDataRef('long-data:ld_abc'), 'ld_abc');
  assert.equal(sharedLong.parseLongDataRef('long-data: ld_abc'), 'ld_abc');
  assert.equal(sharedLong.parseLongDataRef('nx-sk://long-data/ld_abc'), 'ld_abc');
  assert.equal(sharedLong.parseLongDataRef('ld_abc'), 'ld_abc');
  assert.equal(sharedLong.normalizeLongDataRef('long-data: ld_abc'), 'long-data:ld_abc');
  for (const bad of [null, undefined, '', 'long-data:', 'long-data:a/b', 'http://x', '..', 'long-data:../x']) {
    assert.equal(sharedLong.parseLongDataRef(bad), null, JSON.stringify(bad));
  }
});

test('long-data CRUD：put / get（value vs meta-only）/ list 分页 / rm', async () => {
  const svc = longData;
  const dry = svc.putLongDataAction({ value: 'abc', ext: { kind: 'demo' }, 'dry-run': true });
  assert.equal(dry.status, 'skipped');
  const put = svc.putLongDataAction({ value: 'x'.repeat(5000), 'field-data-id': 'd_owner', ext: { kind: 'demo', n: 1 } });
  assert.equal(put.status, 'ok');
  assert.match(put.ref, /^long-data:ld_/);
  assert.equal(put.bytes, 5000);
  const got = svc.getLongDataAction({ ref: put.ref }) ;
  assert.equal(got.value.length, 5000);
  const metaOnly = svc.getLongDataAction({ ref: put.ref, 'meta-only': true });
  assert.equal(metaOnly.value, '');
  assert.equal(metaOnly.ext.kind, 'demo');
  // 再写两条同一 owner 的，验证分页与默认不带 value
  const b = svc.putLongDataAction({ value: 'bbb', 'field-data-id': 'd_owner' });
  const c = svc.putLongDataAction({ value: 'ccc', 'field-data-id': 'd_owner' });
  const page1 = svc.listLongDataAction({ 'field-data-id': 'd_owner', limit: 2, offset: 0 });
  assert.equal(page1.total, 3);
  assert.equal(page1.count, 2);
  assert.equal(page1.hasMore, true);
  assert.equal('value' in page1.items[0], false, '默认列表不取 value');
  const page2 = svc.listLongDataAction({ 'field-data-id': 'd_owner', limit: 2, offset: 2 });
  assert.equal(page2.count, 1);
  assert.equal(page2.hasMore, false);
  const withVal = svc.listLongDataAction({ 'field-data-id': 'd_owner', 'include-value': true });
  assert.ok(withVal.items.some((x) => x.value === 'bbb'));
  // 按 id 批量/单取 + rm 幂等报错
  assert.equal(findLongData(put.id).id, put.id);
  assert.equal(findLongDataMeta(put.ref).bytes, 5000);
  const dryRm = svc.removeLongDataAction({ ref: put.ref, 'dry-run': true });
  assert.equal(dryRm.dryRun, true);
  assert.ok(findLongData(put.id) !== null);
  assert.equal(svc.removeLongDataAction({ ref: put.ref }).status, 'ok');
  assert.equal(findLongData(put.id), null);
  assert.throws(() => svc.removeLongDataAction({ ref: put.ref }), /不存在/);
  assert.equal(c.id !== b.id, true);
});

test('html-hub 字段 JSON 只留卡片/风格元数据 + 演示级 data 链接；一个演示一条 long-data；get 按链接 hydrate', async () => {
  const entry = await addEntry({ title: '长数据原型', desc: 'html-hub 分片存储测试' });
  await addEntryField(entry.id, { name: '原型库', type: 'html-hub' });
  const field = { entry: entry.id, field: '原型库' };
  const bigHtml = `<div class="hero">${'A'.repeat(8000)}</div>`;
  await htmlHub.addDemo({ ...field, demo: 'login', style: 'minimal', 'code-html': bigHtml, 'code-css': '.x{color:red}' });
  await htmlHub.putSlots({ ...field, demo: 'login', style: 'minimal', 'code-html': `<div>${'B'.repeat(8000)}</div>` });
  await htmlHub.addStyle({ ...field, demo: 'login', style: 'dark', 'copy-from': 'minimal' });

  // ① 原始字段值很小、只有卡片级链接；风格不再带 data 链接
  const rawEntry = await getEntry(entry.id);
  const rawText = JSON.stringify(rawEntry.values);
  assert.ok(rawText.length < 2500, `字段值应保持紧凑，实际 ${rawText.length} 字符`);
  assert.equal(rawText.includes('BBBB'), false, '字段 JSON 不应含源码正文');
  const rawDoc = Object.values(rawEntry.values).find((v) => v?.schema === 'nx-sk/html-hub@1');
  const rawDemo = rawDoc.demos[0];
  assert.match(rawDemo.data, /^long-data:ld_/);
  assert.match(rawDemo.sig, /^[0-9a-f]{12}$/);
  const styles = rawDemo.styles;
  assert.equal(styles.length, 2);
  assert.equal(styles[0].data, undefined, '风格不再持有 long-data 链接');
  assert.equal(styles[0].slots.html, '');
  assert.equal(styles[0].history.length, 0);
  assert.equal(styles[0].historyCount, 1, 'put 把改动前推入历史（add 时为空历史，push 一版）');

  // ② long-data 一条（一个演示一条），归属 field_data_id 正确；ext 是卡片语义 + 各风格元信息
  const fieldKey = Object.keys(rawEntry.values).find((k) => rawEntry.values[k]?.schema === 'nx-sk/html-hub@1');
  const owner = fieldDataId(entryFieldId(entry.id, fieldKey));
  const rows = listLongData({ fieldDataId: owner }, undefined);
  assert.equal(rows.total, 1, '一个演示一条 long-data（两个风格装在同一条里）');
  assert.equal(rows.items[0].fieldDataId, owner);
  const meta = rows.items[0];
  assert.equal(meta.ref, rawDemo.data);
  assert.equal(meta.ext.kind, 'html-hub/demo');
  assert.equal(meta.ext.name, 'login');
  assert.equal(meta.ext.styleCount, 2);
  const extStyles = meta.ext.styles;
  const extMinimal = extStyles.find((s) => s.name === 'minimal');
  const extDark = extStyles.find((s) => s.name === 'dark');
  assert.equal(extMinimal.historyCount, 1);
  assert.ok(extMinimal.sizes.html > 1000);
  assert.equal(extDark.historyCount, 0);
  assert.ok(extDark.sizes.html > 1000, 'copy-from 的风格内容也在同一条 payload 里');
  // get 才带内容：一条 payload 装全部风格的 slots + history
  const rec = getLongData(meta.ref);
  const payload = JSON.parse(rec.value);
  assert.equal(payload.styles.length, 2);
  const pMinimal = payload.styles.find((s) => s.name === 'minimal');
  const pDark = payload.styles.find((s) => s.name === 'dark');
  assert.ok(pMinimal.slots.html.includes('BBBB'));
  assert.equal(pMinimal.history.length, 1);
  assert.equal(pMinimal.history[0].slots.html, bigHtml, '历史快照是 put 之前的版本');
  assert.ok(pDark.slots.html.includes('BBBB'));

  // ③ html-hub get 按链接 hydrate；--all-styles 一次读整张卡片；列表简报读 ext
  const got = await htmlHub.getHub({ ...field, demo: 'login', style: 'minimal' });
  assert.match(got.slots.html, /BBBB/);
  assert.equal(got.history.length, 1);
  assert.equal(got.snapshots.length, 1);
  assert.equal(got.demo.longData, rawDemo.data, '演示简报带 long-data 定位');
  const wholeCard = (await htmlHub.getHub({ ...field, demo: 'login', 'all-styles': true }));
  assert.equal(wholeCard.styles.length, 2);
  assert.deepEqual(wholeCard.styles.map((s) => s.name).sort(), ['dark', 'minimal']);
  const cardMinimal = wholeCard.styles.find((s) => s.name === 'minimal');
  const cardDark = wholeCard.styles.find((s) => s.name === 'dark');
  assert.ok(cardMinimal.slots.html.includes('BBBB'));
  assert.equal(cardMinimal.snapshots.length, 1);
  assert.ok(cardDark.slots.html.includes('BBBB'));
  assert.equal(cardDark.active, true, 'copy-from 新增的风格成为当前风格');
  assert.equal(cardMinimal.active, false);
  const list = await htmlHub.listDemos({ ...field });
  assert.equal(list.demos[0].styles[0].historyCount, 1);
  assert.ok(list.demos[0].styles[0].sizes.html > 1000, '列表从 long-data ext 读大小，不读 value');

  // ④ 列表接口（entry list）也保持小
  const listed = await listEntries({ q: '长数据原型' });
  const listText = JSON.stringify(listed.entries);
  assert.equal(listText.includes('BBBB'), false, '条目列表不应带大字段正文');
  assert.ok(listText.length < 4000);

  // ⑤ 第二个演示 = 第二条 long-data；删风格只改 payload、删演示删它那一行
  await htmlHub.addDemo({ ...field, demo: 'pricing', style: 'minimal', 'code-html': '<section>¥9</section>' });
  assert.equal(listLongData({ fieldDataId: owner }).total, 2, '两个演示两条 long-data');
  assert.equal((await htmlHub.rmStyle({ ...field, demo: 'login', style: 'dark' })).status, 'ok');
  const afterRmStyle = listLongData({ fieldDataId: owner });
  assert.equal(afterRmStyle.total, 2, '删风格不删行（卡片还在）');
  const loginRow = afterRmStyle.items.find((x) => x.ref === rawDemo.data);
  assert.equal(loginRow.ext.styleCount, 1);
  const afterRmPayload = JSON.parse(getLongData(rawDemo.data).value);
  assert.deepEqual(afterRmPayload.styles.map((s) => s.name), ['minimal'], '被删的风格从 payload 里去掉');
  assert.ok(afterRmPayload.styles[0].slots.html.includes('BBBB'));
  assert.equal((await htmlHub.rmDemo({ ...field, demo: 'login' })).status, 'ok');
  assert.equal(listLongData({ fieldDataId: owner }).total, 1, '删演示清掉它那条 long-data');
  assert.equal(findLongData(rawDemo.data), null);
});

test('字段历史（v17）：hub 版本存完整快照，恢复能把源码还原到 long-data', async () => {
  const entry = await addEntry({ title: '历史还原', desc: 'html-hub 字段历史测试' });
  await addEntryField(entry.id, { name: '原型库', type: 'html-hub' });
  const field = { entry: entry.id, field: '原型库' };
  await htmlHub.addDemo({ ...field, demo: 'btn', style: 'minimal', 'code-html': '<button>A</button>' });
  await htmlHub.putSlots({ ...field, demo: 'btn', style: 'minimal', 'code-html': '<button>B</button>' });
  const hist = await import('../../src/modules/entries/history.ts');
  const h = await hist.getFieldHistory(entry.id, '原型库');
  assert.ok(h.items.length >= 2, `应有 >=2 个字段历史版本，实际 ${h.items.length}`);
  // 历史快照里存的是完整文档（含 slots），不是只有链接
  const top = h.items[0];
  assert.ok(JSON.stringify(top.value).includes('button'), '历史版本应含完整源码');
  // 找到当前槽位是 A 的那一版并恢复（v2 的 history 里也会带 A 快照，要看 slots 本身）
  const target = h.items.find((it) => it.value?.demos?.[0]?.styles?.[0]?.slots?.html === '<button>A</button>');
  assert.ok(target, '应能找到 A 版本');
  const restored = await restoreFieldVersion(entry.id, '原型库', { rev: target.rev });
  assert.equal(restored.status, 'ok');
  const got = await htmlHub.getHub({ ...field, demo: 'btn', style: 'minimal' });
  assert.ok(got.slots.html.includes('<button>A</button>'), '恢复后应读回旧源码');
  // 原始字段值仍是紧凑链接
  const raw = await getEntry(entry.id);
  const rawText = JSON.stringify(raw.values);
  assert.ok(rawText.length < 1500);
  assert.equal(rawText.includes('<button>'), false);
});

test('v17 迁移：存量 v16 的大 html-hub 值搬进 field_data_long（一个演示一条）且可 hydrate', () => {
  const db = openRaw(':memory:');
  migrate(db, { to: 16 });
  const at = '2026-12-01T00:00:00.000Z';
  const bigHtml = `<section>${'Z'.repeat(6000)}</section>`;
  const legacyDoc = {
    v: 1, schema: 'nx-sk/html-hub@1',
    demos: [{
      id: 'd1', name: 'legacy', label: '旧演示', tags: ['old'], activeStyle: 'minimal',
      styles: [
        {
          name: 'minimal', desc: '旧风格',
          slots: { html: bigHtml, css: '.z{}', js: '' },
          history: [{ id: 'h1', at: '2026-11-01T00:00:00.000Z', slots: { html: '<p>old</p>', css: '', js: '' } }],
        },
        { name: 'dark', slots: { html: '<p>dark</p>', css: '', js: '' }, history: [] },
      ],
    }],
  };
  db.run("INSERT INTO entries (id, title, tags, created_at, updated_at, description, ext, view_mode) VALUES ('e_legacy', '旧条目', '[]', :at, :at, '', 'null', 'card')", { at });
  db.run("INSERT INTO entry_fields (id, entry_id, key, label, type, spec, fill, position, meta, kind, parent, sort) VALUES ('ef_legacy', 'e_legacy', 'f_legacy', '原型库', 'html-hub', :spec, NULL, 0, '{}', 'field', NULL, 0)", {
    spec: JSON.stringify({ key: 'f_legacy', label: '原型库', type: 'html-hub' }),
  });
  db.run("INSERT INTO field_data (id, entry_field_id, value, created_at, updated_at) VALUES ('d_legacy', 'ef_legacy', :value, :at, :at)", {
    value: JSON.stringify(legacyDoc), at,
  });

  migrate(db); // 16 → 17
  const row = db.get('SELECT value FROM field_data WHERE id = :id', { id: 'd_legacy' });
  const lite = JSON.parse(String(row.value));
  assert.ok(String(row.value).length < 1500, `迁移后字段值应很小，实际 ${String(row.value).length}`);
  assert.equal(String(row.value).includes('ZZZZ'), false);
  const liteDemo = lite.demos[0];
  assert.match(liteDemo.data, /^long-data:ld_/);
  assert.match(liteDemo.sig, /^[0-9a-f]{12}$/);
  assert.equal(liteDemo.styles[0].data, undefined, '风格不再持有 data 链接');
  assert.equal(liteDemo.styles[0].slots.html, '');
  assert.equal(liteDemo.styles[0].history.length, 0);
  assert.equal(liteDemo.styles[0].historyCount, 1);
  const rows = db.all('SELECT * FROM field_data_long');
  assert.equal(rows.length, 1, '一个演示一条 long-data');
  assert.equal(rows[0].field_data_id, 'd_legacy');
  const payload = JSON.parse(String(rows[0].value));
  assert.equal(payload.styles.length, 2);
  assert.equal(payload.styles.find((s) => s.name === 'minimal').slots.html, bigHtml);
  assert.equal(payload.styles.find((s) => s.name === 'minimal').history.length, 1);
  assert.equal(payload.styles.find((s) => s.name === 'dark').slots.html, '<p>dark</p>');
  const hydrated = hydrateHtmlHubDoc(lite, db);
  assert.equal(hydrated.demos[0].styles[0].slots.html, bigHtml);
  assert.equal(hydrated.demos[0].styles[0].history.length, 1);
  assert.equal(hydrated.demos[0].styles[1].slots.html, '<p>dark</p>');
  // 再跑一次 apply 幂等（不新增 long 行、不丢内容）
  migrate(db, { from: 17, to: 17 });
  assert.equal(db.all('SELECT * FROM field_data_long').length, 1);
  db.close();
});

test('compactHtmlHubValue：只有 data 链接的紧凑演示不被空 slots 覆盖（保留原长记录，只同步元信息）', () => {
  const db = openRaw(':memory:');
  migrate(db, { from: 0 });
  const owner = 'd_owner_compact';
  const ref = 'long-data:ld_compact1';
  const original = JSON.stringify({
    styles: [
      { name: 'minimal', slots: { html: '<p>原始</p>', css: '', js: '' }, history: [{ id: 'h1', at: '2026-01-01T00:00:00.000Z', slots: { html: '<p>旧</p>', css: '', js: '' } }] },
      { name: 'dark', slots: { html: '<p>深色</p>', css: '', js: '' }, history: [] },
    ],
  });
  saveLongData({
    id: sharedLong.parseLongDataRef(ref), fieldDataId: owner, value: original,
    ext: { kind: 'html-hub/demo', name: 'keep' },
  }, db);
  const stored = compactHtmlHubValue(db, {
    entryId: 'e_x', fieldKey: 'f_x', fieldDataId: owner,
    value: {
      v: 1, schema: 'nx-sk/html-hub@1',
      demos: [{
        id: 'd', name: 'keep', label: '改过的展示名', tags: [], activeStyle: 'minimal',
        data: ref, sig: 'abc',
        styles: [
          { name: 'minimal', slots: { html: '', css: '', js: '' }, history: [], historyCount: 1 },
          { name: 'dark', slots: { html: '', css: '', js: '' }, history: [] },
        ],
      }],
    },
  });
  const outDemo = stored.demos[0];
  assert.equal(outDemo.data, ref);
  assert.equal(outDemo.label, '改过的展示名');
  assert.equal(outDemo.styles[0].historyCount, 1);
  const rec = findLongData(ref, {}, db);
  assert.equal(rec.value, original, '紧凑回写不应改写长记录内容');
  assert.equal(JSON.parse(rec.value).styles[0].slots.html, '<p>原始</p>');
  assert.equal(rec.ext.label, '改过的展示名', 'ext 元信息同步');
  db.close();
});

test('v17 第一版存量（按风格分片、style.data 链接）：写入时折叠成卡片级一条，内容不丢', () => {
  const db = openRaw(':memory:');
  migrate(db, { from: 0 });
  const owner = 'd_owner_legacy';
  saveLongData({ id: 'ld_old_min', fieldDataId: owner, value: JSON.stringify({ slots: { html: '<p>旧版 minimal</p>', css: '.a{}', js: '' }, history: [{ id: 'h1', at: '2026-01-01T00:00:00.000Z', slots: { html: '<p>更旧</p>', css: '', js: '' } }] }), ext: { kind: 'html-hub/style', name: 'minimal' } }, db);
  saveLongData({ id: 'ld_old_dark', fieldDataId: owner, value: JSON.stringify({ slots: { html: '<p>旧版 dark</p>', css: '', js: '' }, history: [] }), ext: { kind: 'html-hub/style', name: 'dark' } }, db);
  const legacyLite = {
    v: 1, schema: 'nx-sk/html-hub@1',
    demos: [{
      id: 'd', name: 'legacy-card', tags: [], activeStyle: 'minimal',
      styles: [
        { name: 'minimal', slots: { html: '', css: '', js: '' }, history: [], historyCount: 1, data: 'long-data:ld_old_min', sig: 'x' },
        { name: 'dark', slots: { html: '', css: '', js: '' }, history: [], data: 'long-data:ld_old_dark', sig: 'y' },
      ],
    }],
  };
  // 旧值的读时兜底：没有演示级 data 链接时按 style.data 拼回
  const hydratedBefore = hydrateHtmlHubDoc(legacyLite, db);
  assert.equal(hydratedBefore.demos[0].styles[0].slots.html, '<p>旧版 minimal</p>');
  assert.equal(hydratedBefore.demos[0].styles[1].slots.html, '<p>旧版 dark</p>');
  // 写入时折叠：一条卡片级记录，旧的两条被清掉
  const stored = compactHtmlHubValue(db, { entryId: 'e_old', fieldKey: 'f_old', fieldDataId: owner, value: legacyLite });
  const demo = stored.demos[0];
  assert.match(demo.data, /^long-data:ld_/);
  assert.notEqual(demo.data, 'long-data:ld_old_min');
  assert.equal(demo.styles[0].data, undefined);
  const rows = db.all('SELECT * FROM field_data_long WHERE field_data_id = :o', { o: owner });
  assert.equal(rows.length, 1, '旧的两条按风格记录折叠成卡片级一条');
  const payload = JSON.parse(String(rows[0].value));
  assert.equal(payload.styles.find((s) => s.name === 'minimal').slots.html, '<p>旧版 minimal</p>');
  assert.equal(payload.styles.find((s) => s.name === 'minimal').history.length, 1);
  assert.equal(payload.styles.find((s) => s.name === 'dark').slots.html, '<p>旧版 dark</p>');
  const hydratedAfter = hydrateHtmlHubDoc(stored, db);
  assert.equal(hydratedAfter.demos[0].styles[1].slots.html, '<p>旧版 dark</p>');
  db.close();
});

test('任务 #182：丢了 data 链接的演示按 ext.name 认领归属下同名卡片级长记录（内容不丢、不被清理）', () => {
  const db = openRaw(':memory:');
  migrate(db, { from: 0 });
  const owner = 'd_owner_adopt';
  const payloadA = JSON.stringify({
    styles: [{
      name: 'minimal',
      slots: { html: '<section id="a">A 内容</section>', css: '.a{}', js: '' },
      history: [{ id: 'h_a1', at: '2026-12-01T00:00:00.000Z', slots: { html: '<section>旧 A</section>', css: '', js: '' } }],
    }],
  });
  const payloadB = JSON.stringify({
    styles: [{ name: 'default', slots: { html: '<p id="b">B 内容</p>', css: '', js: '' }, history: [] }],
  });
  saveLongData({ id: 'ld_adopt_a', fieldDataId: owner, value: payloadA, ext: { kind: 'html-hub/demo', name: 'card-a', label: '卡片 A', styleCount: 1, historyCount: 1 } }, db);
  saveLongData({ id: 'ld_adopt_b', fieldDataId: owner, value: payloadB, ext: { kind: 'html-hub/demo', name: 'card-b', label: '卡片 B', styleCount: 1, historyCount: 0 } }, db);
  // 旧形状回写：演示没有 data / sig，风格没有 historyCount，slots 为空、history 为空
  const stripped = {
    v: 1, schema: 'nx-sk/html-hub@1',
    demos: [
      { id: 'd_a', name: 'card-a', label: '卡片 A', tags: [], activeStyle: 'minimal', styles: [{ name: 'minimal', slots: { html: '', css: '', js: '' }, history: [] }] },
      { id: 'd_b', name: 'card-b', label: '卡片 B', tags: [], activeStyle: 'default', styles: [{ name: 'default', slots: { html: '', css: '', js: '' }, history: [] }] },
    ],
  };
  const stored = compactHtmlHubValue(db, { entryId: 'e_adopt', fieldKey: 'f_adopt', fieldDataId: owner, value: stripped });
  assert.equal(stored.demos[0].data, 'long-data:ld_adopt_a', '按演示名认领回原来的卡片级长记录');
  assert.equal(stored.demos[1].data, 'long-data:ld_adopt_b');
  assert.match(stored.demos[0].sig, /^[0-9a-f]{12}$/, '补回内容指纹');
  assert.equal(stored.demos[0].styles[0].historyCount, 1, '补回风格历史数');
  assert.equal(stored.demos[0].styles[0].slots.html, '', '字段值仍保持紧凑');
  const rows = db.all('SELECT * FROM field_data_long WHERE field_data_id = :o ORDER BY id', { o: owner });
  assert.equal(rows.length, 2, '认领不是重建：不删也不新增长行');
  assert.equal(String(rows[0].id), 'ld_adopt_a');
  assert.equal(String(rows[0].value), payloadA, '认领后长记录内容原样保留');
  assert.equal(JSON.parse(String(rows[0].value)).styles[0].slots.html, '<section id="a">A 内容</section>');
  assert.equal(String(rows[0].ext).includes('"label":"卡片 A"'), true);
  // 认领后的值可以按链接 hydrate 回完整内容
  const hydrated = hydrateHtmlHubDoc(stored, db);
  assert.equal(hydrated.demos[0].styles[0].slots.html, '<section id="a">A 内容</section>');
  assert.equal(hydrated.demos[0].styles[0].history.length, 1);
  assert.equal(hydrated.demos[1].styles[0].slots.html, '<p id="b">B 内容</p>');
  db.close();
});

test('v18 修复迁移：v17 后被旧形状回写的字段值按演示名认领长记录，补回 data 链接且可 hydrate', () => {
  const db = openRaw(':memory:');
  migrate(db, { to: 17 });
  const at = '2026-12-26T14:00:35.000Z';
  const payload = JSON.stringify({
    styles: [{ name: 'minimal', slots: { html: '<div id="heal">救回来的内容</div>', css: '', js: '' }, history: [{ id: 'h1', at: '2026-12-26T13:00:00.000Z', slots: { html: '<div>更早</div>', css: '', js: '' } }] }],
  });
  db.run("INSERT INTO entries (id, title, tags, created_at, updated_at, description, ext, view_mode) VALUES ('e_heal', '被回写的条目', '[]', :at, :at, '', 'null', 'card')", { at });
  db.run("INSERT INTO entry_fields (id, entry_id, key, label, type, spec, fill, position, meta, kind, parent, sort) VALUES ('ef_heal', 'e_heal', 'f_heal', '原型库', 'html-hub', :spec, NULL, 0, '{}', 'field', NULL, 0)", {
    spec: JSON.stringify({ key: 'f_heal', label: '原型库', type: 'html-hub' }),
  });
  const strippedDoc = {
    v: 1, schema: 'nx-sk/html-hub@1', title: '', summary: '',
    demos: [{
      id: 'd_heal', name: 'card-heal', tags: [], activeStyle: 'minimal',
      styles: [{ name: 'minimal', slots: { html: '', css: '', js: '' }, history: [] }],
    }],
  };
  db.run("INSERT INTO field_data (id, entry_field_id, value, created_at, updated_at) VALUES ('d_heal_owner', 'ef_heal', :value, :at, :at)", {
    value: JSON.stringify(strippedDoc), at,
  });
  db.run("INSERT INTO field_data_long (id, field_data_id, value, ext, created_at, updated_at) VALUES ('ld_heal_card', 'd_heal_owner', :value, :ext, :at, :at)", {
    value: payload,
    ext: JSON.stringify({ kind: 'html-hub/demo', name: 'card-heal', label: '救回来的卡片', styleCount: 1, historyCount: 1 }),
    at,
  });
  assert.equal(schemaVersion(db), 17);
  const applied = migrate(db); // 17 → 18（数据修复）→ 19（view_mode 放宽 CHECK）→ 20（namespace）→ 21（命名空间多成员）
  assert.deepEqual(applied, [18, 19, 20, 21]);
  const row = db.get('SELECT value FROM field_data WHERE id = :id', { id: 'd_heal_owner' });
  const healed = JSON.parse(String(row.value));
  const demo = healed.demos[0];
  assert.equal(demo.data, 'long-data:ld_heal_card', 'v18 把演示与同名卡片级长记录重新连上');
  assert.match(demo.sig, /^[0-9a-f]{12}$/);
  assert.equal(demo.styles[0].historyCount, 1);
  assert.equal(demo.styles[0].slots.html, '', '字段值保持紧凑');
  const longRows = db.all('SELECT * FROM field_data_long');
  assert.equal(longRows.length, 1, '不新建空行、不删原行');
  assert.equal(String(longRows[0].id), 'ld_heal_card');
  assert.equal(String(longRows[0].value), payload);
  const hydrated = hydrateHtmlHubDoc(healed, db);
  assert.equal(hydrated.demos[0].styles[0].slots.html, '<div id="heal">救回来的内容</div>');
  assert.equal(hydrated.demos[0].styles[0].history.length, 1);
  // 再跑一次迁移是空转：已到当前版本，字段值已带链接、长记录内容不变
  assert.equal(schemaVersion(db), CURRENT_SCHEMA_VERSION);
  assert.deepEqual(migrate(db), []);
  assert.equal(String(db.get('SELECT value FROM field_data_long').value), payload);
  db.close();
});

test('写前版本闸：库比程序新（schema_version > 当前）时 writeStore 直接拒绝，不做任何写入', () => {
  const db = openRaw(':memory:');
  migrate(db, { from: 0 });
  const before = readStore(db);
  setMeta(db, 'schema_version', String(schemaVersion(db) + 1));
  assert.throws(
    () => writeStore(db, before.raw, { expectedRev: before.rev }),
    /存储版本.*比当前程序支持的.*新/,
    '旧进程不能向更新版本的库写入',
  );
  assert.equal(readStore(db).rev, before.rev, '被拒的写入不应改 rev');
  db.close();
});
