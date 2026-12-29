import { defineBehavior } from '../define.ts';
// 自己声明并注册 shared 规格：core 行为入口可被独立 import（不必先等 registry 发现）。
import '../../../shared/fields/source/manifest.ts';
import { badInput } from '../../errors.ts';
import { mdImageIds } from '../md/images.ts';
import { normalizeSourceItems, sourceItemSummary } from './normalize.ts';
import {
  commandResult, commandStatus, commandText, COMMAND_STATUS_LABEL, FILE_STATUS_LABEL,
  fileStatus, taskFiles,
} from '../../../shared/fields/source/command.ts';
import type { FieldBehavior } from '../../../shared/fields/types.ts';
import { identityRemap, identityReveal, isSensitiveDef, noSubFields } from '../common.ts';

/**
 * 原始资料袋：值 = 一组 item（任务 / 附件）。形状与归一规则见 core/fields/source/normalize.ts。
 * 三种入口都认：数组（面板/JSON）、JSON 串（--set）、一段普通文字（--set 随手记）。
 */
const defined = defineBehavior('source', {

  
  cell: false,
  normalizeDef: () => {},
  coerce(def, raw) {
    try {
      return normalizeSourceItems(raw);
    } catch (e) {
      throw badInput(`字段「${def.label}」的原始资料有问题：${(e as Error).message}`);
    }
  },
  reveal: identityReveal,
  refs: (_def, value, opts) => {
    const ids: string[] = [];
    if (!Array.isArray(value)) return ids;
    for (const item of value) {
      if (!item || typeof item !== 'object') continue;
      if (item.kind === 'file' && item.fileId) ids.push(item.fileId);
      // 任务的正文是 markdown：内嵌 `![x](f_xxx)` 是否算引用由调用点的口径决定
      //（导出打包要算；附件中心的「谁引用了它」不算——这是既有行为，P2 不改）。
      // 老 kind=text 也一并认（归一前直接传进来的原始值）。
      else if (opts?.sourceTextImages && (item.kind === 'task' || item.kind === 'text') && typeof item.text === 'string') {
        for (const id of mdImageIds(item.text)) ids.push(id);
      }
    }
    return ids;
  },
  remap: (_def, value, idMap) => {
    if (!Array.isArray(value)) return identityRemap(_def, value, idMap);
    return value.map((item) => {
      if (!item || typeof item !== 'object') return item;
      if (item.kind === 'file' && item.fileId && idMap.has(item.fileId)) {
        return { ...item, fileId: idMap.get(item.fileId) };
      }
      if ((item.kind === 'task' || item.kind === 'text') && typeof item.text === 'string') {
        return {
          ...item,
          text: item.text.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (m: string, alt: string, id: string) => (
            idMap.has(id) ? `![${alt}](${idMap.get(id)})` : m
          )),
        };
      }
      return item;
    });
  },
  format: (_def, value, ctx) => {
    if (!Array.isArray(value)) return null;
    return value.map((item: any) => {
      // 任务 #192：只有任务（task）与附件（file）两种区块；老 kind=text 命令也按任务读。
      const isTask = item?.kind === 'task' || (item?.kind === 'text' && String(item.text || '').startsWith('nx-sk '))
        || (item?.kind === 'text' && item?.status);
      if (isTask) {
        const st = commandStatus(item);
        const stLabel = COMMAND_STATUS_LABEL[st];
        const res = commandResult(item);
        const at = item.executedAt ? `　执行于 ${String(item.executedAt).slice(0, 19).replace('T', ' ')}` : '';
        const ack = item.ackAt ? `　入袋 ${String(item.ackAt).slice(0, 19).replace('T', ' ')}` : '';
        const nFiles = taskFiles(item).length;
        const files = nFiles ? `　附件 ${nFiles} 个` : '';
        return `[任务·${stLabel}] ${commandText(item)}${ack}${at}${files}${res ? `　→ ${res.split('\n')[0].slice(0, 120)}` : ''}`;
      }
      const rec = item.kind === 'file' && item.fileId ? ctx.files?.[item.fileId] : null;
      const body = rec ? `${rec.name}　${rec.path}` : sourceItemSummary(item);
      const mapped = item.mapped?.length ? `　→ 已整理到 ${item.mapped.join('、')}` : '';
      if (item.kind === 'file') {
        const stLabel = FILE_STATUS_LABEL[fileStatus(item)];
        const ack = item.ackAt ? `　入袋 ${String(item.ackAt).slice(0, 19).replace('T', ' ')}` : '';
        return `[附件·${stLabel}] ${item.name || body}${body && body !== item.name ? `　${body}` : ''}${ack}${mapped}`;
      }
      // 其余历史脏值（如归一的旧 text）：按任务/资料文本输出。
      const tag = item.kind === 'text' ? '任务' : (item.kind || '资料');
      return `[${tag}] ${item.name || body}${body && body !== item.name ? `　${body}` : ''}${mapped}`;
    });
  },
  sensitive: isSensitiveDef,
  subFields: noSubFields,
  seal: null,
});

export const behavior: FieldBehavior = defined.behavior;
export const seal = defined.seal;

