// 本机密文库：少量「不属于任何条目」的凭据（目前只有 Jev 的 API key）。
//
// 为什么不放 settings：settings 会原样进 `/api/bootstrap`、`/api/settings` 与
// `nx-sk setting get`——放进去等于把 token 渲染到面板与终端上。这里改存 meta 表：
//   · writeStore 的全量重写只清 settings / entries / folders / attachments，meta 原样保留；
//   · meta 没有任何读取出口（bootstrap 只按键取 schema_version / rev 等固定几项）。
//
// 值一律 AES-256-GCM 密文，与条目里的敏感字段共用同一个 vault 密钥（core/vault.ts）：
// 换口令 / 删密钥文件后解不开会**明确报错**（BLOCKED），而不是静默当作「没配」。
//
// 本模块只提供三个口：写入 / 是否存在 / 取明文交给后端。**没有任何「列出明文」的接口**，
// 渲染层拿不到值，就不会有「某天忘了打码」的出口。
import { decryptValue, encryptValue, isCipherBlob } from './crypto.ts';
import { getMeta, setMeta } from './db/migrator.ts';
import { currentDb, tx } from './db/tx.ts';
import { badInput } from './errors.ts';
import { loadStore } from './store.ts';
import { resolveVaultKey } from './vault.ts';

const PREFIX = 'secret:';

function metaKeyOf(name: string): string {
  const n = String(name || '').trim();
  if (!n) throw badInput('密文名不能为空');
  return PREFIX + n;
}

/** 读明文；没配返回 null。配了但解不开会抛 BLOCKED（不能装作没配）。 */
export async function readSecret(name: string): Promise<string | null> {
  await loadStore(); // 确保库已打开（tx 的默认连接由它登记）
  const raw = getMeta(currentDb(), metaKeyOf(name));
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

/** 加密写入（覆盖）。返回值不含明文。 */
export async function writeSecret(name: string, plaintext: unknown): Promise<void> {
  // stdin 通道会带上结尾换行：去掉首尾空白，避免把 `\n` 一起加密进去。
  const text = String(plaintext ?? '').trim();
  if (!text) throw badInput('值不能为空');
  await loadStore();
  const { key } = await resolveVaultKey();
  const blob = encryptValue(key, text);
  tx((db) => setMeta(db, metaKeyOf(name), JSON.stringify(blob)));
}

/** 删除；返回是否真的删掉了一行。 */
export async function clearSecret(name: string): Promise<boolean> {
  await loadStore();
  return tx((db) => db.run('DELETE FROM meta WHERE key = :k', { k: metaKeyOf(name) }).changes > 0);
}

/** 只查「配没配」，不解密——状态查询不该因为密钥换了而失败。 */
export async function secretConfigured(name: string): Promise<boolean> {
  await loadStore();
  return !!getMeta(currentDb(), metaKeyOf(name));
}
