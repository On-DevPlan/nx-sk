// 任务 #114：source 命令条目的完整链路（主视图输入 → 入袋 → 领取并执行 → 回写状态）。
//
// 钉四件事（协调者确认的口径）：
//   1. 主视图头部有命令输入条，输入即入袋（不调 LLM、不自动执行），状态待领取；
//   2. 白名单命令「领取并执行」真跑：字段确实被建出来，结果写回该条，原文不改；
//   3. 白名单外命令被拒：不执行，result 写原因、状态失败，原文一字不改；
//   4. 人工标记兜底：外部 AI 跑完后能回来把状态勾掉（改状态不改原文）。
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

function chromePath() {
  const fromEnv = process.env.NX_SK_CHROME;
  if (fromEnv && existsSync(fromEnv)) return fromEnv;
  const cands = process.platform === 'win32'
    ? ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe']
    : ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'];
  return cands.find((p) => existsSync(p)) || null;
}

async function havePlaywright() {
  try { await import('playwright-core'); return true; } catch { return false; }
}

function startServer(port, home) {
  const env = { ...process.env, NX_SK_HOME: home, NX_SK_STORE_DB: join(home, 'nxsk.db') };
  delete env.NX_SK_PASSPHRASE;
  const child = spawn(process.execPath, [BIN, 'serve', '--port', String(port), '--no-open'], {
    env, cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'],
  });
  const log = [];
  child.stdout.on('data', (c) => log.push(String(c)));
  child.stderr.on('data', (c) => log.push(String(c)));
  return { child, log };
}

async function waitUp(base, tries = 200) {
  for (let i = 0; i < tries; i += 1) {
    try { const r = await fetch(`${base}/api/bootstrap`); if (r.ok) return; } catch { /* 还没起来 */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`服务没起来: ${base}`);
}

/** 读该条目的 source 字段 items（测试断言用）。 */
async function readSource(base, id) {
  const got = await (await fetch(`${base}/api/entries/${encodeURIComponent(id)}`)).json();
  const def = (got.data.entryFields || []).find((f) => f.type === 'source');
  assert.ok(def, '条目应自带 source 字段');
  return { key: def.key, items: got.data.values[def.key] || [], entry: got.data };
}

const noPlaywright = !(await havePlaywright());
const skip = noPlaywright ? 'playwright-core 未安装' : (chromePath() ? false : '本机没有 Chrome');

test('source 命令：主视图输入入袋 → 白名单真执行 → 白名单外被拒 → 人工标记', { skip, timeout: 240_000 }, async () => {
  const { chromium } = await import('playwright-core');
  const home = await mkdtemp(join(tmpdir(), 'nx-sk-cmd-'));
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const { child, log } = startServer(port, home);
  let browser;
  try {
    await waitUp(base);
    const created = await fetch(`${base}/api/entries`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ title: '命令条目测试', desc: '用 source 命令搭字段' }),
    }).then((r) => r.json());
    assert.equal(created.ok, true, JSON.stringify(created));
    const id = created.data.id;

    browser = await chromium.launch({ executablePath: chromePath(), headless: true });
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto(`${base}/#/entries?entry=${encodeURIComponent(id)}`, { waitUntil: 'networkidle' });

    // ① source 字段的第一层就是输入框；输入一条白名单命令 → 入袋（待领取）。
    // 任务 #178：空 source 也始终展开成输入框，不用先点「写入」。
    const bar = page.locator('.src-composer-input');
    await bar.waitFor({ timeout: 15_000 });
    const cmd = `entry add-field ${id} --name 项目名称 --type text`;
    await bar.fill(cmd);
    await bar.press('Enter');
    await page.waitForFunction(() => document.querySelector('.src-composer-pending')?.textContent?.includes('1'), null, { timeout: 10_000 });
    let src = await readSource(base, id);
    assert.equal(src.items.length, 1);
    assert.equal(src.items[0].kind, 'task', '任务 #192：入袋即任务（kind: task）');
    assert.equal(src.items[0].text, `nx-sk ${cmd}`, '原文入袋（补 nx-sk 前缀）');
    assert.equal(src.items[0].status, 'pending', '入袋不自动执行');
    assert.ok(src.items[0].ackAt, '入袋要记回执时间（ack）');
    const cmdId = src.items[0].id;

    // ①b 入袋回执（ack）：输入框下方短暂显示「已入袋 · 待领取 · 资料 id」。
    const ackLine = page.locator('.src-composer-ack');
    await ackLine.waitFor({ timeout: 10_000 });
    assert.match(await ackLine.innerText(), /已入袋/);
    assert.ok((await ackLine.innerText()).includes(cmdId), '回执要带资料 id（回写时定位用）');

    // ② 打开资料袋，选中这条命令 → 「领取并执行」→ 字段真的建出来。
    await page.locator('.source-strip').click();
    await page.locator('.cmd-panel').waitFor({ timeout: 10_000 });

    // ②-0 任务 #121：右侧正文有主次——状态只在命令面板出现一次、原文只渲染一次、
    //      说明句收进 InfoDot，命令原文用主信息字号（≥13px）。
    assert.equal(await page.locator('.source-view-head .cmd-status').count(), 0, '右侧标题行不该重复状态标');
    assert.equal(await page.locator('.cmd-panel .cmd-status').count(), 1, '状态标在命令面板里只出现一次');
    // 任务 #192：任务正文按 markdown 渲染（md-preview），且只渲染一次（不再有第二份原文）。
    assert.equal(await page.locator('.source-view-body .cmd-panel-md.md-preview').count(), 1, '任务正文应按 markdown 渲染一次');
    assert.equal(await page.locator('.source-view-body pre').count(), 0, '不再有第二份原文 <pre>');
    assert.equal(await page.locator('.cmd-panel .info-dot').count(), 1, '说明句收进 InfoDot');
    assert.equal(await page.locator('.cmd-panel-note').count(), 0, '常驻的 10.5px 说明小字应退场');
    const cmdFont = await page.locator('.cmd-panel-md').evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
    assert.ok(cmdFont >= 13, `任务正文应是主信息（≥13px），实际 ${cmdFont}`);

    // ②-0b 任务 #163：人工标记图标按 lg（16px，与 viewBox 1:1）渲染，不再被 sm 档缩到 12px 发虚。
    const markIcons = await page.locator('.cmd-panel-marks .cmd-mark-btn svg').evaluateAll((els) => els.map((el) => {
      const r = el.getBoundingClientRect();
      return [r.width, r.height];
    }));
    assert.ok(markIcons.length >= 3, `人工标记按钮应有 3–4 个，实际 ${markIcons.length}`);
    for (const [w, h] of markIcons) {
      assert.equal(w, 16, `标记图标宽应是 16px（lg 1:1），实际 ${w}`);
      assert.equal(h, 16, `标记图标高应是 16px（lg 1:1），实际 ${h}`);
    }
    // 任务 #178：标记按钮带文字标签（不再是一排只有图标、语义难分的按钮）；编辑任务是独立的明确按钮。
    const markLabels = (await page.locator('.cmd-panel-marks .cmd-mark-btn').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim());
    assert.ok(markLabels.some((t) => t.includes('已执行')), `标记按钮应带「已执行」文字：${markLabels.join(' | ')}`);
    assert.ok(markLabels.some((t) => t.includes('执行失败')), `标记按钮应带「执行失败」文字：${markLabels.join(' | ')}`);
    assert.ok(markLabels.some((t) => t.includes('删除')), `标记按钮应带「删除」文字：${markLabels.join(' | ')}`);
    assert.equal(await page.getByRole('button', { name: '编辑任务' }).count(), 1, '任务面板应有明确的「编辑任务」按钮');

    // ②a Peek 的「历史」：任务数 / 完成进度 / 入袋事件都能看见。
    await page.getByRole('button', { name: '命令任务历史' }).click();
    await page.locator('.task-history').waitFor({ timeout: 10_000 });
    // 数据是异步读的：进度出现之前先等，别抢在第一帧断言。
    await page.waitForFunction(
      () => document.querySelector('.task-history-head')?.textContent?.includes('完成 0/1'),
      null,
      { timeout: 10_000 },
    );
    assert.match(await page.locator('.task-history-counts').innerText(), /待领取 1/);
    assert.match(await page.locator('.task-history-list').innerText(), /入袋/);
    await page.getByRole('button', { name: '返回清单' }).click();
    await page.locator('.cmd-panel').waitFor({ timeout: 10_000 });
    assert.match(await page.locator('.cmd-panel-head').innerText(), /待领取/);
    await page.getByRole('button', { name: '领取并执行' }).click();
    await page.waitForFunction(() => document.querySelector('.cmd-panel-result')?.textContent?.includes('已添加字段'), null, { timeout: 20_000 });

    src = await readSource(base, id);
    assert.ok(src.items.find((x) => x.id === cmdId).status === 'done', '状态应为已执行');
    assert.match(src.items.find((x) => x.id === cmdId).result, /已添加字段「项目名称」/);
    assert.equal(src.items.find((x) => x.id === cmdId).text, `nx-sk ${cmd}`, '原文不改');
    assert.ok((src.entry.entryFields || []).some((f) => f.label === '项目名称'), '白名单命令应真把字段建出来');

    // ②b 任务 #192：Peek 左栏与主页面共用同一台任务输入窗口（不再有「文字 / 任务」tab）。
    const peekInput = page.locator('.source-paste .src-composer-input');
    await peekInput.waitFor({ timeout: 5_000 });
    assert.equal(await page.getByRole('tab', { name: '文字' }).count(), 0, '不再有文字 tab（source 只有任务 / 附件）');
    const peekCmd = `entry update ${id} --desc 来自 Peek 的任务`;
    await peekInput.fill(peekCmd);
    await peekInput.press('Enter');
    await page.waitForFunction(() => document.querySelectorAll('.source-items .source-item').length === 2, null, { timeout: 10_000 });
    await page.waitForFunction(() => document.querySelector('.cmd-panel-md')?.textContent?.includes('来自 Peek 的任务'), null, { timeout: 10_000 });
    src = await readSource(base, id);
    const peekItem = src.items.find((x) => x.text === `nx-sk ${peekCmd}`);
    assert.ok(peekItem, 'Peek 提交的任务应入袋（补 nx-sk 前缀）');
    assert.equal(peekItem.kind, 'task');
    assert.equal(peekItem.status, 'pending', 'Peek 提交的任务应为待领取');
    assert.ok(peekItem.ackAt, 'Peek 提交的任务也要记回执时间');
    // 编辑当前任务（任务 #192：md 实时编辑器）：点「编辑任务」→ 改原文 → 保存 → 落盘 + 面板更新
    await page.getByRole('button', { name: '编辑任务' }).click();
    const taskEdit = page.locator('.cmd-panel-edit-md .cm-content');
    await taskEdit.waitFor({ timeout: 5_000 });
    assert.match((await taskEdit.innerText()).replace(/\s+/g, ' ').trim(), /来自 Peek 的任务/, '编辑器应载入任务原文');
    const editedCmd = `entry update ${id} --desc 修改后的 Peek 任务`;
    await taskEdit.click();
    await page.keyboard.press('Control+A');
    await page.keyboard.insertText(editedCmd);
    await page.getByRole('button', { name: '保存修改', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('.cmd-panel-md')?.textContent?.includes('修改后的 Peek 任务'), null, { timeout: 10_000 });
    let edited = null;
    for (let i = 0; i < 40; i += 1) {
      src = await readSource(base, id);
      edited = src.items.find((x) => x.id === peekItem.id);
      if (edited && edited.text === `nx-sk ${editedCmd}`) break;
      await new Promise((r) => setTimeout(r, 150));
    }
    assert.equal(edited.text, `nx-sk ${editedCmd}`, '编辑任务要落盘新原文');
    assert.equal(edited.status, 'pending', '改 pending 任务仍保持待领取');

    // ③ 白名单外命令：被拒、写原因、标失败，原文不变。
    //    先关掉资料袋（Peek 的「关闭」），回到主视图输入。
    await page.getByRole('button', { name: '关闭', exact: true }).click();
    await bar.waitFor({ timeout: 10_000 });
    await bar.fill('file cleanup');
    await bar.press('Enter');
    // 此时待领取 = Peek 提交的那条 + 刚入袋的 file cleanup = 2。
    await page.waitForFunction(() => document.querySelector('.src-composer-pending')?.textContent?.includes('2'), null, { timeout: 10_000 });
    src = await readSource(base, id);
    const bad = src.items.find((x) => x.text === 'nx-sk file cleanup');
    assert.ok(bad, '白名单外的命令也要能先入袋（由执行方拒绝）');
    assert.equal(bad.kind, 'task');

    await page.locator('.source-strip').click();
    await page.locator('.cmd-panel').waitFor({ timeout: 10_000 });
    // 选中第二条（白名单外的那条）
    await page.locator('.source-items .source-item').filter({ hasText: 'file cleanup' }).first().click();
    await page.getByRole('button', { name: '领取并执行' }).click();
    await page.waitForFunction(() => document.querySelector('.cmd-panel-result')?.textContent?.includes('不在白名单'), null, { timeout: 20_000 });
    src = await readSource(base, id);
    const bad2 = src.items.find((x) => x.id === bad.id);
    assert.equal(bad2.status, 'failed', '白名单外 → 执行失败');
    assert.match(bad2.result, /不在白名单/);
    assert.equal(bad2.text, 'nx-sk file cleanup', '被拒也不改原文');

    // ④ 人工标记兜底：把失败那条勾成已执行（外部 AI 跑完回来标）。
    await page.getByRole('button', { name: '标记已执行' }).click();
    await page.waitForFunction(() => document.querySelector('.cmd-panel-head')?.textContent?.includes('已执行'), null, { timeout: 10_000 });
    await page.waitForTimeout(600);
    src = await readSource(base, id);
    assert.equal(src.items.find((x) => x.id === bad.id).status, 'done', '人工标记要落盘');
    assert.equal(src.items.find((x) => x.id === bad.id).text, 'nx-sk file cleanup', '标记不改原文');

    assert.deepEqual(errors, [], `浏览器报错：${errors.join(' | ')}`);
    const shots = join(ROOT, '.tool', 'present', '114');
    await page.screenshot({ path: join(shots, 'source-command.png') });
  } catch (e) {
    throw new Error(`${e?.message || e}\n服务端日志:\n${log.join('')}`);
  } finally {
    if (browser) await browser.close();
    child.kill();
  }
});
