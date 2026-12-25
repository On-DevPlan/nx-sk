// 全站唯一的「更多按钮 + 下拉菜单」组件（任务 #9 第 5 轮，验收纠偏后定稿）。
//
// **基准样式 = 条目头的更多菜单（antd Dropdown）**。第 5 轮第一版做反了——
// 把手写 .blk-menu 面板当基准铺到全站，验收指出「其他跟随条目样式」：
// 所以这里的实现是给统一入口包一层 antd Dropdown，面板走 App.tsx 的
// ConfigProvider 主题，与条目头菜单**逐像素一致**；antd 默认把浮层 portal
// 到 body，块根 overflow:hidden 裁不到（board-bar 的旧用法已验证过）。
//
//   - 触发钮：一律 `.btn.small.ghost.icon-btn` + asset/icon 的 `dots`（⋯ 触发钮全站唯一长相）；
//     `buttonClass` 可附加类（块头传 `.blk-menu-btn` 保留 hover 浮现节奏）。
//   - API 是自定义形状（key / label / icon:IconName / danger / disabled / onClick + 'divider'），
//     调用方不感知 antd；图标只允许引用 asset/icon 功能登记表的名字（同功能禁止第二颗）。
//   - 空 items 不渲染按钮——没有动作就不该有一颗死按钮。
//   - 任务 #94：`searchable` 打开后菜单顶部有一条「搜索操作」输入框（Notion 的
//     「Search actions…」）。动作一多，靠眼睛扫一列文字比按名字打两个字慢得多。
//     过滤只影响**显示**，`onClick` 仍按原始 items 查表，不会因为筛选丢动作。
import { useEffect, useMemo, useRef, useState } from 'react';
import { Dropdown, Input } from 'antd';
import type { InputRef, MenuProps } from 'antd';
import { Icon } from '../../asset/icon/index.tsx';
import type { IconName } from '../../asset/icon/index.tsx';

/** 一条菜单项；`'divider'` 渲染一条分隔线。 */
export interface MoreMenuItem {
  key: string;
  label: string;
  /** asset/icon 登记表里的图标（可选；菜单项不强制配图标）。 */
  icon?: IconName;
  danger?: boolean;
  disabled?: boolean;
  /** 搜索时额外匹配的关键词（label 之外的别名，例如英文动作名）。 */
  keywords?: string;
  onClick: () => void;
}

export type MoreMenuEntry = MoreMenuItem | 'divider';

/** 分隔线只留在两段真实动作之间：筛完只剩一条时不留孤立的分隔线。 */
function tidyDividers(items: MoreMenuEntry[]): MoreMenuEntry[] {
  const out: MoreMenuEntry[] = [];
  for (const it of items) {
    if (it === 'divider') {
      if (!out.length || out[out.length - 1] === 'divider') continue;
      out.push(it);
      continue;
    }
    out.push(it);
  }
  while (out.length && out[out.length - 1] === 'divider') out.pop();
  return out;
}

export function MoreMenu({
  items, label = '更多操作', ariaLabel, title, buttonClass, searchable = false, searchPlaceholder = '搜索操作…', text,
}: {
  /** 菜单项（含 'divider'）。空数组时按钮不渲染。 */
  items: MoreMenuEntry[];
  /** 无障碍名 + 触发钮的 title（title 未给时）。 */
  label?: string;
  ariaLabel?: string;
  /** 触发钮 tooltip；默认用 label。长说明（如版式操作指南）走这里。 */
  title?: string;
  /** 触发钮的附加类（如块头的 hover 浮现 `.blk-menu-btn`）。 */
  buttonClass?: string;
  /** 菜单顶部给一条搜索框（动作多时用；Notion 的 Search actions）。 */
  searchable?: boolean;
  searchPlaceholder?: string;
  /** 给触发钮配一段可见文字（用户评审 N02：条目头里「更多」带字，不再是无标签图标）。 */
  text?: string;
}) {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const searchRef = useRef<InputRef | null>(null);
  // 每次收起都清空：下次打开是完整菜单，而不是上次筛剩下的三条。
  useEffect(() => { if (!open) setQ(''); }, [open]);
  // 打开就把焦点放进搜索框：浮层是 portal 到 body 末尾的，`autoFocus` 在受控重渲染下
  // 靠不住（焦点留在触发钮上，直接打字没有任何反应）。rAF 等浮层挂载后再聚焦。
  useEffect(() => {
    if (!open || !searchable) return undefined;
    const id = requestAnimationFrame(() => searchRef.current?.focus());
    return () => cancelAnimationFrame(id);
  }, [open, searchable]);

  const shown = useMemo(() => {
    if (!searchable) return items;
    const needle = q.trim().toLowerCase();
    if (!needle) return items;
    return tidyDividers(items.filter((it) => it !== 'divider'
      && `${it.label} ${it.keywords || ''}`.toLowerCase().includes(needle)));
  }, [items, q, searchable]);

  if (!items.length) return null;

  const menu: MenuProps = {
    items: shown.map((it, i) => (
      it === 'divider'
        ? { key: `divider-${i}`, type: 'divider' as const }
        : {
            key: it.key,
            label: it.label,
            icon: it.icon ? <Icon name={it.icon} size="md" /> : undefined,
            danger: it.danger,
            disabled: it.disabled,
          }
    )),
    onClick: ({ key, domEvent }) => {
      const hit = items.find((it): it is MoreMenuItem => it !== 'divider' && it.key === key);
      if (hit) { domEvent.stopPropagation(); hit.onClick(); }
      // 搜索模式下菜单是**受控**的（open 由 state 决定），antd 自己关不掉它：
      // 不显式收起来，点完动作浮层会一直盖在正文上。
      if (searchable) setOpen(false);
    },
  };

  const searchBox = searchable ? (
    <div className="more-menu-search">
      <Input
        ref={searchRef}
        size="small"
        allowClear
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder={searchPlaceholder}
        aria-label={searchPlaceholder}
        prefix={<Icon name="search" size="sm" />}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Escape') { e.preventDefault(); setOpen(false); return; }
          if (e.key === 'Enter') {
            const first = shown.find((it): it is MoreMenuItem => it !== 'divider' && !it.disabled);
            if (first) { first.onClick(); setOpen(false); }
          }
        }}
      />
    </div>
  ) : null;

  // 只有可搜索菜单需要受控（搜索框要把浮层收起来）；其余菜单保持 antd 的默认
  // 非受控行为——它们本来就在点动作时自己关，不受这次改动影响。
  const controlled = searchable ? { open, onOpenChange: setOpen } : {};

  return (
    <Dropdown
      trigger={['click']}
      placement="bottomRight"
      {...controlled}
      menu={menu}
      popupRender={(node) => (searchable ? (
        <div className="more-menu" onClick={(e) => e.stopPropagation()}>
          {searchBox}
          {shown.some((it) => it !== 'divider') ? node : <div className="hint pad">没有匹配的操作</div>}
        </div>
      ) : node)}
    >
      <button
        type="button"
        className={`btn small ghost${text ? ' more-menu-trigger' : ' icon-btn'}${buttonClass ? ` ${buttonClass}` : ''}`}
        title={title ?? label}
        aria-label={ariaLabel ?? label}
        aria-haspopup="menu"
        onClick={(e) => e.stopPropagation()}
      ><Icon name="dots" size="sm" />{text ? <span>{text}</span> : null}</button>
    </Dropdown>
  );
}
