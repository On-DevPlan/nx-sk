import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ComponentType } from 'react';
import {
  AimOutlined, ApiOutlined, CodeOutlined, CompassOutlined, DatabaseOutlined,
  LockOutlined, SwapOutlined, WarningOutlined,
} from '@ant-design/icons';
import { api } from '../../api/client.ts';
import { useStore } from '../../store.tsx';
import { Copyable, InfoDot, Tag } from '../../components/ui/index.tsx';
import type { Settings } from '../../../../shared/model.ts';

/** `/api/settings` 的响应（外部 JSON 边界）。 */
interface SettingsData {
  settings: Settings;
  schema: unknown;
}

/** 保存请求的返回值：`set` 是落盘后的设置。 */
interface SettingsSaveResult {
  status: string;
  set: Settings;
}

/** `GET /api/route/key` 的响应（配没配 / 生效来源 / 存在哪；值本身在 settings.routeApiKey 里）。 */
interface KeyStatus {
  configured: boolean;
  source: 'env' | 'db' | 'none';
  envName: string;
  /** 库里（设置表）有没有存——环境变量覆盖时它仍可能是 true。 */
  dbConfigured?: boolean;
  /** 存在哪（任务 #104：设置表 settings.routeApiKey，明文）。 */
  storage?: { where: string; key: string; label: string };
}

/** 保存后的基准：脏值判断与「放弃改动」都以它为准。 */
interface Baseline { form: Settings }

/** 设置页左侧导航的一项。 */
interface SettingsPage {
  id: string;
  title: string;
  icon: ComponentType<{ className?: string }>;
  /** 条件页（数据迁移 / 上次读取异常）：不满足就不出现在导航里 */
  when?: boolean;
}

export default function SettingsView() {
  const { boot, reload, toast, guard } = useStore();
  const [data, setData] = useState<SettingsData | null>(null);
  const [form, setForm] = useState<Settings | null>(null);
  // 任务 #96 / #104：Jev API key 的状态（配没配 / 生效来源 / 存在哪）。
  // 任务 #104：key 是**明文设置项**（settings.routeApiKey），输入框直接显示值、随表单保存。
  const [keyStatus, setKeyStatus] = useState<KeyStatus | null>(null);
  // 保存后的基准：脏值判断与「放弃改动」都以它为准，不靠逐项对比
  const [baseline, setBaseline] = useState<Baseline | null>(null);
  // 左侧导航当前页：Notion 式设置 = 左边选区块、右边看内容
  const [page, setPage] = useState('default');
  // 面板地址不写死：直接取用户此刻访问的这个 origin，换端口/换 host 都自动跟上
  const panelUrl = typeof window === 'undefined' ? '' : window.location.origin;
  const panelPort = typeof window === 'undefined' ? '' : (window.location.port || '80');

  // 任务 #63：默认条目下拉用整棵目录树（bootstrap 已下发扁平 DFS 列表）。
  // 缩进只做视觉提示——层级本身由 parent 决定，选择结果永远是条目 id。
  const entryOptions = useMemo(() => {
    const nodes = boot?.tree || [];
    const byId = new Map(nodes.map((n) => [n.id, n]));
    const depthOf = (id: string): number => {
      let depth = 0;
      let parent = byId.get(id)?.parent ?? null;
      const seen = new Set<string>([id]);
      while (parent && !seen.has(parent)) {
        seen.add(parent);
        depth += 1;
        parent = byId.get(parent)?.parent ?? null;
      }
      return depth;
    };
    return nodes.map((n) => ({ id: n.id, title: n.title, depth: depthOf(n.id) }));
  }, [boot]);

  const load = useCallback(async () => {
    try {
      const d = await api<SettingsData>('/api/settings');
      const nextForm = { ...d.settings };
      setData(d);
      setForm(nextForm);
      setBaseline({ form: nextForm });
    } catch (e) {
      toast((e as Error).message, 'bad');
    }
  }, [toast]);

  useEffect(() => { load(); }, [load]);

  // 任务 #96：key 状态单独取（`/api/settings` 里没有它——值本身永远不下发）。
  const loadKeyStatus = useCallback(async () => {
    try {
      setKeyStatus(await api<KeyStatus>('/api/route/key'));
    } catch {
      setKeyStatus(null);
    }
  }, []);
  useEffect(() => { void loadKeyStatus(); }, [loadKeyStatus]);

  const dirty = !!baseline && JSON.stringify(form) !== JSON.stringify(baseline.form);

  // 一次保存全部设置：统一保存 + 统一的脏值提示。
  const save = guard(async () => {
    if (!form) return;
    const r = await api<SettingsSaveResult>('/api/settings', {
      method: 'PATCH',
      body: {
        set: {
          // 任务 #63：默认条目 + status 上下文条数
          defaultEntry: form.defaultEntry || '',
          defaultViewMode: form.defaultViewMode || 'card',
          entryScopeLimit: form.entryScopeLimit ?? 5,
          autoSaveFields: !!form.autoSaveFields,
          historyMode: form.historyMode || 'count',
          historyCount: form.historyCount ?? 50,
          historyDays: form.historyDays ?? 90,
          // 任务 #96：按需求定位条目的后端。
          // 任务 #104：key 是普通明文设置项（settings.routeApiKey），随这份 settings 一起存。
          routeBackend: form.routeBackend || 'off',
          routeBaseUrl: form.routeBaseUrl || 'https://jevmodel.org',
          routeModel: form.routeModel || 'jev-latest',
          routeApiKey: form.routeApiKey || '',
          // 任务 #105：quick 字段（左贴右答）的大模型连接。
          llmProvider: form.llmProvider || 'openai-compatible',
          llmBaseUrl: form.llmBaseUrl || '',
          llmModel: form.llmModel || '',
          llmApiKey: form.llmApiKey || '',
        },
      },
    });
    const nextForm = { ...r.set };
    setData((prev) => (prev ? { ...prev, settings: r.set } : prev));
    setForm(nextForm);
    setBaseline({ form: nextForm });
    toast('设置已保存');
    await reload();
  });

  const discard = () => {
    if (!baseline) return;
    setForm({ ...baseline.form });
  };

  // 条件页：迁移与异常记录只在真的有时出现（导航与内容共用同一个 when 判断）
  const pages = useMemo<SettingsPage[]>(() => [
    { id: 'default', title: '默认行为', icon: AimOutlined },
    { id: 'route', title: '按需求定位', icon: CompassOutlined },
    { id: 'llm', title: '大模型', icon: ApiOutlined },
    { id: 'storage', title: '存储与运行', icon: DatabaseOutlined },
    { id: 'vault', title: '密钥', icon: LockOutlined },
    { id: 'panel', title: '面板与 CLI', icon: CodeOutlined },
    { id: 'migration', title: '数据迁移', icon: SwapOutlined, when: !!boot?.migration },
    { id: 'corrupt', title: '上次读取异常', icon: WarningOutlined, when: !!boot?.corrupt },
  ], [boot]);

  const pageIds = useMemo(() => new Set(pages.filter((p) => p.when !== false).map((p) => p.id)), [pages]);
  // 深状态失效（如迁移记录消失）时落回第一页，别停在空白上
  const active = pageIds.has(page) ? page : 'default';
  const ActiveIcon = pages.find((p) => p.id === active)?.icon;

  if (!data || !form) return <div className="pad muted">加载中…</div>;

  return (
    <div className="settings">
      {/* 左侧导航：参考 Notion Preferences——分组列表 + 搜索框省略（区块只有 7 个，不配搜索） */}
      <nav className="settings-nav">
        {pages.filter((p) => p.when !== false).map((p) => (
          <button
            key={p.id}
            className={`sn-item ${p.id === active ? 'active' : ''}`}
            onClick={() => setPage(p.id)}
          >
            <p.icon className="sb-icon" />
            <span className="nowrap">{p.title}</span>
          </button>
        ))}
      </nav>

      {/* 右侧内容：无边框、行式表单——左边是「名称 + 说明」，右边是控件，行间 1px 细线 */}
      <div className="settings-body">
        <div className="set-head">
          <h1 className="set-title">
            {ActiveIcon ? <ActiveIcon className="sb-icon" /> : null}
            {pages.find((p) => p.id === active)?.title}
          </h1>
          <div className="set-sub">本机配置与运行状态</div>          <div className="set-actions rowgap">
            {dirty ? (
              <>
                <span className="tag">有未保存的改动</span>
                <button className="btn small" onClick={() => { void save(); }}>保存</button>
                <button className="btn small ghost" onClick={discard}>放弃改动</button>
              </>
            ) : <span className="muted">已保存</span>}
            <button className="btn small ghost" onClick={load}>重新读取</button>
          </div>
        </div>

        <div className="set-content">
          {active === 'default' ? (
            <>
              {/* 任务 #63：默认条目 = agent 的当前工作条目；status 的上下文条数也在这里配 */}
              <div className="set-row">
                <div className="set-k">
                  <span className="name">默认条目 <InfoDot text={"CLI 省略条目参数时作用在它上面；nx-sk status 带出它与子条目"} /></span>
                </div>
                <div className="set-v">
                  <select value={form.defaultEntry || ''} onChange={(e) => setForm({ ...form, defaultEntry: e.target.value })}>
                    <option value="">（未设：命令必须显式给条目）</option>
                    {entryOptions.map((e) => (
                      <option key={e.id} value={e.id}>{`${'　'.repeat(Math.min(e.depth, 6))}${e.title}（${e.id}）`}</option>
                    ))}
                    {/* 指向已删条目：保留原值让人看见，保存时后端会拒绝并提示现有条目 */}
                    {form.defaultEntry && !entryOptions.some((e) => e.id === form.defaultEntry) ? (
                      <option value={form.defaultEntry}>{form.defaultEntry}（条目已不存在）</option>
                    ) : null}
                  </select>
                </div>
              </div>

              <div className="set-row">
                <div className="set-k">
                  <span className="name">新建条目默认布局 <InfoDot text={"点击「新建条目」直接生成空标题草稿；这里决定它默认用卡片块还是整页文档（条目里随时可切）"} /></span>
                </div>
                <div className="set-v">
                  <select value={form.defaultViewMode || 'card'} onChange={(e) => setForm({ ...form, defaultViewMode: e.target.value === 'doc' ? 'doc' : 'card' })}>
                    <option value="card">卡片块（字段各自一块）</option>
                    <option value="doc">整页文档（像一篇文档）</option>
                  </select>
                </div>
              </div>

              <div className="set-row">
                <div className="set-k">
                  <span className="name">上下文条数上限 <InfoDot text={"status 一次最多带多少条（含默认条目与其子条目；超过 8 条容易认错条目）"} /></span>
                </div>
                <div className="set-v rowgap">
                  <input
                    type="number"
                    min={1}
                    max={50}
                    style={{ width: 72 }}
                    value={form.entryScopeLimit ?? 5}
                    onChange={(e) => setForm({ ...form, entryScopeLimit: Number(e.target.value) || 5 })}
                  />
                  <span className="muted">条</span>
                </div>
              </div>

              {/* 任务 #26：忘记保存丢数据——开启后条目编辑走防抖自动保存（仍是同一个保存链路） */}
              <div className="set-row">
                <div className="set-k">
                  <span className="name">编辑后自动保存 <InfoDot text={"改完字段停手约 1 秒自动保存；关闭时按「保存」才写入"} /></span>
                </div>
                <div className="set-v">
                  <label className="rowgap">
                    <input
                      type="checkbox"
                      checked={!!form.autoSaveFields}
                      onChange={(e) => setForm({ ...form, autoSaveFields: e.target.checked })}
                    />
                    <span>{form.autoSaveFields ? '已开启' : '已关闭'}</span>
                  </label>
                </div>
              </div>

              {/* 任务 #27：字段值历史保留策略——按条数或按时间，保存后立即裁剪存量历史 */}
              <div className="set-row">
                <div className="set-k">
                  <span className="name">字段历史保留 <InfoDot text={"每个字段的变化版本怎么留：最近 N 版 / 最近 N 天（改完立即生效）"} /></span>
                </div>
                <div className="set-v rowgap">
                  <select
                    value={form.historyMode || 'count'}
                    onChange={(e) => setForm({ ...form, historyMode: e.target.value === 'time' ? 'time' : 'count' })}
                  >
                    <option value="count">最近 N 版</option>
                    <option value="time">最近 N 天</option>
                  </select>
                  {(form.historyMode || 'count') === 'time' ? (
                    <label className="rowgap">
                      <input
                        type="number"
                        min={1}
                        max={3650}
                        value={form.historyDays ?? 90}
                        onChange={(e) => setForm({ ...form, historyDays: Number(e.target.value) })}
                      />
                      <span>天</span>
                    </label>
                  ) : (
                    <label className="rowgap">
                      <input
                        type="number"
                        min={1}
                        max={1000}
                        value={form.historyCount ?? 50}
                        onChange={(e) => setForm({ ...form, historyCount: Number(e.target.value) })}
                      />
                      <span>版</span>
                    </label>
                  )}
                </div>
              </div>
            </>
          ) : null}

          {active === 'route' ? (
            <>
              {/* 任务 #96：按需求定位条目（entry route）的后端开关。默认关——外发是可选能力。 */}
              <div className="set-row">
                <div className="set-k">
                  <span className="name">定位后端 <InfoDot text={"entry route 用哪种判断：关闭 / 本机关键词 / Jev 决策模型（会把条目的标题 + desc + tag 发给 Jev）"} /></span>
                </div>
                <div className="set-v">
                  <select
                    value={form.routeBackend || 'off'}
                    onChange={(e) => setForm({ ...form, routeBackend: e.target.value as Settings['routeBackend'] })}
                  >
                    <option value="off">关闭（默认，不联网）</option>
                    <option value="heuristic">本机关键词（不联网）</option>
                    <option value="jev">Jev 决策模型（联网）</option>
                  </select>
                </div>
              </div>
              <div className="set-row">
                <div className="set-k">
                  <span className="name">Jev 地址 <InfoDot text={"默认 https://jevmodel.org；可指向自建代理"} /></span>
                </div>
                <div className="set-v">
                  <input
                    className="mono"
                    style={{ width: 280 }}
                    value={form.routeBaseUrl || ''}
                    placeholder="https://jevmodel.org"
                    onChange={(e) => setForm({ ...form, routeBaseUrl: e.target.value })}
                  />
                </div>
              </div>
              <div className="set-row">
                <div className="set-k">
                  <span className="name">Jev 模型 <InfoDot text={"默认 jev-latest；生产建议钉具体版本（如 jev-1.14.0），免得别名前进时阈值漂移"} /></span>
                </div>
                <div className="set-v">
                  <input
                    className="mono"
                    style={{ width: 180 }}
                    value={form.routeModel || ''}
                    placeholder="jev-latest"
                    onChange={(e) => setForm({ ...form, routeModel: e.target.value })}
                  />
                </div>
              </div>
              <div className="set-row">
                <div className="set-k">
                  <span className="name">Jev API key <InfoDot text={"nx-sk 自己用的凭据（条目里的「密钥」字段是给别的系统取用的，两者不混）。明文存在本机库设置表 settings.routeApiKey，和配置文件里的 token 一样；环境变量 JEVMODEL_API_KEY 优先于这里。"} /></span>
                  <span className="desc">当前：{keyStatus
                    ? (keyStatus.source === 'env' ? `环境变量 ${keyStatus.envName}（优先）`
                      : keyStatus.source === 'db' ? '已存（见右侧输入框）' : '未配置')
                    : '读取中…'}
                    {keyStatus?.storage ? `　·　存放：${keyStatus.storage.label}` : ''}
                  </span>
                </div>
                <div className="set-v rowgap">
                  <input
                    type="text"
                    className="mono"
                    style={{ width: 280 }}
                    placeholder="sk-..."
                    value={form.routeApiKey || ''}
                    autoComplete="off"
                    spellCheck={false}
                    onChange={(e) => setForm({ ...form, routeApiKey: e.target.value })}
                  />
                  <button
                    className="btn small ghost"
                    onClick={guard(async () => {
                      // 打码预览只为「确认是不是那把 key」，不改变输入框里的值。
                      const r = await api<{ preview?: string | null }>('/api/route/key');
                      toast(r?.preview ? `打码预览：${r.preview}` : '库里还没存 key');
                    })}
                  >
                    看打码预览
                  </button>
                  <button
                    className="btn small ghost"
                    onClick={guard(async () => {
                      await api('/api/route/key', { method: 'DELETE' });
                      toast('已清除设置表里的 Jev API key');
                      await Promise.all([load(), loadKeyStatus()]);
                    })}
                  >
                    清除
                  </button>
                </div>
              </div>
              <div className="set-row">
                <div className="set-k">
                  <span className="name">调试控制台 <InfoDot text={"输入一句需求、看逐层选择与候选概率（隐藏页，不在导航里）"} /></span>
                </div>
                <div className="set-v">
                  <a className="crumb-link" href="#/route">打开 #/route</a>
                </div>
              </div>
            </>
          ) : null}

          {active === 'llm' ? (
            <>
              {/* 任务 #105：quick 字段（左贴右答）用的大模型连接。和 Jev 的 key 同一条纪律——
                  都是 nx-sk **自己**用的凭据，明文住在设置表；条目里的「密钥」字段仍是给别的系统取用的。 */}
              <div className="set-row">
                <div className="set-k">
                  <span className="name">平台 <InfoDot text={"quick 字段用哪家模型服务。OpenAI 兼容覆盖 OpenAI 官方与一切兼容 /chat/completions 的网关（自建代理、聚合站都算）；Anthropic 走原生协议。"} /></span>
                </div>
                <div className="set-v">
                  <select
                    value={form.llmProvider || 'openai-compatible'}
                    onChange={(e) => setForm({ ...form, llmProvider: e.target.value as Settings['llmProvider'] })}
                  >
                    <option value="openai-compatible">OpenAI 兼容（含各类 AI 网关）</option>
                    <option value="anthropic">Anthropic</option>
                  </select>
                </div>
              </div>
              <div className="set-row">
                <div className="set-k">
                  <span className="name">API 地址 <InfoDot text={"留空按平台取默认：OpenAI 兼容 https://api.openai.com/v1，Anthropic https://api.anthropic.com/v1。可指向自建代理。"} /></span>
                </div>
                <div className="set-v">
                  <input
                    className="mono"
                    style={{ width: 300 }}
                    value={form.llmBaseUrl || ''}
                    placeholder={form.llmProvider === 'anthropic' ? 'https://api.anthropic.com/v1' : 'https://api.openai.com/v1'}
                    onChange={(e) => setForm({ ...form, llmBaseUrl: e.target.value })}
                  />
                </div>
              </div>
              <div className="set-row">
                <div className="set-k">
                  <span className="name">模型 <InfoDot text={"留空按平台取默认。不做白名单：网关上叫什么都行，写错只会在生成时报 404。"} /></span>
                </div>
                <div className="set-v">
                  <input
                    className="mono"
                    style={{ width: 220 }}
                    value={form.llmModel || ''}
                    placeholder={form.llmProvider === 'anthropic' ? 'claude-sonnet-5-5' : 'gpt-4o-mini'}
                    onChange={(e) => setForm({ ...form, llmModel: e.target.value })}
                  />
                </div>
              </div>
              <div className="set-row">
                <div className="set-k">
                  <span className="name">API key <InfoDot text={"nx-sk 自己用的凭据（条目里的「密钥」字段是给别的系统取用的，两者不混）。明文存在设置表 settings.llmApiKey；环境变量 NX_SK_LLM_API_KEY 优先于这里。"} /></span>
                  <span className="desc">与「按需求定位」里那把 Jev 的 key 是两条独立的凭据，互不影响。</span>
                </div>
                <div className="set-v rowgap">
                  <input
                    type="text"
                    className="mono"
                    style={{ width: 300 }}
                    placeholder="sk-..."
                    value={form.llmApiKey || ''}
                    autoComplete="off"
                    spellCheck={false}
                    onChange={(e) => setForm({ ...form, llmApiKey: e.target.value })}
                  />
                  <button
                    className="btn small ghost"
                    onClick={guard(async () => {
                      await api('/api/settings', { method: 'PATCH', body: { set: { llmApiKey: '' } } });
                      toast('已清除大模型的 API key');
                      await load();
                    })}
                  >
                    清除
                  </button>
                </div>
              </div>
              <div className="set-row">
                <div className="set-k">
                  <span className="name">当前生效 <InfoDot text={"CLI 里也能看：nx-sk quick config。改完这里记得保存。"} /></span>
                </div>
                <div className="set-v">
                  <span className="mono nowrap">
                    {(form.llmProvider || 'openai-compatible')} · {form.llmModel || (form.llmProvider === 'anthropic' ? 'claude-sonnet-5-5' : 'gpt-4o-mini')}
                    {' · '}{form.llmApiKey ? 'key 已配置' : 'key 未配置'}
                  </span>
                </div>
              </div>
            </>
          ) : null}

          {active === 'storage' ? (
            <>
              <InfoRow label="数据目录" value={boot?.home} copy={boot?.home} />
              <InfoRow label="nxsk.db" value={boot?.storePath} copy={boot?.storePathRaw} />
              <InfoRow label="条目" value={boot ? `${boot.counts.entries}` : ''} />
              <InfoRow label="命令条数" value={boot ? String(boot.counts.commands) : ''} />
              <InfoRow label="app / node" value={boot ? `v${boot.app.version} · node ${boot.app.node} · ${boot.app.platform}` : ''} />
              <InfoRow
                label="环境变量覆盖"
                value={boot ? Object.entries(boot.envOverrides).filter(([, v]) => v).map(([k, v]) => `${k}=${v}`).join('　') || '（无）' : ''}
              />
            </>
          ) : null}

          {active === 'vault' ? (
            <>
              <InfoRow label="密钥来源" value={boot?.vault?.source === 'env' ? '环境变量 NX_SK_PASSPHRASE（口令不落盘）' : '本机密钥文件'} />
              <InfoRow label="密钥文件" value={boot?.vault?.keyFile || boot?.vault?.saltFile || ''} copy={boot?.vault?.keyFile || boot?.vault?.saltFile} />
              <div className="set-row">
                <div className="set-k"><span className="name">密钥说明 <InfoDot text={boot?.vault?.note || ''} /></span></div>
              </div>
              <div className="set-row">
                <div className="set-k"><span className="desc bad">删掉密钥文件或换掉口令后，已存的密文都解不开了——导出前先确认密钥可用。</span></div>
              </div>
            </>
          ) : null}

          {active === 'panel' ? (
            <>
              <div className="set-row">
                <div className="set-k">
                  <span className="name">面板地址</span>
                </div>
                <div className="set-v">
                  <span className="mono nowrap">{panelUrl}</span>
                  <Copyable className="mono" text={panelUrl}>复制</Copyable>
                </div>
              </div>
              <div className="set-row">
                <div className="set-k">
                  <span className="name">重启面板 <InfoDot text={"面板本身就是 serve 提供的；改代码后重启它即可"} /></span>
                </div>
                <div className="set-v">
                  <Copyable className="mono" text={`nx-sk serve --port ${panelPort}`}>{`nx-sk serve --port ${panelPort}`}</Copyable>
                </div>
              </div>
            </>
          ) : null}

          {active === 'migration' && boot?.migration ? (
            <>
              <InfoRow label="迁移结果" value={`store 已从 v${boot.migration.from} 迁到 v${boot.migration.to}：密钥条目模板字段 ${boot.migration.fieldsBefore} → ${boot.migration.fieldsAfter}，${boot.migration.entries} 条条目`} />
              <InfoRow label="迁移前的原始文件" value={boot.migration.snapshot} copy={boot.migration.snapshotRaw || ''} />
              {boot.migration.legacyValuesKept ? (
                <InfoRow label="旧字段" value={`另保留了 ${boot.migration.legacyValuesKept} 个旧字段的值（不再显示，但没删）`} />
              ) : null}
            </>
          ) : null}

          {active === 'corrupt' && boot?.corrupt ? (
            <div className="set-row">
              <div className="set-k">
                <span className="desc bad">store.json 解析失败，已挪到 {boot.corrupt.to}（原文件没有被覆盖）</span>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function InfoRow({ label, value, copy }: { label: string; value?: string; copy?: string }) {
  return (
    <div className="set-row">
      <div className="set-k"><span className="name">{label}</span></div>
      <div className="set-v">
        <span className="mono nowrap" title={value || ''}>{value || '（空）'}</span>
        {copy ? <Copyable className="mono" text={copy}>复制</Copyable> : <Tag> </Tag>}
      </div>
    </div>
  );
}

