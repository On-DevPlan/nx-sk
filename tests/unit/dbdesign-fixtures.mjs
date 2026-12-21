// dbdesign 测试共用的用例数据（不是测试文件本身：文件名不带 .test，跑测试时不会被当成用例）。
//
// 从 dbdesign.test.mjs 抽出来的：值契约（dbdesign.test.mjs）与 SQL 识别（dbdesign-sql.test.mjs）
// 两边都要这份 RBAC 设计。直接 import 另一个 *.test.mjs 会把那边的用例再跑一遍
// （Node 的 test runner 只要 import 就会注册），所以单独放一个模块。
import { DBDESIGN_SCHEMA } from '../../src/shared/fields/dbdesign/index.ts';

/** 一份 RBAC 设计（验收用例）：users / roles / permissions / user_roles / role_permissions。 */
export function rbacDesign() {
  return {
    schema: DBDESIGN_SCHEMA,
    dialect: 'postgresql',
    title: 'RBAC 权限模型',
    tables: [
      {
        id: 't1', name: 'users', x: 40, y: 40, comment: '账号',
        columns: [
          { id: 't1.c1', name: 'id', type: 'bigserial', pk: true },
          { id: 't1.c2', name: 'username', type: 'varchar(64)', nullable: false, unique: true, comment: '登录名' },
          { id: 't1.c3', name: 'email', type: 'varchar(255)', nullable: false, unique: true },
          { id: 't1.c4', name: 'created_at', type: 'timestamp', nullable: false, default: 'now()' },
        ],
      },
      {
        id: 't2', name: 'roles', x: 380, y: 40, comment: '角色',
        columns: [
          { id: 't2.c1', name: 'id', type: 'bigserial', pk: true },
          { id: 't2.c2', name: 'code', type: 'varchar(64)', nullable: false, unique: true },
        ],
      },
      {
        id: 't3', name: 'permissions', x: 720, y: 40, comment: '权限点',
        columns: [
          { id: 't3.c1', name: 'id', type: 'bigserial', pk: true },
          { id: 't3.c2', name: 'code', type: 'varchar(128)', nullable: false, unique: true },
        ],
      },
      {
        id: 't4', name: 'user_roles', x: 40, y: 320,
        columns: [
          { id: 't4.c1', name: 'user_id', type: 'bigint', pk: true, ref: { table: 't1', column: 't1.c1' } },
          { id: 't4.c2', name: 'role_id', type: 'bigint', pk: true, ref: { table: 't2', column: 't2.c1' } },
        ],
      },
      {
        id: 't5', name: 'role_permissions', x: 380, y: 320,
        columns: [
          { id: 't5.c1', name: 'role_id', type: 'bigint', pk: true, ref: { table: 't2', column: 't2.c1' } },
          { id: 't5.c2', name: 'permission_id', type: 'bigint', pk: true, ref: { table: 't3', column: 't3.c1' } },
        ],
      },
    ],
    notes: [
      { id: 'n1', tableId: 't1', columnId: 't1.c3', text: '邮箱要建唯一索引', at: '2026-12-21T08:00:00.000Z' },
      { id: 'n2', tableId: 't4', text: '联合主键顺序按 user_id 在前' },
    ],
  };
}
