// schema 版本与 Node 版本下限（唯一权威）。
//
// 两个数字都只在这里出现，其它地方一律 import，避免「一处改了、另一处没改」——
// 这类漂移的表现是「库比程序新」的误判，很难看出来。

/**
 * 当前程序认识的 schema 版本（`meta.schema_version` 的期望值）。
 *
 * v1（2026-11-11）：存储从 store.json 换成 SQLite —— templates / groups / fields /
 * entries / attachments（对齐 nx-kv v2 的统一资源表）+ 三张资源边表 +
 * settings / ui_state / meta。store.json 只在首启被导入一次，运行时不再读写。
 * v2（2026-11-11）：挂载收敛到「具体条目的具体字段」——entry_attach 去 role='source'
 * （source 只是普通字段），删结构级边表 section_attach / field_attach（附件挂在结构上没价值）。
 * v3（2026-11-11）：动态结构/写时复制——条目模板字段字典降级成模板，每个条目自带 entry_fields
 * 行（结构）+ field_data 行（值）；entries 的 "values" JSON 列退役；entry_attach 改挂
 * entry_field_id；quickAdd 不再污染字典；sync 第二阶段把字典缺行补进存量条目（只增不改）。
 * v4（2026-11-11）：字段类型去 DB CHECK——fields.type / entry_fields.type 不再被 CHECK IN
 * 枚举约束（加新字段类型不再需要 schema 迁移）；类型合法性由运行时保证：
 * validateFieldDef 在定义写入点拒绝未知类型，behaviorOf 按 FIELD_TYPES 分派行为，
 * shared/fields/types.ts 仍是类型清单的唯一权威。
 * v5（2026-11-12）：字段值历史——新增 field_history（entry_field_id + 单调 rev + 值快照 +
 * op/source/at）。不建外键（全量重写会 CASCADE 清空，见 v5.sql 注释），
 * 由 writeStore 在重建后清理真正消失字段的历史；写入侧做 diff，只记真实变化。
 * v6（2026-11-18，0.42）：分组变成字段——删 groups 表、fields 去 group_id；
 * 每个分组折成 fields 里 type='group' 的一行（spec 的 keys 引用同条目模板其他字段），
 * 条目结构行也补上组行。底层只剩 field 一种结构（见 migrations/v6-apply.ts）。
 * v7（2026-11-20，0.43）：条目模板容器退役——templates/fields 改名 templates/template_fields，
 * entries.section_id 改成 template_id（只记录创建时用过的模板）；新增 folders 表维护
 * 条目父子关系；旧条目模板各生成一个空 folder 条目，旧条目挂到它下面。
 * v8（2026-11-21，0.44）：KV 模板标记退役——删除 templates.kv 列；模板结构只剩
 * 「字段 + 条目」，密钥是普通 entrylist 字段，不再有 schema 级 KV 标记。
 * v9（2026-11-21，0.44 · 任务 #51）：模板默认标签——templates.tags；模板创建条目时
 * 把默认 tag 带进 entries.tags，agent 可用 tag 直接检索，不必记模板 id。
 * v10（2026-11-22，任务 #63）：条目一句话说明——entries.description（API 上的 `desc`）。
 * `status` 概览与 `entry route` 靠它让 agent 分清「这条是干什么的」；它不是字段，不进完整度。
 * v11（2026-11-29，任务 #69）：条目版式与排序——entries.ext 列（这一条怎么显示，不是字段）。
 * v12（2026-12-04，任务 #76）：条目结构树——entry_fields 加 kind / parent / sort 三列。
 * 归属（孩子自己的 parent）与顺序（兄弟间的 sort）从此只有一份；type='group' 的组字段
 * 折成 kind='container' 的容器行（本步保留 group 类型名做读兼容，第 3 步再删）。
 * entries.ext 的 layout / order 清空——结构树接手后它们不再是真相。
 * v13（2026-12-04，任务 #80）：模板字典也换成结构树——template_fields 加 kind / parent，
 * `sort` 改作兄弟序；type='group' 的组字段折成 kind='container' 的容器行（group 不再是字段类型）。
 * v14（2026-12-06，任务 #86）：条目呈现方式——entries.view_mode（card 卡片块 / doc 整页文档）。
 * 旧条目默认 card，行为零变化；doc 模式的编辑器与创建入口在这一版接入。
 * v15（2026-12-06）：**删除条目模板概念**——非空白模板转成结构相同的条目（值全空），
 * DROP templates / template_fields、entries.template_id、entry_fields.template_field_id；
 * 新建条目改为「空白」或「从现有条目复制结构」。
 * v16（2026-12-13，任务 #98）：**字段身份收敛**——entry_fields.key 换成系统生成的哈希
 * （`f_<sha1(entry_id:旧key)>`，内置 source 用固定常量），label 就是用户起的名称，
 * 旧的一句描述 hint 退役成结构行 meta.comments（评论数组），spec 不再重复 key/label；
 * DROP hint 列。字段行 id 一字不改（值/历史/引用都挂在 id 上）。见 docs/field-identity-v16.md。
 * v17（2026-12-26，任务 #180 / #181）：**内置长数据区 field_data_long**——一个长值一条记录
 * （value + ext JSON），按 field_data_id 归组；html-hub 一张入口卡片（一个演示）一条
 * （该演示下全部风格的 slots / history 搬进去），字段 JSON 只留元数据与 `long-data:<id>` 链接；
 * 不做版本管理。
 * v18（2026-12-26，任务 #182）：**数据修复，无 DDL**——v17 之后被旧进程 / 旧前端按 v17 前形状
 * 回写的 html-hub 值（演示丢了 data 链接、slots 为空）重跑 compact：按演示名认领归属下同名的
 * 卡片级 long-data，把 data / sig / historyCount 补回字段值（内容不丢）。
 * v19（2026-12-31，任务 #87）：**画布视图**——entries.view_mode 增加 canvas 枚举（重建表去旧 CHECK）；
 * 画布节点坐标 / 块间链接 / 摄像机落在 entries.ext.canvas，不新增列。
 * v20（2027-01-02，任务 #96）：**namespace（命名空间）**——新增 namespaces 表 + entries.namespace_id
 * 外键归属；每条条目恰好属于一个空间，老条目默认归入内置「默认」空间（不可重命名/删除），
 * 删除空间时条目迁回默认空间，杜绝孤儿条目。对齐 nx-kv 的分区分类与快速筛选理念。
 * v21（2027-01-02，任务 #99）：**命名空间从「唯一归属」改成「多空间成员」**——新增联接表
 * entry_namespaces(entry_id, namespace_id)（带外键 + 主键 + 反查索引），存**自定义空间**的成员行；
 * 默认空间是**隐式全集**（每个条目天然在默认空间，所以联接表里没有 ns_default 行，
 * 「默认空间 = 全部条目」是读侧口径而不是写入巧合）。老库的 entries.namespace_id 单列归属
 * 搬进联接表后 DROP COLUMN——归属只剩一个事实源。删空间只删它的成员行，条目本身不消失。
 */
export const CURRENT_SCHEMA_VERSION = 21;

/**
 * 运行时最低 Node 版本。
 *
 * `node:sqlite` 22.5.0 起才有，且 22.5–22.12 要加 `--experimental-sqlite` 标志，
 * **22.13.0 起免标志** —— 所以下限只能定在 22.13.0。
 */
export const REQUIRED_NODE_VERSION = '22.13.0';

/**
 * 比较两个 `x.y.z` 版本串。
 * @returns {number} a<b 返回负数，相等 0，a>b 正数
 */
export function compareVersions(a: string, b: string): number {
  const pa = String(a || '0').split('.').map((n) => Number(n) || 0);
  const pb = String(b || '0').split('.').map((n) => Number(n) || 0);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d !== 0) return d;
  }
  return 0;
}

/**
 * 检查当前（或给定）Node 版本是否够用。
 *
 * 为什么要在**业务代码 import 之前**检查：否则用户看到的是
 * `ERR_UNKNOWN_BUILTIN_MODULE: No such built-in module: node:sqlite` 加一段栈，
 * 完全指不出「你的 Node 太老」这个真因。
 */
export function checkNodeVersion(version = process.versions.node): { ok: boolean; version: string; message: string } {
  const cur = String(version || '0.0.0');
  if (compareVersions(cur, REQUIRED_NODE_VERSION) >= 0) {
    return { ok: true, version: cur, message: '' };
  }
  return {
    ok: false,
    version: cur,
    message:
      `nx-sk 需要 Node >= ${REQUIRED_NODE_VERSION}（当前 ${cur}）。\n` +
      '原因：存储层使用 Node 内置 SQLite；22.13 起不再需要 --experimental-sqlite 标志。',
  };
}

