// attachments 的身份规则（唯一实现，仿 nx-kv core/attachmentdb.js）。
//
// 为什么收在一个模块：id 是「同一逻辑资源在库里只有一行」的全部依据。
// 散在两处（导入算一遍、运行时算一遍）迟早分叉，分叉的表现是重复行 +
// dedupe 唯一索引炸写入，而且报错离根因很远。
//
// 规则（v1.sql 的注释同一口径）：
//   file    → id = FileRecord.id **原样**（`f_...`）：条目 values 里嵌的附件 id
//             一字不改，这是「不在运行时做旧结构兼容」的边界——引用本来就稳定。
//   url     → att_url_<sha1(小写 url)[0:16]>
//   template → id = att_section_<sha1(id)[0:16]>（历史前缀，见下方 attIdForTemplate）
//   entry   → att_entry_<sha1(id)[0:16]>
//   field   → att_field_<sha1(entry_field id)[0:16]>（v3：target_key = 条目结构行 id；
//             行 id 本身是 ef_<sha1(entry_id + ':' + key)[0:16]>，确定性派生）
import { createHash, randomBytes } from 'node:crypto';
import { formatFieldComposite } from '../../shared/locator.ts';

/** 资源种类（封闭枚举，与 v1.sql 的 CHECK 同一份清单，由单测钉住漂移）。 */
export const ATTACHMENT_KINDS = ['file', 'url', 'section', 'entry', 'field'] as const;
export type AttachmentKind = (typeof ATTACHMENT_KINDS)[number];

/** 内部指针种类（kind ∈ 这三个时 target_kind/target_key 有值；'section' 是历史取值）。 */
export const POINTER_KINDS = ['section', 'entry', 'field'] as const;

/** 边的语义（role 在边上，不在资源上——照抄 nx-kv 的纪律）。 */
export const EDGE_ROLES = ['inline', 'attach'] as const;
export type EdgeRole = (typeof EDGE_ROLES)[number];

function sha1_16(s: string): string {
  return createHash('sha1').update(String(s)).digest('hex').slice(0, 16);
}

/**
 * field 的复合定位串（v3 里 = entry_fields.template_field_id 的取值口径）。
 * 构造规则的唯一实现下沉到 shared/locator.ts（formatFieldComposite）——
 * 落盘格式一字不改，这里只是转发，保证「locator ↔ 复合串」永远同一口径。
 */
export function fieldTargetKey(templateId: unknown, key: unknown): string {
  return formatFieldComposite(templateId, key);
}

/**
 * 条目结构行 id（v3 entry_fields.id）：同一 (条目, 键) 永远算出同一行——
 * 迁移搬运与运行时写入共用这一个公式，不可能分叉。
 */
export function entryFieldId(entryId: unknown, key: unknown): string {
  return 'ef_' + sha1_16(`${String(entryId)}:${String(key)}`);
}

/**
 * v16：字段的**系统哈希 key**（`f_<sha1(entry_id:随机)[0:16]>`）。
 *
 * 用户不再定义 key——它只是一个全局唯一的身份，用来让值、历史、引用都挂在同一行上。
 * 用条目 id 参与哈希：跨条目也不会撞；随机后缀保证同一条目里反复加字段不重复。
 * 新建字段时调用；**已存在的行不要重算**（重算 = 换一个字段，值就丢了）。
 */
export function hashFieldKey(entryId: unknown, salt: unknown): string {
  return 'f_' + sha1_16(`${String(entryId)}:${String(salt)}`);
}

export function newFieldKey(entryId: unknown, salt: string = randomBytes(8).toString('hex')): string {
  return hashFieldKey(entryId, salt);
}

/** 这个 key 是不是 v16 的哈希形态（`f_` + 16 位十六进制）。 */
export function isFieldHashKey(key: unknown): boolean {
  return /^f_[0-9a-f]{16}$/.test(String(key ?? ''));
}

/** 条目字段值行 id（v3 field_data.id）：一行结构最多一份值。 */
export function fieldDataId(entryField: unknown): string {
  return 'd_' + sha1_16(String(entryField));
}

export function attIdForUrl(url: unknown): string {
  return 'att_url_' + sha1_16(String(url || '').toLowerCase());
}

/**
 * 条目模板指针的 id。历史前缀 `att_section_` 保留：老库里已经有这些行，
 * 换前缀会让同一条逻辑指针算出新 id，撞上 dedupe 唯一索引。新概念只叫条目模板。
 */
export function attIdForTemplate(templateId: unknown): string {
  return 'att_section_' + sha1_16(String(templateId));
}

export function attIdForEntry(entryId: unknown): string {
  return 'att_entry_' + sha1_16(String(entryId));
}

/** v3：field 指针挂在**条目结构行**上，入参是 entry_fields.id（entryFieldId 算出来的）。 */
export function attIdForField(entryField: unknown): string {
  return 'att_field_' + sha1_16(String(entryField));
}

/** 按种类算内部指针的 (id, target_kind, target_key)；file/url 不走这里（id 自带）。 */
export function pointerIdentity(kind: AttachmentKind, ref: { templateId?: string; key?: string; entryId?: string; entryFieldId?: string }): { id: string; targetKind: string; targetKey: string } {
  if (kind === 'section') {
    const id = String(ref.templateId || '');
    return { id: attIdForTemplate(id), targetKind: 'section', targetKey: id };
  }
  if (kind === 'entry') {
    const id = String(ref.entryId || '');
    return { id: attIdForEntry(id), targetKind: 'entry', targetKey: id };
  }
  if (kind === 'field') {
    const tk = String(ref.entryFieldId || '');
    return { id: attIdForField(tk), targetKind: 'field', targetKey: tk };
  }
  throw new Error(`pointerIdentity 只认内部种类（section/entry/field），收到 ${kind}`);
}

