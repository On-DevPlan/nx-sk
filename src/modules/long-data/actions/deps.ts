// long-data 模块的 action 依赖表。
import * as service from '../service.ts';

export interface LongDataDeps extends Record<string, unknown> {
  service: typeof service;
}
