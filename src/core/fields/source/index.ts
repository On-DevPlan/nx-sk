import { badInput } from '../../errors.ts';
import { mdImageIds } from '../md/images.ts';
import { isCommandText, normalizeSourceItems, sourceItemSummary } from './normalize.ts';
import { commandResult, commandStatus, commandText, COMMAND_STATUS_LABEL } from '../../../shared/fields/source/command.ts';
import type { FieldBehavior } from '../../../shared/fields/types.ts';
import { identityRemap, identityReveal, isSensitiveDef, noSubFields, fieldDescribe } from '../common.ts';

/**
 * 原始资料袋：值 = 一组 item（文字/附件/网址）。形状与归一规则见 core/source.js。
 * 三种入口都认：数组（面板/JSON）、JSON 串（--set）、一段普通文字（--set 随手记）。
 */
export const behavior: FieldBehavior = {
  describe: fieldDescribe("source", "原始资料袋：每个条目自带、先乱入后整理的暂存区。值是一条资料一项的数组（文字 / 文件 / 网址 + 整理留痕 mapped），不计完整度、不占分组；整理后应转成 md / file / reference 等正式字段，命令任务用它承载。", [{"cli":"source get","summary":"读原始资料袋（条目 / 状态 / 附件位置）"},{"cli":"source add","summary":"往资料袋里追加一条（文字 / 文件 / 网址）"}]),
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
      // text 的底层是 markdown：内嵌 `![x](f_xxx)` 是否算引用由调用点的口径决定
      //（导出打包要算；附件中心的「谁引用了它」不算——这是既有行为，P2 不改）。
      else if (opts?.sourceTextImages && item.kind === 'text' && typeof item.text === 'string') {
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
      if (item.kind === 'text' && typeof item.text === 'string') {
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
    const kindLabel: Record<string, string> = { text: '文字', file: '附件', url: '网址' };
    return value.map((item: any) => {
      // 任务 #114：命令条目单独标出状态——外部 AI 用 `entry get` 就能看出哪条还没领。
      // 任务 #117：状态扩到 草稿 / 待领取 / 已执行 / 执行失败 / 已删除。
      if (item?.kind === 'text' && isCommandText(item.text)) {
        const st = commandStatus(item);
        const stLabel = COMMAND_STATUS_LABEL[st];
        const res = commandResult(item);
        const at = item.executedAt ? `　执行于 ${String(item.executedAt).slice(0, 19).replace('T', ' ')}` : '';
        const ack = item.ackAt ? `　入袋 ${String(item.ackAt).slice(0, 19).replace('T', ' ')}` : '';
        return `[命令·${stLabel}] ${commandText(item)}${ack}${at}${res ? `　→ ${res.split('\n')[0].slice(0, 120)}` : ''}`;
      }
      const tag = kindLabel[item.kind] || item.kind || '资料';
      const rec = item.kind === 'file' && item.fileId ? ctx.files?.[item.fileId] : null;
      const body = rec ? `${rec.name}　${rec.path}` : sourceItemSummary(item);
      const mapped = item.mapped?.length ? `　→ 已整理到 ${item.mapped.join('、')}` : '';
      return `[${tag}] ${item.name || body}${body && body !== item.name ? `　${body}` : ''}${mapped}`;
    });
  },
  sensitive: isSensitiveDef,
  subFields: noSubFields,
};

