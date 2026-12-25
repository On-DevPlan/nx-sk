// #132：界面各层的标准叫法（用户问「多模式子页面标准名叫什么」）。
//
// 钉住两件事：
//   ① 标准名产品在开发文档与随包手册里存在且口径一致（Peek 子页 / 三种形态 / 打开方式）；
//   ② 历史口语名（三视面板 / 三态子页面 / 次层 / 多模式子页面）不再作为标题或路由名出现，
//      只在「不要再用」的别名表里出现——否则过几次提交又会冒出第二份命名。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');

const ARCH = 'docs/field-architecture.md';
const RULE = 'assets/nx-sk/references/B15-界面各层的标准叫法.md';
const SKILL = 'assets/nx-sk/SKILL.md';
const README = 'README.md';

test('标准名：Peek 子页 + 三种形态 + 打开方式，在开发文档与随包手册里都写清', () => {
  const arch = read(ARCH);
  assert.match(arch, /Peek 子页/, '架构文档没有「Peek 子页」标准名');
  assert.match(arch, /三种打开形态/, '架构文档没说 Peek 子页有三种形态');
  assert.match(arch, /打开方式/, '架构文档没说菜单叫「打开方式」');
  for (const label of ['侧边预览', '居中预览', '整页']) {
    assert.ok(arch.includes(label), `架构文档缺形态标签 ${label}`);
  }
  const rule = read(RULE);
  assert.match(rule, /叫 Peek 子页/, 'B15 没有一句话回答标准名');
  assert.match(rule, /不要再用/, 'B15 没列历史别名');
  for (const type of ['grill', 'shortcut', 'source', 'artifact', 'quick', 'dbdesign', 'mindmap', 'visualize', 'svg-hub', 'html-hub']) {
    assert.ok(rule.includes(type), `B15 字段对应表缺 ${type}`);
  }
});

test('B15 在 SKILL.md 与 README 的路由表里都登记', () => {
  for (const p of [SKILL, README]) {
    assert.match(read(p), /B15-界面各层的标准叫法/, `${p} 没登记 B15`);
  }
});

test('历史口语名只作为「不要再用」的别名出现，不作为标题/路由名', () => {
  const HEADINGS = /^#{1,4}\s.*(三视面板|三态子页面|多模式子页面|次层)/m;
  for (const p of [ARCH, RULE, SKILL, README]) {
    const text = read(p);
    assert.equal(HEADINGS.test(text), false, `${p} 用历史口语名当标题：${(text.match(HEADINGS) || [''])[0]}`);
  }
  // 开发文档历史上大量使用「三视 / 三态」描述形态本身（不是页面名），这里只禁止把它们当标准名写在新文档里。
  const grill = read('src/web/frontend/components/fields/grill/index.tsx');
  assert.ok(!grill.includes('三态子页面'), 'grill 控件注释还在用历史口语名');
});

test('菜单文案保持冻结：侧边预览 / 居中预览 / 整页 / 新标签页 / 编辑默认视图', () => {
  const peek = read('src/web/frontend/components/peek/index.tsx');
  for (const label of ['侧边预览', '居中预览', '整页', '新标签页', '编辑默认视图']) {
    assert.ok(peek.includes(label), `Peek 菜单缺冻结文案 ${label}`);
  }
});
