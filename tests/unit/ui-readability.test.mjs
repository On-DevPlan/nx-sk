// 任务 #99：浅色字不许再当正文 / 说明用。
//
// 背景：面板里曾有一层 10–12px 的「解释 / 备注」小字，颜色是 --soft-2（#eeeceb）或
// 旧的 --mid（#7d7a75）。前者在白底上对比度 1.2:1（等于隐形），后者只有 4.3:1——
// 用户原话是「浅色字又不会看，还会导致看得很累」。
//
// 这里把口径钉成三条可机检的规则：
//   ① --mid（次级字色）在白底 / 软底 / 悬浮底上都要 ≥ 4.5:1（AA 正文对比度）；
//   ② 文字颜色不许再用分隔线 / 底色 token（--soft-2 / --line / --hover）；
//   ③ 解释性文字有统一出口：ui 的 InfoDot（悬浮看全文），不许再写回常驻小字
//      （设置页更严：解释一律不放——任务 #46 精简口径）。
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const FE = join(ROOT, 'src/web/frontend');
const read = (p) => readFileSync(p, 'utf8');

const lum = (hex) => {
  const c = hex.replace('#', '');
  const v = [0, 2, 4].map((i) => parseInt(c.slice(i, i + 2), 16) / 255)
    .map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
};
const contrast = (a, b) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

function cssFiles() {
  const dir = join(FE, 'styles');
  const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => {
    const p = join(d, e.name);
    return e.isDirectory() ? walk(p) : p;
  });
  return [join(FE, 'styles.css'), ...walk(dir).filter((p) => p.endsWith('.css'))]
    .filter((p) => !p.endsWith('library.css')); // 快捷键库是独立设计系统（含全屏深色画布），不套面板口径
}

/** token 定义已拆进 styles/tokens/ 目录（任务 #35），拼接全部文件按单文件解析。 */
function tokenCss() {
  const dir = join(FE, 'styles', 'tokens');
  return readdirSync(dir).filter((f) => f.endsWith('.css')).map((f) => read(join(dir, f))).join('\n');
}

function token(css, name) {
  const m = new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6})`).exec(css);
  assert.ok(m, `tokens 里找不到 --${name}`);
  return m[1];
}

test('次级字色 --mid 在三种底色上都达到 AA 正文对比度（≥ 4.5:1）', () => {
  const tokens = tokenCss();
  const mid = token(tokens, 'mid');
  // 侧栏有自己的悬浮 / 选中底色（任务 #35），行内的计数 / 图标也是 --mid，一并钉进口径
  // #60 增 --sb-selected-leaf（子条目行选中浅灰），同样过 AA。
  const bgs = ['paper', 'soft', 'hover', 'sb-bg', 'sb-hover', 'sb-selected', 'sb-selected-leaf'];
  for (const bg of bgs) {
    const ratio = contrast(mid, token(tokens, bg));
    assert.ok(ratio >= 4.5, `--mid ${mid} 在 --${bg} 上只有 ${ratio.toFixed(2)}:1，低于 4.5:1`);
  }
});

test('文字颜色不再借用分隔线 / 底色 token', () => {
  // 只认「color:」，不认 border-color / background-color（(?<![-\w]) 挡住前缀）。
  const BAD = /(?<![-\w])color:\s*var\(--(soft-2|line|line-strong|hover|soft)\)/g;
  for (const p of cssFiles()) {
    const hits = [...read(p).matchAll(BAD)];
    assert.equal(hits.length, 0, `${p.replace(ROOT, '')} 拿底色/分隔线当字色：${hits.map((h) => h[0]).join(' / ')}`);
  }
});

test('解释性文字有统一出口：InfoDot 存在；设置页连悬浮解释也不放（任务 #46 精简口径）', () => {
  const ui = read(join(FE, 'components/ui/index.tsx'));
  assert.match(ui, /export function InfoDot/, 'ui 里缺 InfoDot（解释性文字的悬浮出口）');
  const settings = read(join(FE, 'pages/settings/index.tsx'));
  // 任务 #46：设置页用语精简——标签自明，解释一律不放（InfoDot 也不用）。
  assert.doesNotMatch(settings, /<InfoDot/, '设置页出现了 InfoDot：解释要整体拿掉，不是收进悬浮');
  // 设置页允许保留的 .desc 只有「动态状态 / 警示」这一类（值是动态的，必须常驻可见）
  const desc = [...settings.matchAll(/<span className="desc"/g)];
  assert.ok(desc.length <= 3, `设置页还有 ${desc.length} 处常驻说明文字，应删或收进状态行`);
});

test('CSS 里定义了 .info-dot 的可读样式（不是隐形圆点）', () => {
  const css = read(join(FE, 'styles/global.css'));
  const block = /\.info-dot\s*\{[^}]*\}/.exec(css);
  assert.ok(block, 'global.css 缺 .info-dot');
  assert.match(block[0], /color:\s*var\(--mid\)/, '.info-dot 的字色必须是可读的 --mid');
  assert.match(block[0], /cursor:\s*help/, '.info-dot 要提示「可悬浮」');
});
