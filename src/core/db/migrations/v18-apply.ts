// v18 数据修复（任务 #182）：v17 之后，老版本进程 / 缓存旧前端把紧凑的 html-hub 字段值
// 按 v17 前的形状回写——演示没了 `data` 链接、风格只剩空 slots（v17 前的解析不认
// data / sig / historyCount），真实内容还留在归属的卡片级 long-data 里，但字段值与它们断了链。
//
// 修复 = 对所有 html-hub 字段值重跑 compactHtmlHubValue：没有 `data` 链接（或链接失效）的
// 演示按 ext.name 认领归属字段值行下同名的卡片级长记录（见 hub-long.ts 的孤儿认领），
// 补回 data / sig / 各风格 historyCount；内容原样保留，不新建空行。无 DDL 变更，可重复执行。
import type { Conn } from '../driver.ts';
import { nowIso } from '../../ids.ts';
import { compactAllHtmlHubFieldValues } from '../../hub-long.ts';

export function applyV18(db: Conn): void {
  compactAllHtmlHubFieldValues(db, nowIso());
}
