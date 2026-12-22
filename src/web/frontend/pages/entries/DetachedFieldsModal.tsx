// 已移除字段的恢复入口。
//
// 主页面不再常驻「已从本条目移除」管理条（任务 #150 反馈：已经移除的字段一直挂在
// 标题下面太乱）；低频的找回动作收进「更多」菜单，按需打开这张弹窗，值一直都在，
// 点「恢复」原样放回正文。
import { useEffect } from 'react';
import { Modal } from '../../components/ui/index.tsx';

export default function DetachedFieldsModal({
  open,
  fields,
  onClose,
  onRestore,
}: {
  open: boolean;
  fields: Array<{ key: string; label: string }>;
  onClose: () => void;
  onRestore: (key: string, label: string) => void;
}) {
  // 最后一个字段恢复后（清单变空）自动收起，不留一张空弹窗。
  useEffect(() => {
    if (open && fields.length === 0) onClose();
  }, [open, fields.length, onClose]);

  if (!open) return null;
  return (
    <Modal
      title={`已移除字段（${fields.length}）`}
      onClose={onClose}
      footer={<button className="btn ghost" onClick={onClose}>关闭</button>}
    >
      <div className="stack">
        <div className="hint">这些字段已从本条目移除，值仍保留；点「恢复」放回正文。</div>
        <div className="detached-list">
          {fields.map((f) => (
            <span key={f.key} className="tag detached-chip" title="已从本条目移除，值仍保留；点「恢复」找回">
              {f.label || f.key}
              <button type="button" className="chip-restore" onClick={() => onRestore(f.key, f.label || f.key)}>恢复</button>
            </span>
          ))}
        </div>
      </div>
    </Modal>
  );
}
