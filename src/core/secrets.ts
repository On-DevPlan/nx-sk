// 密文**设置项**的原语：设置表里存密文的设置项（当前只有一个——Jev 的 API key）。
//
// 为什么它住在设置表（任务 #102 的口径）：
//   用户分了两类凭据——
//     ① 条目里的「密钥」字段 / `key set` 清单：那是**给别的系统取用**的凭据；
//     ② nx-sk **自己**要用的凭据（只有 Jev 的 API key）：走 nx-sk 自己的设置表。
//   所以 Jev 的 key 得**在设置表里看得见**（一行 `routeApiKey`），又不能是明文——
//   设置表会随面板启动原样下发（/api/bootstrap、/api/settings）。
//   于是：设置表这一行存 AES-256-GCM 密文对象，明文只在本机终端按需解出来。
//
// 值与条目里的敏感字段共用同一个 vault 密钥（core/vault.ts）：换口令 / 删密钥文件后
// 解不开会**明确报错**（BLOCKED），而不是静默当作「没配」。
//
// 旧位置（meta 表的 `secret:<name>`，任务 #96/#101 的口径）由 settings 模块读时
// 一次性搬进设置表——搬完删旧行，值不丢、也不留两份。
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

/** 这个值是不是密文对象（设置表里「已配置」的判据）。 */
export function isSecretValue(value: unknown): boolean {
  return isCipherBlob(value);
}

/** 用当前 vault 密钥加密一个值 → 可 JSON 化的密文对象（明文不在返回值里）。 */
export async function encryptSecretValue(plaintext: unknown) {
  const { key } = await resolveVaultKey();
  return encryptValue(key, String(plaintext ?? '').trim());
}

/**
 * 解密设置表里的密文 → 明文。
 * 解不开（换过口令 / 删过密钥文件）会抛 BLOCKED——不能装作「没配」。
 */
export async function decryptSecretValue(blob: unknown): Promise<string> {
  if (!isCipherBlob(blob)) throw badInput('不是合法的密文对象');
  const { key } = await resolveVaultKey();
  return decryptValue(key, blob);
}

/**
 * 旧位置（meta 表）里的密文 → 明文。只给「一次性搬迁」用，新写入一律走设置表。
 * 没配返回 null；配了但解不开会抛 BLOCKED。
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
 * 验证读时搬迁。生产代码没有任何路径会调它（写新值一律走设置表）。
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
