// 输入框工具栏的箭头**就地展开**的清单（任务 #116 起不再有独立的折叠条）。
//
// 为什么只读：工具栏上的箭头回答的是「袋里有什么」，不是「整理」——
// 增删改仍然只在资料袋（Peek）里发生，这条清单只有一条出路：点某一条 → 打开资料袋并选中它。
// 两处都写的话，同一袋资料会有两条写路径，迟早对不上。
//
// 说明用 `source-inline-note` 而不是 `.hint`：文档视图会把块体里的 `.hint` 全部藏掉
// （Notion 的空白就是空白），可这条清单是用户**亲手展开**的，展开后得看得见自己展出了什么。
// 空袋不会展开（工具栏连箭头都不给），所以这里不再有「袋子是空的」这一句。
//
// 任务 #192：source 只有两种区块——任务（task）与附件（file）；任务带状态标，附件也带回执状态。
import { KIND_LABEL, KIND_TAG, fmtTime, kindOf, titleOf } from './meta.ts';
import {
  COMMAND_STATUS_LABEL, FILE_STATUS_LABEL, commandStatus, fileStatus, isTaskItem, taskFiles,
} from '../../../../../shared/fields/source/command.ts';

interface InlineListProps {
  items: any[];
  /** 点某一条：在资料袋里打开并选中它。 */
  onOpen: (id: string) => void;
}

export default function SourceInlineList({ items, onOpen }: InlineListProps) {
  // 只列**当前版本**：被取代的旧条是留痕、软删（已删除）的条目要找回才看，都不进就地清单。
  const isDeleted = (x: any) => (kindOf(x) === 'file' ? fileStatus(x) === 'deleted' : commandStatus(x) === 'deleted');
  const current = items.filter((x) => !x.superseded && !isDeleted(x));
  const olds = items.filter((x) => x.superseded);
  const deleted = items.filter((x) => !x.superseded && isDeleted(x));

  // 袋里有东西、但全是旧版 / 已删除：不能让人以为袋是空的。
  if (!current.length) {
    let note = '';
    if (olds.length && !deleted.length) note = `袋里的 ${olds.length} 条都已被取代（旧版留痕），在资料袋里翻。`;
    else if (deleted.length && !olds.length) note = `袋里的 ${deleted.length} 条都已删除（可找回），在资料袋里翻。`;
    else if (olds.length && deleted.length) note = `袋里的 ${olds.length} 条已被取代（旧版留痕）、${deleted.length} 条已删除（可找回），都在资料袋里翻。`;
    return (
      <div className="source-inline">
        <div className="source-inline-note">{note || '袋里没有可看的条目，在资料袋里翻。'}</div>
      </div>
    );
  }

  return (
    <div className="source-inline">
      {current.map((it) => {
        const kind = kindOf(it);
        const nFiles = isTaskItem(it) ? taskFiles(it).length : 0;
        return (
          <button
            type="button"
            key={it.id}
            className="source-inline-item"
            onClick={() => onOpen(it.id)}
            title="在资料袋里看这一条"
          >
            <span className={`tag ${KIND_TAG[kind] || ''}`}>{KIND_LABEL[kind] || kind}</span>
            <span className="source-item-name">{titleOf(it)}</span>
            {kind === 'task' ? (
              <span className={`tag cmd-status ${commandStatus(it)}`}>{COMMAND_STATUS_LABEL[commandStatus(it)]}</span>
            ) : (
              <span className={`tag cmd-status ${fileStatus(it)}`}>{FILE_STATUS_LABEL[fileStatus(it)]}</span>
            )}
            {nFiles ? <span className="source-item-files">附件 {nFiles}</span> : null}
            {it.at || it.addedAt ? <span className="source-item-time">{fmtTime(it.at || it.addedAt)}</span> : null}
          </button>
        );
      })}
      {olds.length ? (
        <div className="source-inline-note">另有 {olds.length} 条已被取代（旧版留痕），在资料袋里翻。</div>
      ) : null}
      {deleted.length ? (
        <div className="source-inline-note">另有 {deleted.length} 条已删除（可找回），在资料袋里翻。</div>
      ) : null}
    </div>
  );
}
