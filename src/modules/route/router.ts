// 目录树自递归（任务 #96）：分层束搜索 + 预算 + 结果组装。
//
// 一次定位 = 若干次「这一层选哪个」的局部判断。每层：
//   当前束里的每个分支 → 一个 choice question（子条目 + SELF + NONE）
//   → 同一层合并成**一次** judge 调用（Jev 的 state 在所有 question 间共享）
//   → 命中 / 剪枝 / 下一层束。
//
// 为什么是束搜索而不是单路径贪心：目录里常有「名字很像但用途不同」的兄弟，
// 单路径在某一层选错就整条路径报废；束宽 3 把「第二像」留住，代价是 question 数增加。
import { childrenOf, ancestorsOf } from '../../core/tree.ts';
import type { Store, StoreEntry } from '../../core/store.ts';
import {
  DEFAULT_DESC_MAX, NONE, SELF, candidateText, instructionsOf, prefilterKids,
} from './prompt.ts';
import { JudgeError } from './types.ts';
import type { Ask, Candidate, Hit, Judge, ProbMap, RouteResult, Step } from './types.ts';

export interface RouteOptions {
  q: string;
  from: StoreEntry | null;
  maxDepth: number;
  beam: number;
  minProb: number;
  margin: number;
  maxCalls: number;
  descMax: number;
}

export const DEFAULT_OPTIONS = {
  maxDepth: 8,
  beam: 3,
  minProb: 0.6,
  margin: 0.25,
  maxCalls: 8,
  descMax: DEFAULT_DESC_MAX,
};

interface Branch {
  node: StoreEntry | null;
  p: number;
  steps: Step[];
  /** 这条路径上出现过的「没写 desc」的候选 id。 */
  missing: string[];
  /** 走过的条目 id（防坏数据成环）。 */
  seen: Set<string>;
}

interface LayerAsk {
  branch: Branch;
  ask: Ask;
}

function childCount(store: Store, e: StoreEntry): number {
  return childrenOf(store, e.id).length;
}

/** 一个节点的候选集：子条目 +（节点不是根时）SELF + NONE。 */
function candidatesFor(store: Store, node: StoreEntry | null, q: string, descMax: number, skip?: Set<string>): {
  candidates: Candidate[]; dropped: number;
} {
  // skip = 走过的条目（防坏数据成环）。放在预筛**之前**：否则被跳过的那条
  // 会占掉一个候选名额，等于白丢一个真实候选。
  const kids = childrenOf(store, node?.id ?? null).filter((e) => !skip?.has(e.id));
  const { kept, dropped } = prefilterKids(kids, q, (e) => childCount(store, e), descMax);
  const candidates: Candidate[] = kept.map((e) => ({
    id: e.id,
    kind: 'child',
    entry: e,
    text: candidateText(e, childCount(store, e), descMax),
    missingDesc: !String(e.desc || '').trim(),
  }));
  if (node) {
    candidates.push({
      id: SELF,
      kind: 'self',
      entry: node,
      text: `就是当前这条：${candidateText(node, childCount(store, node), descMax)}`,
      missingDesc: !String(node.desc || '').trim(),
    });
  }
  candidates.push({ id: NONE, kind: 'none', entry: null, text: '这一支都不合适（别再往下找）', missingDesc: false });
  return { candidates, dropped };
}

function whereOf(branch: Branch): string {
  return branch.steps.length ? branch.steps.map((s) => s.pickedTitle).join(' / ') : '';
}

/** 第一层的 asks（dry-run 用：不发请求也要能打印真实 payload）。 */
export function firstLayerAsks(store: Store, opts: RouteOptions): { asks: Ask[]; prefiltered: Array<{ node: string; dropped: number }> } {
  const branch: Branch = { node: opts.from, p: 1, steps: [], missing: [], seen: new Set(opts.from ? [opts.from.id] : []) };
  const { candidates, dropped } = candidatesFor(store, branch.node, opts.q, opts.descMax, branch.seen);
  const ask: Ask = {
    question: 'q0',
    node: branch.node,
    candidates,
    instructions: instructionsOf(opts.q, whereOf(branch), !!branch.node),
  };
  return {
    asks: [ask],
    prefiltered: dropped > 0 ? [{ node: branch.node ? branch.node.title : '（根）', dropped }] : [],
  };
}

function pickTop(probs: ProbMap): { id: string; p: number; secondId?: string; secondP?: number } {
  const rows = Object.entries(probs).sort((a, b) => b[1] - a[1]);
  const [id, p] = rows[0] || ['', 0];
  return { id, p, secondId: rows[1]?.[0], secondP: rows[1]?.[1] };
}

function pathOf(store: Store, e: StoreEntry): { titles: string[]; ids: string[] } {
  const chain = [...ancestorsOf(store, e.id), e];
  return { titles: chain.map((x) => x.title || '（无名）'), ids: chain.map((x) => x.id) };
}

function hitOf(store: Store, e: StoreEntry, branch: Branch, step: Step, confidence: number, reason: Hit['reason'], score = branch.p): Hit {
  const path = pathOf(store, e);
  return {
    id: e.id,
    title: e.title || '（无名）',
    desc: String(e.desc || ''),
    tags: (e.tags || []).map(String),
    path: path.titles,
    pathIds: path.ids,
    score,
    confidence,
    steps: [...branch.steps, step],
    reason,
  };
}

/** 一条分支的「停在当前节点」的命中（SELF / leaf / budget 共用）。 */
function stopAtNode(store: Store, branch: Branch, reason: Hit['reason'], step: Step, confidenceOverride?: number): Hit | null {
  if (!branch.node) return null;
  // 置信度 = 最后一次选择该节点的概率（SELF 时是这一步的 p；leaf 时取路径末步；根下的孤立条目 = 1）
  const last = branch.steps[branch.steps.length - 1];
  const confidence = confidenceOverride ?? (last ? last.p : 1);
  return hitOf(store, branch.node, branch, step, confidence, reason);
}

export async function walk(store: Store, opts: RouteOptions, judge: Judge): Promise<RouteResult> {
  const started = Date.now();
  const beam: Branch[] = [{ node: opts.from, p: 1, steps: [], missing: [], seen: new Set(opts.from ? [opts.from.id] : []) }];
  const hits: Hit[] = [];
  const missing = new Set<string>();
  const prefiltered: Array<{ node: string; dropped: number }> = [];
  let calls = 0;
  let depth = 0;
  let inputTokens = 0;
  let truncated = false;

  while (beam.length && depth < opts.maxDepth) {
    if (calls >= opts.maxCalls) { truncated = true; break; }

    // ① 每支一个 question（≤ beam；beam 也受 8 question/请求 的上限约束）
    const layer: LayerAsk[] = [];
    for (const branch of beam) {
      const kids = childrenOf(store, branch.node?.id ?? null).filter((e) => !branch.seen.has(e.id));
      if (!kids.length) {
        // 叶子：停在这里就是一条命中（根没有子条目时什么也不产出）
        const hit = stopAtNode(store, branch, 'leaf', {
          depth, node: branch.node ? branch.node.id : null, question: '', picked: branch.node ? branch.node.id : '',
          pickedTitle: branch.node ? branch.node.title : '', p: 1,
        });
        if (hit) { hits.push(hit); for (const m of branch.missing) missing.add(m); }
        continue;
      }
      const { candidates, dropped } = candidatesFor(store, branch.node, opts.q, opts.descMax, branch.seen);
      if (dropped > 0) prefiltered.push({ node: branch.node ? branch.node.title : '（根）', dropped });
      layer.push({
        branch,
        ask: {
          question: `q${layer.length}`,
          node: branch.node,
          candidates,
          instructions: instructionsOf(opts.q, whereOf(branch), !!branch.node),
        },
      });
    }
    if (!layer.length) break;

    // ② 一次调用带多个 question
    const results = await judge.ask(layer.map((x) => x.ask));
    calls += 1;
    for (const r of results) inputTokens += r.inputTokens;

    // ③ 命中判定 / 剪枝 / 下一层束
    const next: Branch[] = [];
    for (let i = 0; i < layer.length; i += 1) {
      const { branch, ask } = layer[i];
      const probs = results[i]?.probs || {};
      const byId = new Map(ask.candidates.map((c) => [c.id, c]));
      const top = pickTop(probs);
      const topCand = byId.get(top.id);
      if (!topCand) continue;

      const noneP = Number(probs[NONE]) || 0;
      const selfP = Number(probs[SELF]) || 0;
      const step: Step = {
        depth,
        node: branch.node ? branch.node.id : null,
        question: ask.question,
        picked: top.id,
        pickedTitle: topCand.kind === 'none' ? '（都不合适）'
          : topCand.kind === 'self' ? (branch.node ? branch.node.title : '当前条目')
            : (topCand.entry ? topCand.entry.title : top.id),
        p: top.p,
        runnerUp: top.secondId,
        runnerUpP: top.secondP,
        noneP,
        selfP,
      };

      // 「都不合适」：这一支到此为止，不产出命中，也不拿祖先当安慰奖
      if (topCand.kind === 'none') continue;

      const pathMissing = [...branch.missing, ...ask.candidates.filter((c) => c.missingDesc).map((c) => c.id)];

      // 「就是当前这条」——SELF 也是一次选择，累计概率要乘上它的 p
      if (topCand.kind === 'self') {
        const hit = stopAtNode(store, { ...branch, p: branch.p * top.p, missing: pathMissing }, 'self', step, top.p);
        if (hit) { hits.push(hit); for (const m of pathMissing) missing.add(m); }
        continue;
      }

      // 命中的「是一个文件夹」不等于「答案就是它」：需求说的是先在这一层做决策、
      // 进去之后再做一次决策。所以文件夹即使已达停止条件也只记一条**途经**候选，
      // **仍然继续下钻**；真正的停点只有叶子、SELF 与预算耗尽。
      const child = topCand.entry!;
      const enough = judge.kind === 'probability'
        ? top.p >= opts.minProb
        : top.p > 0 && top.p - (top.secondP ?? 0) >= opts.margin;
      const childBranch: Branch = {
        node: child,
        p: branch.p * top.p,
        steps: [...branch.steps, step],
        missing: pathMissing,
        seen: new Set([...branch.seen, child.id]),
      };
      const isLeaf = !childrenOf(store, child.id).length;
      if (enough) {
        // 累计概率要**乘上这一步**（branch.p 是到达父级的概率，不含本次选择）
        // 用**父级** branch 的 steps + 这一步（childBranch 里已经含这一步，再传 childBranch 会重复）
        const hit = hitOf(store, child, branch, step, top.p, isLeaf ? 'leaf' : 'picked', childBranch.p);
        hits.push(hit);
        for (const m of pathMissing) missing.add(m);
        if (isLeaf) continue;
      }
      next.push(childBranch);
    }

    // ④ 束宽：按累计概率保留前 beam 条
    next.sort((a, b) => b.p - a.p);
    beam.length = 0;
    beam.push(...next.slice(0, Math.max(1, opts.beam)));
    depth += 1;
    if (depth >= opts.maxDepth && beam.length) truncated = true;
  }

  // 预算耗尽时把束里的当前最优也算命中（带 reason=budget，让人看出「没走完」）
  for (const branch of beam) {
    const step: Step = {
      depth,
      node: branch.node ? branch.node.id : null,
      question: '',
      picked: branch.node ? branch.node.id : '',
      pickedTitle: branch.node ? branch.node.title : '',
      p: 1,
    };
    const hit = stopAtNode(store, branch, 'budget', step);
    if (hit) hits.push(hit);
  }

  // 去重（同一条目保留累计概率最高的一次），排序分两档：
  //   ① 终点（self / leaf / budget）——它们才是「可能就是答案」，按累计概率排；
  //   ② 途经（picked，下钻经过的文件夹）——只是上下文，排在所有终点之后。
  // 为什么不能只按分数排：文件夹的累计概率是「走到它的概率」，天然高于它下面
  // 任何一条子条目（还要再乘一层），直接比分数会让文件夹永远压住真正的答案。
  // 同分时深的优先。
  const best = new Map<string, Hit>();
  for (const h of hits) {
    const cur = best.get(h.id);
    // 同分时**终点优先于途经**：同一文件夹先作为 picked 记下、下一层又以 SELF 命中，
    // 两条分数相同；留下 picked 会把「模型说就是这条」误标成「只是路过」。
    const better = !cur || h.score > cur.score
      || (h.score === cur.score && cur.reason === 'picked' && h.reason !== 'picked');
    if (better) best.set(h.id, h);
  }
  const rank = (h: Hit) => (h.reason === 'picked' ? 1 : 0);
  const sorted = [...best.values()].sort((a, b) => rank(a) - rank(b)
    || b.score - a.score
    || b.path.length - a.path.length
    || b.confidence - a.confidence);

  const missRows = [...missing].map((id) => {
    const e = store.entries.find((x) => x.id === id);
    return { id, title: e ? (e.title || '（无名）') : id };
  });

  const lowConfidence = missRows.length > 0
    || (judge.kind === 'probability' && !!sorted[0] && sorted[0].confidence < opts.minProb);

  return {
    status: 'ok',
    q: opts.q,
    backend: judge.name === 'jev' ? 'jev' : 'heuristic',
    from: opts.from ? { id: opts.from.id, title: opts.from.title || '（无名）' } : null,
    hits: sorted,
    cost: { depth, calls, ms: Date.now() - started, inputTokens },
    lowConfidence,
    missingDesc: missRows,
    prefiltered,
    truncated,
  };
}

/** judge 失败时的降级：换成本机关键词后端，从同一份 store 重新走一遍。 */
export async function walkWithFallback(
  store: Store,
  opts: RouteOptions,
  primary: Judge,
  fallback: () => Judge,
): Promise<RouteResult> {
  try {
    return await walk(store, opts, primary);
  } catch (err) {
    if (!(err instanceof JudgeError)) throw err;
    const result = await walk(store, opts, fallback());
    return { ...result, fallback: { reason: err.reason, detail: err.detail, backend: 'heuristic' } };
  }
}
