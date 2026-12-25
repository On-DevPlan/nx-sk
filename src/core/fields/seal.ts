// 写入封装的**唯一注册表**。
//
// `Record<FieldType, SealHook | null>` 是编译期兜底：`FIELD_TYPES` 加一项而这里没加，
// `tsc -b` 会报「缺少属性」。`null` 是**显式决定**（这种类型没有类型级的封装逻辑），
// 不是遗漏——真正的遗漏是「键不存在」，编译期就会红。
//
// 为什么只有四个非 null：entrylist 要封每一行的敏感列，table 要封敏感列，
// secret 永远要封，reference 要在写入点查库拒结构引用（#21，不是加密）。
// 其余类型若字段定义标了 `sensitive: true`，走 entries 写入路径里
// 与类型无关的那条标量分支（`sealScalar`），不需要在表里重复一遍。
import type { FieldType, SealHook } from '../../shared/fields/types.ts';
import { canonicalFieldType } from '../../shared/fields/types.ts';
// 需要类型级封装的那几个：实现住在各自的类型目录（src/core/fields/<type>/seal.ts），
// 这里只做「类型 → 封装」这张表。`secret` 没有单独的 seal.ts——它就是通用标量封装本身。
import { seal as sealEntryList } from './entrylist/seal.ts';
import { seal as sealTable } from './table/seal.ts';
import { sealScalar } from './seal-common.ts';
import { seal as sealReference } from './reference/seal.ts';

export const FIELD_SEAL: Record<FieldType, SealHook | null> = {
  text: null,
  textarea: null,
  number: null,
  date: null,
  month: null,
  bool: null,
  select: null,
  tags: null,
  entrylist: sealEntryList,
  table: sealTable,
  source: null,
  shortcut: null,
  secret: sealScalar,
  file: null,
  md: null,
  // reference 引用本身不敏感（被引用内容才敏感，那条边界在 resource resolve 出口执行）；
  // #21：封装做的是「结构引用不收」（模板字段引用要查库才认得出），不是加密。
  reference: sealReference,
  // grill 本身不加密；若字段显式 sensitive，走通用标量封装。
  grill: null,
  // artifact 与 grill 同：值里是展示结构，若字段显式 sensitive 走通用标量封装。
  artifact: null,
  // quick 与 grill / artifact 同：提示词与回答都不是凭据；显式 sensitive 时走通用标量封装。
  quick: null,
  // dbdesign 与 quick / artifact 同：设计图不是凭据；显式 sensitive 时走通用标量封装。
  dbdesign: null,
  // mindmap 同理：节点树不是凭据；显式 sensitive 时走通用标量封装。
  mindmap: null,
  // visualize 同理：卡片片段不是凭据；显式 sensitive 时走通用标量封装。
  visualize: null,
  // svg-hub / html-hub 同理：演示源码不是凭据；显式 sensitive 时走通用标量封装。
  'svg-hub': null,
  'html-hub': null,
};

/** 取某类型的写入封装；没有类型级逻辑时返回 null（调用方再走敏感标量分支）。
 *  旧名 `debug` 经 canonicalFieldType 收口到 `reference`（#124）。 */
export function sealOf(type: string): SealHook | null {
  const key = canonicalFieldType(type);
  return (FIELD_SEAL as Record<string, SealHook | null>)[key] ?? null;
}

