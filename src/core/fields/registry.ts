// 字段行为的**唯一注册表** —— 运行时自动发现（不再有中央 import 表）。
//
// 发现规则（每层的类型目录自己声明自己的注册）：
//   ① shared 层：扫描 `src/shared/fields/<type>/`（或 dist 下同名目录），
//      动态 import 每个目录的 `manifest.ts`（manifest 在模块求值时自己调用
//      `registerFieldManifest`），再 import 同目录 `description.generated.ts` 把长描述拼进规格；
//   ② core 层：扫描 `src/core/fields/<type>/`，动态 import 每个目录的 `index.ts`
//      （导出的 `behavior` / `seal` 就是注册项）。
//
// 加一种字段类型只需要在该类型的三个目录里放文件，不需要回来改本文件或任何中央清单；
// 目录名必须等于 manifest 自己声明的 `type`，漏了行为/长描述会在启动时直接报错。
//
// 运行时兜底：`behaviorOf()` 对未知/历史脏类型退到 text（store.json 里出现脏类型时不至于崩）。
import { existsSync, readdirSync } from 'node:fs';
import {
  FIELD_TYPES, FIELD_TYPE_LABELS, FIELD_MANIFESTS, FIELD_DETECTORS, fieldSpecOf,
  attachFieldLongDescription, registeredFieldSpecs,
} from '../../shared/fields/spec.ts';
import type { FieldBehavior, SealHook } from '../../shared/fields/types.ts';
import { FIELD_BEHAVIOR, FIELD_SEAL, behaviorOf, describeOf, sealOf } from './behavior-state.ts';

export { FIELD_TYPES, FIELD_TYPE_LABELS, FIELD_MANIFESTS, FIELD_DETECTORS, fieldSpecOf };
export { FIELD_BEHAVIOR, FIELD_SEAL, behaviorOf, describeOf, sealOf };

const SHARED_FIELDS_DIR = new URL('../../shared/fields/', import.meta.url);
const CORE_FIELDS_DIR = new URL('./', import.meta.url);

function listFieldDirs(dirUrl: URL): string[] {
  return readdirSync(dirUrl, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();
}

/** 源码（tsx 测试）用 .ts，构建产物（dist）用 .js——同一个路径基名自动适配。 */
function moduleUrl(dirUrl: URL, stem: string): URL {
  for (const ext of ['.ts', '.js']) {
    const candidate = new URL(`./${stem}${ext}`, dirUrl);
    if (existsSync(candidate)) return candidate;
  }
  throw new Error(`字段自动发现失败：找不到 ${new URL(`./${stem}`, dirUrl).pathname}（.ts / .js 都不存在）`);
}

// —— ① shared manifest：应用每次启动/加载时扫描目录，无需注册表 import ——
for (const dir of listFieldDirs(SHARED_FIELDS_DIR)) {
  const dirUrl = new URL(`./${dir}/`, SHARED_FIELDS_DIR);
  const manifestUrl = moduleUrl(dirUrl, 'manifest');
  const mod = await import(manifestUrl.href) as { manifest?: { type?: unknown } };
  const manifest = mod.manifest;
  if (!manifest) throw new Error(`字段类型目录 ${dir} 缺少 manifest 导出（shared/fields/${dir}/manifest.ts）`);
  if (manifest.type !== dir) {
    throw new Error(`字段目录名与 manifest.type 不一致：目录 ${dir}，manifest.type=${JSON.stringify(manifest.type)}`);
  }
  if (!FIELD_MANIFESTS[dir]) {
    throw new Error(`字段类型 ${dir} 的 manifest 没有自注册（manifest.ts 末尾应调用 registerFieldManifest(manifest)）`);
  }
  const descMod = await import(moduleUrl(dirUrl, 'description.generated').href) as { description?: unknown };
  if (typeof descMod.description !== 'string') {
    throw new Error(`字段类型 ${dir} 缺 description.generated.ts 的 description 导出（跑 pnpm run gen:describe）`);
  }
  attachFieldLongDescription(dir, descMod.description);
}

// —— ② core behavior：扫描 core/fields/<type>/index.ts ——
const discoveredBehavior: Record<string, FieldBehavior> = {};
const discoveredSeal: Record<string, SealHook | null> = {};
for (const dir of listFieldDirs(CORE_FIELDS_DIR)) {
  const dirUrl = new URL(`./${dir}/`, CORE_FIELDS_DIR);
  const indexUrl = moduleUrl(dirUrl, 'index');
  const mod = await import(indexUrl.href) as { behavior?: FieldBehavior; seal?: SealHook | null };
  if (!mod.behavior) {
    throw new Error(`core 字段目录 ${dir} 缺少 behavior 导出（core/fields/${dir}/index.ts）`);
  }
  if (!('seal' in mod)) {
    throw new Error(`core 字段目录 ${dir} 缺少 seal 导出（可为 null）`);
  }
  if (!FIELD_MANIFESTS[dir]) {
    throw new Error(`core 字段类型 ${dir} 没有对应的 shared manifest（shared/fields/${dir}/manifest.ts）`);
  }
  discoveredBehavior[dir] = mod.behavior;
  discoveredSeal[dir] = mod.seal ?? null;
}

// 发现完成后一次性填进运行时状态容器（behavior-state.ts 的 live 对象）。
Object.assign(FIELD_BEHAVIOR, discoveredBehavior);
Object.assign(FIELD_SEAL, discoveredSeal);

/**
 * 字段自描述的最低门槛（任务 #170 反馈：短描述不能是一个词、长描述不能是一句话）。
 * - short ≥ 40 字：一段话定位（放什么 / 值形状 / 与相邻字段的边界）；
 * - long ≥ 300 字 + 至少一个 `##` 小节：完整手册（值形状 / 写入 / 读取 / 面板 / 常见错）。
 * 单测与启动自检共用这一份数字，不各写各的。
 */
export const DESCRIBE_MIN = { short: 40, long: 300 } as const;

/** 八个钩子 + `cell` —— 断言用的权威清单。 */
export const FIELD_BEHAVIOR_HOOKS = [
  'normalizeDef', 'coerce', 'reveal', 'refs', 'remap', 'format', 'sensitive', 'subFields',
] as const;

/**
 * 启动期自检：扫描结果自洽（manifest ≠ behavior 集合、钩子齐全、探针不抛）。
 *
 * 编译期不再有 Record<FieldType,…> 穷举兜底，所以运行时自检是主兜底：
 * 少一层目录 / 少一个导出 / 目录名与 manifest.type 不一致都在这里当场报错。
 */
export function assertFieldRegistry(): true {
  const manifestTypes = registeredFieldSpecs().map((spec) => spec.type).sort();
  const behaviorKeys = Object.keys(FIELD_BEHAVIOR).sort();
  if (JSON.stringify(behaviorKeys) !== JSON.stringify(manifestTypes)) {
    throw new Error(`字段注册表与 shared manifest 不一致：行为 [${behaviorKeys.join(', ')}]，manifest [${manifestTypes.join(', ')}]`);
  }
  const orders = new Set<number>();
  for (const spec of registeredFieldSpecs()) {
    if (orders.has(spec.order)) throw new Error(`字段类型 ${spec.type} 的 manifest.order 与其他类型冲突：${spec.order}`);
    orders.add(spec.order);
    if (FIELD_TYPE_LABELS[spec.type] !== spec.label) {
      throw new Error(`字段类型 ${spec.type} 的标签派生不一致`);
    }
  }
  for (const type of FIELD_TYPES) {
    const behavior: any = FIELD_BEHAVIOR[type];
    for (const hook of FIELD_BEHAVIOR_HOOKS) {
      if (typeof behavior[hook] !== 'function') {
        throw new Error(`字段类型 ${type} 缺钩子 ${hook}`);
      }
    }
    if (typeof behavior.cell !== 'boolean') {
      throw new Error(`字段类型 ${type} 的 cell 必须是布尔值`);
    }
    // 字段自描述（任务 #169 / 反馈 #170）：短描述要能定位字段（不是一两个词的标签），
    // 长描述要是完整手册（分小节，不是一句话）——长度与结构在启动期就兜住，
    // 再也不能靠「非空字符串」混过关。
    const describe = behavior.describe;
    if (!describe || typeof describe !== 'object') {
      throw new Error(`字段类型 ${type} 缺 describe（短描述 / 长描述 / 子命令）`);
    }
    if (typeof describe.short !== 'string' || describe.short.trim().length < DESCRIBE_MIN.short) {
      throw new Error(`字段类型 ${type} 的 describe.short 太短（至少 ${DESCRIBE_MIN.short} 字：要讲清放什么、值形状与相邻字段边界）`);
    }
    if (typeof describe.long !== 'string' || describe.long.trim().length < DESCRIBE_MIN.long) {
      throw new Error(`字段类型 ${type} 的 describe.long 太短（至少 ${DESCRIBE_MIN.long} 字：应是分小节的完整手册）——检查 manifest.reference 或 long-description.md`);
    }
    if (!/\n##\s/.test(describe.long)) {
      throw new Error(`字段类型 ${type} 的 describe.long 缺少 \`##\` 小节（应像 B 序列手册那样分节：值形状 / 写入 / 读取 / 常见错）`);
    }
    if (!Array.isArray(describe.subcommands)) {
      throw new Error(`字段类型 ${type} 的 describe.subcommands 必须是数组`);
    }
    // 探针：纯查询钩子对空值也必须给出结果，不允许「读到空值就炸」
    const probe = { key: 'probe', label: '探针', type, group: 'other' } as any;
    behavior.sensitive(probe);
    behavior.subFields(probe);
    behavior.refs(probe, null);
    behavior.format(probe, null, {});
    behavior.reveal(probe, null, {});
  }
  return true;
}

assertFieldRegistry();
