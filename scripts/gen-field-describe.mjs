// 生成字段长描述表（`src/shared/fieldDescriptions.generated.ts`）：
//   node scripts/gen-field-describe.mjs          # 写入
//   node scripts/gen-field-describe.mjs --check  # 只对账（单测 / CI 用），过期即退出 1
//
// 为什么是生成而不是运行时读文件：
//   - 长描述要给浏览器也打包（字段自描述在 shared 层），shared 不能 import node:fs；
//   - 随包手册 B 序列（assets/nx-sk/references/B*.md）是**唯一**的一份长描述来源，
//     生成物只是它的机读副本；新鲜度由 tests/unit/field-describe.test.mjs 兜底。
//
// 映射：特殊字段 → 对应的 B 篇；标量字段没有独立 B 篇，完整手册写在
// scripts/field-long-descriptions.mjs（同样是多小节 Markdown，不是一句话）。
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SCALAR_LONG_DESC } from './field-long-descriptions.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url)).replace(/[\/\\]$/, '');
const REF_DIR = join(ROOT, 'assets', 'nx-sk', 'references');
const TARGET = join(ROOT, 'src', 'shared', 'fieldDescriptions.generated.ts');
const CHECK = process.argv.includes('--check');

/** 字段类型 → B 篇文件名（不含 .md）。 */
const MAP = {
  table: 'B01-表格',
  entrylist: 'B02-结构清单',
  md: 'B03-图文',
  file: 'B04-附件',
  source: 'B05-原始资料',
  secret: 'B06-密文',
  reference: 'B07-资源引用',
  artifact: 'B08-AI回答',
  shortcut: 'B09-快捷键',
  grill: 'B10-对齐确认单',
  quick: 'B13-快速响应',
  dbdesign: 'B14-数据库设计',
  mindmap: 'B16-思维导图',
  visualize: 'B17-可视化卡片',
  'svg-hub': 'B18-SVG演示库',
  'html-hub': 'B19-HTML原型库',
};

const fieldTypesSrc = readFileSync(join(ROOT, 'src', 'shared', 'fields', 'types.ts'), 'utf8');
const block = /export const FIELD_TYPES = \[([\s\S]*?)\] as const;/.exec(fieldTypesSrc);
if (!block) {
  console.error('gen:field-describe — 在 src/shared/fields/types.ts 里找不到 FIELD_TYPES');
  process.exit(1);
}
const fieldTypes = [...block[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);

const longDesc = {};
const problems = [];
for (const type of fieldTypes) {
  const ref = MAP[type];
  if (ref) {
    const file = join(REF_DIR, `${ref}.md`);
    if (!existsSync(file)) {
      problems.push(`${type} 映射的 B 篇不存在：references/${ref}.md`);
      continue;
    }
    longDesc[type] = readFileSync(file, 'utf8').trim();
  } else if (SCALAR_LONG_DESC[type]) {
    longDesc[type] = SCALAR_LONG_DESC[type].trim();
  } else {
    problems.push(`${type} 既没有 B 篇映射也没有标量长描述——请在 scripts/field-long-descriptions.mjs 里补一条`);
  }
}
if (problems.length) {
  console.error(`gen:field-describe — 字段长描述缺项：\n${problems.map((p) => '  ' + p).join('\n')}`);
  process.exit(1);
}

const entries = Object.entries(longDesc)
  .map(([type, text]) => `  ${JSON.stringify(type)}: ${JSON.stringify(text)},`)
  .join('\n');

const body = `// AUTO-GENERATED —— 由 scripts/gen-field-describe.mjs 生成，勿手改。
//
// 字段的**长描述**（FieldDescribe.long）：特殊字段直接取自随包手册 B 序列对应篇
// （assets/nx-sk/references/B*.md）；没有独立 B 篇的标量字段取自
// scripts/field-long-descriptions.mjs 的完整手册（同样分小节，不是一句话）。
// 改 B 篇后跑 \`node scripts/gen-field-describe.mjs\` 重新生成；新鲜度由
// tests/unit/field-describe.test.mjs 对账。

export const FIELD_LONG_DESC: Record<string, string> = {
${entries}
};
`;

const prev = existsSync(TARGET) ? readFileSync(TARGET, 'utf8') : '';
if (prev !== body) {
  if (CHECK) {
    console.error('gen:field-describe — 生成物过期（改了 B 篇或 FIELD_TYPES 却忘了生成）');
    process.exit(1);
  }
  writeFileSync(TARGET, body, 'utf8');
  console.log(`gen:field-describe — 已更新 ${TARGET.replace(ROOT, '').replace(/\\/g, '/')}（${Object.keys(longDesc).length} 种字段）`);
} else {
  console.log(`gen:field-describe — 无变化（${Object.keys(longDesc).length} 种字段）`);
}
