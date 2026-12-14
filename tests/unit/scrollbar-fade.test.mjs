// 全局滚动条（components/global/scrollbar/scrollbar.ts）的行为契约（任务 #48）。
//
// 只测**计时语义**——「什么时候亮、什么时候灭、连滚会不会提前灭、卸载会不会留脏标记」。
// 视觉（透明 → 渐显的过渡）在 CSS 里，浏览器渲染才有意义，不在这里假造 DOM 断言。
import assert from 'node:assert/strict';
import { test } from 'node:test';

const {
  createScrollFader,
  SB_ACTIVE,
  SB_ATTR,
  SB_HOLD_MS,
} = await import('../../src/web/frontend/components/global/scrollbar/scrollbar.ts');

/** 行为层只要 setAttribute/removeAttribute 两个方法，用假对象就够（不引 jsdom）。 */
function fakeTarget() {
  const attrs = new Map();
  return {
    attrs,
    setAttribute: (k, v) => attrs.set(k, v),
    removeAttribute: (k) => attrs.delete(k),
  };
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test('默认停留时长是 0.7s（视觉淡出与它对得上）', () => {
  assert.equal(SB_HOLD_MS, 700);
  assert.equal(SB_ATTR, 'data-sb');
  assert.equal(SB_ACTIVE, 'active');
});

test('滚动一拍 → 挂 data-sb="active"，停手后自动摘掉', async () => {
  const fader = createScrollFader(20);
  const el = fakeTarget();
  fader.pulse(el);
  assert.equal(el.attrs.get(SB_ATTR), SB_ACTIVE);
  assert.equal(fader.pending, 1);

  await wait(60);
  assert.equal(el.attrs.has(SB_ATTR), false, '停手后标记必须摘掉，否则滚动条常显');
  assert.equal(fader.pending, 0);
});

test('连续滚动只续时、不提前熄灭（计时器按容器合并成一份）', async () => {
  const fader = createScrollFader(50);
  const el = fakeTarget();
  fader.pulse(el);
  await wait(30);
  fader.pulse(el); // 第二次「滚动」发生在第一次到点之前
  assert.equal(fader.pending, 1, '同一个容器不该堆两个计时器');

  await wait(30); // 距首次 60ms，距第二次 30ms —— 仍在窗内
  assert.equal(el.attrs.get(SB_ATTR), SB_ACTIVE);

  await wait(40); // 距第二次 70ms > 50ms
  assert.equal(el.attrs.has(SB_ATTR), false);
  assert.equal(fader.pending, 0);
});

test('多个容器各滚各的：互不干扰、各自到点熄灭', async () => {
  const fader = createScrollFader(40);
  const a = fakeTarget();
  const b = fakeTarget();
  fader.pulse(a);
  await wait(25);
  fader.pulse(b);
  await wait(30); // a 已超时、b 还没
  assert.equal(a.attrs.has(SB_ATTR), false);
  assert.equal(b.attrs.get(SB_ATTR), SB_ACTIVE);
  await wait(30);
  assert.equal(b.attrs.has(SB_ATTR), false);
  assert.equal(fader.pending, 0);
});

test('clear() 立即摘掉所有标记并清空计时器（卸载不留脏属性）', async () => {
  const fader = createScrollFader(1000);
  const a = fakeTarget();
  const b = fakeTarget();
  fader.pulse(a);
  fader.pulse(b);
  assert.equal(fader.pending, 2);

  fader.clear();
  assert.equal(a.attrs.has(SB_ATTR), false);
  assert.equal(b.attrs.has(SB_ATTR), false);
  assert.equal(fader.pending, 0);

  await wait(20); // 计时器已清：不会有迟到的熄灯回调把新状态又抹一次
  assert.equal(fader.pending, 0);
});
