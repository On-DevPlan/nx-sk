// 任务 #148：字段 Peek 子页的 URL 深链路由（所有有 Peek 子页的 8 类字段）。
//
// 真机验证：
//   · 点击入口 → 地址栏出现 `?entry=<id>&peek=<字段 key>`；
//   · 刷新（page.reload）→ 同一个字段的 Peek 子页自动重开（不再刷新即丢）；
//   · 关闭（Esc）→ 地址栏去掉 peek 参数；
//   · 非法 / 陈旧 peek 参数（字段不存在）→ 自动清掉；
//   · 新标签页菜单链接带 peek 参数；
//   · dbdesign 检查器窄容器下不向右侧溢出（右缘始终在 Peek 视口内）。
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { freePort } from './helpers.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const BIN = join(ROOT, 'bin', 'nx-sk.mjs');
const CHROME = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe'].find((p) => existsSync(p));
const skip = !CHROME ? '本机没有 Chrome（用 NX_SK_CHROME 指定）' : false;

async function waitUp(base) {
  for (let i = 0; i < 160; i += 1) {
    try { const r = await fetch(`${base}/api/bootstrap`); if (r.ok) return; } catch { /* up soon */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`服务没起来: ${base}`);
}

const DBDESIGN_DOC = {
  v: 1,
  schema: 'nx-sk/dbdesign@1',
  dialect: 'postgresql',
  tables: [{
    id: 't1', name: 'users', x: 40, y: 40,
    columns: [
      { id: 't1.c1', name: 'id', type: 'bigserial', pk: true },
      { id: 't1.c2', name: 'email', type: 'varchar(255)', nullable: false },
    ],
  }],
  notes: [{
    id: 'n1', text: '邮箱要建唯一索引（一条很长很长很长很长很长很长很长很长很长很长很长很长很长很长很长很长很长很长很长很长很长很长很长很长的评论，用来验证换行不会被右侧截断）',
    at: '2026-12-22T00:00:00.000Z',
  }],
  aiNotes: [],
};

test('web Peek 深链：点击写 URL、刷新直达、关闭清参数（8 类 Peek 字段）', { skip, timeout: 240_000 }, async () => {
  const { chromium } = await import('playwright-core');
  const home = await mkdtemp(join(tmpdir(), 'nx-sk-peek-route-'));
  const port = await freePort();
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
      method, headers: body ? { 'content-type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined,
    }).then(async (r) => { const j = await r.json(); if (!j.ok) throw new Error(`${method} ${path}: ${j.error}`); return j.data; });

    const created = await api('/api/entries', 'POST', { title: 'Peek 深链用例', desc: '8 类 Peek 字段路由回归' });
    const id = created.id;
    await api(`/api/entries/${id}/blocks`, 'POST', { name: '快捷键', type: 'shortcut' });
    await api(`/api/entries/${id}/blocks`, 'POST', { name: '对齐确认', type: 'grill' });
    await api(`/api/entries/${id}/blocks`, 'POST', { name: '快速响应', type: 'quick' });
    await api(`/api/entries/${id}/blocks`, 'POST', { name: '回答', type: 'artifact' });
    await api(`/api/entries/${id}/blocks`, 'POST', { name: '数据库设计', type: 'dbdesign' });
    await api(`/api/entries/${id}/blocks`, 'POST', { name: '卡片', type: 'visualize' });
    // 值单独 PATCH（按字段名称）：artifact 要有内容才露摘要卡；dbdesign 预置一份设计（避免空画布打开即写脏草稿）；visualize 同理要有片段才露摘要卡。
    await api(`/api/entries/${id}`, 'PATCH', { set: {
      '回答': { v: 1, title: '回答摘要', summary: '一段摘要', fields: [{ id: 'b1', type: 'text', text: '内容' }] },
      '数据库设计': DBDESIGN_DOC,
      '卡片': { v: 1, schema: 'nx-sk/visualize@1', title: '卡片摘要', html: '<div>hi</div>' },
    } });
    const dump = await api(`/api/entries/${id}`);
    const keyOf = (label) => dump.structure.find((n) => n.label === label)?.key;
    const sourceKey = dump.structure.find((n) => n.type === 'source' || n.label === '原始资料')?.key;
    const cases = [
      { type: 'source', key: sourceKey, openBtn: () => {}, peekSel: '.source-drawer' },
      { type: 'shortcut', key: keyOf('快捷键'), openBtn: '.shortcut-strip-main', peekSel: '.shortcut-panel' },
      { type: 'grill', key: keyOf('对齐确认'), openBtn: '.grill-chip', peekSel: '.grill-panel' },
      { type: 'quick', key: keyOf('快速响应'), openBtn: '.quick-chip', peekSel: '.quick-peek' },
      { type: 'artifact', key: keyOf('回答'), openBtn: '.art-chip', peekSel: '.art-peek' },
      { type: 'dbdesign', key: keyOf('数据库设计'), openBtn: '.dbd-chip', peekSel: '.dbd-peek' },
      { type: 'visualize', key: keyOf('卡片'), openBtn: '.viz-chip', peekSel: '.viz-peek' },
    ];
    for (const c of cases) assert.ok(c.key, `${c.type} 字段 key 没找到`);

    browser = await chromium.launch({ executablePath: CHROME, headless: true });
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto(`${base}/#/entries?entry=${id}`, { waitUntil: 'networkidle' });
    await page.locator('.blk').first().waitFor({ timeout: 20_000 });

    for (const c of cases) {
      if (c.type === 'source') {
        // 用户评审 N03：空 source 折叠成一行，点「写入」展开后才露出「打开资料袋」。
        await page.locator('.source-collapsed-write').first().click();
        await page.getByRole('button', { name: /打开资料袋/ }).click();
      } else await page.locator(c.openBtn).first().click();
      await page.locator(c.peekSel).waitFor({ timeout: 15_000 });
      const openedHash = await page.evaluate(() => location.hash);
      assert.ok(openedHash.includes(`entry=${id}`), `${c.type} 打开后地址丢了 entry：${openedHash}`);
      assert.ok(openedHash.includes(`peek=${encodeURIComponent(c.key)}`), `${c.type} 打开后地址缺 peek=${c.key}：${openedHash}`);

      // 刷新：URL 不变，对应字段的 Peek 子页直接重开。
      await page.reload({ waitUntil: 'networkidle' });
      await page.locator(c.peekSel).waitFor({ timeout: 20_000 });
      const reloadedHash = await page.evaluate(() => location.hash);
      assert.equal(reloadedHash, openedHash, `${c.type} 刷新后地址应保持不变`);

      // 关闭：地址去掉 peek 参数。
      await page.keyboard.press('Escape');
      await page.locator(c.peekSel).waitFor({ state: 'detached', timeout: 10_000 });
      await page.waitForTimeout(120);
      const closedHash = await page.evaluate(() => location.hash);
      assert.equal(closedHash.includes('peek='), false, `${c.type} 关闭后地址应去掉 peek：${closedHash}`);
    }

    // 陈旧 / 非法 peek 参数：加载后被校验清掉，不打开任何 Peek 子页。
    await page.goto(`${base}/#/entries?entry=${id}&peek=no_such_field`, { waitUntil: 'networkidle' });
    await page.locator('.blk').first().waitFor({ timeout: 20_000 });
    await page.waitForTimeout(500);
    const badHash = await page.evaluate(() => location.hash);
    assert.equal(badHash.includes('peek='), false, `非法 peek 参数应被清掉：${badHash}`);
    assert.equal(await page.locator('.nx-flexpeek').count(), 0, '非法 peek 不该打开 Peek 子页');

    // 直接打开深链（新标签页 / 书签方式）：对应字段 Peek 子页直接出现。
    const shortcutKey = keyOf('快捷键');
    await page.goto(`${base}/#/entries?entry=${id}&peek=${encodeURIComponent(shortcutKey)}`, { waitUntil: 'networkidle' });
    await page.locator('.shortcut-panel').waitFor({ timeout: 20_000 });

    // 「打开方式」菜单（功能栏当前形态图标 + 小三角）里的「新标签页」也应带 peek 深链（打开同一字段的 Peek 子页）。
    await page.locator('.peek-mode-trigger').click();
    const href = await page.getByRole('menuitem', { name: '新标签页' }).getAttribute('href');
    assert.ok(href && href.includes(`peek=${encodeURIComponent(shortcutKey)}`), `新标签页链接应带 peek：${href}`);

    // dbdesign 检查器：右侧不溢出视口；窄容器（side 分栏被拖窄）也不把检查器甩出右侧裁掉。
    // 第一次 Esc 只关「更多打开方式」菜单，第二次才关 Peek 子页。
    await page.keyboard.press('Escape');
    await page.waitForTimeout(120);
    await page.keyboard.press('Escape');
    await page.locator('.shortcut-panel').waitFor({ state: 'detached', timeout: 5000 });
    const dbdKey = keyOf('数据库设计');
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`${base}/#/entries?entry=${id}&peek=${encodeURIComponent(dbdKey)}`, { waitUntil: 'networkidle' });
    await page.locator('.dbd-peek').waitFor({ timeout: 20_000 });
    const fit = await page.evaluate(() => {
      const rect = (s) => { const el = document.querySelector(s); if (!el) return null; const r = el.getBoundingClientRect(); return { left: r.left, right: r.right, width: r.width }; };
      return {
        innerW: window.innerWidth,
        docW: document.documentElement.scrollWidth,
        peek: rect('.dbd-peek'), head: rect('.peek-head'), close: (() => {
          const b = document.querySelector('.dbd-peek .peek-head .peek-close');
          if (!b) return { right: NaN, left: NaN };
          const r = b.getBoundingClientRect();
          return { right: r.right, left: r.left };
        })(),
        insp: rect('.dbd-inspector'), note: rect('.dbd-note'),
        inspOverflowX: getComputedStyle(document.querySelector('.dbd-inspector')).overflowX,
      };
    });
    assert.ok(fit.docW <= fit.innerW + 1, `页面出现横向溢出：${fit.docW} > ${fit.innerW}`);
    assert.ok(fit.peek.right <= fit.innerW + 1, `Peek 右缘超出视口：${fit.peek.right} > ${fit.innerW}`);
    assert.ok(fit.close.right <= fit.innerW, `关闭按钮被挤出右侧：${fit.close.right} > ${fit.innerW}`);
    assert.ok(fit.insp.right <= fit.innerW + 1, `检查器右缘超出视口：${fit.insp.right} > ${fit.innerW}`);
    assert.ok(fit.insp.left >= 0 && fit.insp.width > 0, '检查器应有可见宽度');
    if (fit.note) assert.ok(fit.note.right <= fit.insp.right + 1, `评论卡片超出检查器右缘：${fit.note.right} > ${fit.insp.right}`);

    assert.deepEqual(errors, [], `浏览器报错：${errors.join(' | ')}`);
  } catch (e) {
    throw new Error(`${e?.message || e}\n服务端日志:\n${log.join('')}`);
  } finally {
    if (browser) await browser.close();
    child.kill();
  }
});
