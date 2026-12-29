// 生成各字段类型的长描述模块（`src/shared/fields/<type>/description.generated.ts`）：
//   node --import tsx scripts/gen-field-describe.mjs          # 写入
//   node --import tsx scripts/gen-field-describe.mjs --check  # 只对账（单测 / CI 用），过期即退出 1
//
// 为什么是生成而不是运行时读文件：
//   - 长描述要给浏览器也打包（字段自描述在 shared 层），shared 不能 import node:fs；
//   - 随包手册 B 序列（assets/nx-sk/references/B*.md）是**唯一**的一份长描述来源，
//     生成物只是它的机读副本；新鲜度由 tests/unit/field-describe.test.mjs 兜底。
//
// 自动发现（不再有中央 type→B 篇 MAP）：
//   - 扫描 `src/shared/fields/*/` 每个类型目录的 `manifest.ts`；
//   - manifest 自己声明 `reference`（B 篇文件名）就用 `assets/nx-sk/references/<reference>.md`；
//   - 没有 `reference` 的标量字段用本目录的 `long-description.md`；
//   - 每类型的长描述来源只住在自己目录，新增字段不需要改本脚本。
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url)).replace(/[\/\\]$/, '');
const REF_DIR = join(ROOT, 'assets', 'nx-sk', 'references');
const FIELDS_DIR = join(ROOT, 'src', 'shared', 'fields');
const CHECK = process.argv.includes('--check');

const fieldDirs = readdirSync(FIELDS_DIR)
  .filter((name) => statSync(join(FIELDS_DIR, name)).isDirectory())
  .sort();

const entries = [];
const problems = [];
for (const dir of fieldDirs) {
  const dirPath = join(FIELDS_DIR, dir);
  const manifestPath = join(dirPath, 'manifest.ts');
  if (!existsSync(manifestPath)) {
    problems.push(`${dir}: 缺 manifest.ts（字段目录自己声明类型，文件名必须叫 manifest.ts）`);
    continue;
  }
  let manifest;
  try {
    ({ manifest } = await import(pathToFileURL(manifestPath).href));
  } catch (err) {
    problems.push(`${dir}: 加载 manifest.ts 失败：${err && err.message ? err.message : err}`);
    continue;
  }
  if (!manifest || manifest.type !== dir) {
    problems.push(`${dir}: manifest.type 必须是 "${dir}"（目录名 = 类型 id），实际 ${JSON.stringify(manifest?.type)}`);
    continue;
  }
  let long = null;
  if (manifest.reference) {
    const file = join(REF_DIR, `${manifest.reference}.md`);
    if (!existsSync(file)) {
      problems.push(`${dir}: manifest.reference 指向的 B 篇不存在：references/${manifest.reference}.md`);
    } else {
      long = readFileSync(file, 'utf8').replace(/\r\n?/g, '\n').trim();
    }
  } else {
    const local = join(dirPath, 'long-description.md');
    if (!existsSync(local)) {
      problems.push(`${dir}: 既没写 manifest.reference（B 篇），也没有本目录 long-description.md（标量长描述）`);
    } else {
      long = readFileSync(local, 'utf8').replace(/\r\n?/g, '\n').trim();
    }
  }
  if (long !== null) entries.push({ dir, long, source: manifest.reference ? `references/${manifest.reference}.md` : `${dir}/long-description.md` });
}
if (problems.length) {
  console.error(`gen:field-describe — 字段长描述缺项：\n${problems.map((p) => '  ' + p).join('\n')}`);
  process.exit(1);
}

const bodyFor = ({ dir, long, source }) => `// AUTO-GENERATED —— 由 scripts/gen-field-describe.mjs 生成，勿手改。
//
// ${dir} 的**长描述**（FieldDescribe.long）：来源 ${source}。
// 改来源文件后跑 \`node --import tsx scripts/gen-field-describe.mjs\` 重新生成；
// 新鲜度由 tests/unit/field-describe.test.mjs 对账。

export const description = ${JSON.stringify(long)};
`;

const stale = [];
let updated = 0;
for (const entry of entries) {
  const target = join(FIELDS_DIR, entry.dir, 'description.generated.ts');
  const body = bodyFor(entry);
  const prev = existsSync(target) ? readFileSync(target, 'utf8') : '';
  // 行尾不参与新鲜度判定：Windows（core.autocrlf=true）检出是 CRLF，新生成体是 LF，
  // 逐字节比对会让「没改任何东西」的干净检出一进来就报过期。生成物真要重写时仍写 LF。
  if (prev.replace(/\r\n/g, '\n') === body) continue;
  if (CHECK) {
    stale.push(entry.dir);
    continue;
  }
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, body, 'utf8');
  updated++;
}

if (stale.length) {
  console.error(`gen:field-describe — 生成物过期：${stale.join(', ')}（改了 B 篇 / long-description.md / reference 却忘了生成）`);
  process.exit(1);
}
if (!CHECK) {
  console.log(updated
    ? `gen:field-describe — 已更新 ${updated} 种字段的 description.generated.ts（共 ${entries.length} 种）`
    : `gen:field-describe — 无变化（${entries.length} 种字段）`);
}
