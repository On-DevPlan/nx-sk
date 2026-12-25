// 生成字段长描述表（`src/shared/fieldDescriptions.generated.ts`）：
//   node scripts/gen-field-describe.mjs          # 写入
//   node scripts/gen-field-describe.mjs --check  # 只对账（单测 / CI 用），过期即退出 1
//
// 为什么是生成而不是运行时读文件：
//   - 长描述要给浏览器也打包（字段自描述在 shared 层），shared 不能 import node:fs；
//   - 随包手册 B 序列（assets/nx-sk/references/B*.md）是**唯一**的一份长描述来源，
//     生成物只是它的机读副本；新鲜度由 tests/unit/field-describe.test.mjs 兜底。
//
// 映射：特殊字段 → 对应的 B 篇；其余标量字段没有独立 B 篇，用下面的 FALLBACK 短长描述。
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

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

/** 没有独立 B 篇的标量字段：长描述直接写在这里（短小、讲清值与边界）。 */
const FALLBACK = {
  text: '单行文本：姓名、标题、编号、链接等标量。值是一个字符串；没有换行/格式语义。写入用 `nx-sk entry update <条目> --set 字段=值`，读用 `nx-sk entry get <条目> --json`。',
  textarea: '多行文本：长说明、备注、多行片段。值是一个字符串；**不解析 Markdown**（要图文混排、待办、图片用 md 字段）。面板里自动增高。',
  number: '数字：工时、数量、金额等。值按数字读写并强转，非法输入（如「两小时」）会报错拒绝；不推大整数时请用 text 避免精度丢失。',
  date: '日期：值形如 `YYYY-MM-DD` 的字符串标量；适合开始/到期/出生日期。',
  month: '月份：值形如 `YYYY-MM` 的字符串标量；适合账单月、入职月。',
  bool: '是/否：布尔标量。CLI 认 `是/否/true/false/1/0`；面板是勾选框。',
  select: '单选：字符串标量；`options` 是**候选不是白名单**——不在候选里的真实值也允许写入。',
  tags: '多值标签：字符串数组；CLI 用 `、` 或 `,` 分隔；`maxItems` 可限制上限。横切分类用 tag，这一条自己的说明用 desc。',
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
  } else if (FALLBACK[type]) {
    longDesc[type] = FALLBACK[type];
  } else {
    problems.push(`${type} 既没有 B 篇映射也没有 fallback 长描述——请在 scripts/gen-field-describe.mjs 里补一条`);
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
// 字段的**长描述**（FieldDescribe.long）：直接取自随包手册 B 序列对应篇
// （assets/nx-sk/references/B*.md）；没有独立 B 篇的标量字段用脚本里的简短说明。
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
