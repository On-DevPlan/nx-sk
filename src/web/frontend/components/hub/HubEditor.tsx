// hub 工作台：左上返回、右上保存/删除；顶部风格切换 + 描述；主体左「槽位编辑器 | 右侧实时预览」。
// 复刻 nx-ft 的资源工作台（三槽位编辑 + 预览视口切换 + 编辑历史回滚）。
import { useEffect, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import { HUB_META, HUB_SLOTS, hubDemoLabel, type HubKind } from '../../../../shared/hub.ts';
import type { HubDemo, HubStyle } from '../../../../shared/fields/types.ts';
import { HubPreview, type HubViewport } from './HubPreview.tsx';

function timeLabel(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${d.getMonth() + 1}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
}

export function HubEditor({
  kind,
  demo,
  style,
  styles,
  slots,
  dirty,
  message,
  onSlotChange,
  onSave,
  onBack,
  onSwitchStyle,
  onAddStyle,
  onRemoveStyle,
  onRestore,
  onRemoveDemo,
  fileUrl,
}: {
  kind: HubKind;
  demo: HubDemo;
  style: HubStyle;
  styles: HubStyle[];
  slots: Record<string, string>;
  dirty: boolean;
  message: string;
  onSlotChange: (slot: string, value: string) => void;
  onSave: () => void;
  onBack: () => void;
  onSwitchStyle: (name: string) => void;
  onAddStyle: (name: string, copyFrom: string, desc: string) => void;
  onRemoveStyle: (name: string) => void;
  onRestore: (snapshotId: string) => void;
  onRemoveDemo: () => void;
  fileUrl?: string;
}) {
  const meta = HUB_META[kind];
  const slotList = HUB_SLOTS[kind];
  const linked = !!style.link && kind === 'html-hub';
  const [tab, setTab] = useState<string>(slotList[0]);
  const [viewport, setViewport] = useState<HubViewport>('pc');
  const [adding, setAdding] = useState(false);
  const [newStyle, setNewStyle] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [copyFrom, setCopyFrom] = useState(style.name);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [previewSlots, setPreviewSlots] = useState<Record<string, string>>(slots);

  // 预览跟随输入做 180ms 防抖：边打字边重载 iframe 会闪。
  useEffect(() => {
    const t = window.setTimeout(() => setPreviewSlots(slots), 180);
    return () => window.clearTimeout(t);
  }, [slots]);

  // 切风格时把标签页复位到首个槽位（避免停在上一套风格才有的槽位）。
  useEffect(() => {
    if (!slotList.includes(tab)) setTab(slotList[0]);
  }, [style.name, slotList, tab]);

  const onAreaKey = (e: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    if (linked || e.key !== 'Tab') return;
    e.preventDefault();
    const el = e.currentTarget;
    const start = el.selectionStart;
    const end = el.selectionEnd;
    const next = `${el.value.slice(0, start)}  ${el.value.slice(end)}`;
    onSlotChange(tab, next);
    requestAnimationFrame(() => {
      el.selectionStart = start + 2;
      el.selectionEnd = start + 2;
    });
  };

  const submitStyle = () => {
    const name = newStyle.trim();
    if (!name) return;
    onAddStyle(name, copyFrom, newDesc.trim());
    setNewStyle('');
    setNewDesc('');
    setAdding(false);
  };

  const history = style.history || [];

  return (
    <div className="hub-editor">
      <div className="hub-editor-bar">
        <button type="button" className="btn small ghost" onClick={onBack}>← 全部{meta.noun}</button>
        <div className="hub-editor-title">
          <strong>{hubDemoLabel(demo)}</strong>
          <span className="hub-card-name">{demo.name}</span>
          {dirty ? <span className="hub-dirty">未保存</span> : null}
        </div>
        <div className="hub-editor-actions">
          <button
            type="button"
            className="btn small"
            onClick={onSave}
            disabled={!dirty || linked}
            title={linked ? '文件链接模式：改本地文件或用 nx-sk html-hub put 写回' : '保存到字段（Ctrl+S）'}
          >
            {linked ? '文件链接（只读）' : dirty ? '保存 *' : '已保存'}
          </button>
          <button type="button" className="btn small ghost" onClick={onRemoveDemo}>删除{meta.noun}</button>
        </div>
      </div>

      {linked && style.link ? (
        <div className="hub-link-banner" role="note">
          <strong>文件链接模式</strong>
          <span>
            源码来自本地文件 <code>{style.link.html}</code>
            {style.link.css ? <> · CSS <code>{style.link.css}</code></> : null}
            {style.link.js ? <> · JS <code>{style.link.js}</code></> : null}
            （根目录 ~/nx-sk/html-hub/，与附件中心并列）。面板只读预览；改源码请编辑本地文件，或用 <code>nx-sk html-hub put</code> 写回。
          </span>
        </div>
      ) : null}

      <div className="hub-style-bar">
        <span className="hub-bar-label">风格</span>
        {styles.map((s) => (
          <button
            key={s.name}
            type="button"
            className={`hub-pill${s.name === style.name ? ' on' : ''}`}
            title={s.desc || s.name}
            onClick={() => onSwitchStyle(s.name)}
          >
            {s.name}
          </button>
        ))}
        <button type="button" className="hub-pill hub-pill-add" onClick={() => setAdding((v) => !v)}>+ 风格</button>
        {style.desc ? <span className="hub-style-desc">{style.desc}</span> : null}
        <button
          type="button"
          className="btn small ghost hub-style-rm"
          onClick={() => onRemoveStyle(style.name)}
          disabled={styles.length <= 1}
          title={styles.length <= 1 ? '至少保留一套风格' : '删除这套风格'}
        >
          删除风格
        </button>
      </div>

      {adding ? (
        <div className="hub-create hub-create-style">
          <input className="hub-input hub-input-sm" placeholder="新风格名（如 dark）" value={newStyle} onChange={(e) => setNewStyle(e.target.value)} aria-label="新风格名" />
          <input className="hub-input" placeholder="风格描述（这套实现的特征）" value={newDesc} onChange={(e) => setNewDesc(e.target.value)} aria-label="风格描述" />
          <label className="hub-copy-label">
            <input type="checkbox" checked={copyFrom === style.name} onChange={(e) => setCopyFrom(e.target.checked ? style.name : '')} />
            复制当前风格源码
          </label>
          <button type="button" className="btn small" onClick={submitStyle}>添加风格</button>
        </div>
      ) : null}

      <div className="hub-editor-body">
        <div className="hub-code">
          <div className="hub-slot-tabs" role="tablist" aria-label="代码槽位">
            {slotList.map((slot) => (
              <button
                key={slot}
                type="button"
                role="tab"
                aria-selected={tab === slot}
                className={`hub-slot-tab${tab === slot ? ' on' : ''}`}
                onClick={() => setTab(slot)}
              >
                {meta.slotLabels[slot] || slot}
                <span className="hub-slot-size">{(slots[slot] || '').length}</span>
              </button>
            ))}
          </div>
          <textarea
            className="hub-code-area"
            spellCheck={false}
            value={slots[tab] || ''}
            onChange={(e) => { if (!linked) onSlotChange(tab, e.target.value); }}
            onKeyDown={onAreaKey}
            readOnly={linked}
            aria-readonly={linked || undefined}
            aria-label={`${meta.slotLabels[tab] || tab} 源码`}
            placeholder={linked ? '文件链接模式：源码来自本地文件（只读）' : `在这里写 ${meta.slotLabels[tab] || tab} 源码…`}
          />
          <div className="hub-history">
            <button type="button" className="hub-history-toggle" onClick={() => setHistoryOpen((v) => !v)} aria-expanded={historyOpen}>
              编辑历史（{history.length}）{historyOpen ? ' ▾' : ' ▸'}
            </button>
            {historyOpen ? (
              history.length ? (
                <>
                  {linked ? (
                    <p className="hub-history-empty">文件链接模式：历史回滚请用 <code>nx-sk html-hub history restore</code>（同时写回本地文件）。</p>
                  ) : null}
                  <ul className="hub-history-list">
                    {history.map((h) => (
                      <li key={h.id} className="hub-history-item">
                        <span className="hub-history-at">{timeLabel(h.at)}</span>
                        <span className="hub-history-id">{h.id}</span>
                        <button type="button" className="btn small ghost" onClick={() => onRestore(h.id)} disabled={linked}>恢复</button>
                      </li>
                    ))}
                  </ul>
                </>
              ) : (
                <p className="hub-history-empty">暂无历史：保存改动时会把改动前自动推入这里（最多留最近 5 条）。</p>
              )
            ) : null}
          </div>
        </div>

        <div className="hub-preview-col">
          <div className="hub-preview-bar">
            <span className="hub-bar-label">预览</span>
            <div className="hub-viewport" role="group" aria-label="预览视口">
              <button type="button" className={`hub-pill${viewport === 'mobile' ? ' on' : ''}`} onClick={() => setViewport('mobile')}>手机</button>
              <button type="button" className={`hub-pill${viewport === 'pc' ? ' on' : ''}`} onClick={() => setViewport('pc')}>电脑</button>
            </div>
            {message ? <span className="hub-message" aria-live="polite">{message}</span> : null}
          </div>
          <HubPreview kind={kind} slots={previewSlots} title={`${hubDemoLabel(demo)} 预览`} viewport={viewport} fileUrl={linked ? fileUrl : undefined} />
        </div>
      </div>
    </div>
  );
}
