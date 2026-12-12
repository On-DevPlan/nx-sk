import { useCallback, useEffect, useMemo, useState } from 'react';
import { AimOutlined, ReloadOutlined } from '@ant-design/icons';
import { api } from '../../api/client.ts';
import { useStore } from '../../store.tsx';
import { Copyable, Empty, InfoDot, Tag } from '../../components/ui/index.tsx';
import { entryHash } from '../../util/entryRef.ts';
import type { Settings } from '../../../../shared/model.ts';

/** 一条逐层决策（后端 RouteResult.hits[].steps 的对外形状）。 */
interface RouteStep {
  depth: number;
  node: string | null;
  question: string;
  picked: string;
  pickedTitle: string;
  p: number;
  runnerUp?: string;
  runnerUpP?: number;
  noneP?: number;
  selfP?: number;
}

/** 一条命中。 */
interface RouteHit {
  id: string;
  title: string;
  desc: string;
  tags: string[];
  path: string[];
  pathIds: string[];
  score: number;
  confidence: number;
  steps: RouteStep[];
  reason: string;
}

/** `/api/entries/route` 的响应（外部 JSON 边界）。 */
interface RouteResult {
  status: string;
  q: string;
  backend: string;
  from: { id: string; title: string } | null;
  hits: RouteHit[];
  cost: { depth: number; calls: number; ms: number; inputTokens: number };
  lowConfidence: boolean;
  missingDesc: Array<{ id: string; title: string }>;
  prefiltered: Array<{ node: string; dropped: number }>;
  truncated: boolean;
  fallback?: { reason: string; detail?: string; backend: string };
  dryRun?: { baseUrl: string; model: string; payload: unknown; note?: string };
}

/** `/api/settings` 的响应（只取路由相关三项）。 */
interface SettingsData { settings: Settings }

const pct = (n: number) => `${Math.round((Number(n) || 0) * 100)}%`;

/**
 * 按需求定位条目的调试控制台（任务 #96）。
 *
 * 输入一句自然语言需求 → 调 `GET /api/entries/route` → 列出候选条目、路径、概率与逐层决策。
 * 隐藏页（VIEWS 里 `tab: false`）：不进导航，深链 `#/route` 可达。
 * 后端开关（off / heuristic / jev）在设置页里配；本页只负责调试与观察。
 */
export default function RouteView() {
  const { toast, boot } = useStore();
  const [q, setQ] = useState('');
  const [backend, setBackend] = useState(''); // '' = 跟随设置
  const [dryRun, setDryRun] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [data, setData] = useState<RouteResult | null>(null);
  const [cfg, setCfg] = useState<Settings | null>(null);

  const loadCfg = useCallback(async () => {
    try {
      const d = await api<SettingsData>('/api/settings');
      setCfg(d.settings);
    } catch {
      setCfg(null); // 设置读不到不影响调试：后端开关仍可在命令行里给
    }
  }, []);

  useEffect(() => { void loadCfg(); }, [loadCfg]);

  const effectiveBackend = backend || cfg?.routeBackend || 'off';

  const run = useCallback(async () => {
    const text = q.trim();
    if (!text) { toast('先输入一句需求', 'bad'); return; }
    setBusy(true);
    setErr(null);
    try {
      const params = new URLSearchParams({ q: text });
      if (backend) params.set('backend', backend);
      if (dryRun) params.set('dry-run', 'true');
      const d = await api<RouteResult>(`/api/entries/route?${params.toString()}`);
      setData(d);
    } catch (e) {
      setData(null);
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }, [q, backend, dryRun, toast]);

  const openHit = (id: string) => {
    window.location.hash = entryHash(id);
  };

  const payloadText = useMemo(() => (data?.dryRun ? JSON.stringify(data.dryRun.payload, null, 2) : ''), [data]);

  return (
    <div className="route-console pad stack">
      <div className="rowgap">
        <span className="set-title" style={{ fontSize: 16 }}><AimOutlined /> 按需求定位（调试）</span>
        <InfoDot text={(
          <>
            <div>输入一句自然语言需求，逐层在目录树里做选择，返回最接近的条目与每一层的概率。</div>
            <div style={{ marginTop: 6 }}>外发（jev 后端）只包含条目的 标题 / desc / tag，不含字段值与附件；默认关闭，在「设置 → 按需求定位」里开启。</div>
            <div style={{ marginTop: 6 }}>Jev 的 key 加密存在本机库（设置页可存 / 清），环境变量 JEVMODEL_API_KEY 优先于它。</div>
          </>
        )} />
        <span className="tag">backend: {effectiveBackend}</span>
        <span className="grow" />
        <button className="btn small ghost" onClick={() => { void loadCfg(); }} title="重新读取设置里的后端与域名">
          <ReloadOutlined /> 重读设置
        </button>
      </div>

      <div className="rowgap">
        <input
          className="mono"
          style={{ flex: 1, minWidth: 260, height: 30 }}
          placeholder="例如：上次那个部署用的 docker compose 放哪了"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !busy) void run(); }}
        />
        <select value={backend} onChange={(e) => setBackend(e.target.value)} title="覆盖设置里的 routeBackend">
          <option value="">跟随设置（{cfg?.routeBackend || 'off'}）</option>
          <option value="heuristic">heuristic（本机关键词）</option>
          <option value="jev">jev（决策模型）</option>
        </select>
        <label className="rowgap" title="只打印出站 payload，不发请求">
          <input type="checkbox" checked={dryRun} onChange={(e) => setDryRun(e.target.checked)} />
          <span>试运行</span>
        </label>
        <button className="btn small" disabled={busy || !q.trim()} onClick={() => { void run(); }}>
          {busy ? '定位中…' : '定位'}
        </button>
      </div>

      {err ? <div className="bad mono" style={{ whiteSpace: 'pre-wrap' }}>{err}</div> : null}

      {data?.dryRun ? (
        <div className="stack">
          <div className="rowgap">
            <Tag kind="strong">未发请求</Tag>
            <span className="muted mono">{data.dryRun.baseUrl} · {data.dryRun.model}</span>
            <Copyable className="mono" text={payloadText}>复制 payload</Copyable>
          </div>
          {data.dryRun.note ? <div className="hint">{data.dryRun.note}</div> : null}
          <pre className="block" style={{ maxHeight: 360, overflow: 'auto' }}>{payloadText}</pre>
        </div>
      ) : null}

      {data && !data.dryRun ? (
        <div className="stack">
          <div className="rowgap">
            <Tag kind="strong">{data.backend}</Tag>
            <span className="muted">
              深度 {data.cost.depth} · 请求 {data.cost.calls} · {data.cost.ms}ms
              {data.cost.inputTokens ? ` · ${data.cost.inputTokens} input tokens` : ''}
            </span>
            {data.fallback ? <Tag kind="bad">已降级：{data.fallback.reason}</Tag> : null}
            {data.lowConfidence ? <Tag>低置信</Tag> : null}
            {data.truncated ? <Tag>已截断</Tag> : null}
            {data.from ? <span className="muted">起点：{data.from.title}</span> : null}
          </div>
          {data.fallback?.detail ? <div className="hint bad">{data.fallback.detail}</div> : null}

          {data.hits.length ? (
            <div className="stack">
              {data.hits.map((h) => (
                <div key={h.id} className="card stack" style={{ padding: 10 }}>
                  <div className="rowgap">
                    <a className="crumb-link" onClick={(e) => { e.preventDefault(); openHit(h.id); }} href={entryHash(h.id)}>
                      <strong>{h.title}</strong>
                    </a>
                    <span className="muted mono">{h.id}</span>
                    <span className="grow" />
                    <Tag kind="strong">score {pct(h.score)}</Tag>
                    <Tag>置信 {pct(h.confidence)}</Tag>
                    <Tag>{h.reason}</Tag>
                  </div>
                  <div className="muted">{h.path.join(' / ')}</div>
                  {h.desc ? <div>{h.desc}</div> : <div className="muted">（没写 desc——补上能让判断更准）</div>}
                  {h.tags.length ? <div className="rowgap">{h.tags.map((t) => <Tag key={t}>#{t}</Tag>)}</div> : null}
                  <div className="stack" style={{ gap: 2 }}>
                    {h.steps.filter((s) => s.question).map((s) => (
                      <div key={`${h.id}-${s.question}`} className="muted mono" style={{ fontSize: 11 }}>
                        d{s.depth} · {s.pickedTitle} {pct(s.p)}
                        {s.runnerUpP !== undefined ? `（次选 ${pct(s.runnerUpP)}）` : ''}
                        {s.noneP !== undefined ? `　NONE ${pct(s.noneP)}` : ''}
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <Empty>没有匹配的条目（所有分支都判「都不合适」）。</Empty>
          )}

          {data.missingDesc.length ? (
            <div className="hint">
              沿途有 {data.missingDesc.length} 个候选没写 desc：
              {data.missingDesc.slice(0, 8).map((m) => ` ${m.title}`).join('、')}
            </div>
          ) : null}
          {data.prefiltered.length ? (
            <div className="hint">
              扇出预筛：{data.prefiltered.map((x) => `${x.node} 丢掉 ${x.dropped} 个`).join('；')}
            </div>
          ) : null}
        </div>
      ) : null}

      {!data && !err ? (
        <Empty>
          还没跑过。{boot ? `当前设置的后端是 ${cfg?.routeBackend || 'off'}。` : ''}
          默认关：先在设置页开启，或把上面的下拉切到 heuristic 直接试。
        </Empty>
      ) : null}
    </div>
  );
}
