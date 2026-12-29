import { defineBehavior } from '../define.ts';
// 自己声明并注册 shared 规格：core 行为入口可被独立 import（不必先等 registry 发现）。
import '../../../shared/fields/reference/manifest.ts';
import { seal as fieldSeal } from './seal.ts';
import { parseLocator, LOCATOR_SCHEME } from '../../../shared/locator.ts';
import { parseRefUrl, type RefUrl } from '../../../shared/ref.ts';
import type { FieldBehavior, RefDoc } from '../../../shared/fields/types.ts';
import { identityRemap, identityReveal, noSubFields } from '../common.ts';

/**
 * reference（资源引用）：值 = **资源定位符**数组的**自描述文档** `{ v: 1, refs: string[] }`
 * ——与 entrylist / table 同一条「形状住在数据里」的纪律。
 *
 * 两类定位符（任务 #124：在内部定位之外补 URL 定位）：
 *   · 内部 `nx-sk://entry/<id>` / `nx-sk://field/<id>/<key>` / `nx-sk://file/<id>`
 *     ——指向本库数据位置，面板可内联实时值、悬浮预览、点击跳转；
 *   · 外部 `http://` / `https://` / `file://` URL——只**引用**资源位置，不持有原始文件
 *     （字段本身改名 reference 的语义：对资源定位的引用，而非自带文件）。
 *
 * 第四条（任务 #21 验收反馈：「debug字段引用具体的字段数据 不要引用结构」
 * 「结果至少是条目/条目-字段」）：**结构引用不收**——`nx-sk://template/…` 在
 * coerce 层就丢弃进 warnings。v15 起没有条目模板，字段定位的 head 只能是条目 id。
 * 引用要绑到**数据位置**，面板的格子才可能内联显示绑定位置的实时值。
 *
 * 三条刻意的取舍（任务 #18 用户裁决）：
 *   - **引用本身不敏感**：sensitive 恒 false，`--mask` 不特殊处理——
 *     敏感的是被引用的内容（密文值在 resolve/预览侧打码，见 modules/resources）。
 *   - **非法引用丢弃并计入 warnings，不炸**：引用是「贴进来的文本」，
 *     脏一条不该让整次写入失败；丢掉的原文进 `warnings` 键，台账与面板都看得见。
 *   - **只收规范形态**：内部定位必须是 `nx-sk://…` 规范串；外部 URL 只收
 *     三种白名单 scheme。复合串是磁盘旧格式，解析层兼容读它，新写入一律规范串。
 */
const defined = defineBehavior('reference', {

  
  cell: false,
  normalizeDef: () => {},
  coerce(def, raw) {
    // 三种入口：数组（面板/JSON）、JSON 串（--set，行数组或整份文档）、单个定位串。
    let list: unknown = raw;
    if (typeof raw === 'string') {
      const s = raw.trim();
      if (!s) return { v: 1, refs: [] } satisfies RefDoc; // 「--set 字段=」（空值）= 清空
      try { list = JSON.parse(s); } catch { list = null; }
      if (list === null) list = [s]; // 不是 JSON 就当单个字符串（URL 里没有逗号语义）
    }
    if (list && typeof list === 'object' && !Array.isArray(list) && Array.isArray((list as RefDoc).refs)) {
      list = (list as RefDoc).refs; // 文档形状（面板整体回传 / --data 给 {v,refs}）
    }
    if (!Array.isArray(list)) list = list === null || list === undefined ? [] : [list];
    const inputs: unknown[] = list as unknown[];
    const refs: string[] = [];
    const warnings: string[] = [];
    for (const item of inputs) {
      const text = String(item ?? '').trim();
      if (!text) continue;
      // 内部定位符：只认规范形态（parse 认旧复合串，但写入点不收）。
      const parts = text.startsWith(LOCATOR_SCHEME) ? parseLocator(text) : null;
      if (parts) {
        // #21：条目模板引用已是历史概念，仍按「结构引用不支持」丢弃。
        if (parts.kind === 'template') {
          warnings.push(`${text}（结构引用不支持：至少引用到条目/条目-字段/附件）`);
          continue;
        }
        const canonical = `${LOCATOR_SCHEME}${parts.kind}/${parts.kind === 'field' ? `${parts.entryId ?? ''}/${parts.key}` : (parts.entryId ?? parts.fileId)}`;
        if (!refs.includes(canonical)) refs.push(canonical);
        continue;
      }
      // 外部 URL（#124）：白名单 scheme，原样存 href；不进 parseLocator（长度/段规则不同）。
      const url: RefUrl | null = parseRefUrl(text);
      if (url) {
        if (!refs.includes(url.href)) refs.push(url.href);
        continue;
      }
      warnings.push(text);
    }
    if (def?.maxItems && refs.length > def.maxItems) {
      warnings.push(`超过上限 ${def.maxItems} 条，多出的已丢弃`);
      refs.length = def.maxItems;
    }
    const doc: RefDoc = { v: 1, refs };
    if (warnings.length) doc.warnings = warnings;
    return doc;
  },
  reveal: identityReveal,
  // 引用附件库的 file locator 算附件引用（fileReferences 的探针认这条载体；
  // URL 与外部文件不算附件引用，导出/清理附件不受影响）。
  refs: (_def, value) => {
    const refs = (value && typeof value === 'object' && Array.isArray((value as RefDoc).refs))
      ? (value as RefDoc).refs
      : [];
    const out: string[] = [];
    for (const r of refs) {
      const parts = parseLocator(r);
      if (parts?.kind === 'file' && parts.fileId) out.push(parts.fileId);
    }
    return out;
  },
  remap: identityRemap,
  format: (_def, value) => {
    const refs = (value && typeof value === 'object' && Array.isArray((value as RefDoc).refs))
      ? (value as RefDoc).refs
      : (Array.isArray(value) ? value.map(String) : []);
    const warnings = (value && typeof value === 'object' && Array.isArray((value as RefDoc).warnings))
      ? (value as RefDoc).warnings!
      : [];
    // 台账只显示计数与定位符列表，**不展开内容**（避免刷屏；内容走 resource resolve）
    const lines = [`引用 ${refs.length} 个资源`];
    for (const r of refs) lines.push(`  ${r}`);
    for (const w of warnings) lines.push(`  [引用已忽略] ${w}`);
    return lines;
  },
  // 引用本身不敏感（预览内容才敏感，那条边界在 resolve/预览出口执行）。
  sensitive: () => false,
  subFields: noSubFields,
  seal: fieldSeal,
});

export const behavior: FieldBehavior = defined.behavior;
export const seal = defined.seal;
