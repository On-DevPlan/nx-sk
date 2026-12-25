// hub 预览外壳组装（从 hub.ts 拆出，控制单文件行数）：把槽位源码拼成 iframe 能渲染的一页文档。
// 与 nx-ft 的 buildHtmlDoc / buildSvgDoc 同口径（简化掉了色彩主题覆盖）。
import type { HubKind } from './hub.ts';

function styleScript(css: unknown, js: unknown): { style: string; script: string } {
  const s = String(css || '').trim();
  const j = String(js || '').trim();
  return {
    style: s ? `<style>\n${css}\n</style>` : '',
    script: j ? `<script>\n${js}\n</script>` : '',
  };
}

/** HTML 原型预览文档：没有 <html> 时补壳；写了整页文档时只补缺失的 style / script。 */
export function buildHtmlPreview(slots: Record<string, string>): string {
  const { style, script } = styleScript(slots.css, slots.js);
  const raw = String(slots.html || '');
  if (!/<html[\s>]/i.test(raw)) {
    return [
      '<!doctype html><html><head><meta charset="utf-8">',
      '<meta name="viewport" content="width=device-width, initial-scale=1">',
      '<style>html,body{margin:0;min-height:100vh}body{display:grid;place-items:center}</style>',
      style,
      '</head><body>',
      raw,
      script,
      '</body></html>',
    ].filter(Boolean).join('\n');
  }
  let doc = raw;
  if (style && !doc.includes('</head>')) doc = doc.replace(/<html([^>]*)>/i, `<html$1><head>${style}</head>`);
  else if (style) doc = doc.replace('</head>', `${style}\n</head>`);
  if (script && !doc.includes('</body>')) doc = doc + script;
  else if (script) doc = doc.replace('</body>', `${script}\n</body>`);
  return doc;
}

/** SVG 演示预览文档：把 <svg> 放进撑满预览帧的壳里，css / js 照常注入。 */
export function buildSvgPreview(slots: Record<string, string>): string {
  const { style: cssStyle, script } = styleScript(slots.css, slots.js);
  const svg = String(slots.svg || '');
  const base = [
    'html,body{margin:0;height:100%}',
    'body{background:#fff}',
    '#app{width:100%;height:100%;box-sizing:border-box;padding:16px;display:grid;place-items:center}',
    '#app>svg{width:100%;height:100%;display:block}',
  ].join('\n');
  return [
    '<!doctype html><html><head><meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<style>\n${base}\n</style>`,
    cssStyle,
    '</head><body>',
    `<div id="app">${svg}</div>`,
    script,
    '</body></html>',
  ].filter(Boolean).join('\n');
}

/** 预览文档（kind 决定拼法）；空槽位给一页占位提示，避免预览一片纯白。 */
export function hubPreviewDocument(kind: HubKind, slots: Record<string, string>): string {
  const primary = kind === 'svg-hub' ? slots.svg : slots.html;
  if (!String(primary || '').trim() && !String(slots.css || '').trim() && !String(slots.js || '').trim()) {
    return '<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;height:100%;display:grid;place-items:center;color:#7d7a75;font:13px system-ui}</style></head><body>还没有代码，先在左侧写一点</body></html>';
  }
  return kind === 'svg-hub' ? buildSvgPreview(slots) : buildHtmlPreview(slots);
}

