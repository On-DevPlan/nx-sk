// v15 安全回归：模板删除后，敏感字段仍然「落盘即密文、读侧可解」。
//
// 旧凭证测试依赖 secret 模板；这里改为在条目里直接加一个 secret 块，
// 钉住三件事：原文不进库、getEntry 默认解出原文、mask 时打码。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { useTempHome } from '../helpers.mjs';

await useTempHome();

const service = await import('../../src/modules/entries/service.ts');
const { loadStore } = await import('../../src/core/store.ts');

test('条目里的 secret 块：原文不落库，读侧默认解密、mask 打码', async () => {
  const entry = await service.addEntry({ title: '凭据条目' });
  const added = await service.addEntryBlock(entry.id, {
    key: 'token', type: 'secret', label: '令牌', value: 'sk-1234567890abcdef',
  });
  // v16：字段 key 由系统生成（哈希）；测试用返回值里的 key 读值。
  const tokenKey = added.added.key;

  // 库里的原始值必须是密文 envelope，不能包含明文片段。
  const store = await loadStore();
  const raw = store.entries.find((e) => e.id === entry.id)?.values[tokenKey];
  assert.ok(raw && typeof raw === 'object', '敏感值应以密文对象落盘');
  assert.equal(JSON.stringify(raw).includes('sk-1234'), false, '落盘值里出现了明文片段');

  const plain = await service.getEntry(entry.id);
  assert.equal(plain.values[tokenKey], 'sk-1234567890abcdef', 'getEntry 默认应解出原文');

  const masked = await service.getEntry(entry.id, { mask: true });
  assert.match(String(masked.values[tokenKey]), /\*/, 'mask 时应该打码');
  assert.equal(String(masked.values[tokenKey]).includes('1234567890'), false, '打码后仍含明文');
});