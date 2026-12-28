// 任务 #141：「业务场景复制」真机回归。
//
// 覆盖：
//   · 块头「⋯ → 业务场景复制（给 AI / 终端）」：定位骨架 + 字段类型自己的 SOP
//     （source 的领取命令 SOP、dbdesign 的用户评论优先级）；
//   · 没有专属实现的类型（text / shortcut）走通用写回口径（entry update --set --dry-run）；
//   · Peek 边框（头部）统一在 ⋯「字段操作」菜单画「定位复制 / 业务场景复制」（source / dbdesign / shortcut），
//     不用先关面板（任务 #191 起从排一排按钮收进统一菜单）；
//   · 「定位复制」仍是原来那份文本（任务 #139 的口径不变）。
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

test('web 业务场景复制：⋯ 菜单 + Peek 边框按钮 + 字段类型的 SOP', { skip, timeout: 240_000 }, async () => {
  const { chromium } = await import('playwright-core');
  const home = await mkdtemp(join(tmpdir(), 'nx-sk-scenario-web-'));
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const env = { ...process.env, NX_SK_HOME: home, NX_SK_STORE_DB: join(home, 'nxsk.db') };
  delete env.NX_SK_PASSPHRASE;
  const child = spawn(process.execPath, [BIN, 'serve', '--port', String(port), '--no-open'], { env, cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
  const log = [];
  child.stdout.on('data', (c) => log.push(String(c)));
  child.stderr.on('data', (c) => log.push(String(c)));
  let browser;

  const api = (path, method = 'GET', body) => fetch(`${base}${path}`, {
    method,
    headers: body ? { 'content-type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  }).then(async (r) => { const j = await r.json(); if (!j.ok) throw new Error(`${method} ${path}: ${j.error}`); return j.data; });

  try {
    await waitUp(base);
    const created = await api('/api/entries', 'POST', { title: '业务场景用例', desc: '业务场景复制回归' });
    const note = await api(`/api/entries/${created.id}/blocks`, 'POST', { name: '备注', type: 'text', value: '一段备注' });
    const design = await api(`/api/entries/${created.id}/blocks`, 'POST', { name: '数据库设计', type: 'dbdesign' });
    const keys = await api(`/api/entries/${created.id}/blocks`, 'POST', { name: '快捷键', type: 'shortcut' });
    // source 是每个条目自带的内置字段；它的 key 固定（v16 哈希常量）。
    const structure = (await api(`/api/entries/${created.id}`)).structure;
    const sourceNode = structure.find((n) => n.label === '原始资料');
    assert.ok(sourceNode, '条目应自带「原始资料」块');
    // 任务 #149：袋里放一条带图的文字，业务场景提示词应给出「整理优先」+ 条数。
    await api(`/api/sources/${created.id}`, 'POST', { text: '一段待整理的截图说明\n![现场](https://example.com/x.png)' });

    browser = await chromium.launch({ executablePath: CHROME, headless: true });
    const context = await browser.newContext({ viewport: { width: 1440, height: 950 } });
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

    const readClipboard = () => page.evaluate(() => navigator.clipboard.readText());
    const openFieldMenu = async (name, item) => {
      const blk = page.locator(`[data-name="${name}"]`).first();
      await blk.hover();
      await blk.locator('.blk-menu-btn').click();
      await page.getByRole('menuitem', { name: item }).last().click();
      await page.waitForTimeout(120);
    };
    // 任务 #191：Peek 边框的字段级通用动作统一收进 ⋯「字段操作」菜单（与块头 ⋯ 同一套动作名）。
    const peekFieldAction = async (peekSel, item) => {
      await page.locator(`${peekSel} .peek-head`).getByRole('button', { name: '字段操作' }).click();
      await page.getByRole('menuitem', { name: item }).last().click();
      await page.waitForTimeout(120);
    };

    await page.goto(`${base}/#/entries?entry=${created.id}`, { waitUntil: 'networkidle' });
    await page.locator('[data-name="备注"]').waitFor({ timeout: 15_000 });

    // ① 普通 text 字段：业务场景复制 = 定位骨架 + 通用写回口径（没有专属 SOP）。
    await openFieldMenu('备注', '业务场景复制（给 AI / 终端）');
    const textScene = await readClipboard();
    assert.match(textScene, /nx-sk 字段业务场景「备注」/, '抬头应标业务场景');
    assert.match(textScene, new RegExp(`nx-sk://field/${created.id}/${note.added.key}`), '缺字段定位符');
    assert.match(textScene, new RegExp(`nx-sk entry get ${created.id} --json`), '缺读条目命令');
    assert.match(textScene, /nx-sk resource resolve nx-sk:\/\/field\//, '缺通用读字段命令');
    assert.match(textScene, new RegExp(`nx-sk entry update ${created.id} --set "${note.added.key}=<新值>" --dry-run`), '缺通用写回口径');
    assert.equal(textScene.includes('undefined'), false, '文本里漏了空值');

    // ② dbdesign：业务场景段强调「用户评论优先于 AI 生成的备注」+ dbdesign 的 SOP。
    await openFieldMenu('数据库设计', '业务场景复制（给 AI / 终端）');
    const designScene = await readClipboard();
    assert.match(designScene, new RegExp(`读字段：nx-sk dbdesign get --entry ${created.id} --field ${design.added.key} --json`), 'dbdesign 应给专用定位字符串');
    assert.match(designScene, /--keep-notes/, '应给出整份写回命令');
    assert.match(designScene, /用户评论/, '应强调用户的评论');
    assert.match(designScene, /优先级/, '应说明用户评论优先级');
    assert.match(designScene, /备注/, '应点出与 AI 生成备注的区别');
    assert.match(designScene, /dbdesign note --entry .* --ai/, 'AI 留痕应写 aiNotes（--ai）');
    assert.match(designScene, /aiNotes/, '应点出 AI 评论的独立 JSON 字段');

    // ③ source 的 Peek 边框：⋯「字段操作」菜单里的定位复制 + 业务场景复制（不用先关面板）。
    await page.locator('.src-composer').waitFor({ timeout: 10_000 });
    await page.getByRole('button', { name: /打开资料袋/ }).click();
    await page.locator('.source-drawer').waitFor({ timeout: 10_000 });
    await peekFieldAction('.source-drawer', '业务场景复制（给 AI / 终端）');
    const sourceScene = await readClipboard();
    assert.match(sourceScene, /nx-sk 字段业务场景「原始资料」/);
    assert.match(sourceScene, new RegExp(`nx-sk source get ${created.id} --json`), 'source 应给专用定位字符串');
    assert.match(sourceScene, new RegExp(`nx-sk task mark ${created.id} <任务id> --status done --result`), '应带领取命令的 SOP');
    assert.match(sourceScene, /不要把任务一直留在「待领取」状态/, '应强调完成后回写、别留在待领取');
    assert.match(sourceScene, /产出：/, '回写 --result 要写明产出');
    assert.match(sourceScene, /所有内容都必须整理 \/ 结构化进条目里的字段/, '应指明 source 是草稿、所有内容都要结构化进字段');
    assert.match(sourceScene, /只有两种区块——任务（task）与附件（file）/, '应指明只有任务 / 附件两种区块');
    assert.match(sourceScene, /有现成的表格字段就用表格字段，不要用 md 表格/, '有表格字段就不要用 md 表格');
    assert.match(sourceScene, /md 字段/, '任务正文 / 图片应转 md 字段');
    assert.match(sourceScene, /file 字段/, '文件应转 file 字段');
    assert.match(sourceScene, /附件也有入袋回执 ackAt 与状态/, '附件也有 ack 机制');
    assert.match(sourceScene, /任务完成（done）会把它携带的附件（files）一起标为完成（done）/, '任务完成要联动携带的附件');
    assert.match(sourceScene, /整理优先：袋里有 1 张任务内嵌图/, '有任务内嵌图时应给出整理优先提示');
    assert.match(sourceScene, /未整理到字段 1 条/, '应报未整理条数');
    assert.equal(sourceScene.includes('defaultEntry'), false, '不应再带已退役的默认条目纪律');
    assert.match(sourceScene, /0\. 初始化上下文（先做）：nx-sk field list/, '应先调用 field list 初始化上下文');
    assert.match(sourceScene, /nx-sk field describe <类型>/, '应提醒用 field describe 拿长描述与子命令');
    assert.match(sourceScene, /原文不改/, '应带原文不改纪律');
    // 同一份菜单里的定位复制仍是原来那份文本（#139）。
    await peekFieldAction('.source-drawer', '定位复制（给 AI / 终端）');
    const sourceRef = await readClipboard();
    assert.match(sourceRef, /nx-sk 字段「原始资料」/);
    assert.equal(sourceRef.includes('task mark'), false, '定位复制不该带业务场景 SOP');
    await page.keyboard.press('Escape');
    await page.locator('.source-drawer').waitFor({ state: 'detached', timeout: 5_000 });

    // ④ dbdesign 的 Peek 边框：载入示例即打开画布。
    await page.locator('.dbd-empty').waitFor({ timeout: 10_000 });
    await page.getByRole('button', { name: '载入 RBAC 示例' }).click();
    await page.locator('.dbd-peek').waitFor({ timeout: 15_000 });
    await peekFieldAction('.dbd-peek', '业务场景复制（给 AI / 终端）');
    const designPeekScene = await readClipboard();
    assert.match(designPeekScene, /用户评论/, 'dbdesign Peek 的业务场景复制应强调用户评论');
    assert.match(designPeekScene, new RegExp(`nx-sk dbdesign get --entry ${created.id} --field ${design.added.key} --json`));
    await peekFieldAction('.dbd-peek', '定位复制（给 AI / 终端）');
    const designPeekRef = await readClipboard();
    assert.match(designPeekRef, /nx-sk 字段「数据库设计」/);
    assert.equal(designPeekRef.includes('用户评论'), false, '定位复制不该带业务场景 SOP');
    await page.keyboard.press('Escape');
    await page.locator('.dbd-peek').waitFor({ state: 'detached', timeout: 5_000 });

    // ⑤ 没有专属场景实现的 Peek 字段（shortcut）：边框同样的菜单，业务场景走通用写回口径。
    await page.locator('.shortcut-strip-main').first().click();
    await page.locator('.shortcut-panel').waitFor({ timeout: 10_000 });
    await peekFieldAction('.shortcut-panel', '业务场景复制（给 AI / 终端）');
    const shortcutScene = await readClipboard();
    assert.match(shortcutScene, /nx-sk 字段业务场景「快捷键」/);
    assert.match(shortcutScene, new RegExp(`nx-sk://field/${created.id}/${keys.added.key}`), '缺字段定位符');
    assert.match(shortcutScene, new RegExp(`nx-sk entry update ${created.id} --set "${keys.added.key}=<新值>" --dry-run`), '缺通用写回口径');
    await peekFieldAction('.shortcut-panel', '定位复制（给 AI / 终端）');
    const shortcutRef = await readClipboard();
    assert.match(shortcutRef, /nx-sk 字段「快捷键」/);

    assert.deepEqual(errors, [], `页面报错：\n${errors.join('\n')}`);
  } finally {
    if (browser) await browser.close();
    child.kill();
  }
});
