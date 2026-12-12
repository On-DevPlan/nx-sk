// 本机关键词打分后端（任务 #96）：不联网时的降级路径。
//
// 它不是「概率」——词重叠没有校准过。所以 kind 声明成 'score'，由 router 用
// 「top1 - top2 ≥ margin」判定，而不是拿 min-prob 套上去（那会把 0.51 当成「命中」）。
import { overlapScore, termsOf } from '../prompt.ts';
import type { AskResult, Judge, ProbMap } from '../types.ts';

export function createHeuristicJudge(q: string): Judge {
  const terms = termsOf(q);
  return {
    name: 'heuristic',
    kind: 'score',
    async ask(asks) {
      return asks.map((a): AskResult => {
        const weights = a.candidates.map((c) => ({ id: c.id, w: overlapScore(c.text, terms) }));
        const total = weights.reduce((n, x) => n + x.w, 0);
        const probs: ProbMap = {};
        if (total <= 0) {
          // 一个词都没命中：把概率质量全给 NONE。否则「随便挑第一个往下走」
          // 会产出一条看起来像答案的路径，比「没找到」更糟。
          for (const c of a.candidates) probs[c.id] = c.kind === 'none' ? 1 : 0;
          return { probs, inputTokens: 0 };
        }
        for (const x of weights) probs[x.id] = x.w / total;
        return { probs, inputTokens: 0 };
      });
    },
  };
}
