// 条目树的纯形状：前后端共用，零运行时依赖。
//
// v15 起 nx-sk 没有「条目模板」：条目是唯一内容节点，任何条目都能有子条目。

/** 条目树节点（`/api/tree` / bootstrap.tree 的最小形状）。 */
export interface TreeNode {
  id: string;
  title: string;
  parent: string | null;
  sort: number;
  tags: string[];
  childCount: number;
  /** 有子条目时就是文件夹；没有子条目也可以是空条目。 */
  hasChildren: boolean;
  /**
   * 最近更新时间（ISO 字符串）。用户评审 N04：侧栏里同前缀的条目要在第二行给区分信息
   * （所属路径 / 更新时间），否则「资阳农村商…」两条分不出谁是谁。历史数据可能没有。
   */
  updatedAt?: string | null;
  /** v21：所属命名空间成员列表（默认空间恒含；同一条条目可同时属于多个空间）。 */
  namespaceIds?: string[];
}