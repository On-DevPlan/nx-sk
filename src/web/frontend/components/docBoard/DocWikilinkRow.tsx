// 文档模式 `[[标题]]` 占位符的结果行（任务 #218）：
//
// `[[标题]]` 是 nx-kn 式的占位思路——标题本身就是写作提示词。输入后立刻生成一个临时子条目
// （已存在的同名条目直接复用）；这一行把占位符渲染成可点的 chip（点开去那个子条目页）。
// 在 DSH 面板里，chip 右侧多一颗按钮：让 DSH 创建 / 补全这个子条目（提示词见
// shared/docLinks.ts 的 buildWikilinkDshPrompt，系统上下文包在 <nx-sk> 里、用户要求在块外）。
import { DeepSeekLogo } from '../../asset/icon/index.tsx';

export interface WikilinkItem {
  title: string;
  entryId?: string;
  status: 'creating' | 'ready' | 'error';
}

export default function DocWikilinkRow({
  items, dsh, onOpen, onDsh, busyTitle,
}: {
  items: WikilinkItem[];
  dsh: boolean;
  onOpen: (entryId: string) => void;
  onDsh: (title: string, entryId?: string) => void;
  busyTitle?: string;
}) {
  if (!items.length) return null;
  return (
    <div className="doc-wikilink-row" data-doc-wikilinks="1">
      {items.map((it) => (
        <span
          key={it.title}
          className={`doc-wikilink${it.status === 'error' ? ' is-error' : ''}`}
          data-wikilink-title={it.title}
        >
          <button
            type="button"
            className="doc-wikilink-open"
            disabled={!it.entryId}
            title={it.entryId
              ? `打开子条目「${it.title}」（${it.entryId}）`
              : it.status === 'error' ? `临时条目创建失败：「${it.title}」` : `正在为「${it.title}」创建临时子条目…`}
            onClick={(e) => { e.stopPropagation(); if (it.entryId) onOpen(it.entryId); }}
          >
            <span className="doc-wikilink-bracket" aria-hidden>[</span>
            <span className="doc-wikilink-title nowrap">{it.title}</span>
            <span className="doc-wikilink-bracket" aria-hidden>]</span>
            {it.status === 'creating' ? <span className="doc-wikilink-state">创建临时条目…</span> : null}
            {it.status === 'error' ? <span className="doc-wikilink-state bad">创建失败</span> : null}
          </button>
          {dsh ? (
            <button
              type="button"
              className="doc-wikilink-dsh"
              data-wikilink-dsh={it.title}
              disabled={busyTitle === it.title}
              title={`让 DSH 创建 / 补全子条目「${it.title}」`}
              aria-label={`让 DSH 创建并补全子条目 ${it.title}`}
              onClick={(e) => { e.stopPropagation(); onDsh(it.title, it.entryId); }}
            >
              <DeepSeekLogo />
            </button>
          ) : null}
        </span>
      ))}
    </div>
  );
}
