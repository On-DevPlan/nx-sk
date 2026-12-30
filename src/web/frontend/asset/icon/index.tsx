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
//   交给 DSH（DeepSeek 鲸鱼标，品牌实心标）   deepseek
//   自动布局（dbdesign 画布按外键排布）       layout
//   隐藏 / 不可见（属性可见性眼睛关闭）       eye-off
//   筛选条件                                 filter
//   分组                                     group
//   排序                                     sort
//   行高                                     row-height
//   填色 / 条件着色                          palette
//   字段配置（列设置）                       columns
//   视图（表格视图 tab）                     grid
//   表格列类型（8 种 + 计算列 ƒ）            type-text / type-textarea / type-number /
//                                            type-bool / type-select / type-date /
//                                            type-month / type-tags / type-formula
//   行 hover 打开记录详情（任务 #211）       open-record

import type { ReactNode } from 'react';

export type IconSize = 'sm' | 'md' | 'lg';

export type IconName =
  | 'plus' | 'x' | 'download' | 'copy' | 'pencil' | 'check' | 'save' | 'eye'
  | 'image' | 'upload' | 'search' | 'dots' | 'history' | 'reload'
  | 'pane-side' | 'pane-center' | 'pane-full' | 'new-tab' | 'sliders'
  | 'grip' | 'trash' | 'undo' | 'swap' | 'arrow-right' | 'chevron' | 'send' | 'book' | 'layout'
  | 'eye-off' | 'filter' | 'group' | 'sort' | 'row-height' | 'palette' | 'columns' | 'grid'
  | 'type-text' | 'type-textarea' | 'type-number' | 'type-bool' | 'type-select'
  | 'type-date' | 'type-month' | 'type-tags' | 'type-formula' | 'open-record';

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
  // 自动布局（任务 #147）：按外键方向分层排布的几块表。
  layout: (
    <>
      <rect x="2.4" y="2.6" width="4.4" height="4.4" rx="1" stroke="currentColor" strokeWidth="1.3" />
      <rect x="9.2" y="2.6" width="4.4" height="4.4" rx="1" stroke="currentColor" strokeWidth="1.3" />
      <rect x="2.4" y="9" width="4.4" height="4.4" rx="1" stroke="currentColor" strokeWidth="1.3" />
      <path d="M6.8 4.8h2.4M4.6 7v2" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
    </>
  ),
  // 任务 #207/208：table 高级多维表格新增图标（一律 16 格 viewBox、currentColor 线性）。
  'eye-off': (
    <>
      <path d="M2.2 8s2.4-4.3 6.5-4.3c1 0 1.9.2 2.7.6M12.8 5.2c1.1.8 2 1.8 2.3 2.8 0 0-2.4 4.3-6.5 4.3-1 0-1.9-.2-2.7-.6" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
      <circle cx="8" cy="8" r="2" stroke="currentColor" strokeWidth="1.2" />
      <path d="M2.6 2.6l10.8 10.8" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
    </>
  ),
  filter: <path d="M2.5 3.5h11L9.5 8v4.2l-3 1.2V8z" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />,
  group: (
    <>
      <rect x="2.4" y="2.8" width="11.2" height="3" rx="1" stroke="currentColor" strokeWidth="1.2" />
      <rect x="4.6" y="6.5" width="9" height="3" rx="1" stroke="currentColor" strokeWidth="1.2" />
      <rect x="4.6" y="10.2" width="9" height="3" rx="1" stroke="currentColor" strokeWidth="1.2" />
    </>
  ),
  sort: (
    <>
      <path d="M4 2.8v10M1.8 10.4L4 12.8l2.2-2.4" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M7.4 4.2h6M7.4 8h4.4M7.4 11.8h3" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
    </>
  ),
  'row-height': (
    <>
      <path d="M5.5 3v10M3.6 4.9L5.5 3l1.9 1.9M3.6 11.1l1.9 1.9 1.9-1.9" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M9 4.4h4.5M9 8h3.2M9 11.6h4.5" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
    </>
  ),
  palette: (
    <>
      <path d="M8 2.4a5.6 5.6 0 1 0 0 11.2c.9 0 1.4-.6 1.4-1.3 0-.6-.3-.9-.3-1.4 0-.7.6-1.3 1.4-1.3h1.3a2.4 2.4 0 0 0 2.2-2.4C14 4.7 11.4 2.4 8 2.4z" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
      <circle cx="5.6" cy="6.4" r=".9" fill="currentColor" />
      <circle cx="8.2" cy="4.9" r=".9" fill="currentColor" />
      <circle cx="10.8" cy="6.2" r=".9" fill="currentColor" />
    </>
  ),
  columns: (
    <>
      <rect x="2.4" y="3" width="11.2" height="10" rx="1.4" stroke="currentColor" strokeWidth="1.2" />
      <path d="M5.8 3v10M10.2 3v10" stroke="currentColor" strokeWidth="1.1" />
    </>
  ),
  grid: (
    <>
      <rect x="2.4" y="2.4" width="4.8" height="4.8" rx="1" stroke="currentColor" strokeWidth="1.2" />
      <rect x="8.8" y="2.4" width="4.8" height="4.8" rx="1" stroke="currentColor" strokeWidth="1.2" />
      <rect x="2.4" y="8.8" width="4.8" height="4.8" rx="1" stroke="currentColor" strokeWidth="1.2" />
      <rect x="8.8" y="8.8" width="4.8" height="4.8" rx="1" stroke="currentColor" strokeWidth="1.2" />
    </>
  ),
  'type-text': (
    <>
      <path d="M3 4.2h10M8 4.2v8" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      <path d="M5.4 12.2h5.2" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
    </>
  ),
  'type-textarea': <path d="M2.8 4h10.4M2.8 7h10.4M2.8 10h10.4M2.8 13h6.4" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />,
  'type-number': <path d="M6.2 2.8L4.8 13.2M11 2.8L9.6 13.2M2.8 6h10.6M2.4 10h10.6" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />,
  'type-bool': (
    <>
      <rect x="2.8" y="2.8" width="10.4" height="10.4" rx="2.2" stroke="currentColor" strokeWidth="1.3" />
      <path d="M5.3 8.2l1.9 1.9 3.6-3.9" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
    </>
  ),
  'type-select': (
    <>
      <circle cx="8" cy="8" r="5.6" stroke="currentColor" strokeWidth="1.2" />
      <path d="M5.6 7.2L8 9.6l2.4-2.4" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
    </>
  ),
  'type-date': (
    <>
      <rect x="2.4" y="3.4" width="11.2" height="9.6" rx="1.4" stroke="currentColor" strokeWidth="1.2" />
      <path d="M2.4 6.4h11.2M5.2 2.4v2M10.8 2.4v2" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
    </>
  ),
  'type-month': (
    <>
      <rect x="2.4" y="3.4" width="11.2" height="9.6" rx="1.4" stroke="currentColor" strokeWidth="1.2" />
      <path d="M2.4 6.4h11.2M5.2 2.4v2M10.8 2.4v2" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
      <circle cx="8" cy="9.8" r="1.1" fill="currentColor" />
    </>
  ),
  'type-tags': (
    <>
      <path d="M2.8 3.4a.6.6 0 0 1 .6-.6h4.8l5.2 5.2a.9.9 0 0 1 0 1.3l-4.5 4.5a.9.9 0 0 1-1.3 0L2.8 8.4z" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
      <circle cx="5.6" cy="5.6" r=".9" fill="currentColor" />
    </>
  ),
  'type-formula': <path d="M10.4 3.6c-1.5-.5-2.7.3-3 1.8L6.2 11c-.3 1.4-1.4 2-2.7 1.6M4.8 7h4.6" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />,
  // 打开记录详情：圆角方框里再嵌一个实心方块（照飞书行 hover 的展开按钮，任务 #211）。
  'open-record': (
    <>
      <rect x="2.5" y="2.5" width="11" height="11" rx="2.2" stroke="currentColor" strokeWidth="1.3" />
      <rect x="5.6" y="5.6" width="4.8" height="4.8" rx="1" fill="currentColor" />
    </>
  ),
};

/** DeepSeek 鲸鱼标（官方 logo）的原生 viewBox（宽 × 高）。 */
const DEEPSEEK_LOGO_VIEWBOX = { width: 23.16, height: 17.04 };

/**
 * DeepSeek 官方鲸鱼标剪影（取自 dsh 的 FISH_LOGO_PATH）。
 * 这是全站唯一一颗**实心品牌标**（「单色线性」纪律的例外，任务 #199）：
 * 「交给 DSH」按钮用它当图标，颜色跟 currentColor（hover / disabled 随按钮走）。
 */
const DEEPSEEK_LOGO_PATH = 'M22.9168 1.43018C22.6713 1.31018 22.5658 1.53918 22.4223 1.65519C22.3733 1.69269 22.3318 1.74169 22.2903 1.78669C21.9317 2.1697 21.5127 2.42121 20.9657 2.39121C20.1657 2.34621 19.4827 2.59771 18.8787 3.20973C18.7502 2.45521 18.3236 2.0047 17.6746 1.71569C17.3351 1.56568 16.9916 1.41518 16.7536 1.08867C16.5876 0.856163 16.5421 0.597155 16.4591 0.341647C16.4061 0.187643 16.3536 0.0301382 16.1761 0.00363739C15.9836 -0.0263635 15.9081 0.135141 15.8326 0.270145C15.5306 0.822162 15.4136 1.43018 15.4251 2.0462C15.4516 3.43174 16.0366 4.53527 17.1991 5.3203C17.3311 5.4103 17.3651 5.5003 17.3236 5.63181C17.2441 5.90231 17.1501 6.16482 17.0671 6.43533C17.0141 6.60784 16.9351 6.64584 16.7501 6.57033C16.1121 6.30383 15.5611 5.90931 15.074 5.4328C14.2475 4.63328 13.5 3.75075 12.568 3.05973C12.349 2.89822 12.13 2.74822 11.9034 2.60522C10.9524 1.68169 12.028 0.923165 12.277 0.833162C12.5375 0.739159 12.3675 0.41615 11.5259 0.42015C10.6844 0.42365 9.91439 0.705658 8.93286 1.08117C8.78935 1.13767 8.63835 1.17867 8.48384 1.21267C7.59332 1.04367 6.66829 1.00617 5.70226 1.11517C3.88321 1.31768 2.43016 2.1777 1.36213 3.64575C0.0790928 5.4103 -0.222916 7.41536 0.146595 9.50642C0.535106 11.7105 1.66014 13.535 3.38869 14.9616C5.18125 16.4406 7.24581 17.1657 9.60138 17.0266C11.0319 16.9441 12.6245 16.7526 14.421 15.2321C14.874 15.4576 15.3496 15.5476 16.1381 15.6151C16.7456 15.6716 17.3306 15.5851 17.7836 15.4911C18.4931 15.3411 18.4441 14.6841 18.1876 14.5636C16.1081 13.595 16.5646 13.9891 16.1496 13.67C17.2061 12.42 18.8202 10.1979 19.3182 7.17235C19.3672 6.83834 19.4297 6.36783 19.4222 6.09732C19.4182 5.93231 19.4562 5.86831 19.6447 5.84931C20.1657 5.78931 20.6712 5.64681 21.1357 5.3913C22.4833 4.65528 23.0268 3.44624 23.1548 1.9972C23.1738 1.77569 23.1508 1.54668 22.9168 1.43018ZM11.1749 14.4736C9.15936 12.889 8.18184 12.3675 7.77832 12.39C7.40081 12.4125 7.46881 12.8445 7.55182 13.126C7.63882 13.404 7.75182 13.5955 7.91033 13.8396C8.01983 14.0011 8.09533 14.2411 7.80083 14.4216C7.15181 14.8231 6.02327 14.2866 5.97027 14.2601C4.65673 13.4865 3.5587 12.4655 2.78467 11.069C2.03715 9.72493 1.60314 8.28289 1.53164 6.74384C1.51264 6.37233 1.62214 6.24082 1.99215 6.17332C2.47916 6.08332 2.98118 6.06432 3.46769 6.13582C5.52476 6.43633 7.27581 7.35586 8.74385 8.8129C9.58188 9.64243 10.2159 10.634 10.8689 11.6025C11.5634 12.631 12.3105 13.611 13.262 14.4146C13.598 14.6961 13.866 14.9101 14.1225 15.0681C13.349 15.1546 12.058 15.1731 11.1749 14.4746L11.1749 14.4736ZM12.141 8.25988C12.141 8.09488 12.273 7.96338 12.439 7.96338C12.4765 7.96338 12.5105 7.97088 12.541 7.98188C12.5825 7.99688 12.6205 8.01938 12.6505 8.05338C12.7035 8.10588 12.7335 8.18088 12.7335 8.25988C12.7335 8.42489 12.6015 8.55639 12.4355 8.55639C12.2695 8.55639 12.141 8.42489 12.141 8.25988ZM15.1415 9.79893C14.949 9.87793 14.7565 9.94544 14.5715 9.95294C14.2845 9.96794 13.9715 9.85143 13.8015 9.70893C13.5375 9.48742 13.3485 9.36342 13.2695 8.97691C13.2355 8.8119 13.2545 8.55639 13.2845 8.40989C13.3525 8.09438 13.277 7.89187 13.0545 7.70787C12.8735 7.55786 12.643 7.51636 12.39 7.51636C12.2955 7.51636 12.209 7.47486 12.1445 7.44136C12.039 7.38886 11.9519 7.25735 12.035 7.09585C12.0615 7.04335 12.19 6.91584 12.22 6.89334C12.5635 6.69784 12.9595 6.76184 13.326 6.90834C13.6655 7.04735 13.9225 7.30236 14.292 7.66287C14.6695 8.09838 14.7375 8.21838 14.9525 8.54539C15.1225 8.8009 15.277 9.06341 15.3831 9.36392C15.4471 9.55142 15.3641 9.70493 15.1415 9.79893Z';

/**
 * DeepSeek 鲸鱼标：宽度走图标三档 token，高度按原生比例（23.16:17.04）自动算。
 * 与 Icon 一样是 aria-hidden 的纯装饰图形，语义由外层按钮的 aria-label / title 提供。
 */
export function DeepSeekLogo({ size = 'lg', className }: { size?: IconSize; className?: string }) {
  const width = SIZES[size];
  return (
    <svg
      viewBox={`0 0 ${DEEPSEEK_LOGO_VIEWBOX.width} ${DEEPSEEK_LOGO_VIEWBOX.height}`}
      fill="none"
      style={{ width, height: `calc(${width} * ${DEEPSEEK_LOGO_VIEWBOX.height / DEEPSEEK_LOGO_VIEWBOX.width})` }}
      aria-hidden="true"
      focusable="false"
      className={className}
    >
      <path d={DEEPSEEK_LOGO_PATH} fill="currentColor" />
    </svg>
  );
}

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
