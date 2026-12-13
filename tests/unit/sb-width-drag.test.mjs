// 侧栏三段拖拽手感的单测（#34 对齐 nx-kv width-drag 口径）：
// 阈值（下限 / 吸附带 / 展开线 / 隐藏线）与迟滞是手感契约，钉成会红的断言。
import assert from 'node:assert/strict';
import { test } from 'node:test';

const {
  SB_MIN_PX, SB_DETENT_PX, SB_REOPEN_PX, SB_HIDE_PX,
  startSbWidthDrag, stepSbWidthDrag,
} = await import('../../src/web/frontend/components/appSidebar/sbWidthDrag.ts');

/** 从展开态（起拖宽 basePx）造一个会话，走一步。 */
const stepFrom = (basePx, x, startX = basePx) => {
  const s0 = startSbWidthDrag('expanded', basePx);
  return stepSbWidthDrag(s0, startX, x);
};

test('常量与 nx-kv 同值：下限 200 / 吸附带 34 / 展开线 120 / 隐藏线 24', () => {
  assert.equal(SB_MIN_PX, 200);
  assert.equal(SB_DETENT_PX, 34);
  assert.equal(SB_REOPEN_PX, 120);
  assert.equal(SB_HIDE_PX, 24);
});

test('展开态：下限之上跟手（free），目标宽 = basePx + 位移', () => {
  const s = stepFrom(264, 314); // 右移 50
  assert.equal(s.state.mode, 'expanded');
  assert.equal(s.phase, 'free');
  assert.equal(s.width, 314);
});

test('展开态：下限按起拖实际宽缩放——窄窗口（150px 起拖）右移不误触收起', () => {
  const s = stepFrom(150, 154);
  assert.equal(s.state.mode, 'expanded');
  assert.equal(s.phase, 'free');
  assert.equal(s.width, 154);
  assert.equal(s.state.floor, 150); // 下限 = 起拖实际宽
});

test('展开态：吸附带（floor-34 ~ floor）锁死下限，模式不变', () => {
  const s = stepFrom(264, 180); // 目标 180 ∈ [166, 200)
  assert.equal(s.state.mode, 'expanded');
  assert.equal(s.phase, 'detent');
  assert.equal(s.width, 200); // 锁死下限
});

test('展开态：越过吸附带实时切轨（collapse，不改宽）', () => {
  const s = stepFrom(264, 100); // 目标 100 < 166
  assert.equal(s.state.mode, 'collapsed');
  assert.equal(s.phase, 'collapse');
  assert.equal(s.width, null);
});

test('展开态：压过屏左 24px 直达隐藏', () => {
  const s = stepFrom(264, 10);
  assert.equal(s.state.mode, 'hidden');
  assert.equal(s.phase, 'hide');
});

test('迟滞死区：切轨后必须拖回下限才回展开（166~200 之间不弹回）', () => {
  const s0 = startSbWidthDrag('expanded', 264);
  const s1 = stepSbWidthDrag(s0, 264, 100); // 切轨
  assert.equal(s1.state.mode, 'collapsed');
  const s2 = stepSbWidthDrag(s1.state, 264, 180); // 拖回吸附带内：仍收着
  assert.equal(s2.state.mode, 'collapsed');
  assert.equal(s2.phase, 'collapse');
  const s3 = stepSbWidthDrag(s1.state, 264, 210); // 回到下限之上：展开
  assert.equal(s3.state.mode, 'expanded');
  assert.equal(s3.phase, 'free');
  assert.equal(s3.width, 210);
});

test('轨态起手：右拖过 120 实时展开，宽度取 max(200, target)', () => {
  const r0 = startSbWidthDrag('rail', 52);
  const hold = stepSbWidthDrag(r0, 52, 100); // 未过线：停在轨
  assert.equal(hold.state.mode, 'collapsed');
  assert.equal(hold.phase, 'hold');
  const open = stepSbWidthDrag(r0, 52, 180); // 过线：展开，宽度取 max(200, 180) = 200
  assert.equal(open.state.mode, 'expanded');
  assert.equal(open.phase, 'reopen');
  assert.equal(open.width, 200);
  const open2 = stepSbWidthDrag(r0, 52, 260); // 目标已过下限：跟手
  assert.equal(open2.width, 260);
});

test('轨态起手：左拖过 24 完全隐藏', () => {
  const r0 = startSbWidthDrag('rail', 52);
  const s = stepSbWidthDrag(r0, 52, 10);
  assert.equal(s.state.mode, 'hidden');
  assert.equal(s.phase, 'hide');
});
