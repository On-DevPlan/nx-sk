// 文档视图（任务 #216）：Notion 式块编辑器。
//
// 与卡片视图共享同一份结构树与值：每个块仍是一行字段（结构行 + field_data）。
//   · 带 docStyle 的字段行 = 文档块（段落/标题/列表/待办/引用/提示/折叠/分割线/代码/链接/图片/附件）；
//   · 无 docStyle 的字段 = 通用字段，走各类型的 doc 适配（两边可编辑）；有 Peek 的字段本身就是按钮。
// 交互：Enter/Shift+Enter 光标处拆块、块首 Backspace 合并/删除、↑↓ 跨块、多行粘贴自动拆块、
// 空块 `/` 打开块类型菜单（分组 + 快捷键提示 + 过滤 + 键盘选择）、拖柄换序、hover 沟槽 +/转换/菜单。
// 卡片视图的「只读合并 md 块」投影在 shared/docBlocks.ts 的 projectCardNodes（读侧计算）。
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { FieldDef } from '../../../../shared/fields/types.ts';
import { DEFAULT_FIELD_TYPE } from '../../../../shared/fields/types.ts';
import {
  DOC_MEDIA_STYLES, DOC_STYLE_LABELS, DOC_TEXT_STYLES, docOrderedNumbers, docStyleFieldType,
  docStyleOf, type DocStyle,
} from '../../../../shared/docBlocks.ts';
import { DragProvider } from '../../dnd/engine.tsx';
import type { DragPayload } from '../../dnd/payload.ts';
import { docRoleOf } from '../fields/doc.ts';
import type { ParsedPasteBlock } from '../../../../shared/docBlocks.ts';
import { docFieldMenuItem, docStyleMenuItems, type DocMenuItem } from './menu.ts';
import DocBlockRow from './DocBlockRow.tsx';
import { focusBlock } from './focus.ts';
import type { DocBoardProps } from './types.ts';

export type { DocBoardProps, DocAddOptions } from './types.ts';

/** 文档块默认名集合：只有默认名（或空名）才随样式转换改名，用户起过的名字不动。 */
const AUTO_LABELS: ReadonlySet<string> = new Set(Object.values(DOC_STYLE_LABELS));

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
  // 焦点请求：等新块真的渲染进 DOM 之后再聚焦（不靠 setTimeout 赌时序）。
  const [pendingFocus, setPendingFocus] = useState<{ key: string; where: 'start' | 'end'; caret?: number } | null>(null);
  const focusReq = useCallback((key: string, where: 'start' | 'end' = 'end', caret?: number) => {
    if (key) setPendingFocus({ key, where, caret });
  }, []);

  const defByKey = useMemo(() => new Map(fieldDefs.map((f) => [String(f.key), f])), [fieldDefs]);
  const blocks = useMemo(() => structure.filter((n) => n.kind === 'field'), [structure]);
  const numbers = useMemo(() => docOrderedNumbers(blocks, fieldDefs, draft), [blocks, fieldDefs, draft]);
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
    if (!blocks.some((b) => b.key === pendingFocus.key)) return undefined;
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
      blank || DOC_MEDIA_STYLES.has(String(it.style)) === mediaNow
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
    const nameFor = (style: DocStyle) => (def && !AUTO_LABELS.has(String(def.label || '')) ? undefined : DOC_STYLE_LABELS[style]);
    if (item.kind === 'style' && item.style) {
      const style = item.style;
      const targetType = docStyleFieldType(style);
      const mediaNow = def
        ? (docStyleOf(def) ? DOC_MEDIA_STYLES.has(docStyleOf(def)!) : docRoleOf(String(def.type)) === 'media')
        : false;
      const wantMedia = targetType === 'file';
      const patch = { docStyle: style, ...(nameFor(style) ? { name: nameFor(style) } : {}) };
      if (mode === 'convert' && def && wantMedia === mediaNow) {
        // 同值形状：只换样式（不换字段类型，保留内容）。
        void Promise.resolve(onSetBlock(key, patch)).then(() => focusReq(key, 'end'));
      } else if (mode === 'convert' && def) {
        // 空块跨值形状（text <-> file）：连带字段类型一起换。
        void Promise.resolve(onConvertBlock(key, { type: targetType, ...patch }))
          .then(() => focusReq(key, 'end'));
      } else {
        // `+` / 末尾加块：永远新建，不动当前块。
        const label = DOC_STYLE_LABELS[style];
        void Promise.resolve(onAddAfter(key, { type: targetType, docStyle: style, label }))
          .then((added) => { if (typeof added === 'string' && added) focusReq(added, 'end'); });
      }
      return;
    }
    if (item.kind === 'field' && item.type) {
      if (mode === 'convert' && node) {
        void Promise.resolve(onConvertBlock(key, { type: item.type })).then(() => focusReq(key, 'end'));
      } else {
        void Promise.resolve(onAddAfter(key, { type: item.type, label: item.label }))
          .then((added) => { if (typeof added === 'string' && added) focusReq(added, 'end'); });
      }
    }
  }, [blocks, defOf, onAddAfter, onSetBlock, onConvertBlock, focusReq]);

  const splitText = useCallback(async (key: string, before: string, after: string, nextStyle: DocStyle) => {
    // 空列表项 / 空标题 / 空引用里按 Enter：先退出成普通段落（Notion 手感），而不是无限续空块。
    const node = blocks.find((b) => b.key === key);
    const def = node ? defOf(node) : null;
    const curStyle = def ? docStyleOf(def) : null;
    if (before === '' && after === '' && curStyle && curStyle !== 'p' && curStyle !== 'code') {
      void Promise.resolve(onSetBlock(key, { docStyle: 'p', name: DOC_STYLE_LABELS.p }))
        .then(() => focusReq(key, 'end'));
      return;
    }
    onPatch(key, before);
    // 拆块是「文字改动 + 结构改动」：把当前块的左半句随 add 一起落盘（set），
    // 否则不保存就刷新会看到「原块还是整句 + 新块已有右半句」的重复。
    const added = await onAddAfter(key, {
      type: 'text', docStyle: nextStyle, value: after || undefined,
      label: DOC_STYLE_LABELS[nextStyle], set: { [key]: before },
    });
    if (typeof added === 'string' && added) focusReq(added, 'start');
  }, [blocks, defOf, onPatch, onAddAfter, onSetBlock, focusReq]);

  const pasteBlocks = useCallback(async (
    key: string, nextCurrent: string, nextBlocks: ParsedPasteBlock[], firstStyle: DocStyle | null,
  ) => {
    const node = blocks.find((b) => b.key === key);
    const def = node ? defOf(node) : null;
    const curText = String(draft[key] ?? '').replace(/\r?\n+/g, ' ');
    onPatch(key, nextCurrent);
    // 空块粘贴带 markdown 前缀（# 标题 / - 列表 / 围栏代码…）：当前块切成对应样式；
    // 其它行按各自样式追加成新块。
    if (firstStyle && curText === '' && def) {
      const curStyle = docStyleOf(def);
      if (curStyle !== firstStyle) {
        await Promise.resolve(onSetBlock(key, { docStyle: firstStyle, name: DOC_STYLE_LABELS[firstStyle] }));
      }
    }
    let afterKey: string | null = key;
    let setPatch: Record<string, unknown> | undefined = { [key]: nextCurrent };
    for (const blk of nextBlocks) {
      const type = docStyleFieldType(blk.style);
      const value = blk.style === 'divider' ? undefined : (blk.text || undefined);
      const added = await onAddAfter(afterKey || key, {
        type, docStyle: blk.style, value, label: DOC_STYLE_LABELS[blk.style],
        docChecked: blk.checked, set: setPatch,
      });
      setPatch = undefined;
      if (typeof added === 'string' && added) afterKey = added;
    }
    if (afterKey) focusReq(afterKey, 'end');
  }, [blocks, defOf, draft, onPatch, onAddAfter, onSetBlock, focusReq]);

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
        void Promise.resolve(onSetBlock(key, { docStyle: 'p', name: DOC_STYLE_LABELS.p }))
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

  const toggleCheck = useCallback((key: string, checked: boolean) => {
    void onSetBlock(key, { docChecked: !checked });
  }, [onSetBlock]);

  const dropOn = useCallback((payload: DragPayload, node: { key: string }, edge: 'before' | 'after' | 'left' | 'right') => {
    const idx = blocks.findIndex((b) => b.key === node.key);
    if (edge === 'left' || edge === 'right' || edge === 'before') {
      onMove(payload.key, { to: null, before: node.key });
      return;
    }
    onMove(payload.key, { to: null, before: blocks[idx + 1]?.key });
  }, [blocks, onMove]);

  const addTail = useCallback(async () => {
    const key = await onAddAfter(null, { type: DEFAULT_FIELD_TYPE, docStyle: 'p', label: DOC_STYLE_LABELS.p });
    if (typeof key === 'string' && key) focusReq(key, 'end');
  }, [onAddAfter, focusReq]);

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
          return (
            <DocBlockRow
              key={node.key}
              node={node}
              def={def}
              value={draft[node.key]}
              number={numbers.get(node.key)}
              first={node.key === firstTextKey}
              fieldActions={fieldActions}
              ctx={ctx}
              menuOpen={open}
              menuMode={menu?.mode || 'add'}
              menuItems={open ? menuItemsOf(def, menu!.mode, blank) : []}
              onOpenMenu={(key, mode) => setMenu({ key, mode })}
              onCloseMenu={closeMenu}
              onPickMenu={pickMenu}
              onPatch={onPatch}
              onSplit={(key, before, after, next) => { void splitText(key, before, after, next); }}
              onBackspaceStart={backspaceStart}
              onMoveFocus={moveFocus}
              onSlash={(key) => setMenu({ key, mode: 'convert' })}
              onPasteBlocks={(key, cur, next, firstStyle) => { void pasteBlocks(key, cur, next, firstStyle); }}
              onToggleCheck={toggleCheck}
              onRemoveBlock={(key) => { void onRemoveBlock(key); }}
              onDropOn={dropOn}
              accept={(p) => p.key !== node.key}
            />
          );
        })}
        {!blocks.length ? (
          <button type="button" className="doc-empty-start" onClick={() => { void addTail(); }}>
            开始写…（点击这里，或按 / 选择块）
          </button>
        ) : null}
        <button type="button" className="doc-add-tail" onClick={() => { void addTail(); }}>
          <span className="doc-add-plus">+</span> 添加块
        </button>
      </div>
    </div>
  );
}
