// hub 画廊视图：搜索 + 标签筛选 + 演示卡片网格 + 内联「新建演示」表单。
// 复刻 nx-ft 管理页的浏览态（卡片预览当前风格，点卡片进工作台）。
import { useState } from 'react';
import { useStore } from '../../store.tsx';
import { HUB_META, hubActiveStyle, hubDemoLabel, hubDemoMatches, type HubKind } from '../../../../shared/hub.ts';
import { hubFileUrl } from '../../../../shared/hub-link.ts';
import type { HubDemo, HubDoc } from '../../../../shared/fields/types.ts';
import type { HubDemoDetail } from '../../api/hub.ts';
import { HubPreview } from './HubPreview.tsx';

export function HubGallery({
  kind,
  doc,
  demoDetails,
  search,
  onSearch,
  activeTags,
  onToggleTag,
  onOpen,
  onRemove,
  onCreate,
}: {
  kind: HubKind;
  doc: HubDoc;
  demoDetails?: Record<string, HubDemoDetail>;
  search: string;
  onSearch: (v: string) => void;
  activeTags: string[];
  onToggleTag: (tag: string) => void;
  onOpen: (demoName: string) => void;
  onRemove: (demo: HubDemo) => void;
  onCreate: (input: { name: string; label: string; style: string; desc: string; tags: string[] }) => void;
}) {
  const meta = HUB_META[kind];
  const { toast } = useStore();
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [newLabel, setNewLabel] = useState('');
  const [newStyle, setNewStyle] = useState('minimal');
  const [newDesc, setNewDesc] = useState('');
  const [newTags, setNewTags] = useState('');

  const allTags = [...new Set(doc.demos.flatMap((d) => d.tags))].sort();
  const demos = doc.demos.filter((d) => hubDemoMatches(d, search, activeTags));

  const submit = () => {
    const name = newName.trim();
    if (!name) { toast(`先给${meta.noun}起个名字`, 'bad'); return; }
    onCreate({
      name,
      label: newLabel.trim(),
      style: newStyle.trim() || 'minimal',
      desc: newDesc.trim(),
      tags: newTags.split(/[,，、;；\s]+/).map((t) => t.trim().replace(/^#+/, '')).filter(Boolean),
    });
    setNewName(''); setNewLabel(''); setNewDesc(''); setNewTags(''); setCreating(false);
  };

  return (
    <div className="hub-gallery">
      <div className="hub-gallery-bar">
        <input
          className="hub-search"
          type="search"
          placeholder={`搜索${meta.noun}（名称 / 描述 / 标签）`}
          value={search}
          onChange={(e) => onSearch(e.target.value)}
          aria-label={`搜索${meta.noun}`}
        />
        {allTags.length ? (
          <div className="hub-tag-filter" role="group" aria-label="按标签筛选">
            {allTags.map((tag) => (
              <button
                key={tag}
                type="button"
                className={`hub-tag${activeTags.includes(tag) ? ' on' : ''}`}
                aria-pressed={activeTags.includes(tag)}
                onClick={() => onToggleTag(tag)}
              >
                #{tag}
              </button>
            ))}
          </div>
        ) : null}
        <button type="button" className="btn small" onClick={() => setCreating((v) => !v)}>
          {creating ? '收起' : `+ 新建${meta.noun}`}
        </button>
      </div>

      {creating ? (
        <div className="hub-create">
          <input className="hub-input" placeholder="演示名（英文/短词，唯一）" value={newName} onChange={(e) => setNewName(e.target.value)} aria-label="演示名" />
          <input className="hub-input" placeholder="展示名（如 登录按钮）" value={newLabel} onChange={(e) => setNewLabel(e.target.value)} aria-label="展示名" />
          <input className="hub-input hub-input-sm" placeholder="首套风格名" value={newStyle} onChange={(e) => setNewStyle(e.target.value)} aria-label="首套风格名" />
          <input className="hub-input" placeholder="描述（一句话）" value={newDesc} onChange={(e) => setNewDesc(e.target.value)} aria-label="描述" />
          <input className="hub-input" placeholder="标签（a,b）" value={newTags} onChange={(e) => setNewTags(e.target.value)} aria-label="标签" />
          <button type="button" className="btn small" onClick={submit}>创建并打开</button>
        </div>
      ) : null}

      {doc.demos.length && !demos.length ? (
        <div className="hub-empty">没有匹配的{meta.noun}（清掉搜索词或标签筛选看看）</div>
      ) : null}

      {demos.length ? (
        <div className="hub-cards">
          {demos.map((demo) => {
            const active = hubActiveStyle(demo);
            const fileUrl = kind === 'html-hub' && active?.link ? hubFileUrl(active.link.html) : undefined;
            // v17：紧凑字段值里一张入口卡片的内容在同一条 long-data（demo.data）里，打开画廊不批量取；
            // 点开某张卡片才按需取它的整张内容（该演示下全部风格）。未加载前卡片只显示占位。
            const pendingDetail = kind === 'html-hub'
              && !!demo.data
              && !demoDetails?.[demo.name]
              && !(active?.slots?.html || active?.slots?.css || active?.slots?.js);
            // 链接也丢了、内联内容也没有：不是「空演示」，是字段值与 long-data 断了链（任务 #182）。
            // 显式报出来，别让它看起来只是还没写代码——服务端保存/启动里的修复迁移会按演示名认领回来。
            const hasInline = !!(active?.slots?.html || active?.slots?.css || active?.slots?.js)
              || !!(active?.history?.length);
            const linkLost = kind === 'html-hub'
              && !demo.data
              && !active?.data
              && !active?.link
              && !hasInline;
            return (
              <article key={demo.id} className="hub-card">
                <button type="button" className="hub-card-preview" onClick={() => onOpen(demo.name)} title={`打开「${hubDemoLabel(demo)}」`}>
                  {linkLost ? (
                    <div className="hub-card-preview-placeholder hub-card-preview-broken">
                      <span>长内容链接缺失</span>
                      <small>演示没连上长数据区记录；保存一次或重启服务后会自动认领回来</small>
                    </div>
                  ) : pendingDetail ? (
                    <div className="hub-card-preview-placeholder">
                      <span>点击打开查看预览</span>
                      <small>{demo.styles.length} 套风格 · 长内容按需加载</small>
                    </div>
                  ) : (
                    <HubPreview
                      kind={kind}
                      slots={active?.slots || {}}
                      title={`${hubDemoLabel(demo)} 预览`}
                      viewport="pc"
                      interactive={false}
                      fileUrl={fileUrl}
                    />
                  )}
                </button>
                <div className="hub-card-body">
                  <div className="hub-card-head">
                    <button type="button" className="hub-card-title" onClick={() => onOpen(demo.name)}>
                      {hubDemoLabel(demo)}
                    </button>
                    <span className="hub-card-name">{demo.name}</span>
                  </div>
                  {demo.desc ? <p className="hub-card-desc">{demo.desc}</p> : null}
                  <div className="hub-card-meta">
                    <span>{demo.styles.length} 套风格</span>
                    <span>当前 {demo.activeStyle || active?.name || '无'}</span>
                    {active?.link ? <span className="hub-tag-mini hub-file-badge" title={active.link.html}>文件链接</span> : null}
                    {demo.tags.map((t) => <span key={t} className="hub-tag-mini">#{t}</span>)}
                  </div>
                  <div className="hub-card-actions">
                    <button type="button" className="btn small" onClick={() => onOpen(demo.name)}>打开工作台</button>
                    <button type="button" className="btn small ghost" onClick={() => onRemove(demo)}>删除</button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      ) : null}

      {!doc.demos.length ? (
        <div className="hub-empty">
          <p>还没有{meta.noun}。点右上角「+ 新建{meta.noun}」放第一个场景（如「登录按钮」）。</p>
          <p className="hub-empty-hint">
            一个演示 = 一个场景；同一场景的多种做法，在演示里并存为多套「风格」横向对比。
            CLI 也能建：<code>nx-sk {kind} add --demo 名称</code>
          </p>
        </div>
      ) : null}
    </div>
  );
}
