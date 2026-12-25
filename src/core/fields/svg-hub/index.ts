// svg-hub（SVG 演示库）：值是一份自描述 JSON（多演示 × 多风格 × 编辑历史）。
//
// 与 visualize 同一条纪律：结构化内容存 JSON，字段定义不复制一份值结构；
// 后端只做「形状归一 + 读出去 + 摘要」，不在后端执行任何 SVG / JS。
import { isCipherBlob } from '../../crypto.ts';
import { displaySensitive } from '../../sensitive.ts';
import { fieldDescribe, identityRemap, isSensitiveDef, noRefs, noSubFields } from '../common.ts';
import { formatSvgHub, parseSvgHub, svgHubHasContent } from '../../../shared/fields/svg-hub/index.ts';
import { hubSubcommands } from '../../../shared/hub.ts';
import type { FieldBehavior, HubDoc } from '../../../shared/fields/types.ts';

function parseForRead(raw: unknown, opts: { mask?: boolean; decrypt?: (blob: unknown) => string }): HubDoc | null {
  if (raw === null || raw === undefined || raw === '') return null;
  let value = raw;
  if (isCipherBlob(value)) {
    const plain = displaySensitive(value, opts);
    if (plain === null) return null;
    value = plain;
  }
  return parseSvgHub(value);
}

export const behavior: FieldBehavior = {
  describe: fieldDescribe(
    'svg-hub',
    'SVG 演示库：一个字段管理多枚 SVG 演示（图标 / 品牌标 / 带动画图形），每个演示可并存多套风格（slots: svg / css / js）并保留最近 5 条编辑历史。CLI `svg-hub list/get/add/put/style/history` 与面板 Peek 工作台同源；单张 HTML 卡片用 visualize。',
    hubSubcommands('svg-hub'),
  ),
  cell: false,
  // 值结构全在值里（slots / history），字段定义没有要补的键。
  normalizeDef: () => {},
  coerce(_def, raw) {
    if (raw === null || raw === undefined || raw === '') return null;
    const doc = parseSvgHub(raw);
    if (!svgHubHasContent(doc)) return null;
    return doc;
  },
  reveal: (_def, raw, opts) => parseForRead(raw, opts),
  refs: noRefs,
  remap: identityRemap,
  format: (_def, value) => {
    if (!value || typeof value !== 'object') return null;
    try { return formatSvgHub(parseSvgHub(value)); } catch { return null; }
  },
  sensitive: isSensitiveDef,
  subFields: noSubFields,
};
