// dsh 全局任务台（任务 #215）：左侧栏底部的 dsh 工具页。
//
// 定位：条目字段管「一条条目里的一个字段」，本页管**整库 / 全局**的事——
// 条目目录结构的整理（entry move / move-many）、nx-sk 全局设置与环境变量（setting set / NX_SK_*），
// 以及任何「带上库上下文交给 AI」的全局任务。
//
// 形态与条目字段同一个心智：
//   · 任务正文 = 人话（要 AI 做什么）；
//   · 配置字段 = 可增删的键 / 值行（像条目里的字段：key + value，留空 = 不改）；
//   · 发送 = 两者拼成一段提示词（shared/dshGlobalTask.ts）交给一个 DSH 会话。
//
// 两个出口：
//   · DSH 面板里（?embed=dsh 的 iframe）：直接发给宿主，同一面板复用同一条全局会话
//     （entryId 用固定 key DSH_GLOBAL_SESSION_KEY，见 shared/dshGlobalTask.ts）；
//   · 普通网页：没有宿主就不发（不留死按钮），只给「复制提示词」——粘给任意 AI 都能用。
//
// 数据来源只有 bootstrap（home / storePath / envOverrides / settings / tree / counts），
// 本页**不新增任何 /api 调用**：全局上下文已经在 boot 里。
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Icon } from '../../asset/icon/index.tsx';
import { copyText } from '../../components/ui/index.tsx';
import { useStore } from '../../store.tsx';
import { isDshEmbedded, sendPromptToDsh } from '../../util/dshBridge.ts';
import {
  DSH_GLOBAL_MODES, DSH_GLOBAL_SESSION_KEY, buildDshGlobalPrompt, presetDshConfig,
} from '../../../../shared/dshGlobalTask.ts';
import type { DshConfigField, DshGlobalContext, DshGlobalMode } from '../../../../shared/dshGlobalTask.ts';

/** 草稿落盘的 key：模式 / 每类的任务正文与配置行都在里面，刷新不丢。 */
const DRAFT_KEY = 'nx-sk-dsh-panel';

interface FormState {
  task: string;
  config: DshConfigField[];
}

type Forms = Record<DshGlobalMode, FormState>;

/** 三种模式各自的占位提示（只影响输入框的灰字，不参与提示词）。 */
const TASK_PLACEHOLDER: Record<DshGlobalMode, string> = {
  tree: '例如：把「工作」挂到「资料」下面、排在「笔记」之后；把散在根上的 3 条笔记归到「资料」里',
  env: '例如：把 status 一次展示的条数上限改成 8；关掉编辑后自动保存',
  custom: '例如：给所有条目补上 desc（一句话说明），别动字段值',
};

function emptyForms(): Forms {
  return {
    tree: { task: '', config: presetDshConfig('tree') },
    env: { task: '', config: presetDshConfig('env') },
    custom: { task: '', config: presetDshConfig('custom') },
  };
}

/** 读草稿：坏值一律退货到默认（隐私模式 / 手改 localStorage 都不该把页面弄崩）。 */
function loadDraft(): { mode: DshGlobalMode; forms: Forms } {
  const base = { mode: 'tree' as DshGlobalMode, forms: emptyForms() };
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    if (!raw) return base;
    const saved = JSON.parse(raw) as Partial<{ mode: DshGlobalMode; forms: Forms }>;
    const mode = DSH_GLOBAL_MODES.some((item) => item.id === saved.mode) ? (saved.mode as DshGlobalMode) : base.mode;
    const forms = emptyForms();
    for (const item of DSH_GLOBAL_MODES) {
      const hit = saved.forms?.[item.id];
      if (!hit) continue;
      forms[item.id] = {
        task: typeof hit.task === 'string' ? hit.task : '',
        config: Array.isArray(hit.config)
          ? hit.config.map((row) => ({ key: String(row?.key ?? ''), value: String(row?.value ?? '') }))
          : forms[item.id].config,
      };
    }
    return { mode, forms };
  } catch {
    return base;
  }
}

export default function DshPage() {
  const { boot, toast, guard } = useStore();
  const initial = useMemo(loadDraft, []);
  const [mode, setMode] = useState<DshGlobalMode>(initial.mode);
  const [forms, setForms] = useState<Forms>(initial.forms);
  const [busy, setBusy] = useState(false);
  const form = forms[mode];
  const meta = DSH_GLOBAL_MODES.find((item) => item.id === mode) || DSH_GLOBAL_MODES[0];

  useEffect(() => {
    try { localStorage.setItem(DRAFT_KEY, JSON.stringify({ mode, forms })); } catch { /* 隐私模式 */ }
  }, [mode, forms]);

  const context = useMemo<DshGlobalContext>(() => ({
    home: boot?.home,
    storePath: boot?.storePath,
    envOverrides: boot?.envOverrides,
    settings: boot?.settings,
    tree: boot?.tree,
    counts: boot?.counts,
  }), [boot]);

  const prompt = useMemo(
    () => buildDshGlobalPrompt({ mode, task: form.task, config: form.config, context }),
    [mode, form.task, form.config, context],
  );

  /** 有正文或有任意一个配置值才算「有内容」：两条都空时不发、不复制（提示词没有信息量）。 */
  const filled = form.task.trim().length > 0
    || form.config.some((row) => String(row.value ?? '').trim().length > 0);
  const embedded = isDshEmbedded();
  const canSend = filled && !busy;

  const setTask = useCallback((task: string) => {
    setForms((prev) => ({ ...prev, [mode]: { ...prev[mode], task } }));
  }, [mode]);

  const updateConfig = useCallback((fn: (rows: DshConfigField[]) => DshConfigField[]) => {
    setForms((prev) => ({ ...prev, [mode]: { ...prev[mode], config: fn(prev[mode].config) } }));
  }, [mode]);

  const setRow = useCallback((index: number, patch: Partial<DshConfigField>) => {
    updateConfig((rows) => rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  }, [updateConfig]);

  const addRow = useCallback(() => {
    updateConfig((rows) => [...rows, { key: '', value: '' }]);
  }, [updateConfig]);

  const removeRow = useCallback((index: number) => {
    updateConfig((rows) => {
      const next = rows.filter((_, i) => i !== index);
      return next.length ? next : [{ key: '', value: '' }];
    });
  }, [updateConfig]);

  const resetMode = useCallback(() => {
    setForms((prev) => ({ ...prev, [mode]: { task: '', config: presetDshConfig(mode) } }));
  }, [mode]);

  const copyPrompt = useCallback(async () => {
    if (!filled) return;
    const ok = await copyText(prompt);
    toast(ok ? '已复制提示词' : '复制失败：浏览器拒绝了剪贴板访问', ok ? 'ok' : 'bad');
  }, [filled, prompt, toast]);

  // 交给 DSH：宿主按 entryId 复用会话，全局任务固定用 DSH_GLOBAL_SESSION_KEY。
  const send = guard(async () => {
    if (!canSend) return;
    setBusy(true);
    try {
      const res = await sendPromptToDsh(prompt, { entryId: DSH_GLOBAL_SESSION_KEY });
      if (res.ok) {
        toast(res.reused ? '已交给 DSH（复用全局任务会话）处理中…' : '已交给 DSH 处理中…', 'ok');
      } else {
        toast(res.error || '发送失败', 'bad');
      }
    } finally {
      setBusy(false);
    }
  });

  const envSummary = useMemo(() => {
    const pairs = Object.entries(boot?.envOverrides || {}).filter(([, value]) => !!value);
    return pairs.length ? pairs.map(([key, value]) => `${key}=${value}`).join(' · ') : '（无）';
  }, [boot]);

  return (
    <div className="dsh-page" data-dsh-page="">
      <div className="toolbar rowgap pad">
        <strong>dsh</strong>
        <span className="muted">全局任务台</span>
        <span className="hint">条目目录结构 / 环境与设置 / 自由任务——带上整库上下文交给一个 DSH 会话</span>
        <span className="grow" />
        <button
          type="button"
          className="btn small ghost"
          onClick={() => { void copyPrompt(); }}
          disabled={!filled}
          title="把提示词复制到剪贴板（普通网页里也能用：粘给任意 AI 会话）"
        >
          复制提示词
        </button>
        {embedded ? (
          <button
            type="button"
            className="btn small"
            data-dsh-send="global"
            onClick={() => { void send(); }}
            disabled={!canSend}
            title="拼成提示词交给 DSH：同一面板复用同一条全局任务会话"
          >
            {busy ? '正在发送…' : '交给 DSH'}
          </button>
        ) : null}
      </div>

      <div className="dsh-body pad">
        <div className="dsh-modes" role="tablist" aria-label="任务类型">
          {DSH_GLOBAL_MODES.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={mode === item.id}
              className={`tab small dsh-mode${mode === item.id ? ' active' : ''}`}
              onClick={() => setMode(item.id)}
              title={item.desc}
            >{item.title}</button>
          ))}
          <span className="grow" />
          <button type="button" className="btn small ghost" onClick={resetMode} title="清空本类的任务与配置字段">重置本类</button>
        </div>
        <div className="hint">{meta.desc}</div>

        <div className="dsh-block">
          <div className="dsh-label">
            任务
            <span className="hint">要 AI 做什么（人话；行内换行保留）</span>
          </div>
          <textarea
            className="dsh-task"
            rows={4}
            value={form.task}
            placeholder={TASK_PLACEHOLDER[mode]}
            onChange={(e) => setTask(e.target.value)}
            aria-label="全局任务正文"
          />
        </div>

        <div className="dsh-block">
          <div className="dsh-label">
            配置字段
            <span className="hint">像条目字段：键 + 值；留空的行不进提示词</span>
            <span className="grow" />
            <button type="button" className="btn small ghost" onClick={addRow}>添加字段</button>
          </div>
          <div className="dsh-config">
            {form.config.map((row, index) => (
              <div className="dsh-config-row" key={index}>
                <input
                  className="dsh-config-key mono"
                  value={row.key}
                  placeholder="键（如 entryScopeLimit）"
                  onChange={(e) => setRow(index, { key: e.target.value })}
                  aria-label={`配置字段 ${index + 1} 的键`}
                />
                <input
                  className="dsh-config-val"
                  value={row.value}
                  placeholder={mode === 'env' ? '目标值（留空 = 不改）' : '值'}
                  onChange={(e) => setRow(index, { value: e.target.value })}
                  aria-label={`配置字段 ${index + 1} 的值`}
                />
                <button
                  type="button"
                  className="btn small ghost icon-btn dsh-config-del"
                  onClick={() => removeRow(index)}
                  title="删除这一行"
                  aria-label={`删除配置字段 ${index + 1}`}
                >
                  <Icon name="x" size="sm" />
                </button>
              </div>
            ))}
          </div>
        </div>

        <div className="dsh-context hint">
          <span>数据目录 {boot?.home || '—'}</span>
          <span>主库 {boot?.storePath || '—'}</span>
          <span>条目 {boot?.counts?.entries ?? 0} 条</span>
          <span>环境变量覆盖 {envSummary}</span>
        </div>

        <div className="dsh-block">
          <div className="dsh-label">
            提示词预览
            <span className="hint">发送 / 复制出去的就是这段</span>
          </div>
          <pre className="dsh-preview" data-dsh-preview="">{prompt}</pre>
        </div>

        {embedded ? null : (
          <div className="hint">
            当前不在 DSH 面板里：本页不发消息，可「复制提示词」粘到任意 AI 会话；在 DSH 面板（?embed=dsh）里打开才有「交给 DSH」。
          </div>
        )}
      </div>
    </div>
  );
}
