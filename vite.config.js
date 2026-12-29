import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// 端口从 package.json 的 nxSk 读（服务端 core/paths.js 也读同一处）。
// 这里**不 import core/paths.js**：它用 import.meta.url 推算 PROJECT_ROOT，
// 而 vite 会把配置打包到临时文件再加载，那时 import.meta.url 的基准就变了。
const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
const SERVE_PORT = Number(pkg.nxSk?.port ?? 7866);
const VITE_PORT = Number(pkg.nxSk?.vitePort ?? 5180);

// 前端源码根下的文件会被暴露成 URL：src/web/frontend/api/client.js → /api/client.js。
// 而 /api 又是后端接口前缀，于是**前端自己的模块请求会被代理吞掉**——
// 浏览器拿到一坨 JSON、import 失败，dev 模式下面板直接起不来。
//
// 这是 Vite root 与服务端前缀的天然冲突：靠「目录别叫 api」这种约定防不住，
// 新增一个同名目录就会重现。所以按「是不是前端资源」决定走不走代理。
const FRONTEND_ASSET = /\.(jsx?|mjs|cjs|tsx?|css|map|svg|png|jpe?g|webp|ico|woff2?)$/i;

export function shouldServeLocally(url) {
  const path = String(url || '').split('?')[0];
  return FRONTEND_ASSET.test(path) ? path : undefined; // 真值 = 交回 Vite
}

// 构建拆包（任务 #204）：字段控件本体已按类型 lazy 加载，但入口 / a2ui / 可视化等
// 仍有大块第三方依赖，单 chunk 会超过 500 kB 让每次 build 都打警告。
// 这里按「能力域」把 node_modules 拆成稳定的小 chunk（只按包名归类，不掺业务代码）。
const VENDOR_GROUPS = [
  [/^react(?:-dom)?$|^scheduler$/, 'vendor-react'],
  [/^(?:antd|@ant-design\/|rc-|@rc-component\/|dayjs$)/, 'vendor-antd'],
  [/^(?:@codemirror\/|codemirror$|style-mod$|w3c-keyname$|crelt$)/, 'vendor-codemirror'],
  [/^@lezer\//, 'vendor-lezer'],
  [/^@a2ui\//, 'vendor-a2ui'],
  [/^(?:chart\.js$|@kurkle\/)/, 'vendor-chart'],
  [/^(?:@xyflow\/|@dagrejs\/|d3-)/, 'vendor-flow'],
  [/^mind-elixir$/, 'vendor-mindmap'],
  [/^node-sql-parser$/, 'vendor-sql'],
  [/^flexlayout-react$/, 'vendor-layout'],
  [/^(?:zod$|zod-to-json-schema$)/, 'vendor-zod'],
  [/^(?:markdown-it$|linkify-it$|mdurl$|uc\.micro$|entities$|micromark|mdast-|hast-|unist-|vfile|unified$|react-markdown$|remark-|property-information$|dompurify$|lit-html$|lit-element$|@lit\/|style-to-object$|inline-style-parser$|space-separated-tokens$|comma-separated-tokens$|decode-named-character-reference$|character-entities|devlop$|estree-|ccount$|longest-streak$|markdown-table$|zwitch$|html-url-attributes$|stylis$)/, 'vendor-content'],
];

/** 第三方模块按包名归组；未命中的落 `vendor-misc`（业务源码不进这里，交给 Rollup 按动态 import 自然切分）。 */
export function manualChunks(id) {
  if (!id.includes('node_modules')) return undefined;
  const tail = id.split('node_modules/').pop();
  const parts = tail.split('/');
  const pkg = parts[0].startsWith('@') ? `${parts[0]}/${parts[1]}` : parts[0];
  for (const [pattern, chunk] of VENDOR_GROUPS) {
    if (pattern.test(pkg)) return chunk;
  }
  return 'vendor-misc';
}

export default defineConfig({
  root: 'src/web/frontend',
  plugins: [react()],
  build: {
    outDir: '../../../dist/web/public',
    emptyOutDir: true,
    rollupOptions: { output: { manualChunks } },
  },
  server: {
    port: VITE_PORT,
    host: '127.0.0.1',
    proxy: {
      '/api': { target: `http://127.0.0.1:${SERVE_PORT}`, bypass: (req) => shouldServeLocally(req.url) },
    },
  },
});
