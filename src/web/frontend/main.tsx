import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { StoreProvider } from './store.tsx';
// flexlayout-react 的外壳样式先加载，styles.css 里的 .nx-flexpeek 覆盖主题默认值
import 'flexlayout-react/style/light.css';
import './styles.css';
// Notion 式文档视图（条目 doc 模式）的排版覆盖：必须排在 styles.css 之后。
import './styles/doc-view.css';
// IDE 外壳（任务 #94）：左筛选 / 右大纲。排在最后，覆盖上面两层的布局默认值。
import './styles/ide-shell.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <StoreProvider>
      <App />
    </StoreProvider>
  </StrictMode>,
);

