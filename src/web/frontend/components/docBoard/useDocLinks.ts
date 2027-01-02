// 文档模式的链接能力（任务 #218）：@ 提及 → 页面链接块、[[标题]] → 临时子条目、空格 → 提问框。
//
// 从 DocBoard 拆出来的原因：
//   · DocBoard 已经贴着行数预算（任务 #216/#217）；这三件事各自带网络副作用与状态，
//     混在渲染组件里会让「块渲染 / 拖拽 / 焦点」与「条目创建 / DSH 发送」互相纠缠；
//   · 网络与导航口径（resource.search / entry add / sendPromptToDsh / requestNavigate）
//     集中在一处，DocBoard 只负责把回调交给行与弹层。
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FieldDef } from '../../../../shared/fields/types.ts';
import type { BlockView } from '../../../../shared/structureTree.ts';
import {
  DOC_TEXT_STYLES, docLineText, docStyleOf,
} from '../../../../shared/docBlocks.ts';
import {
  buildDocAskTask, buildWikilinkDshPrompt, refLocatorsOf, wikilinkTitles,
} from '../../../../shared/docLinks.ts';
import { makeCommandItem } from '../../../../shared/fields/source/command.ts';
import { api } from '../../api/client.ts';
import { useStore } from '../../store.tsx';
import { capsOf } from '../fields/index.ts';
import { docRoleOf } from '../fields/doc.ts';
import { ENTRY_VIEW_ID, entryHash } from '../../util/entryRef.ts';
import { requestNavigate } from '../../util/navigateGuard.ts';
import { buildFieldScenarioPrompt, isDshEmbedded, sendPromptToDsh } from '../../util/dshBridge.ts';
import type { DocAddOptions } from './types.ts';
import type { DocMentionHit } from './DocMentionMenu.tsx';
import type { WikilinkItem } from './DocWikilinkRow.tsx';

type WikiEntry = { id: string; title: string; status: 'creating' | 'ready' | 'error' };

const DOC_TEXT_STYLE_SET: ReadonlySet<string> = DOC_TEXT_STYLES;

function isTextBlockDef(def: FieldDef | undefined): boolean {
  if (!def) return false;
  const style = docStyleOf(def);
  if (style) return DOC_TEXT_STYLE_SET.has(style);
  return docRoleOf(String(def.type)) === 'text';
}

/** 附近几块的文字摘要（上一块 / 本块 / 下一块）——给提问任务与 DSH 提示词一点现场。 */
function snippetOf(def: FieldDef | undefined, value: unknown): string {
  if (!def) return '';
  const style = docStyleOf(def);
  if (style === 'ref') return refLocatorsOf(value).join(' ');
  if (style) return docLineText(value);
  return '';
}

function uniqueRefLabel(defs: readonly FieldDef[]): string {
  const used = new Set(defs.map((f) => String(f.label || '')));
  const base = '页面链接';
  if (!used.has(base)) return base;
  let i = 2;
  while (used.has(`${base} ${i}`)) i += 1;
  return `${base} ${i}`;
}

export interface DocAskState {
  key: string;
  line: number;
}

export interface UseDocLinksInput {
  entryId: string;
  entryTitle: string;
  fieldDefs: FieldDef[];
  draftValues: Record<string, unknown>;
  /** 文档视图里实际渲染的块（已拍平、已去掉隐藏的 source）。 */
  blocks: BlockView[];
  onPatch: (key: string, value: unknown) => void;
  onAddAfter: (key: string | null, opts?: DocAddOptions) => string | void | Promise<string | void>;
  onCommitField?: (key: string, value: unknown) => Promise<boolean | undefined>;
}

export function useDocLinks({
  entryId, entryTitle, fieldDefs, draftValues, blocks, onPatch, onAddAfter, onCommitField,
}: UseDocLinksInput) {
  const { boot, toast, patchUi } = useStore() as any;
  const defByKey = useMemo(() => new Map(fieldDefs.map((f) => [String(f.key), f])), [fieldDefs]);
  const bagDef = useMemo(
    () => fieldDefs.find((d) => capsOf(String(d.type)).builtinBag),
    [fieldDefs],
  );

  const lineOf = useCallback((key: string) => {
    const idx = blocks.findIndex((b) => b.key === key);
    return idx >= 0 ? idx + 1 : Math.max(1, blocks.length);
  }, [blocks]);

  const nearbyOf = useCallback((key: string) => {
    const idx = blocks.findIndex((b) => b.key === key);
    if (idx < 0) return [];
    const out: string[] = [];
    for (const at of [idx - 1, idx, idx + 1]) {
      const b = blocks[at];
      if (!b) continue;
      const text = snippetOf(defByKey.get(b.key), draftValues[b.key]);
      if (text) out.push(text);
    }
    return out;
  }, [blocks, defByKey, draftValues]);

  // —— ① @ 提及 → 页面链接块（底层 reference 字段） ——
  const pickMention = useCallback((key: string, hit: DocMentionHit, nextText: string) => {
    onPatch(key, nextText);
    void Promise.resolve(onAddAfter(key, {
      type: 'reference',
      docStyle: 'ref',
      value: { v: 1, refs: [hit.locator] },
      label: uniqueRefLabel(fieldDefs),
      set: { [key]: nextText },
      focus: false,
    }));
  }, [fieldDefs, onAddAfter, onPatch]);

  // —— ② [[标题]]：收集文档里的占位符标题，按需创建 / 复用临时子条目 ——
  const blockTitles = useMemo(() => {
    const out: Array<{ key: string; titles: string[] }> = [];
    for (const b of blocks) {
      const def = defByKey.get(b.key);
      if (!isTextBlockDef(def)) continue;
      const titles = wikilinkTitles(draftValues[b.key]);
      if (titles.length) out.push({ key: b.key, titles });
    }
    return out;
  }, [blocks, defByKey, draftValues]);
  const wantedKey = blockTitles.map((x) => `${x.key}:${x.titles.join('|')}`).join(';');
  const [wikiMap, setWikiMap] = useState<Record<string, WikiEntry>>({});
  const wikiMapRef = useRef(wikiMap);
  wikiMapRef.current = wikiMap;
  const inflightRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!wantedKey || !entryId) return;
    const titles = [...new Set(blockTitles.flatMap((x) => x.titles))];
    const todo = titles.filter((t) => !wikiMapRef.current[t] && !inflightRef.current.has(t));
    if (!todo.length) return;
    for (const t of todo) inflightRef.current.add(t);
    setWikiMap((prev) => {
      const next = { ...prev };
      for (const t of todo) if (!next[t]) next[t] = { id: '', title: t, status: 'creating' };
      return next;
    });
    void (async () => {
      let list: Array<{ id: string; title: string }> = [];
      try {
        const d = await api<{ entries: Array<{ id: string; title: string }> }>('/api/entries');
        list = Array.isArray(d?.entries) ? d.entries : [];
      } catch { list = []; }
      const byTitle = new Map(list.map((e) => [String(e.title || ''), String(e.id || '')]));
      for (const t of todo) {
        let id = byTitle.get(t) || '';
        if (!id) {
          try {
            const created = await api<{ id?: string }>('/api/entries', {
              method: 'POST',
              body: { title: t, parent: entryId, 'view-mode': 'doc', desc: '[[占位]] 临时子条目（等待补全）' },
            });
            id = String(created?.id || '');
          } catch {
            // 重名 / 并发：按标题回查现有条目（addEntry 全库重名会拒绝）。
            try {
              const d2 = await api<{ entries: Array<{ id: string; title: string }> }>(`/api/entries?q=${encodeURIComponent(t)}`);
              const hit = (d2?.entries || []).find((e) => String(e.title) === t);
              id = String(hit?.id || '');
            } catch { id = ''; }
          }
        }
        setWikiMap((prev) => ({ ...prev, [t]: { id, title: t, status: id ? 'ready' : 'error' } }));
      }
      for (const t of todo) inflightRef.current.delete(t);
    })();
    // blockTitles 由 wantedKey 派生；依赖只钉 wantedKey，避免每次渲染都重跑创建逻辑。
  }, [wantedKey, entryId]);

  const wikilinksByBlock = useMemo<Record<string, WikilinkItem[]>>(() => {
    const out: Record<string, WikilinkItem[]> = {};
    for (const x of blockTitles) {
      out[x.key] = x.titles.map((t) => {
        const hit = wikiMap[t];
        return { title: t, entryId: hit?.id || undefined, status: hit?.status || 'creating' };
      });
    }
    return out;
  }, [blockTitles, wikiMap]);

  const openEntry = useCallback((id: string) => {
    if (!id || id === entryId) return;
    requestNavigate(() => {
      patchUi({ view: ENTRY_VIEW_ID, entry: id, focus: '' });
      window.location.hash = entryHash(id);
    });
  }, [entryId, patchUi]);

  const [wikilinkBusy, setWikilinkBusy] = useState('');
  const sendWikilinkDsh = useCallback(async (title: string, blockKey: string) => {
    if (!isDshEmbedded()) { toast('当前不在 DSH 面板中', 'bad'); return; }
    const hit = wikiMapRef.current[title];
    const prompt = buildWikilinkDshPrompt({
      entryId, entryTitle, title, targetId: hit?.id || undefined,
      line: lineOf(blockKey), total: blocks.length, nearby: nearbyOf(blockKey),
    });
    setWikilinkBusy(title);
    try {
      const res = await sendPromptToDsh(prompt, { entryId });
      if (res.ok) toast(res.reused ? `已交给 DSH（复用会话）补全「${title}」` : `已交给 DSH 补全「${title}」`, 'ok');
      else toast(`交给 DSH 失败：${res.error || '未知错误'}`, 'bad');
    } finally {
      setWikilinkBusy('');
    }
  }, [blocks.length, entryId, entryTitle, lineOf, nearbyOf, toast]);

  // —— ③ 行首空格 → 提问框（问题落进 source；DSH 面板里同时发给 DSH） ——
  const [ask, setAsk] = useState<DocAskState | null>(null);
  const openAsk = useCallback((key: string) => {
    setAsk({ key, line: lineOf(key) });
  }, [lineOf]);
  const closeAsk = useCallback(() => setAsk(null), []);

  const submitAsk = useCallback(async (question: string, key: string): Promise<string | null> => {
    if (!bagDef) { toast('这个条目没有原始资料袋（source）', 'bad'); return null; }
    const bagKey = String(bagDef.key);
    const cur = Array.isArray(draftValues[bagKey]) ? draftValues[bagKey] as unknown[] : [];
    const line = lineOf(key);
    const taskText = buildDocAskTask({
      question, entryId, entryTitle, line, total: Math.max(line, blocks.length),
      nearby: nearbyOf(key),
    });
    const now = new Date().toISOString();
    const id = `s_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
    const task = makeCommandItem(taskText, { id, addedAt: now, ackAt: now });
    const next = [...cur, task];
    onPatch(bagKey, next);
    const ok = onCommitField ? await onCommitField(bagKey, next) : true;
    if (ok === false) { toast('提问入原始资料失败', 'bad'); return null; }
    setAsk(null);
    if (isDshEmbedded()) {
      const fieldCtx = {
        entryId, entryTitle, key: bagKey, label: bagDef.label || '原始资料',
        type: bagDef.type, sensitive: false,
      };
      const opts = { value: next, includeJson: boot?.settings?.fieldCopyIncludeJson === true };
      const res = await sendPromptToDsh(
        buildFieldScenarioPrompt(fieldCtx, opts, { id, text: taskText }), { entryId },
      );
      if (!res.ok) {
        const msg = `已记入原始资料 · 任务 ${id}（交给 DSH 失败：${res.error || '未知错误'}）`;
        toast(msg, 'bad');
        return msg;
      }
      const ack = res.reused
        ? `已记入原始资料并交给 DSH（复用会话）· 任务 ${id}`
        : `已记入原始资料并交给 DSH · 任务 ${id}`;
      toast(ack, 'ok');
      return ack;
    }
    toast(`已记入原始资料袋 · 任务 ${id}`, 'ok');
    return `已记入原始资料 · 任务 ${id}`;
  }, [bagDef, blocks.length, boot, draftValues, entryId, entryTitle, lineOf, nearbyOf, onCommitField, onPatch, toast]);

  return {
    bagDef,
    ask, openAsk, closeAsk, submitAsk,
    pickMention,
    wikilinksByBlock, openEntry, sendWikilinkDsh, wikilinkBusy,
  };
}
