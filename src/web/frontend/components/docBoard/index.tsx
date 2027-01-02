// 文档视图（任务 #216）：Notion 式块编辑器。
//
// 与卡片视图共享同一份结构树与值：每个块仍是一行字段（结构行 + field_data）。
//   · 带 docStyle 的字段行 = 文档块（段落/标题/列表/待办/引用/提示/折叠/分割线/代码/链接/图片/附件）；
//   · 无 docStyle 的字段 = 通用字段，走各类型的 doc 适配（两边可编辑）；有 Peek 的字段本身就是按钮。
// 交互：Enter/Shift+Enter 光标处拆块、块首 Backspace 合并/删除、↑↓ 跨块、多行粘贴自动拆块、
// 空块 `/` 打开块类型菜单（分组 + 快捷键提示 + 过滤 + 键盘选择）、拖柄换序、hover 沟槽 +/转换/菜单。
// 卡片视图的「只读合并 md 块」投影在 shared/docBlocks.ts 的 projectCardNodes（读侧计算）。
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FieldDef } from '../../../../shared/fields/types.ts';
import type { BlockView } from '../../../../shared/structureTree.ts';
import { DEFAULT_FIELD_TYPE } from '../../../../shared/fields/types.ts';
import {
  DOC_INDENT_STYLES, DOC_MAX_INDENT, DOC_MEDIA_STYLES, DOC_STYLE_LABELS, DOC_TEXT_STYLES,
  docIndentOf, docOrderedNumbers, docStyleFieldType, docStyleOf, type DocStyle,
} from '../../../../shared/docBlocks.ts';
import { api } from '../../api/client.ts';
import { fileToDataUrl } from '../../api/files.ts';
import { DragProvider } from '../../dnd/engine.tsx';
import type { DragPayload } from '../../dnd/payload.ts';
import { docRoleOf } from '../fields/doc.ts';
import { capsOf } from '../fields/index.ts';
import { isDshEmbedded } from '../../util/dshBridge.ts';
import type { ParsedPasteBlock } from '../../../../shared/docBlocks.ts';
import { docFieldMenuItem, docStyleMenuItems, type DocMenuItem } from './menu.ts';
import DocBlockRow from './DocBlockRow.tsx';
import DocAskBox from './DocAskBox.tsx';
import DocWikilinkRow from './DocWikilinkRow.tsx';
import { useDocLinks } from './useDocLinks.ts';
import type { DocMentionHit } from './DocMentionMenu.tsx';
import { focusBlock } from './focus.ts';
import type { DocBoardProps } from './types.ts';

export type { DocBoardProps, DocAddOptions } from './types.ts';

/** 文档块默认名集合：只有默认名（或空名）才随样式转换改名，用户起过的名字不动。 */
const AUTO_LABELS: ReadonlySet<string> = new Set(Object.values(DOC_STYLE_LABELS));
/** 菜单关闭时给每行的空菜单清单：同一个空数组引用，行 memo 才不会被新 `[]` 打穿。 */
const NO_MENU_ITEMS: DocMenuItem[] = [];
/** 没有 [[双链]] 的块用同一个空数组引用（理由同上）。 */
const NO_WIKILINKS: Array<{ title: string; entryId?: string; status: 'creating' | 'ready' | 'error' }> = [];

/** 只有「默认名」才随样式转换改名：用户起过的名字不动。 */
function namePatchFor(def: FieldDef | null | undefined, style: DocStyle): { name?: string } {
  if (def && !AUTO_LABELS.has(String(def.label || ''))) return {};
  return { name: DOC_STYLE_LABELS[style] };
}

/**
 * 新文档块的默认名：`文本` / `文本 2` / …（同一条目内唯一）。
 * 全叫「文本」会让右侧大纲变成一排同名行，CLI 的 `entry block-set --key 文本` 也直接二义。
 */
function uniqueDocLabel(style: DocStyle, defs: readonly FieldDef[], taken?: ReadonlySet<string>): string {
  const base = DOC_STYLE_LABELS[style];
  const used = new Set(defs.map((f) => String(f.label || '')));
  // 多行粘贴是**循环里连发**：fieldDefs 是本次渲染的旧快照，前几轮刚建的名字不在里面，
  // 会让整轮算出一模一样的默认名（评审实测：两个「无序列表」）。调用方把已用名带进来。
  if (taken) for (const t of taken) used.add(t);
  if (!used.has(base)) return base;
  let i = 2;
  while (used.has(`${base} ${i}`)) i += 1;
  return `${base} ${i}`;
}

/** 当前块是不是「空」：决定转换菜单里能不能换值形状（text ↔ file）或换字段类型。 */
function isBlank(value: unknown): boolean {
  return value === undefined || value === null || value === ''
    || (Array.isArray(value) && value.length === 0);
}

export default function DocBoard(props: DocBoardProps) {
  return (
    <DragProvider>
      <DocBoardInner {...props} />
    </DragProvider>
  );
}

function DocBoardInner({
  structure, fieldDefs, draft, onPatch, onAddAfter, onSetBlock, onRemoveBlock, onMove, onConvertBlock,
  addTypes, convertTypes, fieldActions, entryTitle, entryId, onCommitField, onlyEmpty, notice,
}: DocBoardProps) {
  const [menu, setMenu] = useState<{ key: string; mode: 'add' | 'convert' } | null>(null);
  // 乐观缩进：连按 Tab / Shift+Tab 时，服务端重读还没回来也要按「用户看到的层级」继续加减，
  // 否则第二次按键读到的是旧的 docIndent，又把 1 级提交一遍（实测连按会卡在 1 级）。
  const [indentDraft, setIndentDraft] = useState<Record<string, number>>({});
  // 焦点请求：等新块真的渲染进 DOM 之后再聚焦（不靠 setTimeout 赌时序）。
  const [pendingFocus, setPendingFocus] = useState<{ key: string; where: 'start' | 'end'; caret?: number } | null>(null);
  const focusReq = useCallback((key: string, where: 'start' | 'end' = 'end', caret?: number) => {
    if (key) setPendingFocus({ key, where, caret });
  }, []);

  const defByKey = useMemo(() => new Map(fieldDefs.map((f) => [String(f.key), f])), [fieldDefs]);
  /**
   * 文档视图把容器拍平，但**保留每个块真实的 parent**：拖拽只换顺序、不能顺手把块
   * 从分组里摘出来（切回卡片才发现分组少了一块）。所以这里自己按结构树前序遍历，
   * 而不是拿一份 parent=null 的拍平数组。
   */
  const allBlocks = useMemo<BlockView[]>(() => {
    const kids = new Map<string | null, BlockView[]>();
    for (const n of structure) {
      const p = n.parent ?? null;
      const list = kids.get(p) || [];
      list.push(n);
      kids.set(p, list);
    }
    for (const list of kids.values()) list.sort((a, b) => a.sort - b.sort);
    const out: BlockView[] = [];
    const walk = (parent: string | null) => {
      for (const n of kids.get(parent) || []) {
        if (n.kind === 'container') { walk(n.key); continue; }
        out.push(n);
      }
    };
    walk(null);
    return out;
  }, [structure]);
  // 任务 #218：内置「原始资料」（source）在文档视图里不显示成块——它改由「空块行首空格」
  // 弹出的提问框驱动（问题直接落进 source），不再在正文中间摆一条资料条。
  const blocks = useMemo<BlockView[]>(() => allBlocks.filter((n) => {
    const d = defByKey.get(n.key);
    return !capsOf(String(d?.type || n.type)).builtinBag;
  }), [allBlocks, defByKey]);
  // 有序列表编号用**全量**块算：source 是硬边界（卡片投影在这里切开 run、两侧重新从 1 起），
  // 拿过滤后的 blocks 算会让卡片的断点在文档视图里消失（卡片渲 1、文档标 2）。
  const numbers = useMemo(() => docOrderedNumbers(allBlocks, fieldDefs, draft), [allBlocks, fieldDefs, draft]);
  const dsh = useMemo(() => isDshEmbedded(), []);
  const docLinks = useDocLinks({
    entryId: String(entryId || ''),
    entryTitle: String(entryTitle || ''),
    fieldDefs,
    draftValues: draft,
    blocks,
    onPatch,
    onAddAfter,
    onCommitField,
  });
  const docLinksRef = useRef(docLinks);
  docLinksRef.current = docLinks;
  // 第一块可编辑文字块用更醒目的占位（内置原始资料袋排在前面，不能直接拿 blocks[0]）。
  const firstTextKey = useMemo(() => {
    for (const b of blocks) {
      const d = defByKey.get(b.key);
      const st = d ? docStyleOf(d) : null;
      if ((st && DOC_TEXT_STYLES.has(st)) || docRoleOf(String(d?.type || b.type)) === 'text') return b.key;
    }
    return '';
  }, [blocks, defByKey]);
  useEffect(() => {
    if (!pendingFocus) return undefined;
    if (!blocks.some((b) => b.key === pendingFocus.key)) {
      // 乐观块被回滚（加块请求失败）时请求一直挂着会挡住后续聚焦；块已加载却不含它 → 清掉。
      if (blocks.length) setPendingFocus(null);
      return undefined;
    }
    const raf = requestAnimationFrame(() => {
      focusBlock(pendingFocus.key, pendingFocus.where, pendingFocus.caret);
      setPendingFocus(null);
    });
    return () => cancelAnimationFrame(raf);
  }, [pendingFocus, blocks]);

  const ctx = useMemo<Record<string, unknown>>(() => ({
    entryTitle, entryId, doc: true, onlyEmpty: onlyEmpty === true, onCommitField,
    entryFields: fieldDefs, entryValues: draft, entryStructure: blocks,
  }), [entryTitle, entryId, onlyEmpty, onCommitField, fieldDefs, draft, blocks]);

  // 服务端已经认了某个块的缩进 → 该项乐观值退场（画面不闪）。
  useEffect(() => {
    if (!Object.keys(indentDraft).length) return;
    setIndentDraft((prev) => {
      let changed = false;
      const next: Record<string, number> = {};
      for (const [k, v] of Object.entries(prev)) {
        const f = defByKey.get(k);
        if (f && docIndentOf(f) === v) { changed = true; continue; }
        next[k] = v;
      }
      return changed ? next : prev;
    });
  }, [defByKey, indentDraft]);

  const defOf = useCallback((node: { key: string; label: string; type: string }): FieldDef => (
    defByKey.get(node.key) || ({ key: node.key, label: node.label, type: node.type } as FieldDef)
  ), [defByKey]);

  /** 某个块当前可用的菜单条目：add = 新建（全部样式 + 可加字段）；convert = 当前块可转的目标。 */
  const menuItemsOf = useCallback((def: FieldDef, mode: 'add' | 'convert', blank: boolean): DocMenuItem[] => {
    const fieldsOf = (list: Array<{ type: string; label: string }>) => list.map((t) => docFieldMenuItem(t.type, t.label));
    if (mode === 'add') return [...docStyleMenuItems(), ...fieldsOf(addTypes)];
    const style = docStyleOf(def);
    const mediaNow = style ? DOC_MEDIA_STYLES.has(style) : docRoleOf(String(def.type)) === 'media';
    const styles = docStyleMenuItems().filter((it) => (
      it.style !== 'ref' && (blank || DOC_MEDIA_STYLES.has(String(it.style)) === mediaNow)
    ));
    // 换字段类型只能在空块上做（服务端硬约束：非空拒绝，避免值形状错配）。
    return [...styles, ...(blank ? fieldsOf(convertTypes) : [])];
  }, [addTypes, convertTypes]);

  const closeMenu = useCallback(() => {
    const key = menu?.key;
    setMenu(null);
    if (key) focusReq(key, 'end');
  }, [menu, focusReq]);

  const pickMenu = useCallback((key: string, item: DocMenuItem, mode: 'add' | 'convert') => {
    setMenu(null);
    const node = blocks.find((n) => n.key === key);
    const def = node ? defOf(node) : null;
    if (item.kind === 'style' && item.style) {
      const style = item.style;
      const targetType = docStyleFieldType(style);
      const mediaNow = def
        ? (docStyleOf(def) ? DOC_MEDIA_STYLES.has(docStyleOf(def)!) : docRoleOf(String(def.type)) === 'media')
        : false;
      const wantMedia = targetType === 'file';
      const patch = { docStyle: style, ...namePatchFor(def, style) };
      if (mode === 'convert' && def && wantMedia === mediaNow) {
        // 同值形状：只换样式（不换字段类型，保留内容）。
        void Promise.resolve(onSetBlock(key, patch)).then(() => focusReq(key, 'end'));
      } else if (mode === 'convert' && def) {
        // 空块跨值形状（text <-> file）：连带字段类型一起换。
        void Promise.resolve(onConvertBlock(key, { type: targetType, ...patch }))
          .then(() => focusReq(key, 'end'));
      } else {
        // `+` / 末尾加块：永远新建，不动当前块；默认名取唯一名（文本 / 文本 2 …）。
        const label = uniqueDocLabel(style, fieldDefs);
        void Promise.resolve(onAddAfter(key, { type: targetType, docStyle: style, label, focus: false }))
          .then((added) => { if (typeof added === 'string' && added) focusReq(added, 'end'); });
      }
      return;
    }
    if (item.kind === 'field' && item.type) {
      if (mode === 'convert' && node) {
        void Promise.resolve(onConvertBlock(key, { type: item.type })).then(() => focusReq(key, 'end'));
      } else {
        void Promise.resolve(onAddAfter(key, { type: item.type, label: item.label, focus: false }))
          .then((added) => { if (typeof added === 'string' && added) focusReq(added, 'end'); });
      }
    }
  }, [blocks, defOf, fieldDefs, onAddAfter, onSetBlock, onConvertBlock, focusReq]);

  const splitText = useCallback(async (key: string, before: string, after: string, nextStyle: DocStyle) => {
    // 空列表项 / 空标题 / 空引用里按 Enter：先退出成普通段落（Notion 手感），而不是无限续空块。
    const node = blocks.find((b) => b.key === key);
    const def = node ? defOf(node) : null;
    const curStyle = def ? docStyleOf(def) : null;
    if (before === '' && after === '' && curStyle && curStyle !== 'p' && curStyle !== 'code') {
      void Promise.resolve(onSetBlock(key, { docStyle: 'p', ...namePatchFor(def, 'p') }))
        .then(() => focusReq(key, 'end'));
      return;
    }
    onPatch(key, before);
    // 拆块是「文字改动 + 结构改动」：把当前块的左半句随 add 一起落盘（set），
    // 否则不保存就刷新会看到「原块还是整句 + 新块已有右半句」的重复。
    const added = await onAddAfter(key, {
      type: 'text', docStyle: nextStyle, value: after || undefined,
      label: uniqueDocLabel(nextStyle, fieldDefs), set: { [key]: before }, focus: false,
    });
    if (typeof added === 'string' && added) focusReq(added, 'start');
  }, [blocks, defOf, fieldDefs, onPatch, onAddAfter, onSetBlock, focusReq]);

  const pasteBlocks = useCallback(async (
    key: string, nextCurrent: string, nextBlocks: ParsedPasteBlock[], firstStyle: DocStyle | null,
    firstIndent?: number,
  ) => {
    const node = blocks.find((b) => b.key === key);
    const def = node ? defOf(node) : null;
    const curText = String(draft[key] ?? '').replace(/\r?\n+/g, ' ');
    onPatch(key, nextCurrent);
    // 空块粘贴带 markdown 前缀（# 标题 / - 列表 / 围栏代码…）：当前块切成对应样式；
    // 其它行按各自样式追加成新块。
    if (firstStyle && curText === '' && def) {
      const curStyle = docStyleOf(def);
      const patch: { docStyle?: DocStyle; docIndent?: number } = {};
      if (curStyle !== firstStyle) Object.assign(patch, { docStyle: firstStyle, ...namePatchFor(def, firstStyle) });
      // 首块自带的缩进（从 Notion / README 粘 `  - 子`）也要落到 spec.docIndent。
      if (firstIndent && firstIndent > 0) patch.docIndent = firstIndent;
      if (Object.keys(patch).length) await Promise.resolve(onSetBlock(key, patch));
    }
    let afterKey: string | null = key;
    let setPatch: Record<string, unknown> | undefined = { [key]: nextCurrent };
    // 循环里的 onAddAfter / fieldDefs / blocks 都是**同一次渲染的闭包**，上一轮刚建的块不在里面：
    // 名字自己攒已用集合；父级由服务端按 before 锚点继承（addEntryBlock），块才留在同一容器里。
    const usedNames = new Set(fieldDefs.map((f) => String(f.label || '')));
    for (const blk of nextBlocks) {
      const type = docStyleFieldType(blk.style);
      const value = blk.style === 'divider' ? undefined : (blk.text || undefined);
      const label = uniqueDocLabel(blk.style, fieldDefs, usedNames);
      usedNames.add(label);
      const added = await onAddAfter(afterKey || key, {
        type, docStyle: blk.style, value, label, docIndent: blk.indent,
        docChecked: blk.checked, set: setPatch, focus: false,
      });
      setPatch = undefined;
      if (typeof added === 'string' && added) afterKey = added;
    }
    if (afterKey) focusReq(afterKey, 'end');
  }, [blocks, defOf, draft, fieldDefs, onPatch, onAddAfter, onSetBlock, focusReq]);

  const backspaceStart = useCallback((key: string, value: string, style: DocStyle) => {
    const idx = blocks.findIndex((b) => b.key === key);
    if (idx < 0) return;
    const node = blocks[idx];
    const prev = idx > 0 ? blocks[idx - 1] : null;
    const def = defOf(node);
    const text = String(value ?? '');
    if (text === '') {
      // 列表 / 待办 / 引用等空块：先回退成普通段落（Notion 手感）；已是段落 → 删块。
      if (docStyleOf(def) && style !== 'p') {
        void Promise.resolve(onSetBlock(key, { docStyle: 'p', ...namePatchFor(def, 'p') }))
          .then(() => focusReq(key, 'end'));
        return;
      }
      if (!prev || blocks.length <= 1) return;
      void Promise.resolve(onRemoveBlock(key)).then(() => focusReq(prev.key, 'end'));
      return;
    }
    if (!prev) return;
    const pdef = defOf(prev);
    const pstyle = docStyleOf(pdef);
    const prevEditable = pstyle ? DOC_TEXT_STYLES.has(pstyle) : docRoleOf(String(pdef.type)) === 'text';
    if (!prevEditable) return;
    const prevText = String(draft[prev.key] ?? '').replace(/\r?\n+/g, ' ');
    const merged = prevText + text;
    onPatch(prev.key, merged);
    // 并块同理：把合并后的值随 remove 一起落盘（set），避免刷新后文字丢失/重复。
    void Promise.resolve(onRemoveBlock(key, { set: { [prev.key]: merged } }))
      .then(() => focusReq(prev.key, 'end', prevText.length));
  }, [blocks, defOf, draft, onPatch, onSetBlock, onRemoveBlock, focusReq]);

  const moveFocus = useCallback((key: string, dir: 'up' | 'down') => {
    const idx = blocks.findIndex((b) => b.key === key);
    const step = dir === 'up' ? -1 : 1;
    // 只在文字块之间跳（图片/分割线/特殊字段块不抢输入焦点）。
    for (let i = idx + step; i >= 0 && i < blocks.length; i += step) {
      const b = blocks[i];
      const d = defOf(b);
      const st = docStyleOf(d);
      const editable = st ? DOC_TEXT_STYLES.has(st) : docRoleOf(String(d.type)) === 'text';
      if (!editable) continue;
      focusReq(b.key, dir === 'up' ? 'end' : 'start');
      return;
    }
  }, [blocks, defOf, focusReq]);

  /** 粘贴 / 拖入图片：逐张上传到附件库，再在本块下方插入图片块（值随 add 一起落盘）。 */
  const uploadImages = useCallback(async (key: string, files: File[]) => {
    let afterKey: string | null = key;
    for (const file of files) {
      const content = await fileToDataUrl(file);
      const r = await api<{ id: string }>('/api/files', {
        method: 'POST', body: { content, name: file.name || '粘贴图片.png' },
      });
      const added = await onAddAfter(afterKey, {
        type: 'file', docStyle: 'image', value: r.id, label: uniqueDocLabel('image', fieldDefs), focus: false,
      });
      if (typeof added === 'string' && added) afterKey = added;
    }
  }, [onAddAfter, fieldDefs]);

  /** Tab / Shift+Tab：列表 / 待办缩进一级 / 退一级（只对列表类块生效，范围 0~3）。 */
  const indentBlock = useCallback((key: string, dir: 'in' | 'out') => {
    const node = blocks.find((b) => b.key === key);
    if (!node) return;
    const def = defOf(node);
    const style = docStyleOf(def);
    if (!style || !DOC_INDENT_STYLES.has(style)) return;
    const cur = indentDraft[key] ?? docIndentOf(def);
    const next = Math.max(0, Math.min(DOC_MAX_INDENT, cur + (dir === 'in' ? 1 : -1)));
    if (next === cur) return;
    // 先落乐观值（画面立即缩进），再后台写服务端；失败由 guard 弹 toast。
    setIndentDraft((prev) => ({ ...prev, [key]: next }));
    void Promise.resolve(onSetBlock(key, { docIndent: next })).then(() => focusReq(key, 'end'));
  }, [blocks, defOf, indentDraft, onSetBlock, focusReq]);

  /** Alt+↑↓：与上一个 / 下一个同级块交换位置（只换顺序，不改归属）。 */
  const moveSelf = useCallback((key: string, dir: 'up' | 'down') => {
    const node = blocks.find((b) => b.key === key);
    if (!node) return;
    const parent = node.parent ?? null;
    const siblings = blocks.filter((b) => (b.parent ?? null) === parent);
    const at = siblings.findIndex((b) => b.key === key);
    if (at < 0) return;
    if (dir === 'up') {
      if (at === 0) return;
      onMove(key, { to: parent, before: siblings[at - 1].key });
    } else {
      if (at >= siblings.length - 1) return;
      // 下移 = 插到「下一个兄弟的下一个」之前；没有下一个就接尾。
      onMove(key, { to: parent, before: siblings[at + 2]?.key });
    }
    focusReq(key, 'end');
  }, [blocks, onMove, focusReq]);

  /** Markdown 输入语法（`# ` / `- ` / `1. ` / `[] ` / `> ` / `---` / 围栏）就地换样式。 */
  const mdShortcut = useCallback((key: string, style: DocStyle, text: string) => {
    const node = blocks.find((b) => b.key === key);
    const def = node ? defOf(node) : null;
    const mediaNow = def
      ? (docStyleOf(def) ? DOC_MEDIA_STYLES.has(docStyleOf(def)!) : docRoleOf(String(def.type)) === 'media')
      : false;
    const targetType = docStyleFieldType(style);
    const patch = { docStyle: style, ...namePatchFor(def, style) };
    if (targetType === 'file' ? !mediaNow : mediaNow) {
      // 值形状不同（text <-> file）：此时块还是空的，连字段类型一起换。
      void Promise.resolve(onConvertBlock(key, { type: targetType, ...patch }))
        .then(() => focusReq(key, 'end'));
    } else {
      void Promise.resolve(onSetBlock(key, patch)).then(() => focusReq(key, 'end'));
    }
    if (text) onPatch(key, text);
  }, [blocks, defOf, onConvertBlock, onSetBlock, onPatch, focusReq]);

  const toggleCheck = useCallback((key: string, checked: boolean) => {
    void onSetBlock(key, { docChecked: !checked });
  }, [onSetBlock]);

  const dropOn = useCallback((payload: DragPayload, node: BlockView, edge: 'before' | 'after' | 'left' | 'right') => {
    // 只换顺序，不改归属：落点沿用被拖块原来的父容器（文档视图把容器拍平了，
    // 但「拖一下就被挪回正文」是用户看不见的副作用——切回卡片才发现分组少了块）。
    const dragged = blocks.find((b) => b.key === payload.key);
    const parent = dragged?.parent ?? null;
    const siblings = blocks.filter((b) => (b.parent ?? null) === parent);
    const at = siblings.findIndex((b) => b.key === node.key);
    if (at < 0) {
      // 跨容器拖：落到目标块所在的容器里（用户的视线里就是「插到它前面」）。
      onMove(payload.key, { to: node.parent ?? null, before: node.key });
      return;
    }
    if (edge === 'before' || edge === 'left' || edge === 'right') {
      onMove(payload.key, { to: parent, before: node.key });
      return;
    }
    onMove(payload.key, { to: parent, before: siblings[at + 1]?.key });
  }, [blocks, onMove]);

  const addTail = useCallback(async () => {
    const key = await onAddAfter(null, { type: DEFAULT_FIELD_TYPE, docStyle: 'p', label: uniqueDocLabel('p', fieldDefs), focus: false });
    if (typeof key === 'string' && key) focusReq(key, 'end');
  }, [onAddAfter, fieldDefs, focusReq]);

  // 任务 #217（性能）：行组件 React.memo 之后，传给每行的回调必须是**稳定引用**
  // （否则每次渲染新建的箭头函数会让 120 行全部重渲染）。实现放 ref，对外的 rowHandlers 只建一次。
  const apiRef = useRef({
    closeMenu, pickMenu, splitText, backspaceStart, moveFocus, pasteBlocks, mdShortcut,
    moveSelf, uploadImages, indentBlock, toggleCheck, dropOn, onRemoveBlock,
  });
  apiRef.current = {
    closeMenu, pickMenu, splitText, backspaceStart, moveFocus, pasteBlocks, mdShortcut,
    moveSelf, uploadImages, indentBlock, toggleCheck, dropOn, onRemoveBlock,
  };
  const rowHandlers = useMemo(() => ({
    onOpenMenu: (key: string, mode: 'add' | 'convert') => setMenu({ key, mode }),
    onCloseMenu: () => apiRef.current.closeMenu(),
    onPickMenu: (key: string, item: DocMenuItem, mode: 'add' | 'convert') => apiRef.current.pickMenu(key, item, mode),
    onSplit: (key: string, before: string, after: string, next: DocStyle) => { void apiRef.current.splitText(key, before, after, next); },
    onBackspaceStart: (key: string, v: string, s: DocStyle) => apiRef.current.backspaceStart(key, v, s),
    onMoveFocus: (key: string, dir: 'up' | 'down') => apiRef.current.moveFocus(key, dir),
    onSlash: (key: string) => setMenu({ key, mode: 'convert' }),
    onPasteBlocks: (
      key: string, cur: string, next: ParsedPasteBlock[], firstStyle: DocStyle | null, firstIndent?: number,
    ) => { void apiRef.current.pasteBlocks(key, cur, next, firstStyle, firstIndent); },
    onShortcut: (key: string, style: DocStyle, text: string) => apiRef.current.mdShortcut(key, style, text),
    onMoveBlock: (key: string, dir: 'up' | 'down') => apiRef.current.moveSelf(key, dir),
    onImageFiles: (key: string, files: File[]) => { void apiRef.current.uploadImages(key, files); },
    onIndent: (key: string, dir: 'in' | 'out') => apiRef.current.indentBlock(key, dir),
    onToggleCheck: (key: string, checked: boolean) => apiRef.current.toggleCheck(key, checked),
    onRemoveBlock: (key: string) => { void apiRef.current.onRemoveBlock(key); },
    onDropOn: (payload: DragPayload, node: BlockView, edge: 'before' | 'after' | 'left' | 'right') => apiRef.current.dropOn(payload, node, edge),
    onMentionPick: (key: string, hit: DocMentionHit, nextText: string, _caret: number) => docLinksRef.current.pickMention(key, hit, nextText),
    onAsk: (key: string) => docLinksRef.current.openAsk(key),
  }), []);

  return (
    <div className="board board-doc doc-board">
      {notice ? (
        <div className="board-bar"><span className="tag bad" title={notice}>{notice}</span></div>
      ) : null}
      <div className="board-tree doc-tree">
        {blocks.map((node) => {
          const def = defOf(node);
          const blank = isBlank(draft[node.key]);
          const open = menu?.key === node.key;
          const links = docLinks.wikilinksByBlock[node.key] || NO_WIKILINKS;
          const asking = docLinks.ask?.key === node.key ? docLinks.ask : null;
          return (
            <Fragment key={node.key}>
              <DocBlockRow
                node={node}
                def={def}
                value={draft[node.key]}
                number={numbers.get(node.key)}
                first={node.key === firstTextKey}
                fieldActions={fieldActions}
                ctx={ctx}
                menuOpen={open}
                menuMode={menu?.mode || 'add'}
                menuItems={open ? menuItemsOf(def, menu!.mode, blank) : NO_MENU_ITEMS}
                onPatch={onPatch}
                indent={indentDraft[node.key] ?? docIndentOf(def)}
                {...rowHandlers}
              />
              {links.length ? (
                <DocWikilinkRow
                  items={links}
                  dsh={dsh}
                  busyTitle={docLinks.wikilinkBusy}
                  onOpen={docLinks.openEntry}
                  onDsh={(title) => { void docLinksRef.current.sendWikilinkDsh(title, node.key); }}
                />
              ) : null}
              {asking ? (
                <DocAskBox
                  line={asking.line}
                  total={blocks.length}
                  dsh={dsh}
                  onSubmit={(q) => docLinksRef.current.submitAsk(q, node.key)}
                  onClose={docLinks.closeAsk}
                />
              ) : null}
            </Fragment>
          );
        })}
        {!blocks.length ? (
          <button type="button" className="doc-empty-start" onClick={() => { void addTail(); }}>
            开始写…（点击这里，或按 / 选择块）
          </button>
        ) : null}
        <button type="button" className="doc-add-tail" onClick={() => { void addTail(); }}>
          <span className="doc-add-plus" aria-hidden>+</span>
          <span className="doc-add-label">添加块</span>
        </button>
      </div>
    </div>
  );
}
