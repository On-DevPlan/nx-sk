// 结构一致性：**一个字段类型 = 三层同名目录**（这是工程约定，不是巧合）。
//
// 约定：
//   src/shared/fields/<type>/       零依赖的类型规格与纯函数（前后端共用；没有跨端逻辑可以不建）
//   src/core/fields/<type>/         服务端：index.ts 导出 `behavior`，需要封装时再加 seal.ts
//   src/web/frontend/components/fields/<type>/  面板：index.tsx 控件 + 它自己的面板/库
//
// 为什么要有这条测试：约定只写在文档里活不过三次提交。这里钉住四件事——
//   ① 每个类型在三层的位置都齐（缺一个 → 加类型时漏了一环）；
//   ② 三个 fields 目录下**只允许**类型目录（+ 显式登记的注册表文件），
//      否则「shortcutLibrary」「grillPanel」这种兄弟目录会以别的名字长回来；
//   ③ shared 层的类型目录**零 Node 依赖**（浏览器要打包它）；
//   ④ seal 表与实际存在的 seal.ts 一一对应（防止「有实现没注册」或反之）。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '../..');
const { FIELD_TYPES, FIELD_BEHAVIOR, FIELD_BEHAVIOR_HOOKS } = await import('../../src/core/fields/registry.ts');
const { FIELD_SEAL } = await import('../../src/core/fields/seal.ts');

const dirs = (p) => readdirSync(join(ROOT, p)).filter((n) => statSync(join(ROOT, p, n)).isDirectory());
const files = (p) => readdirSync(join(ROOT, p)).filter((n) => statSync(join(ROOT, p, n)).isFile());

/** 递归列出某个目录下的源码文件。 */
function walk(relDir) {
  const out = [];
  const abs = join(ROOT, relDir);
  if (!existsSync(abs)) return out;
  for (const name of readdirSync(abs)) {
    const p = join(abs, name);
    if (statSync(p).isDirectory()) out.push(...walk(p.replace(ROOT + '/', '').replace(ROOT + '\\', '')));
    else if (/\.(ts|tsx)$/.test(name)) out.push(p);
  }
  return out;
}

test('每个字段类型在 core/web 两层都有一个同名目录（shared 层按需）', () => {
  for (const type of FIELD_TYPES) {
    assert.ok(existsSync(join(ROOT, 'src/core/fields', type, 'index.ts')),
      `core 层缺 ${type}：应为 src/core/fields/${type}/index.ts（导出 behavior）`);
    assert.ok(existsSync(join(ROOT, 'src/web/frontend/components/fields', type, 'index.tsx')),
      `web 层缺 ${type}：应为 src/web/frontend/components/fields/${type}/index.tsx`);
    const sharedDir = join(ROOT, 'src/shared/fields', type);
    if (existsSync(sharedDir)) {
      assert.ok(statSync(sharedDir).isDirectory(), `shared 层 ${type} 必须是目录（不是同名 .ts）`);
      assert.ok(existsSync(join(sharedDir, 'index.ts')), `shared/fields/${type}/ 必须有 index.ts 作为入口`);
    }
  }
});

test('三个 fields 目录下只允许类型目录（注册表文件显式登记）', () => {
  const allowed = new Set(FIELD_TYPES);
  assert.deepEqual(dirs('src/core/fields').filter((d) => !allowed.has(d)), [],
    'core/fields 下出现了非类型目录：字段自己的实现要放进它自己的目录');
  assert.deepEqual(dirs('src/web/frontend/components/fields').filter((d) => !allowed.has(d)), [],
    'components/fields 下出现了非类型目录：某个字段的面板/库要收进它自己的目录');
  assert.deepEqual(dirs('src/shared/fields').filter((d) => !allowed.has(d)), [],
    'shared/fields 下出现了非类型目录');

  // 注册表/契约文件是允许的，但白名单要写死——新增要在这里显式登记一次。
  const coreFiles = files('src/core/fields').sort();
  assert.deepEqual(coreFiles, [
    'behavior-state.ts', 'common.ts', 'define.ts', 'policy.ts', 'registry.ts',
    'seal-common.ts', 'seal.ts',
  ], 'core/fields 顶层的非类型文件变了：请同步 docs/field-architecture.md 与这条白名单');
  assert.deepEqual(files('src/web/frontend/components/fields').sort(), ['doc.ts', 'index.ts', 'manifest.ts', 'types.ts', 'uiManifest.ts'],
    'components/fields 顶层只留 UI manifest 契约 + 机械聚合与控件契约');
  assert.deepEqual(files('src/shared/fields').sort(), ['detect.ts', 'spec.ts', 'types.ts'],
    'shared/fields 顶层只留词汇表 / 探测小零件 / manifest 机械聚合');
});

test('字段类型 manifest 收口：shared/core/web 三层每类型各有一份 manifest 且聚合表一一对应', async () => {
  const { FIELD_MANIFESTS } = await import('../../src/shared/fields/spec.ts');
  assert.deepEqual(Object.keys(FIELD_MANIFESTS).sort(), [...FIELD_TYPES].sort(), 'FIELD_MANIFESTS 必须覆盖全部类型');
  for (const type of FIELD_TYPES) {
    const shared = await import(`../../src/shared/fields/${type}/manifest.ts`);
    const spec = FIELD_MANIFESTS[type];
    assert.equal(spec.type, shared.manifest.type, `${type}：共享规格应来源于该类型目录的 manifest`);
    for (const key of ['type', 'label', 'short', 'subcommands', 'scenario', 'getCommand', 'detect', 'order']) {
      assert.equal(spec[key], shared.manifest[key], `${type} manifest 的 ${key} 与规格表不一致`);
      assert.ok(key in shared.manifest, `${type} manifest 缺字段 ${key}`);
    }
    assert.ok(typeof spec.long === 'string' && spec.long.length > 0, `${type}：长描述应由发现层从 description.generated.ts 挂到规格`);
    assert.match(readFileSync(join(ROOT, 'src/shared/fields', type, 'manifest.ts'), 'utf8'), /registerFieldManifest\(manifest\);/, `${type} manifest 应自己做 registerFieldManifest 自注册`);
    assert.ok(existsSync(join(ROOT, 'src/shared/fields', type, 'manifest.ts')), `shared 层缺 ${type}/manifest.ts`);
    assert.ok(existsSync(join(ROOT, 'src/shared/fields', type, 'description.generated.ts')), `shared 层缺 ${type}/description.generated.ts`);
    assert.ok(existsSync(join(ROOT, 'src/web/frontend/components/fields', type, 'manifest.tsx')), `web 层缺 ${type}/manifest.tsx`);
    const webManifest = readFileSync(join(ROOT, 'src/web/frontend/components/fields', type, 'manifest.tsx'), 'utf8');
    for (const key of ['Control:', 'doc:', 'caps:', 'glyph:']) {
      assert.ok(webManifest.includes(key), `${type} 的 web manifest 缺 ${key}`);
    }
  }
  // 中央不再有按类型手写的 getCommand / scenario 表
  assert.equal(/(?:^|\n)\s*(?:export\s+)?const FIELD_GET_COMMANDS\b/.test(readFileSync(join(ROOT, 'src/shared/fieldRef.ts'), 'utf8')), false,
    '专用读命令必须归各类型 manifest，不能再写中央 FIELD_GET_COMMANDS 表');
  assert.equal(/(?:^|\n)\s*(?:export\s+)?const FIELD_SCENARIOS\b/.test(readFileSync(join(ROOT, 'src/shared/fieldScenario.ts'), 'utf8')), false,
    '业务场景必须归各类型 manifest，不能再写中央 FIELD_SCENARIOS 表');
});

test('曾经散落各处的字段实现已归位（不许以旧路径长回来）', () => {
  const gone = [
    'src/core/fields/behaviors',        // → core/fields/<type>/index.ts
    'src/core/fields/seal',             // → core/fields/seal.ts + seal-common.ts
    'src/shared/table.ts',              // → shared/fields/table/index.ts
    'src/shared/table',                 // → shared/fields/table/
    'src/shared/grill.ts',              // → shared/fields/grill/index.ts
    'src/shared/shortcut.ts',           // → shared/fields/shortcut/index.ts
    'src/shared/fields/ext',            // v11：布局不再是字段（entries.ext 列；v12 起整个 ext 退役）
    'src/shared/blockLayout.ts',        // v12：网格版式 → 结构树（stack/row 容器）
    'src/shared/entryExt.ts',           // v12：entries.ext 的 layout/order 退役
    'src/shared/fields/structure.ts',   // v13：group 扁平模型退役，结构树是唯一真相
    'src/core/source.ts',               // → core/fields/source/normalize.ts
    'src/core/mdimages.ts',             // → core/fields/md/images.ts
    'src/web/frontend/components/fields/grillPanel',      // → .../grill/panel/
    'src/web/frontend/components/fields/shortcutLibrary', // → .../shortcut/library/
    'src/web/frontend/components/fields/autoTextarea',    // → components/ui/autoTextarea.tsx
    'src/web/frontend/util/mdInline.ts',   // → shared/fields/md/inline.ts
    'src/web/frontend/util/mdSmart.ts',    // → shared/fields/md/smart.ts
    'src/web/frontend/util/mdSource.ts',   // → shared/fields/md/source.ts
  ];
  for (const p of gone) {
    assert.equal(existsSync(join(ROOT, p)), false, `${p} 应该已经搬走，不该再出现`);
  }
});

test('shared 层的字段目录零 Node 依赖（浏览器要打包它）', () => {
  const banned = [/from ['"]node:/, /from ['"]\.\.\/\.\.\/core\//, /from ['"]\.\.\/\.\.\/modules\//,
    /from ['"]\.\.\/\.\.\/web\//, /from ['"]\.\.\/\.\.\/runtime\//];
  const offenders = [];
  for (const abs of walk('src/shared/fields')) {
    const text = readFileSync(abs, 'utf8');
    for (const re of banned) if (re.test(text)) offenders.push(`${abs.replace(ROOT + '\\', '')} → ${re}`);
  }
  assert.deepEqual(offenders, [], 'shared 里出现了 Node / 后端依赖，面板会打包失败');
});

test('core 层的类型目录导出的 behavior / seal 都带齐八个钩子，且注册表就是目录导出的那个对象', async () => {
  for (const type of FIELD_TYPES) {
    const mod = await import(`../../src/core/fields/${type}/index.ts`);
    assert.ok(mod.behavior, `${type}/index.ts 必须导出 behavior`);
    assert.ok('seal' in mod, `${type}/index.ts 必须导出 seal（null = 无类型级封装）`);
    for (const hook of FIELD_BEHAVIOR_HOOKS) {
      assert.equal(typeof mod.behavior[hook], 'function', `${type}.${hook} 必须是函数`);
    }
    assert.equal(typeof mod.behavior.cell, 'boolean', `${type}.cell 必须是布尔值`);
    // 注册表里那一项必须就是目录导出的那个对象（不是第二份拷贝）
    assert.equal(FIELD_BEHAVIOR[type], mod.behavior, `${type}：注册表应直接用目录导出的 behavior`);
    assert.equal(FIELD_SEAL[type], mod.seal, `${type}：注册表应直接用目录导出的 seal`);
  }
});

test('seal：有 seal.ts 的类型 ⇒ FIELD_SEAL 非空；secret 用通用标量封装（无自有 seal.ts）', () => {
  const withSealFile = FIELD_TYPES.filter((t) => existsSync(join(ROOT, 'src/core/fields', t, 'seal.ts')));
  assert.deepEqual(withSealFile.sort(), ['entrylist', 'reference', 'table'], 'seal.ts 的清单变了，请同步这条断言');
  for (const t of withSealFile) assert.ok(FIELD_SEAL[t], `${t} 有 seal.ts，注册表里不能是 null`);
  // secret：封装就是通用的 sealScalar，不需要自己的 seal.ts；但它必须非 null。
  assert.equal(existsSync(join(ROOT, 'src/core/fields/secret/seal.ts')), false);
  assert.ok(FIELD_SEAL.secret, 'secret 必须走通用标量封装');
  for (const t of FIELD_TYPES.filter((x) => !withSealFile.includes(x) && x !== 'secret')) {
    assert.equal(FIELD_SEAL[t], null, `${t} 没有类型级封装，注册表里要显式 null`);
  }
});

test('web 层的字段目录里也不许 import core（控件只能经 HTTP 拿数据）', () => {
  const offenders = [];
  for (const abs of walk('src/web/frontend/components/fields')) {
    const text = readFileSync(abs, 'utf8');
    if (/from ['"][^'"]*\/core\//.test(text) || /from ['"]node:/.test(text)) {
      offenders.push(abs.replace(ROOT + '\\', ''));
    }
  }
  assert.deepEqual(offenders, [], '字段控件目录里出现了后端依赖');
});
