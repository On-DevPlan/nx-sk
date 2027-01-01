// 任务 #89：画布上的就地改名编辑器。
//
// 语义照 NX-PG 的 `core/render/domElement/inputElement.tsx`（textarea 那一支）逐条对齐：
//   · 挂 document.body（不进画布 DOM），position: fixed，z-index 9999；
//   · 隐藏镜像 div 量真实文本宽度；高度随内容自动长；
//   · Enter 提交（中文输入法组字中**不**提交）；
//   · Escape 提交（**保留已输入文本**，不是撤销）；
//   · Tab preventDefault（焦点不跳走）；keydown stopPropagation（画布快捷键别抢）；
//   · blur 提交，但窗口失焦（document.hasFocus() 为 false）不算，等窗口回来再抢回焦点；
//   · 外部点击（mousedown / touchstart）由 blur 兜住；滚轮提交；
//   · IME：compositionstart 置位，compositionend 延 100ms 才清（Mac 输入法的坑）；
//   · contextmenu 屏蔽。
//
// 为什么用命令式 DOM 而不是 React 组件：上面这套契约本身就是命令式的
// （同一个 textarea 上挂一堆互相配合的监听器），照抄 NX-PG 最不容易走样。
import { COLORS } from './canvasRender.ts';

export interface NodeEditorRect {
  /** 视口坐标（client 坐标）。 */
  left: number;
  top: number;
  /** 最小宽度（节点标题的可用宽度）。 */
  width: number;
  /** 字号（随缩放变）。 */
  fontSize: number;
}

export interface NodeEditorOptions {
  /** 初始文本（一般是占位名 "..."）。 */
  value: string;
  rect: NodeEditorRect;
  /** 提交：Enter / blur / 外部点击 / 滚轮都走这里（值 = 此刻文本框里的文本）。 */
  onCommit: (value: string) => void;
}

export interface NodeEditorHandle {
  /** 摄像机或窗口变化时同步位置与尺寸。 */
  setRect: (rect: NodeEditorRect) => void;
  /** 强制关掉（不提交）。 */
  destroy: () => void;
}

/** 编辑器的 DOM id（自动化探针按它找「就地表单」）。 */
export const NODE_EDITOR_ID = 'nx-sk-canvas-textarea';

/** 编辑器挂上去时带的标记属性。 */
export const NODE_EDITOR_FLAG = 'data-nxsk-canvas-editor';

export function openNodeEditor(opts: NodeEditorOptions): NodeEditorHandle {
  const ta = document.createElement('textarea');
  ta.id = NODE_EDITOR_ID;
  ta.setAttribute(NODE_EDITOR_FLAG, '1');
  ta.autocomplete = 'off';
  ta.spellcheck = false;
  ta.value = opts.value;

  let rect: NodeEditorRect = { ...opts.rect };
  let isFinished = false;
  let isComposing = false;

  // 隐藏镜像 div：量真实文本宽度用。
  // textarea 在 width:auto 时 scrollWidth 不会收缩到内容宽度，div 的 scrollWidth 才准（NX-PG 同款做法）。
  const mirror = document.createElement('div');
  mirror.style.position = 'absolute';
  mirror.style.left = '-9999px';
  mirror.style.top = '-9999px';
  mirror.style.overflow = 'hidden';
  mirror.style.visibility = 'hidden';
  mirror.style.whiteSpace = 'pre';
  mirror.style.pointerEvents = 'none';

  const applyRect = () => {
    ta.style.left = `${rect.left.toFixed(2)}px`;
    ta.style.top = `${rect.top.toFixed(2)}px`;
    ta.style.fontSize = `${Math.max(8, rect.fontSize).toFixed(2)}px`;
  };

  ta.style.zIndex = '9999';
  ta.style.position = 'fixed';
  ta.style.resize = 'none';
  ta.style.boxSizing = 'border-box';
  ta.style.overflow = 'hidden';
  ta.style.whiteSpace = 'pre-wrap';
  ta.style.wordBreak = 'break-all';
  ta.style.backgroundColor = 'transparent';
  ta.style.color = COLORS.ink;
  ta.style.outline = '1px solid rgba(75, 107, 138, .45)';
  ta.style.borderRadius = '4px';
  ta.style.fontFamily = 'system-ui, -apple-system, sans-serif';
  ta.style.lineHeight = 'normal';
  ta.style.padding = '0';
  ta.style.margin = '0';

  document.body.appendChild(ta);
  // 字体继承完再挂镜像 div，否则量出来的宽度和实际渲染不一致。
  const taStyle = window.getComputedStyle(ta);
  mirror.style.font = taStyle.font;
  mirror.style.letterSpacing = taStyle.letterSpacing;
  mirror.style.padding = taStyle.padding;
  mirror.style.boxSizing = taStyle.boxSizing;
  document.body.appendChild(mirror);

  /** 逐行量最宽的一行（空行用零宽空格占位，防止高度塌陷）。 */
  const measureTextWidth = (text: string): number => {
    let maxWidth = 0;
    for (const line of text.split('\n')) {
      mirror.textContent = line || '​';
      maxWidth = Math.max(maxWidth, mirror.scrollWidth);
    }
    return maxWidth;
  };

  /**
   * 宽度：至少是节点标题的可用宽度；内容更长时按 NX-PG 的 auto 模式一起长宽
   * （否则用户看不见自己敲的长标题）。高度永远随内容自动长。
   */
  const adjustSize = (composingText?: string) => {
    const fullText = composingText !== undefined ? ta.value + composingText : ta.value;
    const measured = measureTextWidth(fullText);
    ta.style.width = `${Math.max(rect.width, measured + 2).toFixed(2)}px`;
    ta.style.height = 'auto';
    ta.style.height = `${ta.scrollHeight}px`;
  };

  const removeElement = () => {
    if (document.body.contains(ta)) {
      try {
        document.body.removeChild(ta);
      } catch {
        /* 已经被别人摘走了 */
      }
    }
    if (document.body.contains(mirror)) {
      try {
        document.body.removeChild(mirror);
      } catch {
        /* 同上 */
      }
    }
  };

  const onOutsideWheel = () => {
    finish();
  };

  const finish = (value = ta.value) => {
    if (isFinished) return;
    isFinished = true;
    document.body.removeEventListener('wheel', onOutsideWheel);
    try {
      opts.onCommit(value);
    } finally {
      removeElement();
    }
  };

  applyRect();
  adjustSize();
  // 字体加载完再量一次，避免首帧换行。
  window.setTimeout(() => {
    if (!isFinished) adjustSize();
  }, 20);

  // 屏蔽右键菜单（画布上右键是连线手势）。
  ta.addEventListener('contextmenu', (e) => e.preventDefault());
  ta.focus();
  // 全选：用户一敲字就把占位名 "..." 顶掉（NX-PG 的 selectAllWhenCreated）。
  ta.select();

  ta.addEventListener('blur', () => {
    // 窗口失焦（切屏）导致的 blur 不算提交，等窗口回来再把焦点抢回去。
    if (!document.hasFocus()) {
      const onWindowFocus = () => {
        window.removeEventListener('focus', onWindowFocus);
        if (document.body.contains(ta)) ta.focus();
      };
      window.addEventListener('focus', onWindowFocus);
      return;
    }
    finish();
  });
  ta.addEventListener('input', () => adjustSize());
  ta.addEventListener('compositionupdate', (e) => adjustSize((e as CompositionEvent).data));
  ta.addEventListener('compositionstart', () => {
    isComposing = true;
  });
  ta.addEventListener('compositionend', () => {
    // 延 100ms 再清：Mac 上 compositionend 可能早于 enter 键按下（NX-PG 同款规避）。
    window.setTimeout(() => {
      isComposing = false;
    }, 100);
  });
  ta.addEventListener('keydown', (e) => {
    // 画布的快捷键别抢走这里的按键。
    e.stopPropagation();
    if (e.key === 'Enter') {
      e.preventDefault();
      // 组字中的回车是「选词」，不能提交。
      if (!(e.isComposing || isComposing)) finish();
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      // NX-PG 语义：Escape 是「结束编辑」，**保留已输入的文本**（不是撤销）。
      finish();
      return;
    }
    if (e.key === 'Tab') {
      e.preventDefault();
    }
  });

  // 滚轮提交（NX-PG 的 exitOnWheel=true 默认）。
  document.body.addEventListener('wheel', onOutsideWheel);

  return {
    setRect(next: NodeEditorRect) {
      if (isFinished) return;
      rect = { ...next };
      applyRect();
      adjustSize();
    },
    destroy() {
      if (isFinished) return;
      isFinished = true;
      document.body.removeEventListener('wheel', onOutsideWheel);
      removeElement();
    },
  };
}
