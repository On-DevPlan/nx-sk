// mindmap 的画布（Peek 内）：Mind Elixir（MIT）负责节点布局、拖拽 / 编辑 / 撤销 / 缩放，
// 这里只做三件事：把它挂进来、把数据经 onChange 写回同一份草稿链、补上工具栏与
// Markdown 大纲互转（导入 AI 生成的大纲 / 导出给下一个模型）。
//
// 为什么是普通依赖：mind-elixir 本来就在 package.json 的 dependencies 里，和 @xyflow/react
// 一样静态 import 即可；它随条目页一起按路由懒加载（route/registry.ts），不进首屏基础包。
// 样式必须显式引入 `mind-elixir/style.css`（包 README 的要求），否则画布没有布局规则。
// 卸载时 mind.destroy()，StrictMode 双挂载也干净。
import { useCallback, useEffect, useRef, useState } from 'react';
import MindElixir from 'mind-elixir';
import { cn } from 'mind-elixir/i18n';
import 'mind-elixir/style.css';
import type { MindElixirData, MindElixirInstance, NodeObj } from 'mind-elixir';
import {
  MINDMAP_SCHEMA, markdownToMindMap, mindMapHasContent, mindMapNodeCount,
  mindMapToMarkdown, parseMindMap,
} from '../../../../../shared/fields/mindmap/index.ts';
import type { MindMapDoc } from '../../../../../shared/fields/types.ts';

const DEMO_MARKDOWN = `# AI 学习路线
## 基础
- Python 与数学
- 提示词基础
## 应用
- RAG 知识库
  - 切片与检索
  - 重排
- Agent 工作流
  - 工具调用
  - 多步规划
## 工程化
- 评测与回归
- 成本与延迟`;

function toMindData(doc: MindMapDoc): MindElixirData {
  return {
    nodeData: doc.nodeData as unknown as NodeObj,
    ...(Array.isArray(doc.arrows) ? { arrows: doc.arrows as never } : {}),
    ...(Array.isArray(doc.summaries) ? { summaries: doc.summaries as never } : {}),
    direction: (doc.direction ?? 1) as 0 | 1 | 2 | 3,
  };
}

function fromMindData(prev: MindMapDoc, data: MindElixirData): MindMapDoc {
  const out: MindMapDoc = {
    v: 1,
    schema: MINDMAP_SCHEMA,
    nodeData: data.nodeData as unknown as MindMapDoc['nodeData'],
    direction: (data.direction ?? prev.direction ?? 1) as 0 | 1 | 2 | 3,
    updatedAt: new Date().toISOString(),
  };
  if (prev.title) out.title = prev.title;
  if (Array.isArray(data.arrows) && data.arrows.length) out.arrows = data.arrows;
  if (Array.isArray(data.summaries) && data.summaries.length) out.summaries = data.summaries;
  return parseMindMap(out);
}

export interface MindMapCanvasProps {
  doc: MindMapDoc;
  onDoc: (next: MindMapDoc) => void;
}

export function MindMapCanvas({ doc, onDoc }: MindMapCanvasProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const mindRef = useRef<MindElixirInstance | null>(null);
  const docRef = useRef<MindMapDoc>(doc);
  const lastDocRef = useRef<MindMapDoc>(doc);
  const rootIdRef = useRef<string>(doc.nodeData.id);
  const onDocRef = useRef(onDoc);
  const syncingRef = useRef(false);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [mdMode, setMdMode] = useState<'none' | 'import' | 'export'>('none');
  const [mdText, setMdText] = useState('');
  const [flash, setFlash] = useState('');

  useEffect(() => { onDocRef.current = onDoc; }, [onDoc]);

  // 挂载 Mind Elixir；只在 Peek 打开期间存在，关闭即销毁。
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return undefined;
    let cancelled = false;
    let instance: MindElixirInstance | null = null;
    setReady(false);
    setError(null);
    (async () => {
      try {
        const current = docRef.current;
        instance = new MindElixir({
          el: host,
          direction: (current.direction ?? 1) as 0 | 1 | 2 | 3,
          contextMenu: { locale: cn, focus: true, link: true },
          toolBar: true,
          keypress: true,
          allowUndo: true,
          newTopicName: '新节点',
        });
        mindRef.current = instance;
        rootIdRef.current = current.nodeData.id;
        const initErr = await instance.init(toMindData(current));
        if (cancelled) return;
        if (initErr) { setError(initErr.message); return; }
        const emitOp = () => {
          const mind = mindRef.current;
          if (!mind || cancelled || syncingRef.current) return;
          const next = fromMindData(docRef.current, mind.getData());
          lastDocRef.current = next;
          docRef.current = next;
          rootIdRef.current = next.nodeData.id;
          onDocRef.current(next);
        };
        instance.bus.addListener('operation', () => emitOp());
        instance.bus.addListener('selectNodes', (nodes: any[]) => {
          if (!cancelled) setSelected(nodes.map((n) => String(n.id)));
        });
        instance.bus.addListener('selectNewNode', (node: NodeObj) => {
          if (!cancelled) setSelected([String(node.id)]);
        });
        instance.bus.addListener('unselectNodes', () => {
          if (!cancelled) setSelected([]);
        });
        rootIdRef.current = String(instance.getData().nodeData.id || rootIdRef.current);
        if (!cancelled) setReady(true);
      } catch (e) {
        if (!cancelled) setError((e as Error)?.message || String(e));
      }
    })();
    return () => {
      cancelled = true;
      setReady(false);
      setSelected([]);
      const m = mindRef.current || instance;
      mindRef.current = null;
      if (m) { try { m.destroy(); } catch { /* 组件已卸载，销毁失败不阻断 */ } }
    };
  }, []);

  // 外部值变化（父组件换了值）→ 刷新画布；自己 emit 出来的变化（同一引用）跳过，避免回环。
  useEffect(() => {
    docRef.current = doc;
    const mind = mindRef.current;
    if (!mind || !ready) return;
    if (lastDocRef.current === doc) return;
    try {
      if (JSON.stringify(lastDocRef.current) === JSON.stringify(doc)) { lastDocRef.current = doc; return; }
    } catch { /* 序列化失败就当不同值刷新 */ }
    lastDocRef.current = doc;
    rootIdRef.current = doc.nodeData.id;
    syncingRef.current = true;
    try {
      mind.refresh(toMindData(doc));
    } finally {
      syncingRef.current = false;
    }
  }, [doc, ready]);

  const applyDoc = useCallback((next: MindMapDoc) => {
    const normalized = parseMindMap(next);
    lastDocRef.current = normalized;
    docRef.current = normalized;
    rootIdRef.current = normalized.nodeData.id;
    const mind = mindRef.current;
    if (mind) {
      syncingRef.current = true;
      try { mind.refresh(toMindData(normalized)); } finally { syncingRef.current = false; }
    }
    onDocRef.current(normalized);
  }, []);

  const rootNode = () => {
    const mind = mindRef.current;
    if (!mind) return null;
    try { return mind.findEle(rootIdRef.current || String(mind.getData().nodeData.id)); } catch { return null; }
  };

  const addChild = async () => {
    const mind = mindRef.current;
    if (!mind) return;
    const target = mind.currentNodes?.[0] || rootNode();
    if (!target) return;
    await mind.addChild(target);
    setFlash('已添加子节点');
  };

  const addSibling = async () => {
    const mind = mindRef.current;
    if (!mind) return;
    const cur = mind.currentNodes?.[0];
    if (!cur || String(cur.id) === rootIdRef.current) {
      setFlash('先选中一个非根节点，再加同级');
      return;
    }
    await mind.insertSibling('after', cur);
    setFlash('已添加同级节点');
  };

  const removeSelected = async () => {
    const mind = mindRef.current;
    if (!mind) return;
    const targets = (mind.currentNodes || []).filter((el: NodeObj) => String(el.id) !== rootIdRef.current);
    if (!targets.length) {
      setFlash('先选中要删除的节点（根节点不能删除）');
      return;
    }
    await mind.removeNodes(targets);
    setFlash(`已删除 ${targets.length} 个节点`);
  };

  const fitCanvas = () => {
    const mind = mindRef.current;
    if (!mind) return;
    mind.scaleFit();
    setFlash('已适应画布');
  };

  const loadDemo = () => {
    applyDoc(markdownToMindMap(DEMO_MARKDOWN, 'AI 学习路线'));
    setMdMode('none');
    setFlash('已载入示例导图');
  };

  const openImport = () => {
    setMdText('');
    setMdMode('import');
    setFlash('');
  };

  const openExport = () => {
    setMdText(mindMapToMarkdown(docRef.current));
    setMdMode('export');
    setFlash('');
  };

  const doImport = () => {
    const next = markdownToMindMap(mdText, docRef.current.title);
    if (!mindMapHasContent(next)) {
      setFlash('没有解析出任何节点：至少写一行标题或列表项');
      return;
    }
    applyDoc(next);
    setMdMode('none');
    setFlash(`已从 Markdown 导入 ${mindMapNodeCount(next)} 个节点`);
  };

  const copyMarkdown = async () => {
    try {
      await navigator.clipboard.writeText(mdText);
      setFlash('已复制 Markdown 大纲');
    } catch {
      setFlash('复制失败：请手动选中文本复制');
    }
  };

  const rootId = rootIdRef.current;
  const hasNonRootSelection = selected.some((id) => id !== rootId);

  return (
    <div className="mmp-stage">
      <div className="mmp-toolbar" role="toolbar" aria-label="思维导图操作">
        <button type="button" className="btn small" onClick={addChild} disabled={!ready}>添加子节点</button>
        <button type="button" className="btn small" onClick={addSibling} disabled={!ready || !hasNonRootSelection}>添加同级</button>
        <button type="button" className="btn small" onClick={removeSelected} disabled={!ready || !hasNonRootSelection}>删除节点</button>
        <span className="mmp-toolbar-sep" aria-hidden />
        <button type="button" className="btn small" onClick={fitCanvas} disabled={!ready}>适应画布</button>
        <button type="button" className="btn small ghost" onClick={openImport} disabled={!ready}>导入 Markdown</button>
        <button type="button" className="btn small ghost" onClick={openExport} disabled={!ready}>导出 Markdown</button>
        <button type="button" className="btn small ghost" onClick={loadDemo} disabled={!ready}>载入示例</button>
      </div>

      {mdMode !== 'none' ? (
        <div className="mmp-md-panel" role="dialog" aria-label={mdMode === 'import' ? '从 Markdown 导入' : '导出 Markdown'}>
          <div className="mmp-md-head">
            <strong>{mdMode === 'import' ? '从 Markdown 大纲导入' : '导出为 Markdown 大纲'}</strong>
            <span className="mmp-md-hint">
              {mdMode === 'import' ? '用 # 标题 + - 缩进列表；导入会替换当前整张导图' : '根 = 一级标题，后代 = 缩进列表'}
            </span>
            <button type="button" className="btn small ghost" onClick={() => setMdMode('none')}>关闭</button>
          </div>
          <textarea
            className="mmp-md-text"
            aria-label="Markdown 大纲"
            value={mdText}
            readOnly={mdMode === 'export'}
            placeholder={'# 中心主题\n## 分支一\n- 要点\n  - 细节'}
            onChange={(e) => setMdText(e.target.value)}
          />
          <div className="mmp-md-actions">
            {mdMode === 'import' ? (
              <button type="button" className="btn small" onClick={doImport}>解析并导入</button>
            ) : (
              <button type="button" className="btn small" onClick={copyMarkdown}>复制 Markdown</button>
            )}
          </div>
        </div>
      ) : null}

      <div className="mmp-host" ref={hostRef} data-ready={ready ? '1' : '0'} />
      {error ? <div className="mmp-error" role="alert">画布加载失败：{error}</div> : null}
      <div className="mmp-foot">
        <span className="mmp-foot-hint">双击节点编辑 · Tab 加子节点 · Enter 加同级 · 拖拽移动 · 右键更多</span>
        {flash ? <span className="mmp-flash">{flash}</span> : null}
      </div>
    </div>
  );
}
