// 右侧栏（任务 #94）：条目页的「大纲 / 属性」面板。
//
// 为什么需要它：正文只回答「这一条写了什么」，回答不了「这一条由哪些块组成、现在填到哪」。
// Obsidian / IDE 的右栏就是这个位置：左侧是目录（条目树），中间是正文，右侧是当前文档的
// 结构（大纲 + 属性）。三者同屏，读长条目时不用来回滚。
//
// 纪律：
//   · 纯展示——草稿、脏值、保存全在容器（pages/entries/index.tsx），这里只收 props；
//   · 点击大纲项 = 滚到对应块并聚焦（复用正文已有的 data-block 锚点，不另建一套定位）；
//   · 宽度与折叠是**视图偏好**，落 localStorage（键 nx-sk-rail-*），不进 ui 选择、不进数据。
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { MouseEvent as ReactMouseEvent } from 'react';
import { CloseOutlined, FilterOutlined, SearchOutlined } from '@ant-design/icons';
import { Input } from 'antd';
import { Icon } from '../../asset/icon/index.tsx';
import { AutoTextarea } from '../../components/ui/autoTextarea.tsx';
import { MoreMenu } from '../../components/menu/index.tsx';
import type { MoreMenuEntry } from '../../components/menu/index.tsx';
import { capsOf } from '../../components/fields/index.ts';
import type { FieldDef } from '../../../../shared/fields/types.ts';
import type { SerializedEntry } from '../../../../shared/model.ts';
import type { BlockView } from '../../../../shared/structureTree.ts';
import { isBlank } from '../../../../shared/values.ts';
import { DOC_STYLE_LABELS, docLineText, docStyleOf } from '../../../../shared/docBlocks.ts';
import { displayTitle } from '../../components/blockShell/BlockShell.tsx';
import ViewModeSegment from './ViewModeSegment.tsx';
import type { EntryViewMode } from './useEntryViewMode.ts';

const RAIL_W_KEY = 'nx-sk-rail-w';
const RAIL_COLLAPSED_KEY = 'nx-sk-rail-collapsed';
const RAIL_W_DEFAULT = 248;
const RAIL_W_MIN = 200;
const RAIL_W_MAX = 380;

function loadRailW(): number {
  try {
    const n = Number(localStorage.getItem(RAIL_W_KEY));
    return Number.isFinite(n) && n >= RAIL_W_MIN && n <= RAIL_W_MAX ? n : RAIL_W_DEFAULT;
  } catch {
    return RAIL_W_DEFAULT;
  }
}

export function loadRailCollapsed(): boolean {
  try {
    const saved = localStorage.getItem(RAIL_COLLAPSED_KEY);
    if (saved === '1') return true;
    if (saved === '0') return false;
  } catch { /* 隐私模式 */ }
  return false;
}

export function saveRailCollapsed(v: boolean): void {
  try { localStorage.setItem(RAIL_COLLAPSED_KEY, v ? '1' : '0'); } catch { /* 隐私模式 */ }
}

/** 大纲条目：容器与字段都列，层级用缩进表达（与正文同一棵树）。 */
interface OutlineRow {
  key: string;
  kind: 'field' | 'container';
  depth: number;
  label: string;
  type: string;
  /** 字段有值（空块在大纲里弱化显示）。 */
  filled: boolean;
  /** 自带标题的内置袋（原始资料）：它是暂存区，不是「该填的格子」。 */
  builtin: boolean;
  /** 在已折叠的分组里：正文不渲染它，点它要先展开祖先（否则就是一颗死控件）。 */
  folded: boolean;
  /** 文档块样式（任务 #216）：大纲在这一层显示内容摘要而不是「文本 / 文本 / 文本」。 */
  docStyle: string;
  /** 文档块的样式标签（标题 1 / 待办 / 图片…）。 */
  docTag: string;
}

export default function EntryOutlineRail({
  draft,
  current,
  structure,
  fieldDefs,
  viewMode,
  onJump,
  onSetViewMode,
  onDraftDesc,
  onEditTags,
  namespaces,
  onToggleNamespace,
  onOpenHistory,
  onCopyRef,
  onClose,
  menuItems,
  onlyEmpty,
  onOnlyEmptyChange,
}: {
  draft: { id: string; title: string; desc: string; values: Record<string, unknown> } | null;
  current: SerializedEntry | null;
  structure: BlockView[];
  fieldDefs: FieldDef[];
  viewMode: 'card' | 'doc' | 'canvas';
  /** 滚到某个块并聚焦（key 就是结构树的 key）。 */
  onJump: (key: string) => void;
  /**
   * 任务 #88：切呈现方式（三段选择器：卡片 / 文档 / 画布）。
   * 语义统一成「选中哪一段就切到哪一段」——不再有「切回块视图」那种反向 toggle。
   */
  onSetViewMode: (mode: EntryViewMode) => void;
  /** 任务 #74：条目 desc（一句话说明）从正文面板收进大纲属性区，随「保存」一起提交。 */
  onDraftDesc: (desc: string) => void;
  onEditTags: () => void;
  /**
   * v21：命名空间清单与**成员关系**的编辑入口。
   * 命名空间不再是唯一归属，所以这里是多选：点一下加进这个空间，再点一下移出去；
   * 默认空间收纳全部条目，恒在、不可移出。
   */
  namespaces?: Array<{ id: string; name: string }>;
  onToggleNamespace?: (id: string, member: boolean) => void;
  onOpenHistory: () => void;
  onCopyRef: () => void;
  onClose: () => void;
  /** 右栏头部的「更多」菜单（与页面工具栏条目「更多」同一份动作，任务 #94：功能列表 + 更多按钮 + filter）。 */
  menuItems: MoreMenuEntry[];
  /**
   * 「只看空」筛选（用户评审 N03）：状态上提到条目页——正文里空 source 要跟着它
   * 从折叠条展开成可写形态，所以不再由本组件自己藏一份 useState。
   */
  onlyEmpty: boolean;
  onOnlyEmptyChange: (v: boolean) => void;
}) {
  // —— 左缘拖宽：与左右栏同一条纪律（拖动只改本地预览，松手才落盘） ——
  // 宽度按「右栏自己的右边缘 - 指针 x」算，不用 window.innerWidth：
  // 右栏右缘在 .cols 的 14px 内边距之内，用窗口宽会恒偏 14px。
  const asideRef = useRef<HTMLElement>(null);
  const rightEdge = useRef(0);
  const [w, setW] = useState(loadRailW);
  const wRef = useRef(w);
  const [dragging, setDragging] = useState(false);
  // 大纲的筛选：搜索（本地） + 「只看空字段」开关（状态由条目页持有，见 props 注释）。
  const [q, setQ] = useState('');
  const startDrag = (e: ReactMouseEvent) => {
    e.preventDefault();
    rightEdge.current = asideRef.current?.getBoundingClientRect().right ?? window.innerWidth;
    setDragging(true);
  };
  useEffect(() => {
    if (!dragging) return undefined;
    const move = (ev: MouseEvent) => {
      const next = Math.round(Math.min(RAIL_W_MAX, Math.max(RAIL_W_MIN, rightEdge.current - ev.clientX)));
      wRef.current = next;
      setW(next);
    };
    const up = () => {
      setDragging(false);
      try { localStorage.setItem(RAIL_W_KEY, String(wRef.current)); } catch { /* 隐私模式 */ }
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
    document.body.classList.add('col-resizing');
    return () => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
      document.body.classList.remove('col-resizing');
    };
  }, [dragging]);

  // 任务 #126：右栏高度上限按滚动区实测，不再用 `100vh - 140px` 的固定余量。
  // sticky 的 top:0 相对的是 main.body：顶栏（面包屑）只占约 30px，
  // 而 140px 把右栏底边压到视口上方一大截，正文还在往下走、右栏先没了。
  // 上限 = 滚动区可见高度 − 右栏当前在滚动区里的上偏移（滚过工具条后归零）− .cols 底部内边距，
  // 这样无论没滚还是吸顶，右栏底边都落在正文内容底线上，不悬空。
  useEffect(() => {
    const el = asideRef.current;
    const scroller = el?.closest<HTMLElement>('main.body');
    if (!el || !scroller) return undefined;
    let last = -1;
    const sync = () => {
      const offset = Math.max(0, el.getBoundingClientRect().top - scroller.getBoundingClientRect().top);
      const pad = Number.parseFloat(getComputedStyle(el.parentElement || el).paddingBottom) || 0;
      const next = Math.max(0, Math.round(scroller.clientHeight - offset - pad));
      if (next === last) return;
      last = next;
      el.style.setProperty('--rail-max-h', `${next}px`);
    };
    sync();
    scroller.addEventListener('scroll', sync, { passive: true });
    window.addEventListener('resize', sync);
    const ro = new ResizeObserver(sync);
    ro.observe(scroller);
    // 条目头（48px sticky）只在 draft 到达后才出现：它一插进来，右栏整体下移，
    // 但滚动区高度没变，光盯 scroller 不会触发重算（首屏慢时实测上限会少算 48px）。
    // 盯住滚动内容的第一层，任何顶部高度变化都能让上限跟着重算。
    const wrap = scroller.firstElementChild;
    if (wrap) ro.observe(wrap);
    return () => {
      scroller.removeEventListener('scroll', sync);
      window.removeEventListener('resize', sync);
      ro.disconnect();
    };
  }, [draft?.id]);

  const resetW = useCallback(() => {
    wRef.current = RAIL_W_DEFAULT;
    setW(RAIL_W_DEFAULT);
    try { localStorage.setItem(RAIL_W_KEY, String(RAIL_W_DEFAULT)); } catch { /* 隐私模式 */ }
  }, []);

  // 大纲 = 结构树的前序遍历（容器的子块缩进一档），与正文的层级完全一致。
  // 放进 useMemo：下面的筛选要拿它当依赖，每次渲染重建数组会让筛选白算一遍。
  const rows = useMemo<OutlineRow[]>(() => {
    const defByKey = new Map(fieldDefs.map((f) => [String(f.key), f]));
    const out: OutlineRow[] = [];
    const walk = (parent: string | null, depth: number, folded: boolean) => {
      structure.filter((n) => (n.parent ?? null) === parent).sort((a, b) => a.sort - b.sort)
        .forEach((n) => {
          const def = defByKey.get(n.key);
          // 任务 #218：文档视图里内置「原始资料」（source）不显示成块，大纲也一起藏掉（点了也没正文块）。
          if (viewMode === 'doc' && n.kind === 'field' && capsOf(String(def?.type || n.type)).builtinBag) return;
          // 任务 #216：文档块在大纲里显示「内容摘要 + 样式标签」——一篇文档里
          // 一串「文本 / 文本 / 文本」等于没有大纲，读者要的是「这一句是什么」。
          const style = n.kind === 'field' ? docStyleOf(def) : null;
          const preview = style ? docLineText(draft?.values?.[n.key]) : '';
          out.push({
            key: n.key,
            kind: n.kind,
            depth,
            label: style
              ? (preview ? preview.slice(0, 40) : `空 ${DOC_STYLE_LABELS[style as keyof typeof DOC_STYLE_LABELS]}`)
              : displayTitle(n),
            type: n.kind === 'container' ? 'container' : String(def?.type || n.type || ''),
            filled: n.kind === 'container' || !isBlank(draft?.values?.[n.key]),
            builtin: n.kind === 'field' && capsOf(String(def?.type || n.type)).selfHead,
            folded,
            docStyle: style || '',
            docTag: style ? DOC_STYLE_LABELS[style as keyof typeof DOC_STYLE_LABELS] : '',
          });
          // 折叠容器的子块正文里不渲染，大纲里标成 folded（点击先展开再跳）。
          if (n.kind === 'container') walk(n.key, depth + 1, folded || n.props?.collapsed === true);
        });
    };
    walk(null, 0, false);
    return out;
  }, [structure, fieldDefs, draft?.values, viewMode]);

  const needle = q.trim().toLowerCase();
  // 过滤只作用于字段行；命中的字段保留其祖先容器（否则子块会悬空、看不出层级）。
  const shownRows = useMemo(() => {
    if (!needle && !onlyEmpty) return rows;
    const keep = new Set<string>();
    const parentOf = new Map(structure.map((n) => [n.key, n.parent ?? null]));
    const hit = (r: OutlineRow) => (needle ? r.label.toLowerCase().includes(needle) : true)
      // 内置袋（原始资料）是暂存区、不计完整度，不该出现在「只看空」里。
      && (onlyEmpty ? r.kind === 'field' && !r.filled && !r.builtin : true);
    for (const r of rows) {
      if (!hit(r)) continue;
      keep.add(r.key);
      let p = parentOf.get(r.key) ?? null;
      while (p) { keep.add(p); p = parentOf.get(p) ?? null; }
    }
    return rows.filter((r) => keep.has(r.key));
  }, [rows, structure, needle, onlyEmpty]);

  const total = current?.completeness.total ?? 0;
  const filled = current?.completeness.filled ?? 0;
  const ratio = current?.completeness.ratio ?? 0;
  const tags = current?.tags || [];

  return (
    <aside ref={asideRef} className="entry-rail" style={{ width: w }} aria-label="条目大纲与属性">
      <div
        className={`rail-resizer${dragging ? ' active' : ''}`}
        title="拖动调整右栏宽度（双击恢复默认）"
        onMouseDown={startDrag}
        onDoubleClick={resetW}
      />
      <div className="rail-head">
        <span className="rail-title">大纲</span>
        <span className="grow" />
        {/* 没有选中条目时这些动作全是空操作：宁可不画按钮，也不给一颗点了没反应的钮。 */}
        {draft ? (
          <MoreMenu
            label="大纲更多操作"
            searchable
            searchPlaceholder="搜索操作…"
            items={menuItems}
          />
        ) : null}
        <button
          type="button"
          className="btn small ghost icon-btn"
          title="收起右栏"
          aria-label="收起右栏"
          onClick={onClose}
        ><CloseOutlined /></button>
      </div>

      <div className="rail-body">
        {!draft ? (
          <div className="hint pad">选中一条条目后显示大纲</div>
        ) : (
          <>
            <section className="rail-sec">
              <div className="rail-sec-title">属性</div>
              <div className="rail-props">
                <div className="rail-prop">
                  <span className="rail-prop-k">完整度</span>
                  <span className="rail-prop-v">
                    {total ? `${filled} / ${total} · ${ratio}%` : '—'}
                  </span>
                </div>
                <div className="rail-meter" aria-hidden>
                  <span style={{ width: `${ratio}%` }} />
                </div>
                <div className="rail-prop">
                  <span className="rail-prop-k">呈现</span>
                  <span className="rail-prop-v">
                    {/* 任务 #88：一个胶囊分段控件统管三种呈现（卡片 / 文档 / 画布）。
                        画布态下右栏整个收起（画布占满内容区），切换入口挪到画布工具条。 */}
                    <ViewModeSegment value={viewMode} onChange={onSetViewMode} />
                  </span>
                </div>
                <div className="rail-prop">
                  <span className="rail-prop-k">命名空间</span>
                  <span className="rail-prop-v">
                    {/* #99：从「单选归属」改成「成员多选」——同一条条目可同时属于多个空间。
                        默认空间是隐式全集：恒在、不可移出（没有可减的成员）。 */}
                    <span className="rail-ns-list" data-testid="entry-ns-list">
                      {(namespaces || [{ id: 'ns_default', name: '默认' }]).map((n) => {
                        const isDefault = n.id === 'ns_default';
                        const on = isDefault || (current?.namespaceIds || []).includes(n.id);
                        return (
                          <button
                            key={n.id}
                            type="button"
                            className={'rail-ns-chip' + (on ? ' is-on' : '')}
                            data-testid="entry-ns-chip"
                            data-ns-id={n.id}
                            aria-pressed={on}
                            disabled={isDefault || !current || !onToggleNamespace}
                            title={isDefault
                              ? '默认空间收纳全部条目（不可移出）'
                              : (on ? `点击把条目移出「${n.name}」` : `点击把条目加入「${n.name}」`)}
                            onClick={() => onToggleNamespace?.(n.id, !on)}
                          >
                            {n.name}
                          </button>
                        );
                      })}
                    </span>
                  </span>
                </div>
                <div className="rail-prop">
                  <span className="rail-prop-k">标签</span>
                  <span className="rail-prop-v rail-tags">
                    {tags.length ? tags.map((t) => <span key={t} className="tag chip-tag">#{t}</span>) : <span className="muted">未设置</span>}
                    <button type="button" className="rail-link" onClick={onEditTags} aria-label="编辑条目标签">
                      <Icon name="pencil" size="sm" />
                    </button>
                  </span>
                </div>
                {/* 任务 #74：条目说明不再作为独立输入条占正文面板一整行，收进大纲属性区。
                    语义与原来一致：不是字段（不进完整度、不占块版式），随「保存」一起提交。
                    任务 #76：从单行 input 换成自适应高度的 textarea——说明常是多行文本，
                    单行截断显示不全；换行展示与编辑都保留，保存通道不变。 */}
                <div className="rail-prop">
                  <span className="rail-prop-k">说明</span>
                  <span className="rail-prop-v">
                    <AutoTextarea
                      className="rail-desc-input"
                      minRows={1}
                      value={draft.desc}
                      onChange={onDraftDesc}
                      placeholder="一句话说明：这条是什么（给 agent 认条目用，可留空）"
                      aria-label="条目说明"
                    />
                  </span>
                </div>
              </div>
            </section>

            <section className="rail-sec">
              <div className="rail-sec-title">
                字段
                <span className="rail-count">
                  {(needle || onlyEmpty) ? `${shownRows.filter((r) => r.kind === 'field').length} / ${rows.filter((r) => r.kind === 'field').length}` : rows.filter((r) => r.kind === 'field').length}
                  {' '}个字段
                </span>
              </div>
              <div className="rail-filter">
                <Input
                  size="small"
                  allowClear
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder="筛选字段"
                  aria-label="筛选字段"
                  prefix={<SearchOutlined className="sb-icon" />}
                />
                <button
                  type="button"
                  className={`rail-filter-toggle${onlyEmpty ? ' on' : ''}`}
                  title={onlyEmpty ? '显示全部字段' : '只看还没填的字段'}
                  aria-pressed={onlyEmpty}
                  onClick={() => onOnlyEmptyChange(!onlyEmpty)}
                >
                  <FilterOutlined /> 只看空
                </button>
              </div>
              {rows.length ? (
                <div className="rail-outline">
                  {shownRows.map((r) => (
                    <button
                      key={r.key}
                      type="button"
                      className={`rail-outline-row${r.kind === 'container' ? ' is-container' : ''}${r.filled ? '' : ' is-empty'}${r.folded ? ' is-folded' : ''}`}
                      style={{ paddingLeft: 8 + r.depth * 12 }}
                      title={`${r.label}${r.docTag ? ` · ${r.docTag}` : (r.type ? ` · ${r.type}` : '')}${r.folded ? '（在已折叠的分组里，点击会展开）' : ''}`}
                      onClick={() => onJump(r.key)}
                    >
                      <span className={`rail-outline-label nowrap${r.docStyle ? ' is-doc' : ''}`}>{r.label}</span>
                      {r.kind === 'container' ? <span className="rail-outline-tag">分组</span> : null}
                      {r.docStyle ? <span className="rail-outline-tag is-doc">{r.docTag}</span> : null}
                    </button>
                  ))}
                </div>
              ) : (
                <div className="hint pad">这一条还没有字段</div>
              )}
              {rows.length && !shownRows.length ? <div className="hint pad">没有匹配的字段</div> : null}
            </section>

            <section className="rail-sec">
              <div className="rail-sec-title">操作</div>
              <div className="rail-actions">
                <button type="button" className="btn small ghost rail-action" onClick={onCopyRef}>
                  <Icon name="copy" size="sm" /> 复制条目定位
                </button>
                <button type="button" className="btn small ghost rail-action" onClick={onOpenHistory}>
                  <Icon name="history" size="sm" /> 变化历史
                </button>
              </div>
            </section>
          </>
        )}
      </div>
    </aside>
  );
}
