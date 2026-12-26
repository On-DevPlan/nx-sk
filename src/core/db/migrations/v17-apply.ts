// v17 数据迁移：把存量 html-hub 字段值里的长内容（slots / history）搬进 field_data_long，
// 字段 JSON 只留元数据 + 演示级 `data: long-data:<id>` 链接（一张入口卡片 = 一个演示一条 long-data，
// value 里装该演示下全部风格的源码与编辑历史）。
//
// 纯 SQL 表达不了「拆 JSON / 生成链接」；迁移事务里同步执行，重复跑幂等（已有 data 链接
// 的演示只同步元信息、不覆盖长记录）。
import type { Conn } from '../driver.ts';
import { nowIso } from '../../ids.ts';
import { compactHtmlHubValue } from '../../hub-long.ts';

export function applyV17(db: Conn): void {
  const rows = db.all(
    `SELECT fd.id AS data_id, fd.value AS value, ef.entry_id AS entry_id, ef.key AS field_key
     FROM field_data fd JOIN entry_fields ef ON ef.id = fd.entry_field_id
     WHERE ef.type = 'html-hub'`,
  );
  const at = nowIso();
  for (const r of rows) {
    const next = compactHtmlHubValue(db, {
      entryId: String(r.entry_id),
      fieldKey: String(r.field_key),
      fieldDataId: String(r.data_id),
      value: r.value,
      at,
    });
    const text = typeof next === 'string' ? next : JSON.stringify(next);
    if (text !== String(r.value)) {
      db.run('UPDATE field_data SET value = :value, updated_at = :at WHERE id = :id', {
        value: text, at, id: String(r.data_id),
      });
    }
  }
}
