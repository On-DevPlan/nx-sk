// 折叠条下面**就地展开**的清单（箭头 ▸/▾ 管的那一块）。
//
// 为什么只读：入口行上的箭头回答的是「袋里有什么」，不是「整理」——
// 增删改仍然只在资料袋（Peek）里发生，这条清单只有一条出路：点某一条 → 打开资料袋并选中它。
// 两处都写的话，同一袋资料会有两条写路径，迟早对不上。
//
// 两句说明用 `source-inline-note` 而不是 `.hint`：文档视图会把块体里的 `.hint` 全部藏掉
// （Notion 的空白就是空白），可这条清单是用户**亲手展开**的，展开后得看得见自己展出了什么。
import { KIND_LABEL, KIND_TAG, fmtTime, titleOf } from './meta.ts';
import { commandStatus, isCommandItem } from '../../../../../shared/fields/source/command.ts';

const STATUS_LABEL = { pending: '待领取', done: '已执行', failed: '执行失败' } as const;

interface InlineListProps {
  items: any[];
  /** 点某一条：在资料袋里打开并选中它。 */
  onOpen: (id: string) => void;
}

export default function SourceInlineList({ items, onOpen }: InlineListProps) {
  // 只列**当前版本**：被取代的旧条是留痕，不是现状（与折叠条摘要、抽屉左栏同一口径）。
  const current = items.filter((x) => !x.superseded);
  const olds = items.filter((x) => x.superseded);

  if (!items.length) {
    return (
      <div className="source-inline">
        <div className="source-inline-note">袋子是空的。点上面这一行打开资料袋，粘贴文字或把文件拖进去。</div>
      </div>
    );
  }

  // 袋里有东西、但全是旧版：说「袋子是空的」是错的（折叠条上明明写着「旧 N」）。
  if (!current.length) {
    return (
      <div className="source-inline">
        <div className="source-inline-note">袋里的 {olds.length} 条都已被取代（旧版留痕），在资料袋里翻。</div>
      </div>
    );
  }

  return (
    <div className="source-inline">
      {current.map((it) => (
        <button
          type="button"
          key={it.id}
          className="source-inline-item"
          onClick={() => onOpen(it.id)}
          title="在资料袋里看这一条"
        >
          <span className={`tag ${KIND_TAG[it.kind] || ''}`}>{KIND_LABEL[it.kind] || it.kind}</span>
          <span className="source-item-name">{titleOf(it)}</span>
          {isCommandItem(it) ? (
            <span className={`tag cmd-status ${commandStatus(it)}`}>{STATUS_LABEL[commandStatus(it)]}</span>
          ) : null}
          {it.at || it.addedAt ? <span className="source-item-time">{fmtTime(it.at || it.addedAt)}</span> : null}
        </button>
      ))}
      {olds.length ? (
        <div className="source-inline-note">另有 {olds.length} 条已被取代（旧版留痕），在资料袋里翻。</div>
      ) : null}
    </div>
  );
}
