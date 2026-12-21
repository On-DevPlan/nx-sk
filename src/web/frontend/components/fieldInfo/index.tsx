// 条目内字段的两个弹窗（任务 #24 验收反馈：块头「⋯ → 查看字段 / 编辑字段属性」）。
//
// 为什么单独成文件而不是塞进 entries/view.tsx：那个视图已经贴着行数预算的 approved 档，
// 而「字段详情 / 属性编辑」与正文版式（块布局、拖拽）没有关系，放一起只会让两件事互相拖累。
//
// v16 口径：一个字段只有两样东西——
//   · `key`：系统生成的哈希串（全局唯一，用户不定义、不改）；
//   · `label`：用户起的名称（这一格是什么意思）。
// 没有「显示名 vs 字段 key」两套名字；原来的一句描述（hint）退役成**评论**（Notion 块下批注），
// 追加、带时间、不覆盖。值的定位符里带 key，可复制给 agent。
import { useState } from 'react';
import { api } from '../../api/client.ts';
import { useStore } from '../../store.tsx';
import { copyText, InfoDot, Modal } from '../ui/index.tsx';
import { fieldLocator, fieldRefText } from '../../../../shared/fieldRef.ts';
import type { FieldComment, FieldDef } from '../../../../shared/fields/types.ts';

/** 值的展示形态：对象/数组走 JSON，其余原样；空值给一句人话。 */
function valueText(v: unknown): string {
  if (v === null || v === undefined || v === '') return '（空）';
  if (typeof v === 'object') {
    const s = JSON.stringify(v, null, 2);
    return s.length > 2000 ? `${s.slice(0, 2000)}…` : s;
  }
  return String(v);
}

/** 定位符的展示形态：脏 id 拼不出来时给一句人话（不抛）。 */
function fieldLocatorSafe(entryId: string, key: string): string {
  try {
    return fieldLocator({ entryId, key });
  } catch {
    return '（这个条目 / 字段的 id 不合法，拼不出定位符）';
  }
}

export interface FieldInfoModalProps {
  entryId: string;
  def: FieldDef;
  value: unknown;
  entryTitle?: string;
  /** v16：这一行的评论（结构行 meta.comments）。 */
  comments?: FieldComment[];
  onClose: () => void;
}

/** 「查看字段」：名称 / 类型 / 哈希 id + 评论 + 当前值，纯只读。 */
export function FieldInfoModal({ entryId, def, value, entryTitle, comments = [], onClose }: FieldInfoModalProps) {
  const { boot, toast } = useStore();
  const rows: Array<[string, string]> = [
    ['名称', def.label || '（未命名）'],
    ['类型', def.type],
    ['来源', def.extension === true ? '条目扩展字段' : '条目结构字段'],
  ];
  if (def.sensitive) rows.push(['密文', '是（读出口默认原文，打码模式下掩码）']);

  const copyId = async () => {
    const ok = await copyText(def.key);
    toast(ok ? `已复制字段 id：${def.key}` : '复制失败：浏览器拒绝了剪贴板访问', ok ? 'ok' : 'bad');
  };
  // 任务 #139：「查看字段」是字段的详情页——定位文本（定位符 + 读条目 + 读字段命令）也在这里给一份，
  // 与块头「⋯ → 复制字段定位」、Peek 头部的按钮拼的是同一份文本（shared/fieldRef.ts）。
  const copyRef = async () => {
    const text = fieldRefText(
      {
        entryId, entryTitle, key: def.key, label: def.label, type: def.type,
        sensitive: def.sensitive === true || def.type === 'secret',
      },
      { value, includeJson: boot?.settings?.fieldCopyIncludeJson === true },
    );
    const ok = await copyText(text);
    toast(ok ? `已复制「${def.label || def.key}」的定位：贴给 AI 即可` : '复制失败：浏览器拒绝了剪贴板访问', ok ? 'ok' : 'bad');
  };

  return (
    <Modal
      title={`字段详情 · ${def.label || '未命名'}`}
      onClose={onClose}
      footer={<button className="btn ghost" onClick={onClose}>关闭</button>}
    >
      <div className="stack">
        <div className="hint nowrap">
          {entryTitle || ''} · {entryId}
        </div>
        <div className="fldinfo">
          {rows.map(([k, v]) => (
            <div key={k} className="fldinfo-row">
              <span className="fldinfo-k">{k}</span>
              <span className="fldinfo-v">{v}</span>
            </div>
          ))}
          <div className="fldinfo-row">
            <span className="fldinfo-k">字段 id</span>
            <span className="fldinfo-v">
              <code className="mono fldinfo-loc" title="系统生成的哈希，全局唯一；贴给 agent 可定位">{def.key}</code>
              <button type="button" className="btn small ghost" onClick={copyId}>复制</button>
            </span>
          </div>
          <div className="fldinfo-row">
            <span className="fldinfo-k">定位</span>
            <span className="fldinfo-v">
              <code className="mono fldinfo-loc" title="定位符 + 读条目 + 读字段命令；贴给 AI 一次命中">
                {fieldLocatorSafe(entryId, def.key)}
              </code>
              <button type="button" className="btn small ghost" onClick={copyRef}>复制定位</button>
            </span>
          </div>
        </div>
        <div className="field wide">
          <div className="flabel"><span>评论</span><span className="fkey" title="结构行批注，追加不覆盖">结构行批注，追加不覆盖</span></div>
          {comments.length ? (
            <div className="fldinfo-comments">
              {comments.map((c) => (
                <div key={c.id} className="fldinfo-comment">
                  <div className="fldinfo-comment-text">{c.text}</div>
                  {c.at ? <div className="hint">{c.at}</div> : null}
                </div>
              ))}
            </div>
          ) : <div className="hint">还没有评论。块头「⋯ → 编辑字段属性」里可以加一条。</div>}
        </div>
        <div className="field wide">
          <div className="flabel"><span>当前值</span><span className="fkey" title="只读预览">只读预览</span></div>
          <pre className="block fldinfo-value">{valueText(value)}</pre>
        </div>
      </div>
    </Modal>
  );
}

export interface FieldEditModalProps {
  entryId: string;
  def: FieldDef;
  onClose: () => void;
  /** 保存成功：父级重新拉 dump（块头名称要立刻变）。 */
  onSaved: () => void | Promise<void>;
}

/** 「编辑字段属性」：名称 + 追加评论 → PATCH 条目结构行。 */
export function FieldEditModal({ entryId, def, onClose, onSaved }: FieldEditModalProps) {
  const { toast, guard } = useStore();
  const [label, setLabel] = useState(def.label || '');
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);

  const nameChanged = label.trim() !== (def.label || '');
  const commentText = comment.trim();
  const same = !nameChanged && !commentText;

  const submit = guard(async () => {
    if (!label.trim()) { toast('名称不能为空', 'bad'); return; }
    setBusy(true);
    try {
      await api(`/api/entries/${encodeURIComponent(entryId)}/fields/${encodeURIComponent(def.key)}`, {
        method: 'PATCH',
        body: {
          ...(nameChanged ? { label: label.trim() } : {}),
          ...(commentText ? { comment: commentText } : {}),
        },
      });
      toast(commentText ? `已给字段「${label.trim()}」追加一条评论` : `已改名为「${label.trim()}」`);
      await onSaved();
      onClose();
    } finally {
      setBusy(false);
    }
  });

  return (
    <Modal
      title={`编辑字段属性 · ${def.label || '未命名'}`}
      onClose={() => { if (!busy) onClose(); }}
      footer={(
        <>
          <button className="btn ghost" onClick={onClose} disabled={busy}>取消</button>
          <button className="btn" onClick={submit} disabled={busy || same || !label.trim()}>
            {busy ? '保存中…' : '保存'}
          </button>
        </>
      )}
    >
      <div className="stack">
        <div className="rowgap">
          <span>只作用于<b>这一条条目</b></span>
          <InfoDot text={def.extension === true
            ? '扩展字段只属于本条，其他条目保持原样，值不受影响。'
            : '只改本条的名称与评论，其他条目保持原样，值不受影响。'} />
        </div>
        <div className="field">
          <div className="flabel"><span>名称</span><span className="fkey" title="这一格是什么意思">这一格是什么意思</span></div>
          <div className="fctrl">
            <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="例如：预算（万元）" />
          </div>
        </div>
        <div className="field wide">
          <div className="flabel"><span>追加评论</span><span className="fkey" title="可留空；追加不覆盖">可留空；追加不覆盖</span></div>
          <div className="fctrl">
            <textarea
              rows={3}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder="口径说明、为什么这么定…（留空则只改名称）"
            />
          </div>
        </div>
        <div className="hint mono" title="系统生成的哈希，全局唯一；贴给 agent 可定位">字段 id {def.key} · 不可改</div>
      </div>
    </Modal>
  );
}
