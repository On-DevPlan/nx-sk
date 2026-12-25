// entries 模块的 action 依赖表（容器注入用；类型由 service 模块自动推导）。
import * as service from '../service.ts';
import * as sourceCommands from '../source-commands.ts';

export interface EntriesDeps extends Record<string, unknown> {
  service: typeof service;
  sourceCommands: typeof sourceCommands;
}

