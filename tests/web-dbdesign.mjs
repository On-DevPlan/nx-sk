// 任务 #131：dbdesign（数据库设计画布）真机回归。
// 覆盖：空态 → 载入 RBAC 示例 → 画布 5 表 4 连线 → 拖动表位置 → 选列加外键 → 写评论 →
// 导出 PostgreSQL / MySQL DDL → 保存 → 刷新 → 服务端值与画布一致 → 删除字段块。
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

test('web dbdesign：RBAC 画布、评论、外键、DDL 导出与保存回读', { skip, timeout: 240_000 }, async () => {
  const { chromium } = await import('playwright-core');
  const home = await mkdtemp(join(tmpdir(), 'nx-sk-dbdesign-web-'));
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
      method,
      headers: body ? { 'content-type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    }).then(async (r) => { const j = await r.json(); if (!j.ok) throw new Error(`${method} ${path}: ${j.error}`); return j.data; });

    const created = await api('/api/entries', 'POST', { title: 'DB 设计用例', desc: 'dbdesign 浏览器回归' });
    await api(`/api/entries/${created.id}/blocks`, 'POST', { name: '数据库设计', type: 'dbdesign' });
    const K = (await api(`/api/entries/${created.id}`)).structure.find((n) => n.label === '数据库设计')?.key;
    assert.ok(K, 'dbdesign 字段没有建出来');

    browser = await chromium.launch({ executablePath: CHROME, headless: true });
    // 「复制给 AI」（任务 #136）要真读剪贴板验证：没有这两个权限，writeText 会被拒，
    // 只断言「点了按钮」会把「其实没复制成功」放过去。
    const context = await browser.newContext({ viewport: { width: 1440, height: 950 } });
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto(`${base}/#/entries?entry=${created.id}`, { waitUntil: 'networkidle' });

    // 空态：一键载入 RBAC 示例。
    await page.locator('.dbd-empty').waitFor({ timeout: 15_000 });
    await page.getByRole('button', { name: '载入 RBAC 示例' }).click();
    await page.locator('.dbd-peek').waitFor({ timeout: 15_000 });
    assert.equal(await page.locator('.dbd-table').count(), 5, 'RBAC 应有 5 张表');
    // React Flow 的边是在表卡挂载之后异步挂上去的（实测约 200–300ms 后才出现在 DOM 里），
    // 直接 count 会和它赛跑。这里先等第一条边落地，再数条数——断的还是同一条断言。
    await page.locator('.dbd-edge').first().waitFor({ timeout: 15_000 });
    assert.equal(await page.locator('.dbd-edge').count(), 4, 'RBAC 应有 4 条外键连线');
    // 改进：未选表时也能在「全部评论」看到 RBAC 的两条用户批注 + 一条 AI 评论（人不用先猜该点哪张表）。
    // 任务 #143：用户评论（notes）与 AI 评论（aiNotes）用不同样式渲染。
    assert.equal(await page.locator('.dbd-note').count(), 3, '全局评论列表应显示 RBAC 的 2 条用户评论 + 1 条 AI 评论');
    assert.equal(await page.locator('.dbd-note-user').count(), 2, '用户评论应走 dbd-note-user 样式');
    assert.equal(await page.locator('.dbd-note-ai').count(), 1, 'AI 评论应走 dbd-note-ai 样式');
    const aiNote = page.locator('.dbd-note-ai').filter({ hasText: '已确认联合主键顺序' }).first();
    assert.equal(await aiNote.getAttribute('data-kind'), 'ai', 'AI 评论卡片 data-kind 应为 ai');
    assert.match(await aiNote.locator('.dbd-note-tag').innerText(), /AI/, 'AI 评论卡片应带 AI 标');
    assert.equal(await aiNote.getByRole('button', { name: '复制给 AI' }).count(), 0, 'AI 评论不应提供「复制给 AI」');
    const userNoteCard = page.locator('.dbd-note-user').filter({ hasText: '邮箱要建唯一索引' }).first();
    assert.equal(await userNoteCard.getAttribute('data-kind'), 'user');
    assert.match(await userNoteCard.locator('.dbd-note-tag').innerText(), /我/, '用户评论卡片应带「我」标');
    assert.ok(await page.getByRole('button', { name: '新建表', exact: true }).isVisible(), '画布工具栏应有「新建表」');
    // 任务 #158：非空画布不再提供任何覆盖入口（工具栏没有「载入 RBAC 示例」）。
    assert.equal(await page.getByRole('button', { name: '载入 RBAC 示例' }).count(), 0, '非空画布的工具栏不应再有「载入 RBAC 示例」（会覆盖现有画布）');
    // 任务 #147：画布操作入口是 SVG 图标按钮（不再是文字按钮），每个按钮有 aria-label 与悬浮说明。
    const toolbarRules = await page.evaluate(() => {
      const bar = document.querySelector('.dbd-toolbar');
      const btns = [...(bar?.querySelectorAll('button') ?? [])];
      return {
        count: btns.length,
        allIconOnly: btns.every((b) => b.querySelector('svg') && !(b.textContent || '').trim()),
        allNamed: btns.every((b) => !!b.getAttribute('aria-label') && !!b.getAttribute('title')),
      };
    });
    assert.equal(toolbarRules.count, 2, '画布工具栏应有 2 个操作入口（新建表 / 自动布局）');
    assert.ok(toolbarRules.allIconOnly, '画布操作入口应是纯图标按钮（SVG，不再用文字按钮）');
    assert.ok(toolbarRules.allNamed, '图标按钮应有 aria-label 与 title 悬浮说明');
    // 任务 #147：React Flow 自带控件不再渲染（缩放统一走右下角 .dbd-zoom，避免两套控件重复）。
    assert.equal(await page.locator('.react-flow__controls').count(), 0, '不应再出现 React Flow 自带控件');
    assert.equal(await page.locator('.dbd-zoom').count(), 1, '应只保留一套缩放控件');
    // 任务 #147：评论列表不再限高内层滚动（长列表被裁、卡片只剩半截）；整列随检查器一起滚。
    const clip = await page.evaluate(() => {
      const list = document.querySelector('.dbd-note-list');
      if (!list) return null;
      const s = getComputedStyle(list);
      return { maxHeight: s.maxHeight, overflowY: s.overflowY, sh: list.scrollHeight, ch: list.clientHeight };
    });
    assert.ok(clip, '缺评论列表');
    assert.equal(clip.maxHeight, 'none', '评论列表不应再被 max-height 截断');
    assert.ok(!['auto', 'scroll'].includes(clip.overflowY), '评论列表不应再内层滚动');
    assert.ok(clip.sh <= clip.ch + 1, `评论列表不应被裁切（scrollHeight=${clip.sh}, clientHeight=${clip.ch}）`);

    // 任务 #144 UI 规则：无渐变、静态无投影（只在悬浮给主题色浅阴影）；每处区域靠 1px 线条。
    const flat = await page.evaluate(() => {
      const read = (sel) => {
        const el = document.querySelector(sel);
        if (!el) return null;
        const s = getComputedStyle(el);
        return { bgImage: s.backgroundImage, shadow: s.boxShadow };
      };
      return { toolbar: read('.dbd-toolbar'), flow: read('.dbd-flow'), table: read('.dbd-table'), head: read('.dbd-table-head'), note: read('.dbd-note') };
    });
    for (const [name, v] of Object.entries(flat)) {
      assert.ok(v, `缺 .${name} 元素`);
      assert.equal(v.bgImage, 'none', `.${name} 不应有渐变背景`);
      assert.equal(v.shadow, 'none', `.${name} 静态不应投影`);
    }
    // 悬浮按钮才出现主题色浅阴影（--shadow-hover）。
    await page.getByRole('button', { name: '自动布局' }).hover();
    const hoverShadow = await page.getByRole('button', { name: '自动布局' }).evaluate((el) => getComputedStyle(el).boxShadow);
    assert.notEqual(hoverShadow, 'none', '悬浮按钮应出现主题色浅阴影');
    // 列表规则：有 filter，且最后一个元素是「添加这个元素」。
    const listRules = await page.evaluate(() => ({
      hasFilter: !!document.querySelector('.dbd-filter'),
      lastIsAdd: document.querySelector('.dbd-note-list')?.lastElementChild?.classList.contains('dbd-list-add') === true,
      noteGrips: document.querySelectorAll('.dbd-note .dbd-grip').length,
      noteDraggable: [...document.querySelectorAll('.dbd-note')].every((el) => el.getAttribute('draggable') === 'true'),
    }));
    assert.ok(listRules.hasFilter, '评论列表缺 filter');
    assert.ok(listRules.lastIsAdd, '评论列表最后一个元素应是添加评论的输入区');
    assert.equal(listRules.noteGrips, 3, '评论卡片应带拖拽手柄');
    assert.ok(listRules.noteDraggable, '评论卡片应可拖拽换序');

    // 删除可撤回：不弹确认框，删除后给「撤回」按钮；撤回后整份设计还原。
    const rolesCard = page.locator('.dbd-table').filter({ has: page.locator('.dbd-table-name', { hasText: /^roles$/ }) }).first();
    await rolesCard.locator('.dbd-table-head').click();
    await page.getByRole('button', { name: '删除表（可撤回）' }).click();
    await page.waitForTimeout(150);
    assert.equal(await page.locator('.dbd-table').count(), 4, '删除表应立即生效（不弹确认框）');
    await page.locator('.toast-undo').click();
    await page.waitForTimeout(150);
    assert.equal(await page.locator('.dbd-table').count(), 5, '撤回应还原被删的表（含它的列 / 外键 / 评论）');
    assert.equal(await page.locator('.dbd-note').count(), 3, '撤回应连评论一起还原');

    // 任务 #136：未选表时「全部评论」里的每条评论也能「复制给 AI」。
    // 这里点的是 RBAC 的表级评论（n2）；整张设计级评论（没有 tableId）走同一条 NoteCard。
    const globalNote = page.locator('.dbd-note').filter({ hasText: '联合主键顺序按 user_id 在前' }).first();
    await globalNote.getByRole('button', { name: '复制给 AI' }).click();
    await page.waitForTimeout(120);
    const globalPrompt = await page.evaluate(() => navigator.clipboard.readText());
    assert.match(globalPrompt, /位置：user_roles/, '全局列表里的提示词缺评论位置');
    assert.match(globalPrompt, /--note n2\b/, '全局列表里的提示词缺评论 id');

    // 点一张表：右侧检查器显示它，评论列表里有 demo 的那条。
    // （任务 #137 起画布是 React Flow，节点位置在 transform 里，不能再用 left/top 选表。）
    const usersCard = page.locator('.dbd-table').filter({ has: page.locator('.dbd-table-name', { hasText: /^users$/ }) }).first();
    await usersCard.locator('.dbd-table-head').click();
    await page.locator('.dbd-note').first().waitFor({ timeout: 5000 });
    assert.match(await page.locator('.dbd-note').first().innerText(), /邮箱要建唯一索引/);

    // 任务 #144：列列表带 filter 与拖拽手柄，最后一项是「加一列」；画布表头也有手柄。
    const colRules = await page.evaluate(() => ({
      colFilter: !!document.querySelector('.dbd-col-list')?.closest('.dbd-insp-sec')?.querySelector('.dbd-filter'),
      lastIsAdd: document.querySelector('.dbd-col-list')?.lastElementChild?.classList.contains('dbd-list-add') === true,
      grip: document.querySelectorAll('.dbd-col-row .dbd-grip').length > 0,
      canvasGrip: !!document.querySelector('.dbd-table-grip'),
    }));
    assert.ok(colRules.colFilter, '列列表缺 filter');
    assert.ok(colRules.lastIsAdd, '列列表最后一个元素应是「加一列」');
    assert.ok(colRules.grip, '列列表缺拖拽手柄');
    assert.ok(colRules.canvasGrip, '画布表头缺拖拽手柄');

    // 任务 #145：表 / 列注释是长文本，用自适应高度多行框完整展示（单行 input 会把后半段遮掉）。
    const longComment = '【go-rag 原版·对照】 knowledge_chunks — 文档切片与向量：一行是一段文本切片的原文、向量、以及它在文档/版本里的位置，供检索召回与引用回溯使用';
    const fitComment = async (label, text) => {
      const box = page.locator('.dbd-inspector .dbd-field').filter({ hasText: label }).locator('textarea.dbd-comment-input');
      await box.waitFor({ timeout: 5000 });
      await box.fill(text);
      await page.waitForTimeout(80);
      const fit = await box.evaluate((el) => ({
        tag: el.tagName, value: el.value,
        sh: el.scrollHeight, ch: el.clientHeight, sw: el.scrollWidth, cw: el.clientWidth,
      }));
      assert.equal(fit.tag, 'TEXTAREA', `${label}应是多行框`);
      assert.equal(fit.value, text, `${label}的值应完整写入`);
      assert.ok(fit.sh <= fit.ch, `${label}不应纵向截断（scrollHeight=${fit.sh}, clientHeight=${fit.ch}）`);
      assert.ok(fit.sw <= fit.cw, `${label}不应横向截断（scrollWidth=${fit.sw}, clientWidth=${fit.cw}）`);
      return box;
    };
    const tableComment = await fitComment('表注释', longComment);
    await tableComment.fill('账号');
    await page.waitForTimeout(60);

    // 任务 #136「复制给 AI」：点一条评论的按钮，剪贴板里应是一段能定位到这条评论的提示词。
    const emailNote = page.locator('.dbd-note').filter({ hasText: '邮箱要建唯一索引' }).first();
    await emailNote.getByRole('button', { name: '复制给 AI' }).click();
    await page.waitForTimeout(120);
    const prompt = await page.evaluate(() => navigator.clipboard.readText());
    assert.match(prompt, /我在 nx-sk 的数据库设计里留了一条评论/, '提示词没有开头说明');
    assert.match(prompt, new RegExp(`--entry ${created.id}`), '提示词缺条目定位');
    assert.match(prompt, /--note n1\b/, '提示词缺评论 id（AI 无法一次命中）');
    assert.match(prompt, /--json/, '提示词缺 --json（人读输出不带评论 id）');
    assert.match(prompt, /位置：users\.email/, '提示词缺评论位置');
    assert.match(prompt, /> 邮箱要建唯一索引/, '提示词缺评论原文');
    assert.match(prompt, new RegExp(`nx-sk://field/${created.id}/`), '提示词缺规范定位符');
    // 按钮点过之后给「已复制」反馈（图标按钮，无障碍名切到「已复制」）。
    assert.equal(await emailNote.getByRole('button', { name: '已复制' }).count(), 1, '复制后按钮无障碍名应变成「已复制」');

    // 拖动 users 表（t1）→ 位置改变。
    const before = (await api(`/api/entries/${created.id}`));
    void before;
    const head = usersCard.locator('.dbd-table-head');
    const box = await head.boundingBox();
    await page.mouse.move(box.x + 40, box.y + 16);
    await page.mouse.down();
    await page.mouse.move(box.x + 140, box.y + 76, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(200);

    // 选一列，写评论。
    await page.locator('.dbd-col').filter({ hasText: 'username' }).first().click();
    const colComment = await fitComment('列注释', `${longComment}（列级）`);
    await colComment.fill('登录名');
    await page.waitForTimeout(60);
    await page.locator('.dbd-note-input').fill('用户名要兼容大小写不敏感');
    await page.getByRole('button', { name: '添加评论' }).click();
    await page.waitForTimeout(120);

    // 选另一列 → 加外键 → 点目标列（任务 #137 起连线也支持从列的圆点直接拖，这条走检查器入口）。
    await page.locator('.dbd-col').filter({ hasText: 'created_at' }).first().click();
    await page.getByRole('button', { name: '加外键' }).click();
    await page.locator('.dbd-linking').waitFor({ timeout: 3000 });
    await page.locator('.dbd-col').filter({ hasText: 'code' }).first().click();
    await page.waitForTimeout(150);
    assert.equal(await page.locator('.dbd-linking').count(), 0, '连线后应退出连线模式');
    // 外键连上了：列上出现 FK 标记，画布多一条边。
    assert.ok(await page.locator('.dbd-col.fk').count() >= 5, '新建的外键列应带 FK 标记');
    assert.equal(await page.locator('.dbd-edge').count(), 5, '新建外键应多画一条连线');

    // 任务 #137：ON DELETE / ON UPDATE 可改，并落到值里（导出时拼回 SQL）。
    const delSelect = page.locator('.dbd-fk-actions select').first();
    await delSelect.waitFor({ timeout: 3000 });
    await delSelect.selectOption('CASCADE');
    await page.waitForTimeout(120);

    // 导出 DDL：PostgreSQL 默认方言。低频操作收进第二层「设置」。
    await page.getByRole('button', { name: '检查器设置' }).click();
    await page.locator('.dbd-settings').waitFor({ timeout: 5000 });
    await page.locator('.dbd-insp-sec').filter({ hasText: '导出建表语句' }).getByRole('button', { name: '展开', exact: true }).click();
    await page.locator('.dbd-ddl').waitFor({ timeout: 5000 });
    const pgSql = await page.locator('.dbd-ddl').innerText();
    assert.match(pgSql, /CREATE TABLE "users" \(/);
    assert.match(pgSql, /CONSTRAINT "fk_user_roles_user_id" FOREIGN KEY/);
    assert.match(pgSql, /COMMENT ON TABLE "users" IS '账号';/);
    // 切 MySQL 方言 → 反引号 + ENGINE + 内联 COMMENT。
    await page.locator('.dbd-inspector select').first().selectOption('mysql');
    await page.waitForTimeout(150);
    const mySql = await page.locator('.dbd-ddl').innerText();
    assert.match(mySql, /CREATE TABLE `users` \(/);
    assert.match(mySql, /ENGINE=InnoDB/);
    assert.match(mySql, /COMMENT '登录名'/);

    // 表卡片上有评论徽标（users.email 那条）。
    assert.ok(await page.locator('.dbd-table').first().locator('.dbd-table-note').isVisible(), '表卡片缺评论徽标');

    // 关 Peek（Esc 先退出检查器的设置层，第二次才关面板）→ 保存 → 回读服务端值。
    await page.keyboard.press('Escape');
    await page.locator('.dbd-settings').waitFor({ state: 'detached', timeout: 5000 });
    await page.keyboard.press('Escape');
    await page.locator('.dbd-peek').waitFor({ state: 'detached', timeout: 5000 });
    await page.getByRole('button', { name: '保存', exact: true }).click();
    await page.waitForTimeout(900);
    const saved = await api(`/api/entries/${created.id}`);
    const doc = saved.values[K];
    assert.equal(doc.tables.length, 5, '保存后应有 5 张表');
    assert.equal(doc.dialect, 'mysql', '方言切换没保存');
    const users = doc.tables.find((t) => t.name === 'users');
    assert.ok(users.x !== 40 || users.y !== 40, `拖动没有写回位置（还是 ${users.x},${users.y}）`);
    const usernameCol = users.columns.find((c) => c.name === 'username');
    assert.ok(doc.notes.some((n) => n.text === '用户名要兼容大小写不敏感' && n.tableId === users.id && n.columnId === usernameCol.id), '评论没挂到对应列');
    assert.equal(doc.aiNotes.length, 1, 'RBAC 示例的 AI 评论应住在独立的 aiNotes 字段');
    assert.equal(doc.notes.some((n) => n.text.includes('已确认联合主键顺序')), false, 'AI 评论不得混进用户评论 notes');
    const createdCol = users.columns.find((c) => c.name === 'created_at');
    assert.ok(createdCol.ref, '加外键没写进去');
    assert.equal(createdCol.ref.onDelete, 'CASCADE', 'ON DELETE 没写进值');
    const target = doc.tables.find((t) => t.id === createdCol.ref.table);
    assert.equal(target.columns.find((c) => c.id === createdCol.ref.column).name, 'code');

    // 任务 #143：AI 通过 CLI 同源的 note 接口（ai: true）留痕——进 aiNotes，不混进 notes。
    const aiNoteAdded = await api('/api/dbdesign/notes', 'POST', {
      entry: created.id, field: K, table: users.id, column: usernameCol.id,
      text: 'AI 留痕：已检查 username 约束', ai: true,
    });
    assert.equal(aiNoteAdded.kind, 'ai', 'ai: true 的评论应标为 AI 评论');
    const afterAiNote = await api(`/api/dbdesign?entry=${encodeURIComponent(created.id)}&field=${encodeURIComponent(K)}`);
    assert.ok(afterAiNote.aiNotes.some((n) => n.text === 'AI 留痕：已检查 username 约束'), 'AI 评论应进 aiNotes');
    assert.equal(afterAiNote.notes.some((n) => n.text === 'AI 留痕：已检查 username 约束'), false, 'AI 评论不得进 notes');
    assert.ok(afterAiNote.notes.some((n) => n.text === '用户名要兼容大小写不敏感'), '用户评论应留在 notes');

    // 刷新：摘要卡只留标题（#72 删了计数小字；落盘状态由下面 Peek 的连线数验证）。
    await page.reload({ waitUntil: 'networkidle' });
    await page.locator('.dbd-chip').waitFor({ timeout: 15_000 });
    assert.match(await page.locator('.dbd-chip').innerText(), /RBAC 权限模型/);
    assert.doesNotMatch(await page.locator('.dbd-chip').innerText(), /5 表/);
    await page.locator('.dbd-chip').click();
    await page.locator('.dbd-peek').waitFor({ timeout: 5000 });
    // 同上：等边挂上来再数（React Flow 的边异步挂载，直接 count 会赛跑输）。
    await page.locator('.dbd-edge').first().waitFor({ timeout: 15_000 });
    assert.equal(await page.locator('.dbd-edge').count(), 5, '刷新后应多出一条外键连线');
    // 回读后 AI 评论仍以 AI 样式出现（不混进用户评论卡片）。
    const reloadedAiNote = page.locator('.dbd-note-ai').filter({ hasText: 'AI 留痕：已检查 username 约束' }).first();
    await reloadedAiNote.waitFor({ timeout: 5000 });
    assert.equal(await reloadedAiNote.getByRole('button', { name: '复制给 AI' }).count(), 0);
    // 画布上表卡片同时出现用户评论徽标与 AI 徽标。
    const usersCard2 = page.locator('.dbd-table').filter({ has: page.locator('.dbd-table-name', { hasText: /^users$/ }) }).first();
    assert.ok(await usersCard2.locator('.dbd-table-ai').isVisible(), '表卡片缺 AI 评论徽标');

    // SQL → 画布：用「从 SQL 生成」把两张表导入（识别走服务端 AST；预览与导入同源）。
    // 低频的 SQL 入口在第二层「设置」里。
    await page.getByRole('button', { name: '检查器设置' }).click();
    await page.locator('.dbd-settings').waitFor({ timeout: 5000 });
    await page.locator('.dbd-insp-sec').filter({ hasText: '从 SQL 生成' }).getByRole('button', { name: '展开', exact: true }).click();
    const importBox = page.locator('.dbd-import-sql');
    await importBox.waitFor({ timeout: 5000 });
    // 这条 SQL 带 ALTER 外键 + COMMENT ON（pg_dump 形状）：正则版只认 CREATE TABLE，AST 版都认。
    await importBox.fill([
      'CREATE TABLE a (id bigserial PRIMARY KEY, code varchar(32) NOT NULL UNIQUE);',
      'CREATE TABLE b (id bigserial PRIMARY KEY, a_id bigint NOT NULL);',
      'ALTER TABLE b ADD CONSTRAINT fk_b_a FOREIGN KEY (a_id) REFERENCES a (id) ON DELETE CASCADE;',
      "COMMENT ON TABLE a IS '甲';",
    ].join('\n'));
    // 用户评审 N19：Peek 头部多了「侧边预览 / 居中预览」分段按钮（名字里也含「预览」），这里要精确匹配「预览」。
    await page.getByRole('button', { name: '预览', exact: true }).click();
    await page.locator('.dbd-import-preview').waitFor({ timeout: 10_000 });
    assert.match(await page.locator('.dbd-import-preview').innerText(), /2 表 \/ 4 列 \/ 1 外键 \/ 1 注释/);
    assert.match(await page.locator('.dbd-import-preview').innerText(), /不覆盖/);
    await page.getByRole('button', { name: '追加到画布' }).click();
    await page.waitForTimeout(200);
    // 任务 #158：导入是追加，不覆盖已有画布（RBAC 5 表保留，再加 a / b 两张 → 7 表）。
    assert.equal(await page.locator('.dbd-table').count(), 7, 'SQL 导入应把两张表追加到现有画布（5 + 2 = 7）');
    assert.equal(await page.locator('.dbd-edge').count(), 6, 'SQL 导入应新增一条外键（5 + 1 = 6），原外键不丢');
    assert.equal(await page.locator('.dbd-table-name', { hasText: /^users$/ }).count(), 1, '原有表不应被导入覆盖');
    // 自动布局把父表排在左边：a 的 x 应小于 b 的 x。
    const ax = await page.locator('.dbd-table').filter({ hasText: /^a/ }).first().boundingBox();
    const bx = await page.locator('.dbd-table').filter({ hasText: /^b/ }).first().boundingBox();
    assert.ok(ax.x < bx.x, `自动布局应把被引用的表排在左侧（a.x=${ax.x} b.x=${bx.x}）`);
    // 非空画布没有任何「一键载入示例」覆盖入口；表数保持 7。
    assert.equal(await page.getByRole('button', { name: '载入 RBAC 示例' }).count(), 0, '非空画布不应有覆盖入口');
    assert.equal(await page.locator('.dbd-table').count(), 7, '画布应保持 7 张表');
    // 任务 #137「自动布局」按钮：坐标被重排（RBAC 原本是一行两列，布局后按外键分层）。
    const posBefore = await page.locator('.react-flow__node').evaluateAll((els) => els.map((el) => el.style.transform));
    await page.getByRole('button', { name: '自动布局' }).click();
    await page.waitForTimeout(250);
    const posAfter = await page.locator('.react-flow__node').evaluateAll((els) => els.map((el) => el.style.transform));
    assert.notDeepEqual(posAfter, posBefore, '「自动布局」应重排表位置');
    // 示例是 PostgreSQL，后面要验证 MySQL 方言落盘，这里再切一次。
    await page.locator('.dbd-inspector select').first().selectOption('mysql');
    await page.waitForTimeout(120);

    // 删字段块 → 结构归档，不再渲染。
    await api(`/api/entries/${created.id}/blocks/${K}`, 'DELETE');
    const after = await api(`/api/entries/${created.id}`);
    assert.equal(after.structure.some((n) => n.label === '数据库设计'), false);
    assert.deepEqual(errors, [], `浏览器报错：${errors.join(' | ')}`);
  } catch (e) {
    throw new Error(`${e?.message || e}\n服务端日志:\n${log.join('')}`);
  } finally {
    if (browser) await browser.close();
    child.kill();
  }
});
