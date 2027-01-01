import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
// 字段自动发现入口：Vite import.meta.glob 注册 shared manifest（标签/业务场景）并装配字段 UI。
// 必须排在 App 之后：App 的页面先 import components/fields/index → uiManifest，
// 避免 uiManifest 自动 glob 控件时反过来经 fields/index 顶层访问尚未初始化的 FIELD_UI（TDZ）。
import './components/fields/uiManifest.ts';
import { StoreProvider } from './store.tsx';
// flexlayout-react 的外壳样式先加载，styles.css 里的 .nx-flexpeek 覆盖主题默认值
import 'flexlayout-react/style/light.css';
import './styles.css';
// Notion 式文档视图（条目 doc 模式）的排版覆盖：必须排在 styles.css 之后。
import './styles/doc-view.css';
// IDE 外壳（任务 #94）：左筛选 / 右大纲。排在最后，覆盖上面两层的布局默认值。
import './styles/ide-shell.css';
// 带 filter 的选项列表（任务 #156）：组件自己的样式，不往 styles.css 里堆。
import './styles/filter-picker.css';
// 图文（md）字段的实时编辑面（任务 #159）：CodeMirror + live preview 装饰。
import './styles/md-live.css';
// 画布视图（任务 #87）：舞台与工具条。
import './styles/canvas.css';
// 呈现方式的分段控件（任务 #88）：一个胶囊开关，三段 = 卡片 / 文档 / 画布。
import './styles/viewseg.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <StoreProvider>
      <App />
    </StoreProvider>
  </StrictMode>,
);

