// 「字段自封闭」（任务 #94）：一个字段类型的一切都只在自己的目录里，且只经注册表被认识。
//
// 这条约束在 #94 被点名要求「先保证 field 的自封闭」，所以它必须是一条会红的断言，
// 而不是文档里的一句口号。四条检查：
//   ① 一个类型目录里的任何文件，**不得 import 兄弟类型目录**（text 不认识 md）；
//   ② 类型目录不得 import 页面 / 壳 / 引擎（fields 是最底层，反向依赖会让「换一个类型」
//      变成「改一片页面」）；
//   ③ 字段类型名只能出现在**注册表与字段目录**里：页面 / 壳 / 引擎 / 侧栏都不许写
//      `'shortcut'` 这种字面量——加一种类型时它们应当零改动；
//   ④ 能力（能不能手动加 / 空块能不能转 / 是否自带标题 / 列表计数）只有 FIELD_CAPS 一份。
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, resolve, dirname, relative } from 'node:path';
import { test } from 'node:test';

const ROOT = resolve(import.meta.dirname, '../..');
const { FIELD_TYPES } = await import('../../src/shared/fields/types.ts');
const WEB_FIELDS = 'src/web/frontend/components/fields';

function walk(rel) {
  const abs = join(ROOT, rel);
  const out = [];
  if (!existsSync(abs)) return out;
  for (const name of readdirSync(abs)) {
    const p = join(abs, name);
    if (statSync(p).isDirectory()) out.push(...walk(relative(ROOT, p).replace(/\\/g, '/')));
    else if (/\.(ts|tsx)$/.test(name)) out.push(p);
  }
  return out;
}

/**
 * 去掉注释与**非字段语境的同名串**再扫：
 *   - 注释里写「type: 'md'」是说明，不是依赖；
 *   - `<input type="file">` / `type="number"` 是 DOM 输入类型；
 *   - `typeof x === 'number'` 是 JS 类型判断；
 *   - `params.set('file', …)` 是地址栏参数名（`#/files?file=<id>`），与字段类型同名而已。
 * 这几类都不是「按字段类型分支」，留着会让断言永远红、最后被人删掉。
 */
function codeOnly(text) {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '')
    .replace(/\btype="[^"]*"/g, 'type="__dom__"')
    .replace(/\btypeof\s+[\w.$]+\s*===\s*'[^']*'/g, 'typeof __x__')
    .replace(/\b\w+\.(set|get|append|delete|has)\(\s*'[^']*'/g, '__url__(');
}

const importsOf = (text) => [...text.matchAll(/from\s+'(\.[^']+)'/g)].map((m) => m[1]);

test('字段类型目录互不 import：一个类型只认识自己 + 注册表 + 共享零件', () => {
  const offenders = [];
  for (const type of FIELD_TYPES) {
    for (const file of walk(`${WEB_FIELDS}/${type}`)) {
      const text = codeOnly(readFileSync(file, 'utf8'));
      for (const spec of importsOf(text)) {
        const target = resolve(dirname(file), spec);
        const rel = relative(join(ROOT, WEB_FIELDS), target).replace(/\\/g, '/');
        if (rel.startsWith('..')) continue; // 出 fields 的依赖由下一条管
        const head = rel.split('/')[0];
        if (FIELD_TYPES.includes(head) && head !== type) {
          offenders.push(`${relative(ROOT, file)} → ${spec}（${type} 引用了 ${head}）`);
        }
      }
    }
  }
  assert.deepEqual(offenders, [], `字段类型之间不得互相 import：\n${offenders.join('\n')}`);
});

test('字段类型目录不 import 页面 / 壳 / 引擎（fields 是最底层）', () => {
  const forbidden = ['pages/', 'blockBoard/', 'blockShell/', 'appSidebar/', 'App.tsx', 'route/'];
  const offenders = [];
  for (const file of walk(WEB_FIELDS)) {
    const text = codeOnly(readFileSync(file, 'utf8'));
    for (const spec of importsOf(text)) {
      const target = relative(ROOT, resolve(dirname(file), spec)).replace(/\\/g, '/');
      if (forbidden.some((f) => target.includes(f))) offenders.push(`${relative(ROOT, file)} → ${spec}`);
    }
  }
  assert.deepEqual(offenders, [], `字段目录不得反向依赖页面 / 壳 / 引擎：\n${offenders.join('\n')}`);
});

test('字段类型名只出现在注册表与字段目录：页面 / 壳 / 引擎 / 侧栏零字面量', () => {
  const scanned = [
    'src/web/frontend/pages/entries/index.tsx',
    'src/web/frontend/pages/entries/EntryListColumn.tsx',
    'src/web/frontend/pages/entries/EntryDetailColumn.tsx',
    'src/web/frontend/pages/entries/useEntryBoardDerived.ts',
    'src/web/frontend/pages/entries/EntryOutlineRail.tsx',
    'src/web/frontend/pages/entries/AddFieldModal.tsx',
    'src/web/frontend/pages/entries/blockJump.ts',
    'src/web/frontend/pages/entries/useFileDragMask.ts',
    'src/web/frontend/pages/entries/entryMenu.ts',
    'src/web/frontend/pages/files/index.tsx',
    'src/web/frontend/pages/settings/index.tsx',
    'src/web/frontend/components/blockShell/BlockShell.tsx',
    'src/web/frontend/components/blockShell/RowColumns.tsx',
    'src/web/frontend/components/blockBoard/index.tsx',
    'src/web/frontend/components/appSidebar/index.tsx',
    'src/web/frontend/dnd/engine.tsx',
    'src/web/frontend/dnd/payload.ts',
    'src/web/frontend/dnd/autoScroll.ts',
  ];
  const offenders = [];
  for (const rel of scanned) {
    const text = codeOnly(readFileSync(join(ROOT, rel), 'utf8'));
    for (const type of FIELD_TYPES) {
      // `'container'` 是结构行的 kind，不是字段类型；只查真实类型名。
      if (new RegExp(`['"\`]${type}['"\`]`).test(text)) offenders.push(`${rel} → '${type}'`);
    }
  }
  assert.deepEqual(offenders, [], `这些文件里出现了字段类型字面量，加类型时它们会漏改：\n${offenders.join('\n')}`);
});

test('页面不得直接 import 某个字段目录的实现（列表计数也要经注册表）', () => {
  const offenders = [];
  for (const rel of [
    'src/web/frontend/pages/entries/EntryListColumn.tsx',
    'src/web/frontend/pages/entries/index.tsx',
    'src/web/frontend/pages/entries/useEntryBoardDerived.ts',
    'src/web/frontend/pages/entries/EntryDetailColumn.tsx',
    'src/web/frontend/pages/files/index.tsx',
    'src/web/frontend/pages/settings/index.tsx',
  ]) {
    const text = codeOnly(readFileSync(join(ROOT, rel), 'utf8'));
    for (const spec of importsOf(text)) {
      if (new RegExp(`components/fields/(${FIELD_TYPES.join('|')})/`).test(spec)) {
        offenders.push(`${rel} → ${spec}`);
      }
    }
  }
  assert.deepEqual(offenders, [], '页面只许经 components/fields/index.ts 的注册表用字段能力：\n'
    + offenders.join('\n'));
});

test('字段能力只有一份声明：FIELD_CAPS 覆盖全部类型，页面从它派生', () => {
  const registry = readFileSync(join(ROOT, WEB_FIELDS, 'index.ts'), 'utf8');
  const keys = [...registry.matchAll(/^\s{2}(\w+): CAP\(/gm)].map((m) => m[1]);
  assert.deepEqual(keys.sort(), [...FIELD_TYPES].sort(), 'FIELD_CAPS 必须与 FIELD_TYPES 一一对应');
  assert.match(registry, /export const SELF_HEAD_TYPES[^=]*=\s*new Set\(\s*FIELD_TYPES\.filter/, 'SELF_HEAD_TYPES 应从能力表派生，不另写名单');

  // 页面不许自己列「哪些类型能转 / 能加」：那种清单就是第二个真相。
  const page = codeOnly(readFileSync(join(ROOT, 'src/web/frontend/pages/entries/useEntryBoardDerived.ts'), 'utf8'));
  assert.match(page, /capsOf\(/, '页面应通过 capsOf 问能力表');
  assert.equal(/\[['"](table|entrylist|file|shortcut)['"]/.test(page), false, '页面里不该出现类型名清单');
});
