// dbdesign（数据库设计画布）：值是一份自描述 JSON（表 / 列 / 外键 / 评论）。
//
// 后端只做「形状归一 + 读出去 + 摘要」；画布、拖拽、DDL 预览都在 web。
// 与 table / grill / artifact 同一条纪律：结构化内容存 JSON，字段定义不复制一份值结构。
// 关系由列的 `ref` 派生（不另存边表），评论追加在值里——AI 用 `dbdesign get` 读到
// 人写在表/列上的批注，改完再 `dbdesign set` 写回同一份值。
import { badInput } from '../../errors.ts';
import { isCipherBlob } from '../../crypto.ts';
import { displaySensitive } from '../../sensitive.ts';
import {
  DBDESIGN_DIALECTS, dbDesignHasContent, formatDbDesign, parseDbDesign,
} from '../../../shared/fields/dbdesign/index.ts';
import type { DbDesignDialect, DbDesignDoc, FieldBehavior } from '../../../shared/fields/types.ts';
import { identityRemap, isSensitiveDef, noRefs, noSubFields, fieldDescribe } from '../common.ts';

function parseForRead(raw: unknown, opts: { mask?: boolean; decrypt?: (blob: unknown) => string }): DbDesignDoc | null {
  if (raw === null || raw === undefined || raw === '') return null;
  let value = raw;
  if (isCipherBlob(value)) {
    const plain = displaySensitive(value, opts);
    if (plain === null) return null;
    value = plain;
  }
  return parseDbDesign(value);
}

export const behavior: FieldBehavior = {
  describe: fieldDescribe("dbdesign", "数据库设计：可拖动的表结构画布，值是表 / 列 / 外键 / 用户评论 notes / AI 评论 aiNotes 的 JSON。支持从 SQL 导入、自动布局与导出 PostgreSQL / MySQL 建表语句；agent 用 `dbdesign get` 读图，用 `dbdesign set --keep-notes` 整份写回。", [{"cli":"dbdesign get","summary":"读整份设计（含问题清单与评论）"},{"cli":"dbdesign set","summary":"整份写回设计"},{"cli":"dbdesign import","summary":"从 SQL 生成设计"},{"cli":"dbdesign parse","summary":"预览 SQL 解析结果（不落盘）"},{"cli":"dbdesign layout","summary":"按外键自动布局"},{"cli":"dbdesign note","summary":"追加表 / 列评论（--ai 写 AI 评论）"},{"cli":"dbdesign export","summary":"导出 PostgreSQL / MySQL 建表语句"}]),
  cell: false,
  // 方言只是新建时的种子；表/列/评论全在值里，字段定义没有要补的键。
  normalizeDef(_raw, def) {
    if (!def || typeof def !== 'object') return;
    if (def.dialect === undefined) return;
    const dialect = String(def.dialect).trim() as DbDesignDialect;
    if ((DBDESIGN_DIALECTS as readonly string[]).includes(dialect)) def.dialect = dialect;
    else delete def.dialect;
  },
  coerce(def, raw) {
    if (raw === null || raw === undefined || raw === '') return null;
    try {
      const doc = parseDbDesign(raw);
      // 新建字段可能带一个默认方言：值里没写方言时用它当种子，不覆盖用户改过的。
      const seed = String(def?.dialect ?? '').trim() as DbDesignDialect;
      if ((DBDESIGN_DIALECTS as readonly string[]).includes(seed) && !raw?.dialect) doc.dialect = seed;
      if (!dbDesignHasContent(doc)) return null;
      return doc;
    } catch (e) {
      throw badInput(`字段「${def?.label ?? ''}」的数据库设计值有问题：${(e as Error).message}`);
    }
  },
  reveal: (_def, raw, opts) => parseForRead(raw, opts),
  refs: noRefs,
  remap: identityRemap,
  format: (_def, value) => {
    if (!value || typeof value !== 'object') return null;
    try { return formatDbDesign(parseDbDesign(value)); } catch { return null; }
  },
  sensitive: isSensitiveDef,
  subFields: noSubFields,
};

/** 列表摘要用的一行：N 表 / M 列。 */
export function dbDesignBrief(value: unknown): string | null {
  if (!value || typeof value !== 'object') return null;
  try {
    const doc = parseDbDesign(value);
    const columns = doc.tables.reduce((n, t) => n + t.columns.length, 0);
    return `${doc.tables.length} 表 / ${columns} 列`;
  } catch {
    return null;
  }
}
