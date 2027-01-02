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
import { createServer as createHttpServer } from 'node:http';
import { createServer as createHttpsServer } from 'node:https';
import { existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { freePort } from './helpers.mjs';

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
    // 任务 #216：空态重字段先是一个按钮，点开才是控件本体。
    await page.locator('.doc-peek-btn').filter({ hasText: 'visualize' }).click();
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

// 任务 #165：visualize 卡片可以内嵌 https 网页（iframe）。
//
// 用本地自签证书的 https 站点与普通 http 站点做断言（零外部网络依赖）：
//   ① CSP 放行 frame-src https:，且沙箱 iframe 仍只有 sandbox="allow-scripts"；
//   ② 卡片里写 <iframe src="https://…"> 能真的加载出来，嵌入页脚本能跑；
//   ③ 嵌入页继承 opaque origin：读不到卡片与宿主页面、本地存储不可用；
//   ④ http: 的 iframe 被 CSP 拦下（http 服务器一个请求都收不到）；
//   ⑤ 只写一个无 class 的 iframe 的极简卡片不会被误报「空白」。
test('web visualize：卡片可嵌 https iframe，http 被 CSP 拦，嵌入页读不到宿主', { skip, timeout: 240_000 }, async () => {
  const { chromium } = await import('playwright-core');
  const certDir = join(ROOT, 'tests', 'fixtures', 'tls');
  const httpsHits = [];
  const embedHttps = createHttpsServer({
    key: readFileSync(join(certDir, 'localhost-key.pem')),
    cert: readFileSync(join(certDir, 'localhost-cert.pem')),
  }, (req, res) => {
    httpsHits.push(req.url);
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end('<!doctype html><meta charset="utf-8"><h1 id="embed-ok">embedded-over-https</h1><script>window.__embedRan = true;</script>');
  });
  const httpsPort = await freePort();
  await new Promise((resolve, reject) => { embedHttps.once('error', reject); embedHttps.listen(httpsPort, '127.0.0.1', resolve); });
  const httpHits = [];
  const embedHttp = createHttpServer((req, res) => {
    httpHits.push(req.url);
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end('<!doctype html><h1 id="embed-http">should-not-load</h1>');
  });
  const httpPort = await freePort();
  await new Promise((resolve, reject) => { embedHttp.once('error', reject); embedHttp.listen(httpPort, '127.0.0.1', resolve); });

  const home = await mkdtemp(join(tmpdir(), 'nx-sk-visualize-embed-'));
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const env = { ...process.env, NX_SK_HOME: home, NX_SK_STORE_DB: join(home, 'nxsk.db') };
  delete env.NX_SK_PASSPHRASE;
  const child = spawn(process.execPath, [BIN, 'serve', '--port', String(port), '--no-open'], { env, cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
  const log = [];
  child.stdout.on('data', (c) => log.push(String(c)));
  child.stderr.on('data', (c) => log.push(String(c)));
  let browser;
  let context;
  try {
    await waitUp(base);
    const api = (path, method = 'GET', body) => fetch(`${base}${path}`, {
      method,
      headers: body ? { 'content-type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    }).then(async (r) => { const j = await r.json(); if (!j.ok) throw new Error(`${method} ${path}: ${j.error}`); return j.data; });

    const created = await api('/api/entries', 'POST', { title: 'Visualize 嵌网页用例', 'view-mode': 'doc' });
    await api(`/api/entries/${created.id}/blocks`, 'POST', { name: '嵌入页', type: 'visualize' });
    const key = (await api(`/api/entries/${created.id}`)).structure.find((n) => n.label === '嵌入页')?.key;
    assert.ok(key, '没有建出 visualize 字段块');
    // 极简卡片：只有一个无 class 的 https iframe（顺带验证不会被判成「空白」）+ 一个被拦的 http iframe。
    const html = [
      `<iframe id="em-https" src="https://127.0.0.1:${httpsPort}/embed" width="100%" height="120"></iframe>`,
      `<iframe id="em-http" src="http://127.0.0.1:${httpPort}/embed" width="100%" height="80"></iframe>`,
    ].join('\n');
    await api(`/api/entries/${created.id}`, 'PATCH', { set: { '嵌入页': { v: 1, schema: 'nx-sk/visualize@1', title: '嵌 http 的 iframe', summary: '嵌 https 网页', html } } });

    browser = await chromium.launch({ executablePath: CHROME, headless: true });
    context = await browser.newContext({ viewport: { width: 1440, height: 950 }, ignoreHTTPSErrors: true });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto(`${base}/#/entries?entry=${created.id}`, { waitUntil: 'networkidle' });
    await page.locator('.viz-chip').waitFor({ timeout: 15_000 });
    await page.locator('.viz-chip').click();
    await page.locator('.viz-peek').waitFor({ timeout: 15_000 });

    // ① 外层沙箱仍是 opaque origin（只给 allow-scripts）；CSP 放行 https iframe。
    assert.equal(await page.locator('.viz-frame').getAttribute('sandbox'), 'allow-scripts');
    const frameHandle = await page.locator('.viz-frame').elementHandle();
    const cardFrame = await frameHandle.contentFrame();
    const csp = await cardFrame.evaluate(() => document.querySelector('meta[http-equiv="Content-Security-Policy"]')?.getAttribute('content') || '');
    assert.ok(csp.includes('frame-src https:'), `CSP 没放行 https iframe：${csp}`);
    assert.ok(csp.includes("connect-src 'none'"), `connect-src 应保持收紧：${csp}`);

    // ② https 嵌入页真的加载并执行脚本。
    const embedded = page.frameLocator('.viz-frame').frameLocator('#em-https');
    await embedded.locator('#embed-ok').waitFor({ timeout: 20_000 });
    assert.ok(httpsHits.includes('/embed'), `https 嵌入站没收到请求：${JSON.stringify(httpsHits)}`);
    const embeddedInfo = await embedded.locator('body').evaluate(() => ({
      ran: window.__embedRan === true,
      origin: window.origin,
      topDoc: (() => { try { return String(window.top.document.title); } catch { return 'blocked'; } })(),
      parentDoc: (() => { try { return String(window.parent.document.title); } catch { return 'blocked'; } })(),
      storage: (() => { try { window.localStorage.setItem('x', '1'); return 'writable'; } catch { return 'blocked'; } })(),
    }));
    assert.equal(embeddedInfo.ran, true, 'https 嵌入页脚本没跑');
    assert.notEqual(embeddedInfo.origin, base, '嵌入页不应与宿主同源');
    assert.equal(embeddedInfo.topDoc, 'blocked', '嵌入页能读到宿主页面');
    assert.equal(embeddedInfo.parentDoc, 'blocked', '嵌入页能读到卡片页面');
    assert.equal(embeddedInfo.storage, 'blocked', `嵌入页的 localStorage 不该可用：${embeddedInfo.storage}`);

    // ④ http iframe 被 CSP 拦下：服务器收不到请求，控制台有 frame-src 的 CSP 拦截记录。
    await page.waitForTimeout(600);
    assert.deepEqual(httpHits, [], `http iframe 不该被加载：${JSON.stringify(httpHits)}`);
    const isHttpBlock = (e) => e.includes(`http://127.0.0.1:${httpPort}`) && /frame-src https:/.test(e);
    assert.ok(errors.some(isHttpBlock), `没有 CSP 拦截记录：${errors.join(' | ')}`);

    // ⑤ 只有 iframe 的极简卡片不算空白。
    const status = await page.locator('.viz-status').first().innerText();
    assert.ok(!status.includes('空白'), `纯 iframe 卡片被误判为空白：${status}`);

    // 除了预期中的 http 一条 CSP 报错，不应有别的浏览器报错。
    const unexpected = errors.filter((e) => !isHttpBlock(e));
    assert.deepEqual(unexpected, [], `浏览器报错：${unexpected.join(' | ')}`);
  } catch (e) {
    throw new Error(`${e?.message || e}\n服务端日志:\n${log.join('')}`);
  } finally {
    if (context) await context.close();
    if (browser) await browser.close();
    child.kill();
    embedHttps.close();
    embedHttp.close();
  }
});

// 任务 #166：卡片比 Peek 高时（例如内嵌一个高 https 网页 iframe）要能上下滚动。
//
// 卡片高度由卡片自己上报、外层 iframe 不再内层滚，所以超过 Peek 高度的部分此前会被
// `.viz-frame-wrap { overflow: hidden }` 裁掉、`.viz-peek-body` 又不能滚，滚轮滚不动。
// 断言：外壳高度不被压扁、Peek 体可滚且滚轮能滚到底（卡片底边进入可视区）、
// 嵌入页自己也能上下滚。
test('web visualize：卡片高于 Peek 时可上下滚动（嵌高 iframe 不裁底）', { skip, timeout: 240_000 }, async () => {
  const { chromium } = await import('playwright-core');
  const certDir = join(ROOT, 'tests', 'fixtures', 'tls');
  const embedHttps = createHttpsServer({
    key: readFileSync(join(certDir, 'localhost-key.pem')),
    cert: readFileSync(join(certDir, 'localhost-cert.pem')),
  }, (req, res) => {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end('<!doctype html><meta charset="utf-8"><style>body{margin:0}#tall-embed{height:2400px;background:linear-gradient(#fff,#9ab)}</style><div id="tall-embed">tall embedded page</div>');
  });
  const httpsPort = await freePort();
  await new Promise((resolve, reject) => { embedHttps.once('error', reject); embedHttps.listen(httpsPort, '127.0.0.1', resolve); });

  const home = await mkdtemp(join(tmpdir(), 'nx-sk-visualize-scroll-'));
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const env = { ...process.env, NX_SK_HOME: home, NX_SK_STORE_DB: join(home, 'nxsk.db') };
  delete env.NX_SK_PASSPHRASE;
  const child = spawn(process.execPath, [BIN, 'serve', '--port', String(port), '--no-open'], { env, cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
  const log = [];
  child.stdout.on('data', (c) => log.push(String(c)));
  child.stderr.on('data', (c) => log.push(String(c)));
  let browser;
  let context;
  try {
    await waitUp(base);
    const api = (path, method = 'GET', body) => fetch(`${base}${path}`, {
      method,
      headers: body ? { 'content-type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    }).then(async (r) => { const j = await r.json(); if (!j.ok) throw new Error(`${method} ${path}: ${j.error}`); return j.data; });

    const created = await api('/api/entries', 'POST', { title: 'Visualize 滚动用例', 'view-mode': 'doc' });
    await api(`/api/entries/${created.id}/blocks`, 'POST', { name: '高卡片', type: 'visualize' });
    const key = (await api(`/api/entries/${created.id}`)).structure.find((n) => n.label === '高卡片')?.key;
    assert.ok(key, '没有建出 visualize 字段块');
    const html = [
      '<div id="card-top" style="height:40px">卡片顶部</div>',
      `<iframe id="em-tall" src="https://127.0.0.1:${httpsPort}/tall" width="100%" height="1200" style="border:0"></iframe>`,
      '<div id="card-bottom" style="height:40px">卡片底部</div>',
    ].join('\n');
    await api(`/api/entries/${created.id}`, 'PATCH', { set: { '高卡片': { v: 1, schema: 'nx-sk/visualize@1', title: '高卡片', summary: '卡片高于 Peek', html } } });

    browser = await chromium.launch({ executablePath: CHROME, headless: true });
    context = await browser.newContext({ viewport: { width: 1440, height: 950 }, ignoreHTTPSErrors: true });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto(`${base}/#/entries?entry=${created.id}`, { waitUntil: 'networkidle' });
    await page.locator('.viz-chip').waitFor({ timeout: 15_000 });
    await page.locator('.viz-chip').click();
    await page.locator('.viz-peek').waitFor({ timeout: 15_000 });
    const embedded = page.frameLocator('.viz-frame').frameLocator('#em-tall');
    await embedded.locator('#tall-embed').waitFor({ timeout: 20_000 });
    await page.waitForTimeout(800);

    // ① 卡片 iframe 按内容撑高，外壳不被压扁；Peek 体接管滚动。
    const dims = await page.evaluate(() => {
      const frame = document.querySelector('.viz-frame');
      const wrap = document.querySelector('.viz-frame-wrap');
      const body = document.querySelector('.viz-peek-body');
      const fr = frame.getBoundingClientRect();
      const wr = wrap.getBoundingClientRect();
      return {
        frameH: fr.height,
        wrapH: wr.height,
        bodyClientH: body.clientHeight,
        bodyScrollH: body.scrollHeight,
        bodyOverflowY: getComputedStyle(body).overflowY,
      };
    });
    assert.ok(dims.frameH >= 1290, `卡片 iframe 没按内容撑高：${dims.frameH}`);
    assert.ok(dims.wrapH >= dims.frameH - 2, `卡片外壳被压扁裁底：wrap ${dims.wrapH} < frame ${dims.frameH}`);
    assert.ok(dims.bodyScrollH > dims.bodyClientH + 200, `Peek 体滚不动：scrollH ${dims.bodyScrollH} / clientH ${dims.bodyClientH}`);
    assert.equal(dims.bodyOverflowY, 'auto', `Peek 体 overflow-y 不对：${dims.bodyOverflowY}`);

    // ② 嵌入的 https 网页自己也能上下滚（滚轮落点在嵌入页上）。
    const frameBox = await page.locator('.viz-frame').boundingBox();
    await page.mouse.move(frameBox.x + frameBox.width / 2, frameBox.y + 200);
    await page.mouse.wheel(0, 400);
    await page.waitForTimeout(400);
    const innerTop = await embedded.locator('html').evaluate(() => document.scrollingElement.scrollTop);
    assert.ok(innerTop > 0, `嵌入页滚不动：scrollTop ${innerTop}`);

    // ③ 滚轮落在卡片自己的区域（#card-top 条）→ 外层 Peek 体跟着滚，能一直滚到底。
    await page.mouse.move(frameBox.x + frameBox.width / 2, frameBox.y + 25);
    await page.mouse.wheel(0, 600);
    await page.waitForTimeout(400);
    const afterOne = await page.evaluate(() => document.querySelector('.viz-peek-body').scrollTop);
    assert.ok(afterOne > 0, `滚轮滚不动外层 Peek 体：scrollTop ${afterOne}`);
    for (let i = 0; i < 6; i += 1) {
      await page.mouse.wheel(0, 800);
      await page.waitForTimeout(120);
    }
    await page.waitForTimeout(300);
    const reachedBottom = await page.evaluate(() => {
      const body = document.querySelector('.viz-peek-body');
      const frame = document.querySelector('.viz-frame');
      const br = body.getBoundingClientRect();
      const fr = frame.getBoundingClientRect();
      return {
        atBottom: Math.abs(body.scrollTop + body.clientHeight - body.scrollHeight) <= 2,
        frameBottomInView: fr.bottom <= br.bottom + 2 && fr.bottom > br.top,
        frameBottom: fr.bottom,
        bodyBottom: br.bottom,
      };
    });
    assert.ok(reachedBottom.atBottom, `没滚到底：${JSON.stringify(reachedBottom)}`);
    assert.ok(reachedBottom.frameBottomInView, `卡片底边仍在可视区外：${JSON.stringify(reachedBottom)}`);

    assert.deepEqual(errors, [], `浏览器报错：${errors.join(' | ')}`);
  } catch (e) {
    throw new Error(`${e?.message || e}\n服务端日志:\n${log.join('')}`);
  } finally {
    if (context) await context.close();
    if (browser) await browser.close();
    child.kill();
    embedHttps.close();
  }
});
