// 旧位置（meta 表 `secret:<name>`）的**兼容读取**——只为一次性搬迁。
//
// 沿革（别把三代口径搞混）：
//   · 任务 #96 / #101：Jev key 存 meta 表 `secret:routeApiKey`，不进 settings；
//   · 任务 #102：搬进设置表 `settings.routeApiKey`，但值是 AES-256-GCM 密文对象；
//   · 任务 #104（当前）：用户明确要**明文**——「token 在 db 里可以明文呀，就像配置 token 在 json 里」。
//     于是设置表这一行就是明文字符串，和配置文件里的 token 一样。
//
// 本文件现在只剩「把老数据读出来」这一件事：meta 表里的旧密文由 settings 模块
// 在读时解密 → 以明文写回设置表 → 删旧行。生产代码没有任何路径会往 meta 写密文。
import { decryptValue, encryptValue, isCipherBlob } from './crypto.ts';
import { getMeta } from './db/migrator.ts';
import { currentDb, tx } from './db/tx.ts';
import { badInput } from './errors.ts';
import { loadStore } from './store.ts';
import { resolveVaultKey } from './vault.ts';

/** 旧位置的键前缀（meta 表）。新位置是设置表的一行，不需要前缀。 */
const LEGACY_PREFIX = 'secret:';

function legacyKeyOf(name: string): string {
  const n = String(name || '').trim();
  if (!n) throw badInput('密文名不能为空');
  return LEGACY_PREFIX + n;
}

/**
 * 旧位置（meta 表）里的密文 → 明文。只给「一次性搬迁」用。
 * 没配返回 null；配了但解不开会抛 BLOCKED（换过口令 / 删过密钥文件）。
 */
export async function readLegacySecret(name: string): Promise<string | null> {
  await loadStore(); // 确保库已打开（tx 的默认连接由它登记）
  const raw = getMeta(currentDb(), legacyKeyOf(name));
  if (!raw) return null;
  let blob: unknown;
  try {
    blob = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isCipherBlob(blob)) return null;
  const { key } = await resolveVaultKey();
  return decryptValue(key, blob);
}

/** 删掉旧位置那一行；返回是否真的删掉了一行。 */
export async function clearLegacySecret(name: string): Promise<boolean> {
  await loadStore();
  return tx((db) => db.run('DELETE FROM meta WHERE key = :k', { k: legacyKeyOf(name) }).changes > 0);
}

/**
 * **仅供测试**：往旧位置（meta 表）写一份密文，用来模拟「升级前就配过 key」的库，
 * 验证读时搬迁。生产代码没有任何路径会调它。
 */
export async function writeLegacySecretForTest(name: string, plaintext: string): Promise<void> {
  await loadStore();
  const { key } = await resolveVaultKey();
  const blob = encryptValue(key, String(plaintext));
  tx((db) => {
    db.run(
      `INSERT INTO meta (key, value, updated_at) VALUES (:k, :v, :at)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      { k: legacyKeyOf(name), v: JSON.stringify(blob), at: new Date().toISOString() },
    );
  });
}
