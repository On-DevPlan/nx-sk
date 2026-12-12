// 按需求定位条目（任务 #96）的共享类型：router / judge / prompt / backends 共用。
//
// 这里的形状**只在本模块内部使用**；对外的 JSON 结果形状见 RouteResult（也是本文件），
// 面板按它收窄（外部 JSON 边界，面板不 import 后端模块）。
import type { StoreEntry } from '../../core/store.ts';

/** 一次 choice 的候选：一个子条目 / 「就是当前这条」/「都不合适」。 */
export interface Candidate {
  /** criteria 的 key：子条目用条目 id，另两个用 SELF / NONE。 */
  id: string;
  kind: 'child' | 'self' | 'none';
  entry: StoreEntry | null;
  /** 写进 criteria 的一句话（标题 + desc + tag + 子条目数），已截断。 */
  text: string;
  missingDesc: boolean;
}

/** 一层的某条分支要问的问题。 */
export interface Ask {
  /** question 名（q0 / q1 …），响应按它取答案。 */
  question: string;
  /** 当前节点；null = 根（根不是一个条目，所以不提供 SELF）。 */
  node: StoreEntry | null;
  candidates: Candidate[];
  instructions: string;
}

/** 一个 question 的候选概率表。 */
export type ProbMap = Record<string, number>;

/** 一次 judge 调用的返回：每个 question 的概率表 + 这次调用的输入 token（后端自报）。 */
export interface AskResult {
  probs: ProbMap;
  inputTokens: number;
}

/** 决策后端。router 只认这两个方法，换模型 = 换一个实现。 */
export interface Judge {
  name: 'jev' | 'heuristic';
  kind: 'probability' | 'score';
  /** 同一层的多条分支合并成一次调用（Jev 的 state 在所有 question 之间共享）。 */
  ask(asks: Ask[]): Promise<AskResult[]>;
}

/** judge 失败时抛这个：reason 进 fallback，detail 给人看。 */
export class JudgeError extends Error {
  reason: string;
  detail: string;
  constructor(reason: string, detail: string) {
    super(detail);
    this.name = 'JudgeError';
    this.reason = reason;
    this.detail = detail;
  }
}

/** 逐层决策的一步（结果里用来解释「为什么选它」）。 */
export interface Step {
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
export interface Hit {
  id: string;
  title: string;
  desc: string;
  tags: string[];
  /** 根 → 命中条目的标题链。 */
  path: string[];
  pathIds: string[];
  /** 路径累计概率（各层所选概率之积）。 */
  score: number;
  /** 最后一层所选的概率（命中这一条本身的置信度）。 */
  confidence: number;
  steps: Step[];
  /** 为什么停在这里：self = 模型说就是这条；leaf = 没有子条目；budget = 预算耗尽；picked = 下钻途经的文件夹（不是终点）。 */
  reason: 'self' | 'leaf' | 'budget' | 'picked';}

export interface RouteFallback {
  reason: string;
  detail?: string;
  /** 降级后实际用的后端。 */
  backend: 'heuristic';
}

export interface RouteCost {
  depth: number;
  calls: number;
  ms: number;
  inputTokens: number;
}

/** `--dry-run` 时附带的东西：真实会出站的那份 payload（不参与正常结果的语义）。 */
export interface DryRunInfo {
  baseUrl: string;
  model: string;
  payload: unknown;
  note?: string;
}

/** `entry route` 的对外结果形状（CLI --json 与 HTTP 同一份）。 */
export interface RouteResult {
  status: 'ok';
  q: string;
  backend: 'heuristic' | 'jev';
  from: { id: string; title: string } | null;
  hits: Hit[];
  cost: RouteCost;
  lowConfidence: boolean;
  missingDesc: Array<{ id: string; title: string }>;
  prefiltered: Array<{ node: string; dropped: number }>;
  truncated: boolean;
  fallback?: RouteFallback;
  dryRun?: DryRunInfo;
}
