// 生成各模块的 action 类清单（装饰式 action 的装配清单）：
//   node --import tsx scripts/gen-actions.mjs          # 写入
//   node --import tsx scripts/gen-actions.mjs --check  # 只对账（CI / 单测用），过期即退出 1
//
// 做什么：扫 src/modules/<域>/actions/*.ts，把其中**继承 ActionBase 的类**收进
// src/modules/<域>/actions/_manifest.generated.ts。模块装配只读这份清单——
// 于是「加一条 action」= 新建一个文件 + 跑一次生成，模块 index.ts 一行都不用改。
//
// 为什么是生成而不是运行时扫目录：
//   - 运行时扫描要动态 import 每个文件，而模块装配是**同步**的（注册表在 import 期建好），
//     动态 import 是异步的 → 只能上顶层 await，牵动 CLI/HTTP/server 三条链；
//   - 生成物有**新鲜度对账测试**兜底（改了声明忘了生成 → 当场红）；
//   - 生成的清单是**静态 import**，tsc 与打包都能看见（运行时扫描看不见）。
//
// 注意：必须带 `--import tsx`：Node 原生类型剥离**不支持装饰器**（@action 就在类里）。
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url)).replace(/[\/]$/, '');
const MODULES_DIR = join(ROOT, 'src', 'modules');
const CHECK = process.argv.includes('--check');

const { ActionBase } = await import(pathToFileURL(join(ROOT, 'src', 'runtime', 'action-base.ts')).href);

const HEADER = `// AUTO-GENERATED —— 由 scripts/gen-actions.mjs 生成，勿手改。
//
// 收录本目录下所有继承 ActionBase 的类。**加一条 action = 新建一个文件 +
// 跑 \`pnpm gen\`**；模块的 index.ts 不需要改。
// 新鲜度由 tests/unit/action-manifest.test.mjs 对账。

`;

function collectClasses(mod) {
  const out = [];
  for (const [name, value] of Object.entries(mod)) {
    if (typeof value !== 'function' || !value.prototype) continue;
    if (value === ActionBase) continue;
    if (value.prototype instanceof ActionBase) out.push(name);
  }
  return out.sort();
}

const stale = [];
let total = 0;
for (const moduleDir of readdirSync(MODULES_DIR, { withFileTypes: true })) {
  if (!moduleDir.isDirectory()) continue;
  const actionsDir = join(MODULES_DIR, moduleDir.name, 'actions');
  if (!existsSync(actionsDir)) continue;

  const files = readdirSync(actionsDir)
    .filter((f) => f.endsWith('.ts') && !f.startsWith('_'))
    .sort();

  const classes = [];
  for (const file of files) {
    const mod = await import(pathToFileURL(join(actionsDir, file)).href);
    for (const name of collectClasses(mod)) classes.push({ name, file: file.replace(/\.ts$/, '') });
  }

  const imports = classes.map((c) => `import { ${c.name} } from './${c.file}.ts';`).join('\n');
  const reexports = classes.map((c) => `export { ${c.name} };`).join('\n');
  const list = classes.map((c) => `  ${c.name},`).join('\n');
  const body = `${HEADER}import type { ActionClass } from '../../../runtime/action-base.ts';
${imports}

/** 本模块的全部 action 类（模块按这个顺序建实例）。 */
export const ACTIONS: readonly ActionClass[] = [
${list}
];

// 再导出类本身：需要按类名引用（测试 / 插件）时不必再找文件。
${reexports}
`;
  const target = join(actionsDir, '_manifest.generated.ts');
  const prev = existsSync(target) ? readFileSync(target, 'utf8') : '';
  // 行尾不参与新鲜度判定：Windows（core.autocrlf=true）检出是 CRLF，新生成体是 LF，
  // 逐字节比对会让「没改任何东西」的干净检出一进来就报过期。生成物真要重写时仍写 LF。
  if (prev.replace(/\r\n/g, '\n') !== body) {
    stale.push(target);
    if (!CHECK) writeFileSync(target, body, 'utf8');
  }
  console.log(`gen:actions — ${moduleDir.name}: ${classes.length} 个 action 类${prev === body ? '（无变化）' : ''}`);
  total += classes.length;
}

if (CHECK && stale.length) {
  process.stderr.write(`action 清单过期（改了 actions/ 却忘了 pnpm gen）：\n${stale.map((p) => `  ${p.replace(ROOT, '')}`).join('\n')}\n`);
  process.exit(1);
}
console.log(`gen:actions — 共 ${total} 个 action 类`);
