// hub 字段（svg-hub / html-hub）的业务操作：CLI 与面板同源（面板走 HTTP 同一条 action）。
//
// 所有算子（增删演示 / 风格 / 保存 / 历史回滚）都是 shared/hub.ts 的纯函数；
// 这里只负责「定位条目字段 → 调算子 → 过 coerce 写回 / 生成人读输出」。
import { badInput, notFound } from './errors.ts';
import {
  hubAddDemo, hubAddStyle, hubFindDemo, hubListHistory, hubPutSlots,
  hubReadHistory, hubRemoveDemo, hubRemoveStyle, hubRestoreHistory, hubStyleOf, hubSwitchStyle,
  hubUpdateDemo, HUB_META, HUB_SLOTS, hubSummary, hubCounts,
  type HubKind, type HubOpResult,
} from '../shared/hub.ts';
import { formatHubLink, HUB_LINK_ROOT_HINT } from '../shared/hub-link.ts';
import type { HubDemo, HubStyle } from '../shared/fields/types.ts';
import { locateHub, slotsFromFlags, writeHubDoc, type HubLocated } from './hub-store.ts';
import { displayPath, htmlHubDir } from './paths.ts';
import { demoBrief, hubBase as base, type HubDemoBrief } from './hub-brief.ts';
import {
  addLinkedDemo, enrichDemoBrief, hydrateLocStyle, linkedStyleSlots, resolveStyleSlots, tryPutLinked, tryRestoreLinked,
} from './hub-file-service.ts';

export type { HubDemoBrief };

export interface HubCtx {
  entry?: string;
  field?: string;
  demo?: string;
  style?: string;
  search?: string;
  tag?: string[] | string;
  label?: string;
  desc?: string;
  tags?: string[] | string;
  to?: string;
  'copy-from'?: string;
  'style-desc'?: string;
  snapshot?: string;
  file?: string;
  'dry-run'?: boolean;
  [key: string]: unknown;
}

function requireDemo(loc: HubLocated, raw: unknown): HubDemo {
  const demo = hubFindDemo(loc.doc, raw);
  if (!demo) {
    const names = loc.doc.demos.map((d) => d.name).join('、') || '（还没有演示）';
    throw notFound(`演示不存在：${String(raw ?? '').trim()}——现有：${names}`);
  }
  return demo;
}

function requireStyle(demo: HubDemo, raw: unknown): HubStyle {
  const name = String(raw ?? '').trim() || demo.activeStyle || '';
  const style = hubStyleOf(demo, name);
  if (!style) {
    const names = demo.styles.map((s) => s.name).join('、') || '无';
    throw notFound(`风格不存在：${name || '（未指定）'}——演示「${demo.name}」现有：${names}`);
  }
  return style;
}

function blockedToError(res: HubOpResult): never {
  const reason = res.reason || '操作被拒绝';
  throw /不存在/.test(reason) ? notFound(reason) : badInput(reason);
}

function tagsOf(ctx: HubCtx): string[] {
  const raw = ctx.tag;
  if (raw === undefined || raw === null) return [];
  const list = Array.isArray(raw) ? raw : String(raw).split(/[,，、;；]+/);
  return list.map((x) => String(x ?? '').trim().replace(/^#+/, '').toLowerCase()).filter(Boolean);
}

/** 列表演示（可按关键词 / 标签筛选）。 */
export async function listDemos(kind: HubKind, ctx: HubCtx = {}) {
  const loc = await locateHub(kind, ctx.entry, ctx.field);
  const search = String(ctx.search ?? '').trim().toLowerCase();
  const tags = tagsOf(ctx);
  const match = (d: HubDemo) => {
    if (tags.length && !tags.every((t) => d.tags.includes(t))) return false;
    if (!search) return true;
    return [d.name, d.label || '', d.desc || '', ...d.tags].some((x) => String(x).toLowerCase().includes(search));
  };
  const demos = loc.doc.demos.filter(match);
  const briefs = await Promise.all(demos.map(async (d) => (await enrichDemoBrief(kind, d))!));
  return {
    ...base(loc),
    title: loc.doc.title || '',
    summary: hubSummary(loc.doc),
    count: demos.length,
    total: loc.doc.demos.length,
    demos: briefs,
  };
}

export function renderList(d: Awaited<ReturnType<typeof listDemos>>) {
  const lines = [`${d.entryTitle} · 字段「${d.fieldLabel}」· ${d.summary}`];
  if (!d.demos.length) {
    lines.push(d.total ? '（筛选条件下没有匹配的演示）' : `（还没有演示：nx-sk ${d.kind} add --demo <名称>）`);
    return lines.join('\n');
  }
  for (const demo of d.demos) {
    const tags = demo.tags.length ? ` · #${demo.tags.join(' #')}` : '';
    const styles = demo.styles.map((s) => `${s.name}${s.active ? '*' : ''}(${s.historyCount})`).join(' ');
    lines.push(`  ${demo.display}（${demo.name}）  [${styles}]${tags}${demo.desc ? `  — ${demo.desc}` : ''}`);
  }
  return lines.join('\n');
}

/** 读：整份字段 / 一个演示 / 某个风格的源码。 */
export async function getHub(kind: HubKind, ctx: HubCtx = {}) {
  const loc = await locateHub(kind, ctx.entry, ctx.field);
  const briefs = await Promise.all(loc.doc.demos.map(async (d) => (await enrichDemoBrief(kind, d))!));
  const out = {
    ...base(loc),
    title: loc.doc.title || '',
    summary: hubSummary(loc.doc),
    counts: hubCounts(loc.doc),
    demos: briefs,
  };
  if (!String(ctx.demo ?? '').trim()) {
    return { ...out, doc: loc.doc };
  }
  const locH = hydrateLocStyle(kind, loc, ctx.demo, ctx.style);
  const demo = requireDemo(locH, ctx.demo);
  if (ctx['all-styles']) {
    // 读整张入口卡片：一次把该演示下全部风格的源码与历史快照带回（面板点卡片时用这条）。
    const styles = [];
    for (const s of demo.styles) {
      const resolved = await resolveStyleSlots(s);
      styles.push({
        name: s.name,
        desc: s.desc || '',
        active: s.name === demo.activeStyle,
        mode: s.link ? 'file' : 'inline',
        link: s.link || null,
        missing: resolved.missing,
        slots: resolved.slots,
        history: (s.history || []).map((h) => ({ id: h.id, at: h.at })),
        snapshots: s.history || [],
      });
    }
    return {
      ...out,
      demo: demoBrief(kind, demo),
      styles,
      fileRoot: kind === 'html-hub' ? displayPath(htmlHubDir()) : '',
    };
  }
  const style = requireStyle(demo, ctx.style);
  const resolved = await resolveStyleSlots(style);
  return {
    ...out,
    demo: demoBrief(kind, demo),
    style: style.name,
    desc: style.desc || '',
    slots: resolved.slots,
    mode: style.link ? 'file' : 'inline',
    link: style.link || null,
    missing: resolved.missing,
    fileRoot: kind === 'html-hub' ? displayPath(htmlHubDir()) : '',
    history: (style.history || []).map((h) => ({ id: h.id, at: h.at })),
    // v17：紧凑字段值里的编辑历史存在 long-data；这里把完整快照一并带回（面板本地回滚要用）。
    snapshots: style.history || [],
  };
}

export function renderGet(d: Awaited<ReturnType<typeof getHub>>) {
  const r = d as Record<string, any>;
  // 整张入口卡片（--demo --all-styles）：没有 slots 字段但有 styles 数组，先于「整份字段」分支判。
  if (!Array.isArray(r.styles) && !('slots' in d)) {
    const lines = [`${r.entryTitle} · 字段「${r.fieldLabel}」· ${r.summary}`];
    if (r.doc.title) lines.push(r.doc.title);
    if (r.doc.demos.length) {
      for (const demo of r.demos) {
        lines.push(`  ${demo.display}（${demo.name}）· ${demo.styles.length} 套风格 · 当前 ${demo.activeStyle || '无'}`);
      }
    } else {
      lines.push(`（还没有演示：nx-sk ${r.kind} add --demo <名称>）`);
    }
    return lines.join('\n');
  }
  const meta = HUB_META[r.kind as HubKind];
  if (Array.isArray(r.styles)) {
    const lines = [
      `${r.entryTitle} · 字段「${r.fieldLabel}」· 演示「${r.demo.display}」（${r.demo.name}）· ${r.styles.length} 套风格`,
    ];
    if (r.demo.longData) lines.push(`长数据：${r.demo.longData}（整张入口卡片一条）`);
    for (const st of r.styles as Array<Record<string, any>>) {
      lines.push('', `══ 风格 ${st.name}${st.active ? '（当前）' : ''}${st.desc ? ` · ${st.desc}` : ''} ══`);
      if (st.mode === 'file' && st.link) {
        lines.push(`模式：${formatHubLink(st.link)}（根目录 ${r.fileRoot || HUB_LINK_ROOT_HINT}）`);
        if (st.missing?.length) lines.push(`缺失文件：${st.missing.join('、')}`);
      }
      for (const slot of HUB_SLOTS[r.kind as HubKind]) {
        const text = st.slots?.[slot] || '';
        lines.push('', `—— ${meta.slotLabels[slot]}（${text.length} 字符）——`, text);
      }
      if (st.history?.length) {
        lines.push('', `编辑历史（最近 ${st.history.length} 条）：${st.history.map((h: { id: string; at: string }) => `${h.id} @ ${h.at}`).join(' | ')}`);
      }
    }
    return lines.join('\n');
  }
  const lines = [
    `${r.entryTitle} · 字段「${r.fieldLabel}」· 演示「${r.demo.display}」（${r.demo.name}）· 风格 ${r.style}`,
  ];
  if (r.desc) lines.push(`描述：${r.desc}`);
  if (r.mode === 'file' && r.link) {
    lines.push(`模式：${formatHubLink(r.link)}（根目录 ${r.fileRoot || HUB_LINK_ROOT_HINT}）`);
    if (r.missing?.length) lines.push(`缺失文件：${r.missing.join('、')}`);
  }
  for (const slot of HUB_SLOTS[r.kind as HubKind]) {
    const text = r.slots[slot] || '';
    lines.push('', `—— ${meta.slotLabels[slot]}（${text.length} 字符）——`, text);
  }
  if (r.history.length) {
    lines.push('', `编辑历史（最近 ${r.history.length} 条）：${r.history.map((h: { id: string; at: string }) => `${h.id} @ ${h.at}`).join(' | ')}`);
  }
  return lines.join('\n');
}

/** 新建演示（带第一套风格）。 */
export async function addDemo(kind: HubKind, ctx: HubCtx = {}) {
  const loc = await locateHub(kind, ctx.entry, ctx.field);
  if (!String(ctx.demo ?? '').trim()) {
    throw badInput(`缺少 --demo <演示名>（用法: nx-sk ${kind} add --demo 登录按钮 --style minimal --code-${HUB_SLOTS[kind][0]} '…'）`);
  }
  if (ctx.file !== undefined) return addLinkedDemo(kind, loc, ctx);
  const slots = slotsFromFlags(kind, ctx);
  const res = hubAddDemo(loc.doc, {
    name: ctx.demo,
    label: ctx.label,
    desc: ctx.desc,
    tags: ctx.tags,
    style: ctx.style,
    descStyle: ctx['style-desc'],
    slots,
  }, kind);
  if (res.status === 'blocked') blockedToError(res);
  if (res.status === 'skipped') {
    return { status: 'skipped' as const, reason: res.reason || '演示已存在', ...base(loc), demo: demoBrief(kind, res.demo) };
  }
  if (ctx['dry-run']) {
    return {
      status: 'skipped' as const, dryRun: true, ...base(loc),
      wouldAdd: { name: res.demo!.name, style: res.style!.name, slots: Object.entries(slots).map(([k, v]) => `${k}:${v.length}`) },
    };
  }
  await writeHubDoc(loc, res.doc);
  return {
    status: 'ok' as const, ...base(loc), summary: hubSummary(res.doc),
    demo: demoBrief(kind, hubFindDemo(res.doc, res.demo!.name)),
  };
}

export function renderAdd(d: Awaited<ReturnType<typeof addDemo>>) {
  const r = d as Record<string, any>;
  if (r.dryRun) {
    const w = r.wouldAdd as { name: string; style: string; slots?: string[]; file?: string; fileType?: string };
    if (w.file) return `试运行（未落盘）：将新建演示「${w.name}」，首套风格 ${w.style}（文件链接 ${w.fileType || 'file'}: ${w.file}）`;
    return `试运行（未落盘）：将新建演示「${w.name}」，首套风格 ${w.style}（${(w.slots || []).join(' / ') || '空源码'}）`;
  }
  if (r.status === 'skipped') return `跳过：${r.reason}（${r.demo?.display || ''}）`;
  const linkText = r.link?.html ? `（${formatHubLink(r.link)}；根目录 ${r.fileRoot || HUB_LINK_ROOT_HINT}）` : '';
  return `已新建演示「${r.demo?.display || ''}」· ${r.summary}${linkText}`;
}

/** 保存某套风格的源码（自动建风格；有变化才进历史）。 */
export async function putSlots(kind: HubKind, ctx: HubCtx = {}) {
  const loc = await locateHub(kind, ctx.entry, ctx.field);
  const demo = String(ctx.demo ?? '').trim();
  if (!demo) throw badInput(`缺少 --demo <演示名>（用法: nx-sk ${kind} put --demo 登录按钮 --style minimal --code-${HUB_SLOTS[kind][0]} @file）`);
  const style = String(ctx.style ?? '').trim();
  const slots = slotsFromFlags(kind, ctx);
  if (!Object.keys(slots).length) {
    throw badInput(`没有要保存的内容：请给 --code-${HUB_SLOTS[kind].join(' / --code-')}（长内容可写 @文件）`);
  }
  requireDemo(loc, demo);
  const locH = hydrateLocStyle(kind, loc, demo, style || undefined);
  const linked = await tryPutLinked(kind, locH, { demo, style, slots, dryRun: ctx['dry-run'] === true });
  if (linked) return linked;
  const res = hubPutSlots(locH.doc, { demo, style, slots }, kind);
  if (res.status === 'blocked') blockedToError(res);
  if (res.status === 'skipped') {
    return { status: 'skipped' as const, reason: res.reason || '内容无变化', ...base(loc), demo: demo, style: res.style?.name || style };
  }
  if (ctx['dry-run']) {
    return {
      status: 'skipped' as const, dryRun: true, ...base(loc), demo, style: res.style!.name,
      wouldChange: res.changed, historyCount: res.historyCount,
    };
  }
  await writeHubDoc(locH, res.doc);
  return {
    status: 'ok' as const, ...base(loc), demo, style: res.style!.name,
    changed: res.changed, historyCount: res.historyCount, summary: hubSummary(res.doc),
  };
}

export function renderPut(d: Awaited<ReturnType<typeof putSlots>>) {
  const r = d as Record<string, any>;
  if (r.dryRun) return `试运行（未落盘）：将保存 ${r.demo}@${r.style}（改动槽位：${(r.wouldChange || []).join(', ')}）`;
  if (r.status === 'skipped') return `无变化：${r.demo}@${r.style}（${r.reason}）`;
  const wrote = r.filesWritten?.length ? `；已写文件 ${r.filesWritten.join(', ')}` : '';
  return `已保存：${r.demo}@${r.style}（${(r.changed || []).join(', ')}；历史 ${r.historyCount} 条${wrote}）`;
}

/** 删除演示。 */
export async function rmDemo(kind: HubKind, ctx: HubCtx = {}) {
  const loc = await locateHub(kind, ctx.entry, ctx.field);
  const demo = requireDemo(loc, ctx.demo);
  const res = hubRemoveDemo(loc.doc, demo.name);
  if (res.status === 'blocked') blockedToError(res);
  if (ctx['dry-run']) {
    return { status: 'skipped' as const, dryRun: true, ...base(loc), wouldRemove: demoBrief(kind, demo) };
  }
  await writeHubDoc(loc, res.doc);
  return { status: 'ok' as const, ...base(loc), removed: demo.name, summary: hubSummary(res.doc) };
}

export function renderRm(d: Awaited<ReturnType<typeof rmDemo>>) {
  const r = d as Record<string, any>;
  if (r.dryRun) return `试运行（未落盘）：将删除演示「${r.wouldRemove?.display || ''}」`;
  return `已删除演示「${r.removed}」· ${r.summary}`;
}

/** 改演示元信息（--to 改名；--label / --desc / --tags 展示信息）。 */
export async function updateDemo(kind: HubKind, ctx: HubCtx = {}) {
  const loc = await locateHub(kind, ctx.entry, ctx.field);
  const hasAny = ctx.to !== undefined || ctx.label !== undefined || ctx.desc !== undefined || ctx.tags !== undefined;
  if (!hasAny) throw badInput('至少给一项：--to（改演示名）/ --label / --desc / --tags');
  const res = hubUpdateDemo(loc.doc, { name: ctx.demo, to: ctx.to, label: ctx.label, desc: ctx.desc, tags: ctx.tags });
  if (res.status === 'blocked') blockedToError(res);
  if (ctx['dry-run']) {
    return { status: 'skipped' as const, dryRun: true, ...base(loc), wouldUpdate: demoBrief(kind, res.demo) };
  }
  await writeHubDoc(loc, res.doc);
  return { status: 'ok' as const, ...base(loc), demo: demoBrief(kind, res.demo) };
}

export function renderUpdate(d: Awaited<ReturnType<typeof updateDemo>>) {
  const r = d as Record<string, any>;
  if (r.dryRun) return `试运行（未落盘）：将更新演示「${r.wouldUpdate?.name || ''}」`;
  const demo = r.demo as { display: string; name: string; tags: string[] };
  return `已更新演示「${demo.display}」（${demo.name}）· #${demo.tags.join(' #') || '无标签'}`;
}

/** 新增风格。 */
export async function addStyle(kind: HubKind, ctx: HubCtx = {}) {
  const loc = await locateHub(kind, ctx.entry, ctx.field);
  const demo = requireDemo(loc, ctx.demo);
  const style = String(ctx.style ?? '').trim();
  if (!style) throw badInput('缺少 --style <风格名>（如 minimal / dark / duotone）');
  let copyFrom = ctx['copy-from'];
  let slots = slotsFromFlags(kind, ctx);
  const sourceLoc = typeof copyFrom === 'string' && copyFrom.trim()
    ? hydrateLocStyle(kind, loc, demo.name, copyFrom)
    : loc;
  const linkedSlots = typeof copyFrom === 'string' && copyFrom.trim()
    ? await linkedStyleSlots(kind, sourceLoc, demo.name, copyFrom)
    : null;
  if (linkedSlots) {
    if (Object.keys(slots).length) throw badInput('--copy-from 与源码槽位互斥，只能给一个');
    copyFrom = undefined;
    slots = linkedSlots;
  }
  const res = hubAddStyle(sourceLoc.doc, {
    demo: demo.name, style, copyFrom, desc: ctx.desc, slots,
  }, kind);
  if (res.status === 'blocked') blockedToError(res);
  if (res.status === 'skipped') {
    return { status: 'skipped' as const, reason: res.reason || '风格已存在', ...base(loc), demo: demo.name, style };
  }
  if (ctx['dry-run']) {
    return { status: 'skipped' as const, dryRun: true, ...base(loc), demo: demo.name, wouldAddStyle: style, copyFrom: ctx['copy-from'] || '' };
  }
  await writeHubDoc(sourceLoc, res.doc);
  return {
    status: 'ok' as const, ...base(loc), demo: demo.name, style,
    copyFrom: ctx['copy-from'] || '', styles: res.demo!.styles.map((s) => s.name),
  };
}

export function renderAddStyle(d: Awaited<ReturnType<typeof addStyle>>) {
  const r = d as Record<string, any>;
  if (r.dryRun) return `试运行（未落盘）：将给演示「${r.demo}」新增风格 ${r.wouldAddStyle}${r.copyFrom ? `（复制自 ${r.copyFrom}）` : ''}`;
  if (r.status === 'skipped') return `跳过：${r.reason}（${r.demo}@${r.style}）`;
  return `已新增风格 ${r.demo}@${r.style}${r.copyFrom ? `（复制自 ${r.copyFrom}）` : ''} · 现有 ${(r.styles || []).join(' / ')}`;
}

/** 切换当前风格。 */
export async function switchStyle(kind: HubKind, ctx: HubCtx = {}) {
  const loc = await locateHub(kind, ctx.entry, ctx.field);
  const demo = requireDemo(loc, ctx.demo);
  if (!String(ctx.style ?? '').trim()) throw badInput('缺少 --style <风格名>（先用 list / get 看现有风格）');
  const res = hubSwitchStyle(loc.doc, { demo: demo.name, style: ctx.style });
  if (res.status === 'blocked') blockedToError(res);
  if (res.status === 'skipped') {
    return { status: 'skipped' as const, reason: res.reason || '已是当前风格', ...base(loc), demo: demo.name, activeStyle: demo.activeStyle || '' };
  }
  if (ctx['dry-run']) {
    return { status: 'skipped' as const, dryRun: true, ...base(loc), demo: demo.name, wouldSwitch: res.style!.name };
  }
  await writeHubDoc(loc, res.doc);
  return { status: 'ok' as const, ...base(loc), demo: demo.name, activeStyle: res.style!.name };
}

export function renderSwitchStyle(d: Awaited<ReturnType<typeof switchStyle>>) {
  const r = d as Record<string, any>;
  if (r.dryRun) return `试运行（未落盘）：将切换当前风格为 ${r.wouldSwitch}`;
  if (r.status === 'skipped') return `当前风格已是 ${r.activeStyle}（${r.demo}）`;
  return `当前风格：${r.demo}@${r.activeStyle}`;
}

/** 删除风格。 */
export async function rmStyle(kind: HubKind, ctx: HubCtx = {}) {
  const loc = await locateHub(kind, ctx.entry, ctx.field);
  const demo = requireDemo(loc, ctx.demo);
  if (!String(ctx.style ?? '').trim()) throw badInput('缺少 --style <风格名>（要删哪一套风格）');
  const res = hubRemoveStyle(loc.doc, { demo: demo.name, style: ctx.style });
  if (res.status === 'blocked') blockedToError(res);
  if (ctx['dry-run']) {
    return { status: 'skipped' as const, dryRun: true, ...base(loc), demo: demo.name, wouldRemoveStyle: String(ctx.style ?? '') };
  }
  await writeHubDoc(loc, res.doc);
  return { status: 'ok' as const, ...base(loc), demo: demo.name, removed: String(ctx.style ?? ''), activeStyle: res.demo!.activeStyle || '' };
}

export function renderRmStyle(d: Awaited<ReturnType<typeof rmStyle>>) {
  const r = d as Record<string, any>;
  if (r.dryRun) return `试运行（未落盘）：将删除风格 ${r.wouldRemoveStyle}`;
  return `已删除风格 ${r.removed}（当前：${r.activeStyle || '无'}）`;
}

/** 列出某风格的编辑历史。 */
export async function historyList(kind: HubKind, ctx: HubCtx = {}) {
  const loc = hydrateLocStyle(kind, await locateHub(kind, ctx.entry, ctx.field), ctx.demo, ctx.style);
  const demo = requireDemo(loc, ctx.demo);
  const style = requireStyle(demo, ctx.style);
  const r = hubListHistory(loc.doc, { demo: demo.name, style: style.name });
  return { ...base(loc), demo: demo.name, style: style.name, keep: r.keep, history: r.history };
}

export function renderHistoryList(d: Awaited<ReturnType<typeof historyList>>) {
  if (!d.history.length) return `${d.demo}@${d.style} 暂无编辑历史（每次 put 有变化时自动生成，保留最近 ${d.keep} 条）`;
  return [
    `${d.demo}@${d.style} 编辑历史（保留最近 ${d.keep} 条）`,
    ...d.history.map((h) => `  ${h.id}  ${h.at}`),
  ].join('\n');
}

/** 读取某条历史快照的源码。 */
export async function historyRead(kind: HubKind, ctx: HubCtx = {}) {
  const loc = hydrateLocStyle(kind, await locateHub(kind, ctx.entry, ctx.field), ctx.demo, ctx.style);
  const demo = requireDemo(loc, ctx.demo);
  const style = requireStyle(demo, ctx.style);
  const r = hubReadHistory(loc.doc, { demo: demo.name, style: style.name, snapshot: ctx.snapshot });
  if (r.status === 'blocked') throw notFound(r.reason || '历史快照不存在');
  return {
    ...base(loc), demo: demo.name, style: style.name,
    snapshot: r.snapshot!.id, at: r.snapshot!.at, slots: r.snapshot!.slots,
  };
}

export function renderHistoryRead(d: Awaited<ReturnType<typeof historyRead>>) {
  const meta = HUB_META[d.kind];
  const lines = [`历史快照 ${d.snapshot}（${d.at}）· ${d.demo}@${d.style}`];
  for (const slot of HUB_SLOTS[d.kind]) {
    const text = d.slots[slot] || '';
    lines.push('', `—— ${meta.slotLabels[slot]}（${text.length} 字符）——`, text);
  }
  return lines.join('\n');
}

/** 恢复历史快照到当前。 */
export async function historyRestore(kind: HubKind, ctx: HubCtx = {}) {
  const loc = hydrateLocStyle(kind, await locateHub(kind, ctx.entry, ctx.field), ctx.demo, ctx.style);
  const demo = requireDemo(loc, ctx.demo);
  const style = requireStyle(demo, ctx.style);
  if (!String(ctx.snapshot ?? '').trim()) throw badInput('缺少 --snapshot <历史快照 id>（先用 history list 看）');
  const linked = await tryRestoreLinked(kind, loc, {
    demo: demo.name, style: style.name, snapshot: ctx.snapshot, dryRun: ctx['dry-run'] === true,
  });
  if (linked) return linked;
  const res = hubRestoreHistory(loc.doc, { demo: demo.name, style: style.name, snapshot: ctx.snapshot }, kind);
  if (res.status === 'blocked') blockedToError(res);
  if (ctx['dry-run']) {
    return { status: 'skipped' as const, dryRun: true, ...base(loc), demo: demo.name, style: style.name, wouldRestore: String(ctx.snapshot) };
  }
  await writeHubDoc(loc, res.doc);
  return {
    status: 'ok' as const, ...base(loc), demo: demo.name, style: style.name,
    restored: String(ctx.snapshot), historyCount: res.historyCount,
  };
}

export function renderHistoryRestore(d: Awaited<ReturnType<typeof historyRestore>>) {
  const r = d as Record<string, any>;
  if (r.dryRun) return `试运行（未落盘）：将把 ${r.wouldRestore} 恢复到 ${r.demo}@${r.style}`;
  const wrote = r.filesWritten?.length ? `；已写文件 ${r.filesWritten.join(', ')}` : '';
  return `已恢复：${r.demo}@${r.style} ← ${r.restored}（历史 ${r.historyCount} 条${wrote}）`;
}
