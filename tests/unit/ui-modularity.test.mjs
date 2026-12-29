// 「真的模块化了」的结构证据（#76 / v12）：把架构约束钉成会红的断言。
//
// 这里不测行为（行为在 structure-tree / blockBoard 的浏览器测试里），只钉**边界**：
//   · 字段类型只提供控件；壳与引擎里不许出现任何字段类型的名字；
//   · 拖拽事件只在引擎与壳里出现，正文板只做领域语义；
//   · 一个块壳（BlockShell）同时承担字段与容器，比例拽线在 RowColumns 里。
// 一旦有人为了「就这个类型特殊」在壳或引擎里加分支，这里立刻红。
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const { FIELD_TYPES } = await import('../../src/core/fields/registry.ts');

const src = (p) => readFileSync(join(ROOT, p), 'utf8');
const has = (p) => existsSync(join(ROOT, p));

test('每个字段类型：控件一个目录 + UI manifest 自己声明 type（新增类型 = 加文件，不改旧文件）', () => {
  const aggregate = src('src/web/frontend/components/fields/uiManifest.ts');
  assert.match(aggregate, /import\.meta\.glob<\{ ui\?: FieldUiManifest \}>\('\.\/\*\/manifest\.tsx', \{ eager: true \}\)/,
    'uiManifest.ts 应通过 Vite import.meta.glob 自动发现字段 UI manifest');
  assert.equal(/from '\.\/[\w-]+\/manifest\.tsx'/.test(aggregate), false, 'uiManifest.ts 不应再手写每类型 import');
  for (const type of FIELD_TYPES) {
    assert.ok(has(`src/web/frontend/components/fields/${type}/index.tsx`), `缺控件目录：${type}`);
    assert.ok(has(`src/web/frontend/components/fields/${type}/manifest.tsx`), `缺 UI manifest：${type}`);
    const manifest = src(`src/web/frontend/components/fields/${type}/manifest.tsx`);
    assert.match(manifest, /^\s{2}Control:\s*lazyControl\(\(\) => import\('\.\/index\.tsx'\)\.then\(\(m\) => m\.\w+Control\)\),/m,
      `${type}/manifest.tsx 没把 Control 指向本目录控件（lazyControl 懒加载 ./index.tsx）`);
    assert.match(manifest, new RegExp(`\\btype:\\s*'${type.replace(/-/g, '\\-')}',?`), `${type}/manifest.tsx 应自己声明 type`);
  }
});

test('壳里没有字段类型的特例：BlockShell / RowColumns 不提任何类型名', () => {
  const shells = [
    'src/web/frontend/components/blockShell/BlockShell.tsx',
    'src/web/frontend/components/blockShell/RowColumns.tsx',
  ];
  for (const p of shells) {
    const code = src(p).replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
    // `group` 是容器行的 type（读兼容），壳只认 kind='container'——跳过这一个名义上的类型名。
    for (const type of FIELD_TYPES.filter((t) => t !== 'group')) {
      assert.equal(new RegExp(`['"\`]${type}['"\`]`).test(code), false, `${p} 里出现了字段类型名 ${type}`);
    }
    assert.equal(/type\s*===/.test(code), false, `${p} 里不该按字段类型分支`);
  }
});

test('引擎里没有字段类型的特例：只认载荷，不认类型名', () => {
  const code = ['src/web/frontend/dnd/engine.tsx', 'src/web/frontend/dnd/payload.ts', 'src/web/frontend/dnd/autoScroll.ts']
    .map((p) => src(p).replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, ''))
    .join('\n');
  for (const type of FIELD_TYPES.filter((t) => t !== 'group')) {
    assert.equal(new RegExp(`['"\`]${type}['"\`]`).test(code), false, `引擎里出现了字段类型名 ${type}`);
  }
});

test('拖拽事件只住在引擎与壳里：正文板不做事件处理，只做领域语义', () => {
  const board = src('src/web/frontend/components/blockBoard/index.tsx');
  for (const handler of ['onDragStart', 'onDragOver', 'onDragLeave', 'draggable']) {
    assert.equal(board.includes(handler), false, `正文板里不该出现 ${handler}`);
  }
  assert.equal(/\bonDrop\s*=/.test(board), false, '正文板里不该挂 onDrop 事件');
  // 唯一的 onDrop 是引擎落点声明（useDroppable 的 def）里的那个键，不是 DOM 事件。
  assert.equal((board.match(/\bonDrop:/g) || []).length, 1, '正文板只该有一处落点声明（放回正文）');
  // 板只通过**一个块壳**渲染：字段控件与容器都走它
  assert.match(board, /<BlockShell/);
  assert.match(board, /<RowColumns/);
  assert.match(board, /<FieldControl/);
  assert.match(board, /useDroppable/, '「放回正文」投放区仍是引擎里的一个落点');
});

test('载荷只有一种：块（container 布尔区分有没有孩子）', () => {
  const engine = src('src/web/frontend/dnd/engine.tsx');
  assert.match(engine, /accepts\(def\.accept/);
  const payload = src('src/web/frontend/dnd/payload.ts');
  assert.match(payload, /export function accepts/);
  assert.match(payload, /kind: 'block'/);
  assert.match(payload, /container: boolean/);
});
