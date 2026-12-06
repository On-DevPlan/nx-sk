import assert from 'node:assert/strict';
import { test } from 'node:test';
import { useTempHome } from '../helpers.mjs';

await useTempHome();

const { decryptValue, deriveKey, encryptValue, isCipherBlob, keyId, maskValue, newKey } = await import('../../src/core/crypto.ts');
const { resolveVaultKey, vaultStatus } = await import('../../src/core/vault.ts');
const { completeness, displaySensitive, dumpTemplate, formatValue, serializeEntry } = await import('../../src/core/render.ts');
const { findTemplate, groupFields, instantiateTemplate, isSensitiveField } = await import('../../src/core/fields.ts');
const { normalizeDefTree } = await import('../../src/shared/defTree.ts');

// 运行时只认结构树：instantiateTemplate 产出的是作者态（group + keys），
// 这里先归一次，模拟落库前/读库后的形状。
const asTree = (t) => ({ ...t, fields: normalizeDefTree(t.fields) });
const SEC = asTree(instantiateTemplate('secret', { id: 'secret', title: '密钥' }));
const JOB = asTree(instantiateTemplate('job', { id: 'job', title: '求职' }));

test('加密往返：明文不出现在密文里，解密拿回原值', () => {
  const key = newKey();
  const blob = encryptValue(key, 'sk-1234567890abcdef');
  assert.ok(isCipherBlob(blob));
  assert.equal(JSON.stringify(blob).includes('sk-1234'), false, '密文对象里不能出现明文片段');
  assert.equal(decryptValue(key, blob), 'sk-1234567890abcdef');
});

test('同一个明文两次加密得到不同的密文（每次独立 IV）', () => {
  const key = newKey();
  assert.notEqual(encryptValue(key, 'same').ct, encryptValue(key, 'same').ct);
});

test('密钥不一致时给 BLOCKED（带指纹），而不是解出乱码', () => {
  const a = newKey();
  const b = newKey();
  assert.notEqual(keyId(a), keyId(b));
  const blob = encryptValue(a, 'top-secret');
  assert.throws(() => decryptValue(b, blob), (e) => e.code === 'BLOCKED' && /密钥不一致/.test(e.message));
});

test('密文被篡改（GCM 认证失败）也报 BLOCKED', () => {
  const key = newKey();
  const blob = encryptValue(key, 'top-secret');
  const tampered = { ...blob, ct: Buffer.from('nope').toString('base64') };
  assert.throws(() => decryptValue(key, tampered), (e) => e.code === 'BLOCKED');
});

test('deriveKey：同口令同盐同结果，换盐即换密钥', () => {
  const k1 = deriveKey('pw', Buffer.from('salt-1234567890').toString('base64'));
  const k2 = deriveKey('pw', Buffer.from('salt-1234567890').toString('base64'));
  const k3 = deriveKey('pw', Buffer.from('another-salt-99').toString('base64'));
  assert.equal(k1.toString('hex'), k2.toString('hex'));
  assert.notEqual(k1.toString('hex'), k3.toString('hex'));
  assert.equal(k1.length, 32);
});

test('maskValue：短值全打码，长值只露首尾', () => {
  assert.equal(maskValue(''), '');
  assert.equal(maskValue('12345'), '*****');
  assert.equal(maskValue('sk-1234567890abcdef'), 'sk-1******cdef');
  assert.ok(!maskValue('sk-1234567890abcdef').includes('234567890ab'), '中间段不能泄漏');
});

test('密钥来源：默认走本机密钥文件，首次解析时自动生成', async () => {
  const st = await vaultStatus();
  assert.equal(st.source, 'keyfile');
  assert.equal(st.saltExists, false);
  const before = await vaultStatus();
  assert.ok(before.note.length > 0);

  const { key, keyFile } = await resolveVaultKey();
  assert.equal(key.length, 32);
  assert.ok(keyFile);
  const fsp = await import('node:fs/promises');
  const raw = (await fsp.readFile(keyFile, 'utf8')).trim();
  assert.equal(Buffer.from(raw, 'base64').length, 32, '密钥文件里只有 base64 的随机密钥，没有口令');
});

test('密钥来源：设了 NX_SK_PASSPHRASE 就走口令派生，且落盐不落口令', async () => {
  process.env.NX_SK_PASSPHRASE = 'correct horse battery staple';
  try {
    const st = await vaultStatus();
    assert.equal(st.source, 'env');
    const { key, saltFile } = await resolveVaultKey();
    const fsp = await import('node:fs/promises');
    const salt = (await fsp.readFile(saltFile, 'utf8')).trim();
    assert.ok(salt.length > 0);
    assert.equal(salt.includes('correct horse'), false, '盐文件里不能有口令');
    assert.equal(key.toString('base64').includes('correct horse'), false);
  } finally {
    delete process.env.NX_SK_PASSPHRASE;
  }
});

test('completeness：给出已填数与未填字段清单', () => {
  const entry = { values: { name: '张三', phone: '13800000000', gender: '' } };
  const c = completeness(JOB, entry);
  assert.equal(c.filled, 2);
  // optional/avoid 字段不计入分母，组字段（容器）与 ext（系统字段）也不计入：
  // 计入数 + 排除数 = 有值的**普通**字段总数
  // optional/avoid 字段不计入分母，容器行与 ext（系统字段）也不计入：
  // 计入数 + 排除数 = 有值的**普通**字段总数
  assert.equal(c.total + c.excluded.length, JOB.fields.filter((f) => f.type !== 'container' && f.type !== 'ext').length);
  assert.ok(c.missing.some((m) => m.key === 'gender'));
  assert.deepEqual(c.missing.map((m) => m.key).includes('name'), false);
});

test('serializeEntry：密钥列表里的值默认原文，--mask 才打码', () => {
  const entry = {
    id: 'e_1', template: 'secret', title: 'OpenAI 主号', tags: [],
    values: { keys: [{ name: 'OpenAI', value: 'sk-1234567890abcdef' }] },
    createdAt: null, updatedAt: null,
  };
  const plain = serializeEntry(SEC, entry);
  assert.equal(plain.values.keys[0].value, 'sk-1234567890abcdef', '本机单人工具：默认不拦自己');
  assert.equal(serializeEntry(SEC, entry, { mask: true }).values.keys[0].value, 'sk-1******cdef');
});

test('displaySensitive：默认原文；打码要显式要', () => {
  const key = newKey();
  const blob = encryptValue(key, 'sk-live-abcdefghijklmn');
  const decrypt = (b) => decryptValue(key, b);

  assert.equal(displaySensitive(blob, { decrypt }), 'sk-live-abcdefghijklmn', '默认原文');
  assert.equal(displaySensitive(blob, { decrypt, mask: true }), 'sk-l******klmn', '要打码就显式传 mask');
  assert.equal(displaySensitive(blob, {}), '[需要密钥才能解密]', '没注入 decrypt 时不可能凭空得到明文');
  assert.equal(displaySensitive(blob, { mask: true }), '[已加密]');
  assert.equal(displaySensitive(blob, { decrypt: () => { throw new Error('wrong key'); } }), '[无法解密：密钥或密文与写入时不一致]');
  assert.equal(displaySensitive(null, { decrypt }), null);
});

test('serializeEntry：密钥列表的密文经 decrypt 后默认出明文', () => {
  const key = newKey();
  const entry = { id: 'e_2', template: 'secret', title: 'x', tags: [], values: { keys: [{ name: 'k', value: encryptValue(key, 'sk-live-abcdefghijklmn') }] } };
  const decrypt = (b) => decryptValue(key, b);
  assert.equal(serializeEntry(SEC, entry, { decrypt }).values.keys[0].value, 'sk-live-abcdefghijklmn');
  assert.equal(serializeEntry(SEC, entry, { decrypt, mask: true }).values.keys[0].value, 'sk-l******klmn');
  assert.equal(serializeEntry(SEC, entry).values.keys[0].value, '[需要密钥才能解密]');
});

test('formatValue：bool / tags / 空值 的人读形态一致', () => {
  assert.equal(formatValue(true, { type: 'bool' }), '是');
  assert.equal(formatValue(false, { type: 'bool' }), '否');
  assert.equal(formatValue(['北京', '上海'], { type: 'tags' }), '北京、上海');
  assert.equal(formatValue('', { type: 'text' }), '');
  assert.equal(formatValue(null, { type: 'text' }), '');
});

test('dumpTemplate：密钥列表子列带 sensitive 标记，值默认原文、mask 时打码', () => {
  const entry = { id: 'e_9', template: 'secret', title: 'x', tags: [], values: { keys: [{ name: 'k', value: 'sk-abcdefghijklmnop' }] } };
  const d = dumpTemplate(SEC, [entry]);
  assert.equal(d.template.id, 'secret');
  assert.equal(d.fields.find((f) => f.key === 'keys').fields.find((f) => f.key === 'value').sensitive, true);
  assert.equal(d.entries[0].values.keys[0].value, 'sk-abcdefghijklmnop');
  const m = dumpTemplate(SEC, [entry], { mask: true });
  assert.equal(m.entries[0].values.keys[0].value.includes('abcdefghij'), false);
  assert.equal(d.count, 1);
});

test('isSensitiveField：显式 sensitive 与 secret 类型都算密文', () => {
  assert.equal(isSensitiveField(SEC, 'keys'), false, 'entrylist 容器本身不是密文，密文在子列');
  assert.equal(isSensitiveField({ fields: SEC.fields.find((f) => f.key === 'keys').fields.map((f) => ({ ...f, sensitive: undefined })) }, 'value'), false);
  assert.equal(isSensitiveField(JOB, 'name'), false);
});

test('findTemplate：id 与标题都能定位，未命中返回 null', () => {
  const store = { templates: [JOB, SEC] };
  assert.equal(findTemplate(store, 'job').id, 'job');
  assert.equal(findTemplate(store, '求职').id, 'job');
  assert.equal(findTemplate(store, '不存在'), null);
});

test('groupFields：按结构树产出容器，容器行不算成员，不丢字段', () => {
  const groups = groupFields(JOB.fields);
  const total = groups.reduce((n, g) => n + g.fields.length, 0);
  const leaves = JOB.fields.filter((f) => f.type !== 'container').length;
  // 容器是**可选的** UI 容器：普通字段要么归一个容器，要么平铺在正文里（不丢字段）。
  const inGroup = new Set(groups.flatMap((g) => g.fields.map((f) => f.key)));
  const loose = JOB.fields.filter((f) => f.type !== 'container' && !inGroup.has(f.key));
  assert.equal(total + loose.length, leaves, '每个普通字段要么归一个容器，要么平铺');
  assert.deepEqual(loose.map((f) => f.key), ['source'], '只有原始资料袋是平铺的（它不占容器）');
  assert.equal(groups[0].id, 'basic');
});

test('密钥模板是普通条目模板：一个密钥列表字段，子列值加密', () => {
  const keys = SEC.fields.find((f) => f.key === 'keys');
  assert.ok(keys, '密钥模板必须有 keys 字段');
  assert.equal(keys.type, 'entrylist', '密钥列表本质是普通的 entrylist 字段');
  assert.equal(keys.fields.find((f) => f.key === 'value').sensitive, true, '值列加密');
  assert.equal(SEC.titleField, null, '键名是行里的 name 列，不从条目名推导');
  assert.equal(SEC.titleLabel, '条目名');
  assert.equal('kv' in SEC, false, '模板对象里不再有 kv 特例字段');
});

// —— 结构不变量（servers 条目模板事故回归）——
// v13：结构树是唯一真相（kind/parent/sort），归一由 normalizeDefTree 一家收口。
test('normalizeDefTree：没有容器的字段保持根级（不合成根容器）', () => {
  const out = normalizeDefTree([
    { key: 'host', label: '公网IP' },
    { key: 'note', label: '备注' },
  ]);
  assert.deepEqual(out.map((f) => f.key), ['host', 'note'], '不该凭空多出一个容器行');
  assert.equal(out.filter((f) => f.kind === 'container').length, 0);
  assert.deepEqual(out.map((f) => f.parent), [null, null], '没有容器时字段挂在根上');
  // 幂等：再跑一遍不产生变化
  assert.deepEqual(normalizeDefTree(out), out);
});

test('normalizeDefTree：旧形状 group + keys 折成容器行，归属写在孩子的 parent 上', () => {
  const out = normalizeDefTree([
    { key: 'basic', label: '基本信息', type: 'group', keys: ['host', 'note'] },
    { key: 'host', label: '公网IP', type: 'text' },
    { key: 'note', label: '备注', type: 'text' },
  ]);
  const basic = out.find((f) => f.key === 'basic');
  assert.equal(basic.kind, 'container', '旧组字段折成容器行');
  assert.equal('keys' in basic, false, '容器不再存 keys（归属在孩子的 parent 上）');
  assert.equal(out.find((f) => f.key === 'host').parent, 'basic');
  assert.equal(out.find((f) => f.key === 'note').parent, 'basic');
  assert.deepEqual(normalizeDefTree(out), out, '归一必须幂等');
});

test('normalizeDefTree：不存在/自己的成员被剪掉，重复归属先到先得', () => {
  const out = normalizeDefTree([
    { key: 'a', type: 'group', keys: ['x', 'a', 'ghost'] },
    { key: 'b', type: 'group', keys: ['x'] },
    { key: 'x', type: 'text' },
  ]);
  assert.equal(out.find((f) => f.key === 'x').parent, 'a', '重复归属只留首个');
  assert.equal(out.find((f) => f.key === 'a').parent, null, '容器不能拿自己当父');
  assert.equal(out.some((f) => f.key === 'ghost'), false, '不存在的成员被剪掉');
  assert.deepEqual(
    out.filter((f) => f.parent === 'b').map((f) => f.key),
    [],
    '同一个字段只归一个容器',
  );
});

test('normalizeTemplate 收口自愈：老形状（groups + field.group）读一次就折成组字段', async () => {
  const { normalize } = await import('../../src/core/store.ts');
  const store = normalize({
    version: 3,
    templates: [{
      id: 'servers', title: '服务器', groups: [{ id: 'basic', title: '基本信息' }],
      fields: [{ key: 'host', label: '公网IP', type: 'text', group: 'basic' }],
    }],
    entries: [],
  });
  const sec = store.templates.find((s) => s.id === 'servers');
  // v13：组折成**容器行**（kind='container'），归属写在孩子的 parent 上
  const containers = sec.fields.filter((f) => f.kind === 'container').map((f) => f.key);
  assert.ok(containers.includes('basic'), JSON.stringify(containers));
  assert.ok(!('groups' in sec), '存储里不再有 groups');
  const host = sec.fields.find((f) => f.key === 'host');
  assert.equal(host.parent, 'basic', '字段的归属是它自己的 parent');
  assert.ok(!('keys' in sec.fields.find((f) => f.key === 'basic')), '容器不再存 keys');
  // 自带的「原始资料」袋也一并补齐（它不占组）
  assert.ok(sec.fields.some((f) => f.type === 'source' && f.key === 'source'));
  assert.ok(!sec.fields.some((f) => f.key === 'sourceGroup'), '袋子不占组：不该有 sourceGroup 容器');
});

