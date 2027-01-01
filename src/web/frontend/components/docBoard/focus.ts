// 文档块焦点工具：按块 key 找块内的可编辑输入并定位光标。
// 只认文字输入（[data-doc-input] / 普通 input / textarea），跳过 file / checkbox / hidden——
// 否则 ↑↓ 落到图片块时焦点会跑进隐藏的 <input type=file>。
const TEXT_INPUT = '[data-doc-input], input:not([type="file"]):not([type="checkbox"]):not([type="hidden"]), textarea';

export function focusBlock(key: string, where: 'start' | 'end' = 'end', caret?: number): void {
  if (!key) return;
  const attr = key.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  const el = document.querySelector<HTMLElement>(`[data-block="${attr}"]`);
  if (!el) return;
  const input = el.querySelector<HTMLTextAreaElement | HTMLInputElement>(TEXT_INPUT);
  if (input) {
    input.focus({ preventScroll: false });
    try {
      const len = input.value?.length ?? 0;
      const pos = caret !== undefined ? Math.max(0, Math.min(caret, len)) : (where === 'start' ? 0 : len);
      input.setSelectionRange(pos, pos);
    } catch { /* select 等不支持 setSelectionRange */ }
    return;
  }
  el.scrollIntoView({ block: 'nearest' });
}
