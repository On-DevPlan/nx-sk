// 侧栏的小零件（任务 #175 从 index.tsx 拆出，行数预算）：
// 展开箭头 SbCaret、工具图标、右键菜单包裹 withCtx、搜索结果组 ResultGroup。
import type { ComponentType, ReactNode } from 'react';
import { Dropdown } from 'antd';
import type { MenuProps } from 'antd';
import {
  FileTextOutlined, PaperClipOutlined, ProfileOutlined, SettingOutlined,
} from '@ant-design/icons';
import { DeepSeekLogo } from '../../asset/icon/index.tsx';

export interface ResourceHit {
  locator: string;
  kind: string;
  title: string;
  subtitle: string;
  entryId?: string;
  key?: string;
}

/**
 * 底部工具页的 dsh 图标：DeepSeek 鲸鱼标（品牌实心标，与「交给 DSH」按钮同一颗，任务 #199）。
 * 侧栏其余工具图标是 12px 线稿，这颗用 md（14px）稍大一点才认得出来；颜色仍跟 currentColor。
 */
const DshToolIcon = () => <DeepSeekLogo size="md" className="sb-icon" />;

export const TOOL_ICONS: Record<string, ComponentType<{ className?: string }>> = {
  files: PaperClipOutlined,
  dsh: DshToolIcon,
  settings: SettingOutlined,
};

export const toolIcon = (id: string) => {
  const Icon = TOOL_ICONS[id] || ProfileOutlined;
  return <Icon className="sb-icon" />;
};

/** 给一行挂右键菜单（没有菜单项时原样返回）。 */
export function withCtx(items: MenuProps['items'], row: ReactNode) {
  if (!items || items.length === 0) return row;
  return (
    <Dropdown trigger={['contextMenu']} menu={{ items }}>
      {row}
    </Dropdown>
  );
}

// #41：侧栏展开箭头——细描边 chevron（fill:none + stroke），取代 antd 的实心 caret。
// 类名自带 ant-tree-switcher-icon：antd 的折叠转向规则是
// `.ant-tree-switcher_close .ant-tree-switcher-icon svg`（svg 必须是它的后代），
// 本地构建实测 antd 不给克隆进来的 switcherIcon 合并类，自己带上才挂得上这条规则。
export const SbCaret = () => (
  <span className="sb-caret ant-tree-switcher-icon">
    <svg
      viewBox="0 0 16 16"
      width="12"
      height="12"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M4.5 6.2 8 9.7l3.5-3.5" />
    </svg>
  </span>
);

// #176：树顶「收起全部条目」图标——竖排的 >><<：上下两枚 chevron 指尖相对（collapse-all）。
// 与 SbCaret 同描边口径（细线、圆头、fill:none），视觉上归进侧栏那套线性图标。
export const SbCollapseAllIcon = () => (
  <svg
    viewBox="0 0 16 16"
    width="13"
    height="13"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.5"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M4.5 3.2 8 6.7l3.5-3.5" />
    <path d="M4.5 12.8 8 9.3l3.5 3.5" />
  </svg>
);

export function ResultGroup({ title, items, onOpen }: {
  title: string;
  items: ResourceHit[];
  onOpen: (r: ResourceHit) => void;
}) {
  if (!items.length) return null;
  return (
    <div className="sb-result-group">
      <div className="sb-result-title">{title}</div>
      {items.slice(0, 40).map((r) => (
        <button
          type="button"
          key={`${r.kind}:${r.locator}`}
          className="sb-result-row"
          title={`${r.locator}\n${r.subtitle}`}
          onClick={() => onOpen(r)}
        >
          {r.kind === 'field'
            ? <ProfileOutlined className="sb-icon" />
            : <FileTextOutlined className="sb-icon sb-icon-leaf" />}
          <span className="sb-label nowrap">{r.title}</span>
          <span className="sb-result-sub nowrap">{r.subtitle}</span>
        </button>
      ))}
      {items.length > 40 ? <div className="hint pad">…另有 {items.length - 40} 项</div> : null}
    </div>
  );
}
