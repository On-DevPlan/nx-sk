// 随包 skill 的**序列口径**（任务 #103）：A = 动作 SOP，B = 特殊字段手册。
//
// 用户的要求：
//   · A 序列主要是存取相关的 SOP（含密钥、结合 Jev 的条目定位）；
//   · B 序列是特殊 field（含 Peek 类字段）的使用方法；
//   · 少讲基础知识，主要讲怎么用；
//   · 条目的 desc 补到 50–100 字，并把口径写进手册。
//
// 这条测试把「序列归属」钉成机检：新增 ref 时想清楚它属于动作还是字段，
// 而不是随手丢进某一序列（A 里塞知识、B 里塞 SOP，两条序列就都失去检索价值）。
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const REF_DIR = `${ROOT}assets/nx-sk/references`;
const refs = readdirSync(REF_DIR).filter((n) => n.endsWith('.md'));
const read = (n) => readFileSync(`${REF_DIR}/${n}`, 'utf8');
const skill = readFileSync(`${ROOT}assets/nx-sk/SKILL.md`, 'utf8');

/** 每个特殊字段类型都必须有一篇 B 篇（含 Peek 类：grill / shortcut / source / artifact）。 */
const FIELD_REFS = [
  'B01-表格', 'B02-结构清单', 'B03-图文', 'B04-附件', 'B05-原始资料',
  'B06-密文', 'B07-资源引用', 'B08-AI回答', 'B09-快捷键', 'B10-对齐确认单',
  // #105 起 quick 也是「特殊字段」，且是最常打开的工作台之一；漏进清单
  // 就意味着新增字段类型时 B 序列不会红（覆盖率缺口）。
  'B13-快速响应',
  // #131：dbdesign 是画布类字段（表/列/外键/评论/DDL），同样必须有「怎么用」手册。
  'B14-数据库设计',
  // #132：界面各层的标准叫法（Peek 子页 vs 主页面）是名词知识，归入 B 序列。
  'B15-界面各层的标准叫法',
  // #154：mindmap 是 Peek 类画布字段，同样必须有「怎么用」手册。
  'B16-思维导图',
];

test('B 序列覆盖全部特殊字段（每种字段都有自己的一篇）', () => {
  for (const name of FIELD_REFS) {
    assert.ok(refs.includes(`${name}.md`), `缺 B 篇: ${name}（特殊字段必须有「怎么用」的手册）`);
  }
  // 反证：B 序列不该混进纯 SOP（标题应是字段名，而不是「怎么…」这类动作）
  for (const f of refs.filter((n) => n.startsWith('B'))) {
    const title = read(f).split('\n')[0];
    assert.ok(!/·\s*(怎么|如何|把|让)/.test(title), `${f} 的标题像动作 SOP，B 序列只放字段手册：${title}`);
  }
});

test('A 序列是动作：存 / 读 / 存三篇，标题是「# A01 · 名字」格式', () => {
  const A_TITLES = refs.filter((n) => n.startsWith('A')).map((n) => ({ f: n, title: read(n).split('\n')[0] }));
  assert.equal(A_TITLES.length, 4, `A 序列固定 4 篇（A01 领取 source 命令 = 存 / A02 定位条目 = 读 / A03 命令案例模板 = 存 / A04 字段使用 SOP），现在是 ${A_TITLES.length} 篇`);
  for (const { f, title } of A_TITLES) {
    // 标题形如「# A01 · 填一条信息（…）」；取 · 后面那段
    const name = title.replace(/^#\s*A\d\d\s*·\s*/, '');
    assert.ok(name !== title, `${f} 的标题不符合「# A01 · 名字」格式：${title}`);
    assert.ok(!/^[（(]/.test(name), `${f} 标题为空`);
  }
});

test('「少讲基础知识、主要讲怎么用」：每篇 A/B 都要有可执行的命令块', () => {
  for (const f of refs) {
    const src = read(f);
    assert.match(src, /```bash[\s\S]*?nx-sk /, `${f} 没有可执行的 nx-sk 命令块——手册要讲「怎么用」`);
  }
});

test('SKILL.md 把 desc 口径写成 50–100 字，并给出正反例', () => {
  assert.match(skill, /desc/, 'SKILL.md 要讲 desc');
  assert.match(skill, /50[–\-~至]100/, 'SKILL.md 要写清 desc 的长度口径（50–100 字）');
  assert.match(skill, /❌|反例/, 'SKILL.md 要给 desc 的反例（标题复述）');
  assert.match(skill, /✅|正例/, 'SKILL.md 要给 desc 的正例');
});

test('SKILL.md 的两张路由表与 references/ 一致（A 动作 / B 字段）', () => {
  const listedA = [...skill.matchAll(/`(A\d\d-[^`]+)`/g)].map((m) => m[1]);
  const listedB = [...skill.matchAll(/`(B\d\d-[^`]+)`/g)].map((m) => m[1]);
  assert.equal(new Set(listedA).size, 4, `A 路由表应恰好列出 4 篇 A 文档，解析出 ${new Set(listedA).size} 条`);
  assert.ok(listedB.length >= 10, `B 路由表只解析出 ${listedB.length} 条`);
  for (const r of [...listedA, ...listedB]) {
    assert.ok(refs.includes(`${r}.md`), `SKILL.md 列了不存在的 ref: ${r}`);
  }
});
