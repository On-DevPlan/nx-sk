import { entryStructures, loadStore, upsertEntryFields, type EntryFieldView, type Store, type StoreEntry } from '../../core/store.ts';
import { badInput, notFound } from '../../core/errors.ts';
import { isSensitiveField } from '../../core/fields.ts';
import { behaviorOf } from '../../core/fields/registry.ts';
import { displaySensitive, serializeEntry } from '../../core/render.ts';
import { isCipherBlob, maskValue } from '../../core/crypto.ts';
import { sensitiveViewer } from '../../core/vault.ts';
import type { FieldDef } from '../../shared/fields/types.ts';
import { addEntry, removeEntry, updateEntry } from './crud.ts';
import { defsForEntry } from './shared.ts';

/**
 * 密钥直通命令（`key *`）——「存个密钥」不该先说一堆字段。
 *
 * v15：没有「密钥模板」了。承载条目 = 任意一个带 `keys` 结构清单字段的条目
 * （名称列 + 密文值列）；旧库里「一个密钥一个条目、字段 value」的条目仍可读写。
 * 下面每个函数都只是把「哪个条目 + 哪个值字段」定好，再调 addEntry / updateEntry。
 */
interface KeyRow { name: string; value?: unknown }
interface KeyHolder { entry: StoreEntry; rows: EntryFieldView[]; def: FieldDef }

/** 在一个条目的结构行里找密钥清单字段。 */
function keyFieldOf(rows: EntryFieldView[]): FieldDef | null {
  const defs = defsForEntry(rows) as FieldDef[];
  const named = defs.find((f) => f.type === 'entrylist' && f.key === 'keys');
  if (named) return named;
  return defs.find((f) => {
    if (f.type !== 'entrylist') return false;
    const subs = (f as unknown as { fields?: Array<{ key?: string; sensitive?: boolean }> }).fields || [];
    return subs.some((s) => s.key === 'name') && subs.some((s) => s.key === 'value' && s.sensitive === true);
  }) || null;
}

/** 旧形状：一个条目只装一个密钥（标题 = 名称，字段 value = 密文）。 */
function legacyValueDefOf(rows: EntryFieldView[]): FieldDef | null {
  const defs = defsForEntry(rows) as FieldDef[];
  const named = defs.find((f) => f.type === 'secret' && f.key === 'value');
  if (named) return named;
  const secrets = defs.filter((f) => f.type === 'secret');
  return secrets.length === 1 ? secrets[0] : null;
}

function holdersOf(store: Store): KeyHolder[] {
  const structures = entryStructures(store);
  const out: KeyHolder[] = [];
  for (const entry of store.entries) {
    const rows = structures.get(entry.id) || [];
    const def = keyFieldOf(rows);
    if (def) out.push({ entry, rows, def });
  }
  return out;
}

function legacyEntriesOf(store: Store): Array<{ entry: StoreEntry; def: FieldDef }> {
  const structures = entryStructures(store);
  const out: Array<{ entry: StoreEntry; def: FieldDef }> = [];
  for (const entry of store.entries) {
    const rows = structures.get(entry.id) || [];
    if (keyFieldOf(rows)) continue;
    const def = legacyValueDefOf(rows);
    if (def) out.push({ entry, def });
  }
  return out;
}

/** 密钥名不是文件路径，所以比 assertSafeName 宽松：允许中文与空格，只挡路径分隔符。 */
function assertKeyName(name: unknown): string {
  const s = String(name ?? '').trim();
  if (!s) throw badInput('密钥名不能为空：nx-sk key set <名称> <值>');
  if (s.length > 64) throw badInput(`密钥名过长（${s.length} > 64）: ${s}`);
  if (s.includes('/') || s.includes('\\') || s.includes('..')) {
    throw badInput(`密钥名不能含路径分隔符或 '..': ${JSON.stringify(name)}`);
  }
  return s;
}

function keyRowsOf(entry: StoreEntry | null, fieldKey: string): KeyRow[] {
  const raw = entry?.values?.[fieldKey];
  if (!Array.isArray(raw)) return [];
  return raw.filter((row) => row && typeof row === 'object' && !Array.isArray(row)) as KeyRow[];
}

/** 读出字段行并解密。 */
async function revealKeyRows(store: Store, holder: KeyHolder): Promise<KeyRow[]> {
  const raw = holder.entry.values?.[holder.def.key];
  if (!Array.isArray(raw)) return [];
  const decrypt = await sensitiveViewer([holder.entry], entryStructures(store));
  const rows = behaviorOf('entrylist').reveal(holder.def, raw, { decrypt }) as unknown;
  if (!Array.isArray(rows)) return [];
  return rows
    .filter((row) => row && typeof row === 'object' && !Array.isArray(row))
    .map((row) => {
      const rec = row as Record<string, unknown>;
      return { name: String(rec.name ?? ''), value: rec.value };
    })
    .filter((row) => row.name);
}

export async function keyList({ mask }: { mask?: boolean } = {}) {
  const store = await loadStore();
  const holders = holdersOf(store);
  const keys: Array<{ id?: string; name: string; value: string | null; entry?: string; entryId?: string; updatedAt?: string | null }> = [];
  for (const h of holders) {
    for (const row of await revealKeyRows(store, h)) {
      keys.push({
        name: row.name,
        value: row.value == null ? null : (mask ? maskValue(String(row.value)) : String(row.value)),
        entry: h.entry.title, entryId: h.entry.id, updatedAt: h.entry.updatedAt,
      });
    }
  }
  // 旧形状：一个密钥一个条目。
  const legacy = legacyEntriesOf(store);
  const decrypt = await sensitiveViewer(legacy.map((x) => x.entry), entryStructures(store));
  for (const { entry, def } of legacy) {
    keys.push({
      id: entry.id, name: entry.title,
      value: displaySensitive(entry.values?.[def.key], { mask: !!mask, decrypt }),
      entry: entry.title, entryId: entry.id, updatedAt: entry.updatedAt,
    });
  }
  return { mask: !!mask, count: keys.length, keys };
}

export async function keyGet(name: unknown, { mask }: { mask?: boolean } = {}) {
  const key = assertKeyName(name);
  const store = await loadStore();
  for (const h of holdersOf(store)) {
    const rows = await revealKeyRows(store, h);
    const row = rows.find((r) => r.name === key);
    if (row) {
      return {
        name: key, field: h.def.key, entry: h.entry.title, entryId: h.entry.id,
        value: row.value == null ? null : (mask ? maskValue(String(row.value)) : String(row.value)),
        mask: !!mask, updatedAt: h.entry.updatedAt,
      };
    }
  }
  for (const { entry, def } of legacyEntriesOf(store)) {
    if (entry.title !== key) continue;
    const decrypt = await sensitiveViewer([entry], entryStructures(store));
    return {
      id: entry.id, name: entry.title, field: def.key,
      value: displaySensitive(entry.values?.[def.key], { mask: !!mask, decrypt }),
      mask: !!mask, updatedAt: entry.updatedAt,
    };
  }
  throw notFound(`没有这个密钥: ${key}（用 'nx-sk key list' 看现有的）`);
}

/**
 * 新建承载条目：一个带 `keys` 结构清单 + 内置 source 的普通条目。
 * 「密钥」只是某个条目上的一个字段，不再是一种模板。
 */
async function createHolder(title = '密钥'): Promise<string> {
  const created = await addEntry({ title, tags: ['secret', '密钥'], desc: '密钥清单（名称 + 密文值）' });
  const id = String((created as { id?: string }).id || '');
  if (!id) throw badInput('创建密钥承载条目失败');
  const def = {
    key: 'keys', label: '密钥', type: 'entrylist',
    fields: [
      { key: 'name', label: '名称' },
      { key: 'value', label: '值', sensitive: true },
    ],
    hint: '每行一个密钥：名称 + 密文值',
  } as unknown as FieldDef;
  await upsertEntryFields(id, [def]);
  return id;
}

export async function keySet(
  name: unknown,
  value: unknown,
  { 'dry-run': dryRun }: { 'dry-run'?: boolean } = {},
) {
  const key = assertKeyName(name);
  const raw = value === undefined || value === null ? '' : String(value);
  if (!raw.trim()) throw badInput(`密钥值不能为空：nx-sk key set ${key} <值>`);

  let store = await loadStore();
  let holders = holdersOf(store);
  // 没有承载条目：先建一个，再写。
  if (!holders.length && !legacyEntriesOf(store).length) {
    const id = await createHolder();
    store = await loadStore();
    holders = holdersOf(store);
    const created = holders.find((h) => h.entry.id === id);
    if (!created) throw badInput('创建密钥承载条目失败');
  }

  // 旧形状优先更新同名条目（保留其历史位置）。
  const legacy = legacyEntriesOf(store).find((x) => x.entry.title === key);
  if (!holders.length && legacy) {
    const decrypt = await sensitiveViewer([legacy.entry], entryStructures(store));
    if (decrypt) {
      try {
        const plain = String(decrypt(legacy.entry.values?.[legacy.def.key]));
        if (plain === raw || maskValue(plain) === raw) {
          return { status: 'skipped', created: false, unchanged: true, name: key, id: legacy.entry.id };
        }
      } catch { /* 解不开就按覆盖处理 */ }
    }
    const r = await updateEntry(legacy.entry.id, { set: { [legacy.def.key]: raw }, 'dry-run': dryRun });
    if (r.status === 'skipped') return { ...r, name: key, created: false };
    return { status: 'ok', created: false, replaced: true, name: key, id: legacy.entry.id };
  }

  const holder = holders[0];
  if (!holder) throw badInput('没有可用的密钥承载条目');
  const current = keyRowsOf(holder.entry, holder.def.key);
  const shown = await revealKeyRows(store, holder);
  const old = shown.find((r) => r.name === key);
  if (old && old.value != null && (String(old.value) === raw || maskValue(String(old.value)) === raw)) {
    return { status: 'skipped', created: false, unchanged: true, name: key, field: holder.def.key, entry: holder.entry.title, id: holder.entry.id };
  }
  const next = current.map((row) => ({ ...row }));
  const idx = next.findIndex((row) => String(row.name) === key);
  if (idx >= 0) next[idx] = { ...next[idx], name: key, value: raw };
  else next.push({ name: key, value: raw });
  if (dryRun) {
    return { status: 'skipped', dryRun: true, name: key, created: idx < 0, field: holder.def.key, entry: holder.entry.title, wouldChange: next };
  }
  const r = await updateEntry(holder.entry.id, { set: { [holder.def.key]: next } });
  return {
    status: 'ok', created: idx < 0, replaced: idx >= 0, name: key,
    field: holder.def.key, entry: holder.entry.title, id: r.id,
  };
}

export async function keyRemove(name: unknown, { 'dry-run': dryRun }: { 'dry-run'?: boolean } = {}) {
  const key = assertKeyName(name);
  const store = await loadStore();
  for (const holder of holdersOf(store)) {
    const rows = keyRowsOf(holder.entry, holder.def.key);
    const idx = rows.findIndex((row) => String(row.name) === key);
    if (idx < 0) continue;
    const next = rows.filter((_, i) => i !== idx);
    if (dryRun) return { status: 'skipped', dryRun: true, name: key, remaining: next.length, wouldRemove: { name: key } };
    const r = await updateEntry(holder.entry.id, { set: { [holder.def.key]: next.length ? next : null } });
    return { status: 'ok', name: key, field: holder.def.key, entry: holder.entry.title, remaining: next.length, id: r.id, removed: { title: key } };
  }
  const legacy = legacyEntriesOf(store).find((x) => x.entry.title === key);
  if (legacy) return removeEntry(legacy.entry.id, { 'dry-run': dryRun });
  throw notFound(`没有这个密钥: ${key}`);
}

/**
 * 把旧「一个密钥一个条目」合并进一个 keys 清单条目（幂等）。
 */
export async function keyConsolidate({ 'dry-run': dryRun }: { 'dry-run'?: boolean } = {}) {
  const store = await loadStore();
  const legacy = legacyEntriesOf(store);
  if (!legacy.length) {
    return { status: 'unchanged', dryRun: !!dryRun, fromEntries: 0, removedEntries: 0, rows: 0, target: null };
  }
  // 先把旧值解密成明文行。
  const decrypt = await sensitiveViewer(legacy.map((x) => x.entry), entryStructures(store));
  const merged = new Map<string, string>();
  for (const { entry, def } of legacy) {
    const raw = entry.values?.[def.key];
    let plain = '';
    if (isCipherBlob(raw)) {
      if (!decrypt) throw badInput(`密钥「${entry.title}」的值是密文，但当前读不到本机密钥，无法迁移`);
      plain = String(decrypt(raw));
    } else if (raw !== null && raw !== undefined) {
      plain = String(raw);
    }
    merged.set(entry.title, plain);
  }
  // 承载条目：已有 keys 条目优先，否则新建。
  let holder = holdersOf(store)[0] || null;
  if (dryRun) {
    return {
      status: 'skipped', dryRun: true, fromEntries: legacy.length, removedEntries: legacy.length,
      rows: merged.size, target: { id: holder?.entry.id || null, title: holder?.entry.title || '密钥', created: !holder },
    };
  }
  if (!holder) {
    const id = await createHolder();
    const nextStore = await loadStore();
    const found = holdersOf(nextStore).find((h) => h.entry.id === id) || null;
    if (!found) throw badInput('创建密钥承载条目失败');
    holder = found;
  }
  const current = keyRowsOf(holder.entry, holder.def.key).map((row) => ({ ...row }));
  for (const [name, value] of merged) {
    const idx = current.findIndex((row) => String(row.name) === name);
    if (idx >= 0) current[idx] = { name, value };
    else current.push({ name, value });
  }
  await updateEntry(holder.entry.id, { set: { [holder.def.key]: current } });
  for (const { entry } of legacy) await removeEntry(entry.id);
  return {
    status: 'ok', dryRun: false, fromEntries: legacy.length, removedEntries: legacy.length,
    rows: merged.size, target: { id: holder.entry.id, title: holder.entry.title, created: false },
  };
}

// —— CLI 人读渲染（KV 系列） ——
export function renderKeyList(d: Awaited<ReturnType<typeof keyList>>) {
  const lines = [`${d.count} 个密钥${d.mask ? ' · 已打码' : ''}`];
  for (const k of d.keys) lines.push(`  ${String(k.name).padEnd(24)} ${k.value}`);
  lines.push('', `取值: nx-sk key get <名称>　　写入: nx-sk key set <名称> <值>　　（要打码加 --mask）`);
  return lines.join('\n');
}

export function renderKeyGet(d: Awaited<ReturnType<typeof keyGet>>) {
  return `${d.name} = ${d.value}${d.mask ? '\n（已打码显示；去掉 --mask 即原文）' : ''}`;
}

/** renderKeySet 的入参：key set 的落盘 / 试运行 / 未变三种结果。 */
interface KeySetView {
  status?: string;
  unchanged?: boolean;
  name?: string;
  created?: boolean;
  wouldCreate?: unknown;
  wouldChange?: unknown;
}

export function renderKeySet(d: KeySetView) {
  if (d.status === 'skipped' && d.unchanged) return `未改动：${d.name} 的值与现有值相同`;
  if (d.status === 'skipped') return `试运行（未落盘）：${JSON.stringify(d.wouldCreate || d.wouldChange)}`;
  return `${d.created ? '已新建' : '已覆盖'}密钥 ${d.name}\n值已密文落盘；核对用 nx-sk key get ${d.name}`;
}

/** renderKeyRemove 的入参：key remove 的落盘 / 试运行两种结果。 */
interface KeyRemoveView {
  status?: string;
  wouldRemove?: unknown;
  name?: string;
  remaining?: number;
  removed?: { title?: string; name?: string };
}

export function renderKeyRemove(d: KeyRemoveView) {
  if (d.status === 'skipped') return `试运行（未落盘）：${JSON.stringify(d.wouldRemove)}`;
  const name = d.name || d.removed?.name || d.removed?.title || '';
  return `已删除密钥 ${name}${typeof d.remaining === 'number' ? `（清单还剩 ${d.remaining} 行）` : ''}`;
}

/** key consolidate 的人读输出：只报数量与目标条目，不打印任何密钥名/值。 */
export function renderKeyConsolidate(d: Awaited<ReturnType<typeof keyConsolidate>>) {
  if (d.status === 'unchanged') return `无需合并：没有旧式单值密钥条目`;
  const head = d.status === 'skipped'
    ? `试运行（未落盘）：将合并 ${d.fromEntries} 个旧条目 → 1 个条目（${d.rows} 行）`
    : `已合并密钥：${d.fromEntries} 个旧条目 → 1 个条目（${d.rows} 行）`;
  const target = d.target
    ? `${d.target.created ? '新建' : '复用'}承载条目「${d.target.title}」${d.target.id ? `（${d.target.id}）` : ''}`
    : '仅归一条目';
  return `${head}\n${target}` + (d.removedEntries ? `，删除 ${d.removedEntries} 个旧条目` : '');
}

// ---------- 关键 key 台账（链接 / 账号 / 密码 / 镜像 的统一列表） ----------
//
// 匹配规则：字段 key/label 命中启发式 **或** 字段类型是 secret/标记 sensitive。
// **结构清单要展开成行**：场景凭据住在清单的行里。
// 值策略：链接类明文（地址是要点击使用的）；账号/密码/token 类一律打码。
const KEY_URL_RE = /(url|link|链接|console|入口|registry|仓库|image|镜像)/i;
const KEY_SECRET_RE = /(account|user(?!id)|账号|帐号|password|密码|passwd|pwd|token|secret|apikey|api_key|密钥|身份证|idcard|phone|电话|bank)/i;
const KEY_FIELD_RE = new RegExp(`${KEY_URL_RE.source}|${KEY_SECRET_RE.source}`, 'i');

export async function keysLedger({ q, reveal }: { q?: unknown; reveal?: boolean } = {}) {
  const store = await loadStore();
  const structures = entryStructures(store);
  const out: Array<{ entry: string; entryId: string; key: string; label: string; sensitive: boolean; value: string }> = [];
  const decrypt = await sensitiveViewer(store.entries, structures);
  for (const e of store.entries) {
    const ownRows = structures.get(e.id) || null;
    const item = serializeEntry(e, { decrypt, rows: ownRows });
    for (const def of defsForEntry(ownRows)) {
      const raw = item.values?.[def.key];
      if (raw === undefined || raw === null || String(raw).trim() === '') continue;

      const doc = raw as { rows?: unknown[]; columns?: unknown };
      const listRows = def.type === 'entrylist' && Array.isArray(raw)
        ? (raw as unknown[])
        : (def.type === 'table' && raw && Array.isArray(doc.rows) ? doc.rows : null);
      if (listRows) {
        const subs = (def.type === 'table'
          ? (Array.isArray(doc.columns) && doc.columns.length ? doc.columns : (def.columns || []))
          : (def.type === 'entrylist' ? (def.fields || []) : [])) as Array<{ key: string; label?: string; sensitive?: boolean }>;
        for (const row of listRows) {
          if (!row || typeof row !== 'object') continue;
          const r = row as Record<string, unknown>;
          const rowName = String(r.name ?? r['名称'] ?? r.task ?? r['任务'] ?? '');
          for (const [cellKey, cellVal] of Object.entries(r)) {
            if (cellVal === undefined || cellVal === null || String(cellVal).trim() === '') continue;
            const sub = subs.find((x) => x.key === cellKey);
            const cellLabel = sub?.label || cellKey;
            const secretish = sub?.sensitive === true
              || KEY_SECRET_RE.test(cellKey) || KEY_SECRET_RE.test(cellLabel);
            const urlish = KEY_URL_RE.test(cellKey) || KEY_URL_RE.test(cellLabel);
            if (!secretish && !urlish && !KEY_FIELD_RE.test(cellKey) && !KEY_FIELD_RE.test(cellLabel)) continue;
            const s = String(cellVal);
            out.push({
              entry: e.title,
              entryId: e.id,
              key: `${def.key}.${cellKey}`,
              label: rowName ? `${rowName} · ${cellLabel}` : cellLabel,
              sensitive: secretish,
              value: reveal ? s
                : (secretish || isCipherBlob(s)) ? maskValue(s)
                  : urlish ? s
                    : (s.length > 12 ? `${s.slice(0, 4)}…${s.slice(-4)}` : `${s.slice(0, 2)}***`),
            });
          }
        }
        continue;
      }

      const hit = KEY_FIELD_RE.test(def.key) || KEY_FIELD_RE.test(def.label) || def.type === 'secret' || def.sensitive === true;
      if (!hit) continue;
      const s = Array.isArray(raw) ? raw.join('、') : String(raw);
      const isSecretish = def.type === 'secret' || def.sensitive === true || isSensitiveField({ fields: [def] }, def.key) || KEY_SECRET_RE.test(def.key) || KEY_SECRET_RE.test(def.label);
      const isUrlish = KEY_URL_RE.test(def.key) || KEY_URL_RE.test(def.label);
      out.push({
        entry: e.title,
        entryId: e.id,
        key: def.key,
        label: def.label,
        sensitive: isSecretish,
        value: reveal ? s
          : (isSecretish || isCipherBlob(s)) ? maskValue(s)
            : isUrlish ? s
              : (s.length > 12 ? `${s.slice(0, 4)}…${s.slice(-4)}` : `${s.slice(0, 2)}***`),
      });
    }
  }
  if (q) {
    const needle = String(q).toLowerCase();
    return { count: out.length, reveal: Boolean(reveal), items: out.filter((x) =>
      [x.entry, x.key, x.label, x.value].some((v) => String(v).toLowerCase().includes(needle))) };
  }
  return { count: out.length, reveal: Boolean(reveal), items: out };
}

export function renderKeysLedger(d: Awaited<ReturnType<typeof keysLedger>>) {
  if (!d.items.length) return '（没有命中关键 key 的字段——往条目里填 链接/账号/密码/镜像 类字段后这里会出现）';
  const lines = [`关键 key 台账：${d.items.length} 条${d.reveal ? '（明文）' : '（打码；--reveal 看原文）'}`];
  let last = '';
  for (const x of d.items) {
    if (x.entry !== last) { lines.push('', `【${x.entry}】${x.entryId}`); last = x.entry; }
    lines.push(`    ${x.label.padEnd(10)} ${x.key.padEnd(14)} ${x.sensitive ? '[密文] ' : ''}${x.value}`);
  }
  return lines.join('\n');
}