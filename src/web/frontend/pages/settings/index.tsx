import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ComponentType } from 'react';
import {
  AimOutlined, ApiOutlined, CodeOutlined, CompassOutlined, DatabaseOutlined,
  LockOutlined, SwapOutlined, WarningOutlined,
} from '@ant-design/icons';
import { api } from '../../api/client.ts';
import { useStore, useSaveShortcut } from '../../store.tsx';
import { Copyable, Tag } from '../../components/ui/index.tsx';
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
          // 任务 #66：侧边栏目录首次展示是否全展开（undefined 视作开，保持现状观感）
          sidebarDefaultExpand: form.sidebarDefaultExpand !== false,
          entryScopeLimit: form.entryScopeLimit ?? 5,
          autoSaveFields: !!form.autoSaveFields,
          fieldCopyIncludeJson: !!form.fieldCopyIncludeJson,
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

  // 任务 #146：Ctrl/⌘+S 触发页面已有的「保存」（与右上角保存按钮同一条链）。
  useSaveShortcut(save);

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
          <div className="set-actions rowgap">
            {dirty ? (
              <>
                <span className="tag">未保存</span>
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
                  <span className="name">默认条目</span>
                </div>
                <div className="set-v">
                  <select value={form.defaultEntry || ''} onChange={(e) => setForm({ ...form, defaultEntry: e.target.value })}>
                    <option value="">未设置</option>
                    {entryOptions.map((e) => (
                      <option key={e.id} value={e.id}>{`${'　'.repeat(Math.min(e.depth, 6))}${e.title}（${e.id}）`}</option>
                    ))}
                    {/* 指向已删条目：保留原值让人看见，保存时后端会拒绝并提示现有条目 */}
                    {form.defaultEntry && !entryOptions.some((e) => e.id === form.defaultEntry) ? (
                      <option value={form.defaultEntry}>{form.defaultEntry}（已删除）</option>
                    ) : null}
                  </select>
                </div>
              </div>

              <div className="set-row">
                <div className="set-k">
                  <span className="name">新建条目布局</span>
                </div>
                <div className="set-v">
                  <select value={form.defaultViewMode || 'card'} onChange={(e) => setForm({ ...form, defaultViewMode: e.target.value === 'doc' ? 'doc' : 'card' })}>
                    <option value="card">卡片块</option>
                    <option value="doc">整页文档</option>
                  </select>
                </div>
              </div>

              {/* 任务 #66：侧边栏目录首次展示时父目录全展开（现状）还是全收起。
                  只管「从没选过」的第一次；手动展开/收起始终落盘 localStorage。 */}
              <div className="set-row">
                <div className="set-k">
                  <span className="name">侧边栏目录默认展开</span>
                  <span className="desc">首次打开面板时父目录是否全部展开；手动展开/收起始终被记住</span>
                </div>
                <div className="set-v">
                  <label className="rowgap">
                    <input
                      type="checkbox"
                      checked={form.sidebarDefaultExpand !== false}
                      onChange={(e) => setForm({ ...form, sidebarDefaultExpand: e.target.checked })}
                    />
                    <span>{form.sidebarDefaultExpand !== false ? '默认展开' : '默认收起'}</span>
                  </label>
                </div>
              </div>

              <div className="set-row">
                <div className="set-k">
                  <span className="name">上下文条数上限</span>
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
                  <span className="name">编辑后自动保存</span>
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

              {/* 任务 #139 / #141：块头「定位复制 / 业务场景复制」要不要把值的原文 JSON 一起带上。
                  默认关：复制文本是给 AI / 终端的一次性消息，多数时候要的是「去哪读」；
                  大字段（表格 / 画布）整份 JSON 贴进聊天窗口只会淹没命令。密文字段永远不附带。 */}
              <div className="set-row">
                <div className="set-k">
                  <span className="name">复制字段时附带值</span>
                </div>
                <div className="set-v">
                  <label className="rowgap">
                    <input
                      type="checkbox"
                      checked={!!form.fieldCopyIncludeJson}
                      onChange={(e) => setForm({ ...form, fieldCopyIncludeJson: e.target.checked })}
                    />
                    <span>{form.fieldCopyIncludeJson ? '附带原文 JSON' : '只给定位符与读命令'}</span>
                  </label>
                </div>
              </div>

              {/* 任务 #27：字段值历史保留策略——按条数或按时间，保存后立即裁剪存量历史 */}
              <div className="set-row">
                <div className="set-k">
                  <span className="name">字段历史保留</span>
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
                  <span className="name">定位后端</span>
                </div>
                <div className="set-v">
                  <select
                    value={form.routeBackend || 'off'}
                    onChange={(e) => setForm({ ...form, routeBackend: e.target.value as Settings['routeBackend'] })}
                  >
                    <option value="off">关闭</option>
                    <option value="heuristic">本机关键词</option>
                    <option value="jev">Jev 模型</option>
                  </select>
                </div>
              </div>
              <div className="set-row">
                <div className="set-k">
                  <span className="name">Jev 地址</span>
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
                  <span className="name">Jev 模型</span>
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
                  <span className="name">Jev API key</span>
                  <span className="desc">{keyStatus
                    ? (keyStatus.source === 'env' ? `环境变量 ${keyStatus.envName}`
                      : keyStatus.source === 'db' ? '已存' : '未配置')
                    : '未配置'}</span>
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
                      toast(r?.preview ? `预览：${r.preview}` : '未配置');
                    })}
                  >
                    预览
                  </button>
                  <button
                    className="btn small ghost"
                    onClick={guard(async () => {
                      await api('/api/route/key', { method: 'DELETE' });
                      toast('已清除');
                      await Promise.all([load(), loadKeyStatus()]);
                    })}
                  >
                    清除
                  </button>
                </div>
              </div>
              <div className="set-row">
                <div className="set-k">
                  <span className="name">调试控制台</span>
                </div>
                <div className="set-v">
                  <a className="crumb-link" href="#/route">打开</a>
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
                  <span className="name">平台</span>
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
                  <span className="name">API 地址</span>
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
                  <span className="name">模型</span>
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
                  <span className="name">API key</span>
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
                  <span className="name">当前生效</span>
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
              <InfoRow label="密钥来源" value={boot?.vault?.source === 'env' ? '环境变量 NX_SK_PASSPHRASE' : '本机密钥文件'} />
              <InfoRow label="密钥文件" value={boot?.vault?.keyFile || boot?.vault?.saltFile || ''} copy={boot?.vault?.keyFile || boot?.vault?.saltFile} />
              <div className="set-row">
                <div className="set-k"><span className="desc bad">删除密钥文件或更换口令后，已存密文无法解开。</span></div>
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
                  <span className="name">重启面板</span>
                </div>
                <div className="set-v">
                  <Copyable className="mono" text={`nx-sk serve --port ${panelPort}`}>{`nx-sk serve --port ${panelPort}`}</Copyable>
                </div>
              </div>
            </>
          ) : null}

          {active === 'migration' && boot?.migration ? (
            <>
              <InfoRow label="迁移结果" value={`v${boot.migration.from} → v${boot.migration.to} · 模板字段 ${boot.migration.fieldsBefore} → ${boot.migration.fieldsAfter} · ${boot.migration.entries} 条条目`} />
              <InfoRow label="迁移前快照" value={boot.migration.snapshot} copy={boot.migration.snapshotRaw || ''} />
              {boot.migration.legacyValuesKept ? (
                <InfoRow label="旧字段" value={`保留 ${boot.migration.legacyValuesKept} 个旧字段值（已隐藏）`} />
              ) : null}
            </>
          ) : null}

          {active === 'corrupt' && boot?.corrupt ? (
            <div className="set-row">
              <div className="set-k">
                <span className="desc bad">store.json 解析失败，已挪到 {boot.corrupt.to}（原文件保留）</span>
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

