// visualize（可视化卡片）真机回归。
//
// 覆盖：空态 → 载入示例 → 沙箱里脚本真的执行 → 卡片够不到宿主 → 尺寸回传 → 保存落盘 →
// 刷新后仍在 → Peek 深链 → 删除归档。
//
// 这条测试守的是本字段**唯一没有先例**的地方：仓库此前没有任何「执行模型生成的代码」的
// 路径，所以必须钉住三件事：
//   ① 片段里的脚本在沙箱 iframe 里真的跑了（滑块能改数值）；
//   ② 沙箱是 opaque origin：卡片读不到宿主页面（window.parent.document 抛错）；
//   ③ 卡片的高度由卡片自己上报（宿主据此撑开 iframe，不出现内层滚动条）。
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const BIN = join(ROOT, 'bin', 'nx-sk.mjs');
const CHROME = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe']
  .find((p) => existsSync(p));
const skip = !CHROME ? '本机没有 Chrome（用 NX_SK_CHROME 指定）' : false;

async function waitUp(base) {
  for (let i = 0; i < 160; i += 1) {
    try { const r = await fetch(`${base}/api/bootstrap`); if (r.ok) return; } catch { /* up soon */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`服务没起来: ${base}`);
}

test('web visualize：卡片在沙箱里跑、够不到宿主、尺寸回传并能落盘', { skip, timeout: 240_000 }, async () => {
  const { chromium } = await import('playwright-core');
  const home = await mkdtemp(join(tmpdir(), 'nx-sk-visualize-'));
  const port = 8210 + Math.floor(Math.random() * 19);
  const base = `http://127.0.0.1:${port}`;
  const env = { ...process.env, NX_SK_HOME: home, NX_SK_STORE_DB: join(home, 'nxsk.db') };
  delete env.NX_SK_PASSPHRASE;
  const child = spawn(process.execPath, [BIN, 'serve', '--port', String(port), '--no-open'], { env, cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
  const log = [];
  child.stdout.on('data', (c) => log.push(String(c)));
  child.stderr.on('data', (c) => log.push(String(c)));
  let browser;
  try {
    await waitUp(base);
    const api = (path, method = 'GET', body) => fetch(`${base}${path}`, {
      method,
      headers: body ? { 'content-type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    }).then(async (r) => { const j = await r.json(); if (!j.ok) throw new Error(`${method} ${path}: ${j.error}`); return j.data; });

    const created = await api('/api/entries', 'POST', { title: 'Visualize 用例', 'view-mode': 'doc' });
    await api(`/api/entries/${created.id}/blocks`, 'POST', { name: 'visualize', type: 'visualize' });
    const K = (await api(`/api/entries/${created.id}`)).structure.find((n) => n.label === 'visualize')?.key;
    assert.ok(K, '没有建出 visualize 字段块');

    browser = await chromium.launch({ executablePath: CHROME, headless: true });
    const page = await browser.newPage({ viewport: { width: 1440, height: 950 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto(`${base}/#/entries?entry=${created.id}`, { waitUntil: 'networkidle' });

    // 空态 → 载入示例（写 draft 并打开 Peek）
    await page.locator('.viz-empty').waitFor({ timeout: 15_000 });
    await page.getByRole('button', { name: '载入示例卡片' }).click();
    await page.locator('.viz-peek').waitFor({ timeout: 15_000 });

    // 沙箱外壳：iframe 必须带 sandbox（不给 allow-same-origin）
    const sandboxAttr = await page.locator('.viz-frame').getAttribute('sandbox');
    assert.equal(sandboxAttr, 'allow-scripts', `iframe sandbox 不对：${sandboxAttr}`);

    const frame = page.frameLocator('.viz-frame');

    // ① 片段里的脚本真的执行了：示例卡片会自己把「轮数」渲染出来
    await frame.locator('#pkdemo-len').waitFor({ timeout: 15_000 });
    await frame.locator('#pkdemo-out').filter({ hasText: 'sha256' }).waitFor({ timeout: 15_000 });
    const initial = await frame.locator('#pkdemo-out').innerText();
    assert.match(initial, /sha256 x \d+/, `卡片脚本没跑：${initial}`);

    // 交互：改滑块 → 数值联动（证明事件与重算都在沙箱里）
    await frame.locator('#pkdemo-range').evaluate((el) => {
      el.value = '7';
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await page.waitForTimeout(150);
    const after = await frame.locator('#pkdemo-out').innerText();
    assert.match(after, /sha256 x 7/, `滑块联动没生效：${after}`);

    // ② 沙箱是 opaque origin：卡片读不到宿主页面
    const reachParent = await frame.locator('#pkdemo-len').evaluate(() => {
      try { return String(window.parent.document.title); } catch { return 'blocked'; }
    });
    assert.equal(reachParent, 'blocked', '卡片能读到宿主页面，沙箱隔离失效');

    // ③ 尺寸回传：宿主按卡片上报的高度撑开 iframe
    await page.waitForTimeout(300);
    const frameH = await page.locator('.viz-frame').evaluate((el) => el.getBoundingClientRect().height);
    assert.ok(frameH > 100, `iframe 高度没跟上卡片内容：${frameH}`);

    // ④ 图表：Chart.js 家族出 canvas；自绘家族出行；逐系列配色按 spec.colors 生效
    const chartFrame = page.frameLocator('.viz-frame');
    await chartFrame.locator('#pkdemo-chart canvas').waitFor({ timeout: 30_000 });
    const chartTitle = await chartFrame.locator('#pkdemo-chart .mm-chart-title').innerText();
    assert.match(chartTitle, /季度营收/, `图表标题没渲染：${chartTitle}`);
    const palette = await chartFrame.locator('#pkdemo-chart canvas').evaluate((canvas) => {
      const chart = window.Chart?.getChart(canvas);
      const dataset = chart?.data?.datasets?.[0];
      const root = document.documentElement;
      const probe = document.createElement('span');
      probe.style.color = 'var(--chart-2, #10b981)';
      root.appendChild(probe);
      const resolved = getComputedStyle(probe).color;
      probe.remove();
      return {
        label: dataset?.label ?? null,
        color: dataset?.backgroundColor ?? dataset?.borderColor ?? null,
        resolved,
      };
    });
    assert.equal(palette.label, '营收', `数据集名不对：${palette.label}`);
    assert.equal(palette.color, palette.resolved, `逐系列配色没生效：${palette.color} ≠ ${palette.resolved}`);
    const rankRows = await chartFrame.locator('#pkdemo-rank .mm-rank-row').count();
    assert.equal(rankRows, 3, `自绘家族行数不对：${rankRows}`);

    // 保存落盘：片段整份进字段值
    await page.keyboard.press('Escape');
    await page.locator('.viz-peek').waitFor({ state: 'detached', timeout: 5000 });
    await page.getByRole('button', { name: '保存', exact: true }).click();
    await page.waitForTimeout(900);
    const saved = await api(`/api/entries/${created.id}`);
    assert.ok(saved.values[K]?.html?.includes('pkdemo'), '卡片片段没有落盘');
    assert.equal(saved.values[K].title, '示例卡片：PKCE 校验强度');

    // 主页只露摘要卡；刷新后仍在，点开还能跑
    await page.reload({ waitUntil: 'networkidle' });
    await page.locator('.viz-chip').waitFor({ timeout: 15_000 });
    await page.locator('.viz-chip').click();
    await page.locator('.viz-peek').waitFor({ timeout: 10_000 });
    await page.frameLocator('.viz-frame').locator('#pkdemo-len').waitFor({ timeout: 15_000 });
    await page.frameLocator('.viz-frame').locator('#pkdemo-out').filter({ hasText: 'sha256' }).waitFor({ timeout: 15_000 });
    const reread = await page.frameLocator('.viz-frame').locator('#pkdemo-out').innerText();
    assert.match(reread, /sha256 x \d+/, `刷新后卡片没跑：${reread}`);

    // Peek 深链：地址栏带 peek=，刷新后自动重开
    assert.match(page.url(), /peek=/, `Peek 深链没写进地址栏：${page.url()}`);

    // 删除字段块 → 结构归档
    await api(`/api/entries/${created.id}/blocks/${K}`, 'DELETE');
    const afterDelete = await api(`/api/entries/${created.id}`);
    assert.equal(afterDelete.structure.some((n) => n.label === 'visualize'), false);
    assert.deepEqual(errors, [], `浏览器报错：${errors.join(' | ')}`);
  } catch (e) {
    throw new Error(`${e?.message || e}\n服务端日志:\n${log.join('')}`);
  } finally {
    if (browser) await browser.close();
    child.kill();
  }
});
