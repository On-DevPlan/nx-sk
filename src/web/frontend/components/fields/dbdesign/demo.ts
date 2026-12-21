// dbdesign 的示例画布：RBAC 权限模型（5 表 + 4 条外键 + 2 条用户评论 + 1 条 AI 评论）。
//
// 空态「载入 RBAC 示例」与验收用例共用这一份——用户点一下就能看到「表之间的关联」长什么样，
// 也能直接导出 PostgreSQL / MySQL 建表语句。数据形状与用户自己画的完全一致（不是特殊形态）。
import { DBDESIGN_SCHEMA } from '../../../../../shared/fields/dbdesign/index.ts';
import type { DbDesignDoc } from '../../../../../shared/fields/types.ts';

export const DEMO_RBAC: DbDesignDoc = {
  v: 1,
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
  // AI 生成的评论单独住 aiNotes（任务 #143）：UI 上与用户评论样式不同，不混进 notes。
  aiNotes: [
    { id: 'a1', tableId: 't4', text: '已确认联合主键顺序：user_id 在前、role_id 在后', at: '2026-12-21T09:00:00.000Z' },
  ],
};
