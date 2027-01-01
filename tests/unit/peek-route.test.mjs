// 任务 #148：Peek 子页深链路由 + 字段能力表登记。
//
// 钉住：
//   ① `#/entries?entry=<id>&peek=<fieldKey>` 的拼装 / 解析 / 保留其它查询参数；
//   ② FIELD_CAPS.peek 是唯一登记处：恰有 14 个有 Peek 子页的类型登记为 true（#208 起含 table 的记录详情），
//      并且各自的控件都通过 `useFieldPeek(fieldKey, ctx)` 接入路由（不是只活在内存里）；
//   ③ 第二参数必须是条目上下文 `FieldPeekContext`（不能把 def 当 ctx 传）；
//      真实深链刷新 / 关闭清参的浏览器行为由 tests/web-peek-route.mjs 回归。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import {
  ENTRY_VIEW_ID, PEEK_PARAM, PEEK_ROUTE_EVENT, entryHash, parseEntryRoute, peekHash, syncPeekHash,
} from '../../src/web/frontend/util/entryRef.ts';

const { FIELD_TYPES } = await import('../../src/core/fields/registry.ts');
const ROOT = resolve(import.meta.dirname, '../..');
const src = (p) => readFileSync(join(ROOT, p), 'utf8');

test('Peek 深链：拼装与解析', () => {
  assert.equal(PEEK_PARAM, 'peek');
  assert.equal(entryHash('e_1'), `#/${ENTRY_VIEW_ID}?entry=e_1`);
  assert.equal(peekHash('e_1', 'f_a b'), `#/${ENTRY_VIEW_ID}?entry=e_1&peek=f_a%20b`);
  // 旧模板地址也能解析出 entry + peek（App 会归一到 #/entries）
  assert.deepEqual(parseEntryRoute('#/demo?entry=e_1&peek=f_x'), { view: 'demo', entry: 'e_1', peek: 'f_x' });
  assert.deepEqual(parseEntryRoute('#/entries?entry=e_1'), { view: 'entries', entry: 'e_1', peek: '' });
  assert.deepEqual(parseEntryRoute(''), { view: '', entry: '', peek: '' });
  assert.equal(parseEntryRoute(peekHash('e_1', 'f_x')).peek, 'f_x');
});

test('syncPeekHash：打开写入 / 关闭清除，保留其它查询参数，不误伤别的条目', () => {
  const events = [];
  const fakeWindow = {
    location: { hash: '#/entries?entry=e_1&x=1' },
    history: {
      replaceState(_s, _t, url) { fakeWindow.location.hash = url; },
    },
    dispatchEvent(ev) { events.push(ev.type); return true; },
  };
  const prev = globalThis.window;
  globalThis.window = fakeWindow;
  try {
    assert.equal(syncPeekHash('e_1', 'f_x'), true);
    assert.equal(fakeWindow.location.hash, '#/entries?entry=e_1&x=1&peek=f_x');
    assert.deepEqual(events, [PEEK_ROUTE_EVENT]);
    // 同一个值再写一次：不重复改地址，但仍广播对齐事件
    assert.equal(syncPeekHash('e_1', 'f_x'), false);
    // 别的条目不能改当前地址
    assert.equal(syncPeekHash('e_2', 'f_y'), false);
    assert.equal(fakeWindow.location.hash, '#/entries?entry=e_1&x=1&peek=f_x');
    // 关闭：只去掉 peek，entry / 其它参数原样保留
    assert.equal(syncPeekHash('e_1', null), true);
    assert.equal(fakeWindow.location.hash, '#/entries?entry=e_1&x=1');
    // 非条目页不写
    fakeWindow.location.hash = '#/settings';
    assert.equal(syncPeekHash('e_1', 'f_x'), false);
    assert.equal(fakeWindow.location.hash, '#/settings');
  } finally {
    if (prev === undefined) delete globalThis.window;
    else globalThis.window = prev;
  }
});

test('Peek 子页登记：FIELD_CAPS.peek 恰有 16 个类型为 true（#216 起含 md / textarea），且控件用条目上下文接入 useFieldPeek', () => {
  // 字段能力（是否 peek）声明在各类型的 UI manifest（components/fields/<type>/manifest.tsx 的 caps）；
  // 中央 FIELD_CAPS 从 FIELD_UI 机械聚合，不再有 CAP(...) 表。
  const declared = FIELD_TYPES.filter((type) => {
    const manifest = src(`src/web/frontend/components/fields/${type}/manifest.tsx`);
    const caps = (manifest.match(/^\s{2}caps:\s*\{([^}]*)\}/m) || [])[1] || '';
    return /\bpeek:\s*true\b/.test(caps);
  }).sort();
  assert.deepEqual(declared, ['a2ui', 'artifact', 'blender', 'dbdesign', 'grill', 'html-hub', 'md', 'mindmap', 'quick', 'rive', 'shortcut', 'source', 'svg-hub', 'table', 'textarea', 'visualize']);

  // hook 的第二参必须是具名的条目上下文契约，而不是任意 Record / def。
  const route = src('src/web/frontend/components/peek/route.ts');
  assert.match(route, /export interface FieldPeekContext\b/, 'Peek 上下文应有具名契约 FieldPeekContext');
  assert.match(route, /useFieldPeek\(\s*fieldKey:\s*string,\s*ctx\?:\s*FieldPeekContext\s*\)/, 'useFieldPeek 第二参应类型化为 FieldPeekContext');

  for (const type of declared) {
    const control = src(`src/web/frontend/components/fields/${type}/index.tsx`);
    assert.match(control, /from ['"]\.\.\/\.\.\/peek\/route\.ts['"]/, `${type} 控件应从 peek/route.ts 取 useFieldPeek`);
    const calls = [...control.matchAll(/useFieldPeek\(\s*([^,()]+(?:\([^()]*\))?[^,()]*),\s*([^()]+?)\s*\)/g)];
    assert.ok(calls.length > 0, `${type} 控件没有调用 useFieldPeek（刷新后不会重开 Peek 子页）`);
    for (const m of calls) {
      const second = m[2].trim();
      assert.equal(second, 'ctx', `${type} 的 useFieldPeek 第二参必须是条目上下文 ctx，不能用 def 代替（当前：${second}）`);
    }
  }
  assert.equal(/useFieldPeek\(/.test(src('src/web/frontend/components/fields/text/index.tsx')), false, '没有 Peek 子页的 text 不该接 Peek 路由');
});