import assert from 'node:assert/strict';
import { test } from 'node:test';
import { useTempHome } from '../helpers.mjs';

await useTempHome();

const { decryptValue, deriveKey, encryptValue, isCipherBlob, keyId, maskValue, newKey } = await import('../../src/core/crypto.ts');
const { resolveVaultKey, vaultStatus } = await import('../../src/core/vault.ts');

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
