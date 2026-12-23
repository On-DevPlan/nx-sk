// 全站唯一的 SVG 图标出口（任务 #8 第 4 轮：图标按钮化落地的基础设施）。
//
// 三条纪律：
//   1. **一个功能一个图标**：加新图标前先查下面的「功能 → 图标」登记表——
//      同功能必须复用既有图标（比如「确认」全站只有 check 一颗），确属新功能
//      才加新条目并登记进表；禁止给同一个功能画第二个图标。
//   2. **尺寸不写死**：Icon 的 size 只有三档（sm / md / lg），落到
//      styles/tokens/metrics.css 的 --icon-sm / --icon-md / --icon-lg。
//      全站要统一调整图标大小，改 token 即可；不要在组件里传像素宽高。
//   3. **单色线性**（currentColor，strokeWidth 1.2–1.7，viewBox 16）——
//      彩色图标、面性图标不收；状态色由外层按钮的 CSS（.btn.danger 等）给。
//   4. **清晰度**：线稿是按 16 格 viewBox 画的，只有 lg（16px）是 1:1 渲染；
//      sm（12px）会缩到 0.75×、描边掉到 1px 以下发虚，md（14px）是 0.875×。
//      小按钮里如果图标要当主辨识（不是纯装饰），用 lg + 至少 26–28px 的按钮。
//
// 功能 → 图标登记表：
//   添加（行 / 列 / 组 / 条目）              plus
//   删除 / 移除 / 关闭                       x
//   下载                                     download
//   复制（路径 / 定位符 / 原文）             copy
//   编辑（进入编辑态 / 改名 / 改属性）       pencil
//   完成 / 确认 / 勾选（grill ack 同用）     check
//   保存（进度 / 存为模板）                  save
//   预览 / 查看 / 信息                       eye
//   插入图片                                 image
//   上传 / 选择文件 / 导入 ZIP               upload
//   检索（引用资源等）                       search
//   更多 / 设置菜单（⋯ / ⋮ 触发钮）         dots
//   变化历史 / 时间线                        history
//   刷新 / 重新加载                          reload
//   peek 三态：侧边 / 居中 / 整页            pane-side / pane-center / pane-full
//   新窗口打开                               new-tab
//   peek 视图选项                            sliders
//   拖拽手柄（列表项可拖时）                 grip
//   删除到回收箱 / 危险操作                  trash
//   撤销（可撤销的删除）                     undo
//   对调两栏（quick 工作台 / 空块转类型）    swap
//   前进 / 打开箭头（入口卡片的「进入」）    arrow-right
//   展开 / 收起（折叠区、列表行展开）        chevron
//   发送 / 入袋（source 命令输入条）         send
//   自动布局（dbdesign 画布按外键排布）       layout
//   置顶 / 默认条目（目录栏 pin、条目菜单）   pin

import type { ReactNode } from 'react';

export type IconSize = 'sm' | 'md' | 'lg';

export type IconName =
  | 'plus' | 'x' | 'download' | 'copy' | 'pencil' | 'check' | 'save' | 'eye'
  | 'image' | 'upload' | 'search' | 'dots' | 'history' | 'reload'
  | 'pane-side' | 'pane-center' | 'pane-full' | 'new-tab' | 'sliders'
  | 'grip' | 'trash' | 'undo' | 'swap' | 'arrow-right' | 'chevron' | 'send' | 'book' | 'layout' | 'pin';

/** 尺寸三档 → token 变量（定义在 styles/tokens/metrics.css，改那里即全站生效）。 */
const SIZES: Record<IconSize, string> = {
  sm: 'var(--icon-sm)',
  md: 'var(--icon-md)',
  lg: 'var(--icon-lg)',
};

const PATHS: Record<IconName, ReactNode> = {
  plus: <path d="M8 3v10M3 8h10" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />,
  x: <path d="M4.5 4.5l7 7m0-7l-7 7" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />,
  download: <path d="M8 3v7M5 7.5L8 10.5l3-3M2.5 12.5V14h11v-1.5" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />,
  copy: (
    <>
      <rect x="5.5" y="5.5" width="8" height="8" rx="1.5" stroke="currentColor" strokeWidth="1.3" />
      <path d="M10.5 3.5v-.3a1.2 1.2 0 0 0-1.2-1.2H4.2a1.2 1.2 0 0 0-1.2 1.2v5.1a1.2 1.2 0 0 0 1.2 1.2h.3" stroke="currentColor" strokeWidth="1.3" />
    </>
  ),
  pencil: <path d="M11.3 2.7l2 2L5.2 12.8l-2.6.6.6-2.6z" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />,
  check: <path d="M3.2 8.4l3.1 3.1 6.5-7" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />,
  save: (
    <>
      <path d="M3 3h8.5L13.5 5v8H3z" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
      <path d="M5.5 3v3.5h5V3M5.5 13V9.5h5V13" stroke="currentColor" strokeWidth="1.3" />
    </>
  ),
  eye: (
    <>
      <path d="M1.5 8s2.4-4.3 6.5-4.3S14.5 8 14.5 8s-2.4 4.3-6.5 4.3S1.5 8 1.5 8z" stroke="currentColor" strokeWidth="1.2" />
      <circle cx="8" cy="8" r="2" stroke="currentColor" strokeWidth="1.2" />
    </>
  ),
  image: (
    <>
      <rect x="2.5" y="3" width="11" height="10" rx="1.5" stroke="currentColor" strokeWidth="1.3" />
      <circle cx="5.8" cy="6.3" r="1" fill="currentColor" />
      <path d="M3.5 11.5l3-3 2.5 2.5 2-2 2 2" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
    </>
  ),
  upload: <path d="M8 10V3M5 5.5L8 2.5l3 3M2.5 11v2.5h11V11" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />,
  search: (
    <>
      <circle cx="7" cy="7" r="4.2" stroke="currentColor" strokeWidth="1.3" />
      <path d="M10.2 10.2l3.6 3.6" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
    </>
  ),
  dots: (
    <>
      <circle cx="8" cy="3.5" r="1.1" fill="currentColor" />
      <circle cx="8" cy="8" r="1.1" fill="currentColor" />
      <circle cx="8" cy="12.5" r="1.1" fill="currentColor" />
    </>
  ),
  history: (
    <>
      <path d="M8 4.2V8l2.6 1.8" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M2.6 8a5.4 5.4 0 1 0 1.6-3.8L2.5 5.9M2.5 3.4v2.5H5" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
    </>
  ),
  reload: (
    <>
      <path d="M13.2 8a5.2 5.2 0 1 1-1.5-3.7L13.4 6" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
      <path d="M13.5 3.4V6h-2.6" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
    </>
  ),
  'pane-side': (
    <>
      <rect x="2.4" y="2.6" width="11.2" height="10.8" rx="2.1" stroke="currentColor" strokeWidth="1.3" />
      <rect x="3.5" y="3.7" width="3.4" height="8.6" rx="1.1" fill="currentColor" />
    </>
  ),
  'pane-center': (
    <>
      <rect x="2.4" y="2.6" width="11.2" height="10.8" rx="2.1" stroke="currentColor" strokeWidth="1.3" />
      <rect x="5.2" y="4.8" width="5.6" height="6.4" rx="1.1" fill="currentColor" />
    </>
  ),
  'pane-full': (
    <>
      <rect x="2.4" y="2.6" width="11.2" height="10.8" rx="2.1" stroke="currentColor" strokeWidth="1.3" />
      <path d="M3.6 5.9h8.8" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
    </>
  ),
  'new-tab': (
    <>
      <rect x="4.6" y="2.4" width="8.9" height="9.6" rx="2" stroke="currentColor" strokeWidth="1.3" />
      <rect x="2.5" y="4.8" width="8.9" height="8.8" rx="2" style={{ fill: 'var(--paper)' }} stroke="currentColor" strokeWidth="1.3" />
    </>
  ),
  sliders: (
    <>
      <path d="M2.6 5.2h10.8M2.6 10.8h10.8" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
      <circle cx="6.1" cy="5.2" r="1.7" style={{ fill: 'var(--paper)' }} stroke="currentColor" strokeWidth="1.3" />
      <circle cx="10" cy="10.8" r="1.7" style={{ fill: 'var(--paper)' }} stroke="currentColor" strokeWidth="1.3" />
    </>
  ),
  // 拖拽手柄：两列点（列表项可拖时用）。与 .btn 的线条风一致，点用 currentColor。
  grip: (
    <>
      <circle cx="6" cy="4.5" r="1" fill="currentColor" />
      <circle cx="10" cy="4.5" r="1" fill="currentColor" />
      <circle cx="6" cy="8" r="1" fill="currentColor" />
      <circle cx="10" cy="8" r="1" fill="currentColor" />
      <circle cx="6" cy="11.5" r="1" fill="currentColor" />
      <circle cx="10" cy="11.5" r="1" fill="currentColor" />
    </>
  ),
  trash: (
    <>
      <path d="M3 4.5h10M6 4.5V3h4v1.5M4.3 4.5l.6 8.2a1 1 0 0 0 1 .8h4.2a1 1 0 0 0 1-.8l.6-8.2" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M6.8 7v3.6M9.2 7v3.6" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
    </>
  ),
  undo: (
    <>
      <path d="M5.5 4.5L2.6 7.4l2.9 2.9" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M2.6 7.4h6.2a4 4 0 0 1 0 8H6" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
    </>
  ),
  // 对调两栏（quick 工作台 / 交换按钮）：一对反向箭头。
  swap: (
    <>
      <path d="M3 5.5h8.5M9 3l2.5 2.5L9 8" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M13 10.5H4.5M7 8l-2.5 2.5L7 13" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
    </>
  ),
  'arrow-right': <path d="M3 8h9.5M9 4.5L12.5 8 9 11.5" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />,
  // 展开 / 收起：朝下的尖角（收起时由 CSS 旋转 180°）。
  chevron: <path d="M4 6.5L8 10.5L12 6.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />,
  // 发送 / 入袋：向上的箭头（source 命令输入条的提交键）。
  send: <path d="M8 13V3.5M4.5 7L8 3.5 11.5 7" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />,
  // 业务场景复制（任务 #141）：一本摊开的手册（这个字段的操作 SOP）。
  book: (
    <>
      <path d="M8 4.2c-1.5-1-3.4-1.2-5-.8v8.4c1.6-.4 3.5-.2 5 .8 1.5-1 3.4-1.2 5-.8V3.4c-1.6-.4-3.5-.2-5 .8z" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
      <path d="M8 4.2v8.4" stroke="currentColor" strokeWidth="1.2" />
    </>
  ),
  // 置顶 / 默认条目（任务 #164）：正放的图钉（帽 + 钉身 + 针），目录栏行尾按钮与条目菜单共用。
  pin: (
    <>
      <path d="M5.6 2.4h4.8M6.9 2.4v3.4L4.4 8v1.3h7.2V8L9.1 5.8V2.4" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M8 9.3v4.3" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </>
  ),
  // 自动布局（任务 #147）：按外键方向分层排布的几块表。
  layout: (
    <>
      <rect x="2.4" y="2.6" width="4.4" height="4.4" rx="1" stroke="currentColor" strokeWidth="1.3" />
      <rect x="9.2" y="2.6" width="4.4" height="4.4" rx="1" stroke="currentColor" strokeWidth="1.3" />
      <rect x="2.4" y="9" width="4.4" height="4.4" rx="1" stroke="currentColor" strokeWidth="1.3" />
      <path d="M6.8 4.8h2.4M4.6 7v2" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
    </>
  ),
};

export function Icon({ name, size = 'md', className }: { name: IconName; size?: IconSize; className?: string }) {
  const box = SIZES[size];
  return (
    <svg
      viewBox="0 0 16 16"
      // 描边图标必须显式 fill="none"：SVG 默认 fill 是黑色，没写的路径会整块填黑
      // （菜单里「复制/历史/保存」糊成黑块的根因）；实心部分各自写了 fill="currentColor"
      fill="none"
      style={{ width: box, height: box }}
      aria-hidden="true"
      focusable="false"
      className={className}
    >
      {PATHS[name]}
    </svg>
  );
}
