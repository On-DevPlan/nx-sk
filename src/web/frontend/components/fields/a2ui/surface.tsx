// A2UI surface 的官方渲染宿主：官方 MessageProcessor 吃 v1.0 消息 → SurfaceModel → <A2uiSurface/>。
//
// 不自己造轮子：组件实现来自 @a2ui/web_core 的 basic catalog（lit 自定义元素 `a2ui-basic-*`），
// 挂载与响应式更新由 @a2ui/react 的 A2uiSurface 负责；样式 = 官方 structural styles
// （@a2ui/react/styles 的 injectStyles，幂等）+ 本目录 a2ui.css 的 nx-sk 主题映射。
import { useEffect, useRef, useState } from 'react';
import { A2uiSurface } from '@a2ui/react';
import type { ReactCatalogComponent } from '@a2ui/react';
import { MessageProcessor } from '@a2ui/web_core';
import type { ActionPayload, ProcessableMessagePayload, SurfaceModel } from '@a2ui/web_core';
import { basicCatalog, setMarkdownRenderer } from '@a2ui/web_core/catalogs/basic/v1';
import { renderMarkdown } from '@a2ui/markdown-it';
import { injectStyles } from '@a2ui/react/styles';
import {
  A2UI_DEFAULT_SURFACE_ID, a2uiCatalogId, a2uiRootProblem, a2uiToMessages,
} from '../../../../../shared/fields/a2ui/index.ts';
import type { A2uiDoc } from '../../../../../shared/fields/types.ts';

/** Peek 里「动作回执」展示的形状（官方 ActionPayload 的展示子集）。 */
export interface A2uiActionInfo {
  name: string;
  sourceComponentId: string;
  timestamp: string;
  context: Record<string, unknown>;
  userMessage?: string;
}

let stylesReady = false;

/** 注入官方 structural styles + 官方 markdown-it 渲染器（幂等；只在第一次渲染 surface 时做）。 */
function ensureA2uiStyles(): void {
  if (stylesReady || typeof document === 'undefined') return;
  stylesReady = true;
  try { injectStyles(); } catch { /* 样式注入失败不拦渲染 */ }
  try { setMarkdownRenderer(renderMarkdown); } catch { /* markdown 渲染器注册失败不拦渲染 */ }
}

interface SurfaceState {
  surface: SurfaceModel<ReactCatalogComponent> | null;
  errors: string[];
}

export function A2uiSurfaceView({ doc, onAction }: {
  doc: A2uiDoc;
  onAction?: (action: A2uiActionInfo) => void;
}) {
  ensureA2uiStyles();
  const onActionRef = useRef(onAction);
  onActionRef.current = onAction;
  const [view, setView] = useState<SurfaceState>({ surface: null, errors: [] });

  useEffect(() => {
    let alive = true;
    const fail = (errors: string[]) => { if (alive) setView({ surface: null, errors }); };

    const catalogId = a2uiCatalogId(doc);
    if (!catalogId) {
      fail([`未注册的 catalog：${doc.catalogId || '（空）'}（目前只注册了官方 basic v1 catalog）`]);
      return () => { alive = false; };
    }
    const rootProblem = a2uiRootProblem(doc);
    if (rootProblem) {
      fail([rootProblem]);
      return () => { alive = false; };
    }

    const errors: string[] = [];
    const processor = new MessageProcessor([basicCatalog], (action: ActionPayload) => {
      if (!alive) return;
      const info: A2uiActionInfo = {
        name: action.name,
        sourceComponentId: action.sourceComponentId,
        timestamp: action.timestamp,
        context: action.context ?? {},
      };
      if (action.userMessage) info.userMessage = action.userMessage;
      onActionRef.current?.(info);
    }, {
      version: '1.0',
      reportErrorsOnly: true,
      errorHandler: (err) => { errors.push(`${err.error.code} · ${err.error.message}`); },
    });

    try {
      processor.processMessages(a2uiToMessages(doc) as unknown as ProcessableMessagePayload);
    } catch (e) {
      errors.push(`消息解析失败：${e instanceof Error ? e.message : String(e)}`);
    }
    const surfaceId = doc.surfaceId?.trim() || A2UI_DEFAULT_SURFACE_ID;
    const surface = processor.model.surfacesMap.get(surfaceId) ?? null;
    if (errors.length || !surface) {
      processor.dispose();
      fail(errors.length ? errors : [`没有生成 surface「${surfaceId}」`]);
      return () => { alive = false; };
    }
    setView({ surface: surface as unknown as SurfaceModel<ReactCatalogComponent>, errors: [] });
    return () => { alive = false; processor.dispose(); };
  }, [doc]);

  if (view.errors.length) {
    return (
      <div className="a2ui-errors" role="alert" data-a2ui-errors={view.errors.length}>
        <strong>A2UI surface 没有渲染出来</strong>
        <ul>
          {view.errors.slice(0, 8).map((line, i) => <li key={i}>{line}</li>)}
        </ul>
        {view.errors.length > 8 ? <small>还有 {view.errors.length - 8} 条…</small> : null}
      </div>
    );
  }
  if (!view.surface) return <div className="a2ui-loading">正在装载 A2UI surface…</div>;
  return (
    <div className="a2ui-surface a2ui-host" data-a2ui-surface-id={doc.surfaceId || A2UI_DEFAULT_SURFACE_ID}>
      <A2uiSurface surface={view.surface} />
    </div>
  );
}
