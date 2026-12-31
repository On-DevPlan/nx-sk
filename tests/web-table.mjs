// 任务 #208：table 字段高级多维表格端到端（真 serve + Playwright + 隔离数据目录）。
// 覆盖 L2：字段配置（搜索 → 嵌套属性卡 → 字段类型列表 / 新增字段 / 删除二次确认）、
// 排序（选字段 / 切方向 / 生效）、筛选（生效 + 表尾按可见行统计）、属性可见性（隐藏列）、
// 分组 + 折叠、行高、填色、记录详情（Peek 列视图 / 编辑双向同步 / 深链重开）、
// 视图新建 / 重命名 / 切换 / 刷新持久化 / 删除不能删最后一个。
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

const COLS = [
  { key: 'name', label: '名称', type: 'text' },
  { key: 'qty', label: '数量', type: 'number', total: 'sum', unit: '元' },
  { key: 'state', label: '状态', type: 'select', options: ['未开始', '进行中', '已完成'] },
  { key: 'done', label: '完成', type: 'bool' },
  { key: 'double', label: '加倍', type: 'number', formula: 'qty * 2' },
];
const ROWS = [
  { name: '甲', qty: 2, state: '进行中', done: true },
  { name: '乙', qty: 10, state: '未开始', done: false },
  { name: '丙', qty: 5, state: '已完成', done: false },
];

test('web table：高级多维表格主页面 + 浮层 + 列视图记录详情 + 视图持久化', { skip, timeout: 240_000 }, async () => {
  const { chromium } = await import('playwright-core');
  const home = await mkdtemp(join(tmpdir(), 'nx-sk-table-'));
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
    method, headers: body ? { 'content-type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined,
  }).then(async (r) => { const j = await r.json(); if (!j.ok) throw new Error(`${method} ${path}: ${j.error}`); return j.data; });

  try {
    await waitUp(base);
    const created = await api('/api/entries', 'POST', { title: '多维表格用例', 'view-mode': 'card' });
    const id = created.id;
    await api(`/api/entries/${id}/blocks`, 'POST', { name: '任务表', type: 'table' });
    const dump = await api(`/api/entries/${id}`);
    const tableKey = dump.structure.find((n) => n.label === '任务表')?.key;
    assert.ok(tableKey, 'table 字段没有建出来');
    await api(`/api/entries/${id}`, 'PATCH', { set: { 任务表: { columns: COLS, rows: ROWS } } });
    const saveNow = async () => {
      const patched = page.waitForResponse((r) => r.request().method() === 'PATCH' && r.url().includes(`/api/entries/${id}`), { timeout: 10_000 });
      await page.keyboard.press('Control+s');
      const res = await patched;
      assert.equal(res.status(), 200, 'Ctrl+S 应触发保存');
      await page.waitForTimeout(250);
    };
    const openTool = async (kind) => {
      await page.locator(`[data-tbl-tool="${kind}"]`).click();
      await page.locator('.tbl-pop').waitFor({ timeout: 5000 });
    };
    const closePop = async () => {
      const x = page.locator('.tbl-pop .tbl-popx').first();
      if (await x.count()) await x.click();
      else await page.keyboard.press('Escape');
      await page.locator('.tbl-pop').waitFor({ state: 'detached', timeout: 5000 });
    };

    browser = await chromium.launch({ executablePath: CHROME, headless: true });
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

    await page.goto(`${base}/#/entries?entry=${id}`, { waitUntil: 'networkidle' });
    await page.locator('.tablefield .tf-head').waitFor({ timeout: 20_000 });

    // A1/A2/A3：工具条 8 个入口（#214 照飞书实时版：纯图标 36×26 + aria-label/tooltip）；旧底部条不在
    const tools = await page.locator('.tbl-toolbar .tbl-tool').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label') || ''));
    assert.equal(tools.length, 8, `工具条应有 8 个入口，实际 ${tools.length}: ${tools.join('|')}`);
    for (const name of ['添加记录', '字段配置', '视图配置', '筛选', '分组', '排序', '行高', '填色']) {
      assert.ok(tools.some((t) => t.includes(name)), `工具条缺「${name}」`);
    }
    const tool0 = await page.locator('.tbl-toolbar .tbl-tool').nth(1).evaluate((el) => { const cs = getComputedStyle(el); return { w: cs.width, h: cs.height, text: el.innerText.trim() }; });
    assert.equal(tool0.w, '36px', '#214 工具条入口 36 宽（飞书实时：24×26 图标 + 36 宽触区）');
    assert.equal(tool0.h, '26px', '#214 工具条高 26（飞书实时）');
    assert.equal(tool0.text, '', '#214 工具条是纯图标（飞书实时版），名称走 aria-label / tooltip');
    const split = await page.locator('.tbl-tool-split').evaluate((el) => Math.round(el.getBoundingClientRect().width));
    assert.equal(split, 44, '#214 添加记录分体按钮 44 宽（飞书实时：24 主 + 20 ▾）');
    assert.equal(await page.locator('.tf-bar').count(), 0, '旧版底部统计行复选框条不再常驻');
    assert.equal(await page.locator('.tf-body .tf-row[data-tbl-row]').count(), 3);
    assert.ok((await page.locator('.tf-total').innerText()).includes('17'), '初始合计 = 2+10+5 = 17');
    assert.ok((await page.locator('.tf-total').innerText()).includes('34'), '计算列合计 = 34');
    assert.equal((await page.locator('.tf-total').innerText()).includes('元'), false, '#214 旧数据 unit 也不在 UI 合计里追加（面板已无单位编辑）');
    assert.equal(await page.locator('.tbl-vtab').count(), 1, 'H8：单视图也显示视图 tab');
    assert.ok((await page.locator('.tbl-vtab').innerText()).includes('视图 1'));

    // #211：主表细节照飞书（单元格胶囊 20px/12px、添加行只有左沟 ＋、行 hover 工具条）
    const gridPill = await page.locator('.tf-td .tf-selectcell .tf-pill').first().evaluate((el) => { const cs = getComputedStyle(el); return { h: cs.height, fs: cs.fontSize }; });
    assert.equal(gridPill.h, '20px', '#211 主表单选胶囊 20 高（APITable GRID_OPTION_ITEM_HEIGHT / 飞书实测）');
    assert.equal(gridPill.fs, '12px', '#211 主表单选胶囊 12px 字');
    assert.equal((await page.locator('.tf-addrow').innerText()).trim(), '', '#211 添加行只留左沟 ＋（照飞书，无「新建一行」文案）');
    await page.locator('.tf-row[data-tbl-row="0"] .tf-td').first().hover();
    await page.waitForTimeout(150);
    assert.equal(await page.locator('.tf-row[data-tbl-row="0"] .tf-cellhover').evaluate((el) => getComputedStyle(el).visibility), 'visible', '#211 行 hover 出首列工具条');
    assert.equal((await page.locator('.tf-row[data-tbl-row="0"] .tf-cellhover-title').innerText()), '甲', '#211 行 hover 工具条显示记录标题');
    assert.equal(await page.locator('.tf-row[data-tbl-row="0"] .tf-cellhover-btn').count(), 2, '#211 行 hover 工具条：打开记录 + 下方插入一行');
    await page.mouse.move(1200, 600);

    // A7：拖列右边界改列宽（写回列定义 width；双击恢复默认）
    const qtyTh = page.locator('.tf-head .tf-th').nth(1);
    const thBox = await qtyTh.boundingBox();
    const beforeW = thBox.width;
    await page.mouse.move(thBox.x + thBox.width - 2, thBox.y + thBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(thBox.x + thBox.width + 60, thBox.y + thBox.height / 2, { steps: 5 });
    await page.mouse.up();
    await page.waitForTimeout(150);
    assert.ok((await qtyTh.boundingBox()).width > beforeW + 30, '拖列边界后列变宽');

    // C：字段配置 → 搜索 → 属性卡 → 类型列表（三级）→ 新增字段 → 删除二次确认
    await openTool('field');
    await page.locator('.tbl-fieldlist').waitFor();
    assert.equal(await page.locator('.tbl-pophd .tbl-poptitle').count(), 0, '一级字段列表照飞书不设标题栏（搜索置顶）');
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('aria-label')), '搜索字段', 'B3：搜索框打开即聚焦');
    assert.equal(await page.locator('.tbl-pop .tbl-search-input').getAttribute('placeholder'), '搜索', '#211 字段列表搜索 placeholder 照飞书用「搜索」');
    assert.equal(await page.locator('.tbl-fieldcfg .tbl-search').evaluate((el) => getComputedStyle(el).borderBottomWidth), '1px', '#211 字段搜索框带 1px 下分隔线');
    const fieldRowGap = await page.evaluate(() => {
      const a = document.querySelectorAll('.tbl-fieldrow')[0].getBoundingClientRect();
      const b = document.querySelectorAll('.tbl-fieldrow')[1].getBoundingClientRect();
      return Math.round(b.top - a.top);
    });
    assert.ok(fieldRowGap >= 43, `#211 字段行距照飞书（行 34 + 间隙 + 分隔线），实际 ${fieldRowGap}`);
    await page.locator('.tbl-pop .tbl-search-input').inputValue();
    await page.locator('.tbl-pop .tbl-search-input').fill('状态');
    await page.locator('.tbl-fieldrow').first().waitFor();
    assert.equal(await page.locator('.tbl-fieldrow').count(), 1, '搜索「状态」只剩一列');
    await page.locator('.tbl-pop .tbl-search-input').fill('');
    assert.equal(await page.locator('.tbl-fieldrow').count(), 5);
    // 搜索词在回来时还在（B6）
    await page.locator('.tbl-pop .tbl-search-input').fill('数量');
    await page.locator('[data-tbl-field="qty"] .tbl-rowmain').click();
    assert.equal(await page.locator('.tbl-pophd .tbl-poptitle').innerText(), '字段属性');
    assert.equal(await page.locator('.tbl-pop input[aria-label="标题"]').inputValue(), '数量');
    // #214：owner 指示去掉「单位」——属性卡不再有单位输入，表头不渲染单位 chip；标签照飞书用「标题 / 字段类型」
    assert.equal(await page.locator('.tbl-pop input[aria-label="单位"]').count(), 0, '#214 字段属性卡没有「单位」输入');
    assert.equal(await page.locator('.tbl-pop .tbl-prop-k', { hasText: '单位' }).count(), 0, '#214 属性卡没有单位标签');
    assert.equal(await page.locator('.tf-unit').count(), 0, '#214 表头 / 记录详情不渲染单位 chip');
    assert.ok((await page.locator('.tbl-pop .tbl-prop-k').allInnerTexts()).includes('字段类型'), '#214 属性卡有「字段类型」标签');
    // 返回一级：搜索词保留
    await page.locator('.tbl-pop .tbl-back').click();
    assert.equal(await page.locator('.tbl-pop .tbl-search-input').inputValue(), '数量', 'B6：返回不丢搜索词');
    await page.locator('.tbl-pop .tbl-search-input').fill('');
    // 新增字段 → 自动打开属性卡 → 进类型列表选日期
    await page.locator('[data-tbl-add-field]').click();
    assert.equal(await page.locator('.tbl-pophd .tbl-poptitle').innerText(), '字段属性');
    await page.locator('.tbl-typerow').click();
    assert.equal(await page.locator('.tbl-pophd .tbl-poptitle').innerText(), '字段类型');
    assert.ok(await page.locator('.tbl-pop .tbl-subhead').allInnerTexts().then((x) => x.includes('常规') && x.includes('业务')));
    await page.locator('[data-tbl-type="date"]').click();
    assert.equal(await page.locator('.tbl-pophd .tbl-poptitle').innerText(), '字段属性', 'C6：选类型立即生效并回到属性卡');
    assert.ok((await page.locator('.tbl-typerow').innerText()).includes('日期'));
    await page.locator('.tbl-pop .tbl-back').click();
    assert.equal(await page.locator('.tbl-fieldrow').count(), 6, '新增字段出现在列表');
    // 行尾 ⋯ 上下文菜单（飞书式贴行弹出：编辑 / 创建编组 / 删除 置顶与置底）→ 删除二次确认
    const newKey = await page.locator('.tbl-fieldrow').last().getAttribute('data-tbl-field');
    assert.equal(newKey, 'col6');
    await page.locator(`[data-tbl-field="${newKey}"] button[aria-label*="列操作"]`).click();
    const menuItems = await page.locator('.tbl-ctxmenu .tbl-menuitem').allInnerTexts();
    assert.equal(menuItems[0], '编辑', 'C4：⋯ 菜单第一项是「编辑」（照飞书）');
    assert.ok(menuItems.includes('创建编组'), 'C4：⋯ 菜单含「创建编组」');
    assert.ok(menuItems.includes('上移') && menuItems.includes('下移') && menuItems.includes('复制属性'), 'C4：旧六项动作仍在');
    assert.equal(menuItems[menuItems.length - 1], '删除属性', 'C4：⋯ 菜单最后一项是「删除属性」（照飞书）');
    assert.equal(await page.locator('.tbl-fieldcfg .tbl-fieldrow').count(), 6, '⋯ 菜单浮出时字段列表保持可见（不换页）');
    await page.locator('.tbl-rowmenu .tbl-menuitem.danger').click();
    await page.locator('.tbl-confirm .btn.danger').click();
    await page.waitForFunction(() => document.querySelectorAll('.tbl-fieldrow').length === 5, null, { timeout: 5000 });
    assert.equal(await page.locator('.tbl-fieldrow').count(), 5, '删除字段后回到 5 列');
    await closePop();

    // D：排序 → 添加条件 → 选字段（搜索）→ 切方向 → 生效
    await openTool('sort');
    assert.equal(await page.locator('.tbl-pophd .tbl-poptitle').innerText(), '设置排序条件');
    await page.locator('[data-tbl-add-sort]').click();
    // #214：选择条件 ▾ 打开字段选择器（飞书下拉语义），选完才加条件
    await page.locator('.tbl-pop .tbl-search-input').fill('数量');
    await page.locator('[data-tbl-pick="qty"]').click();
    const dirBtns = page.locator('.tbl-sortrow .tbl-dirbtn');
    assert.equal(await dirBtns.count(), 2, '#214 排序方向是两段式分段控件（升序 / 降序）');
    assert.equal(await dirBtns.nth(0).innerText(), '0→9');
    assert.equal(await dirBtns.nth(0).getAttribute('aria-pressed'), 'true');
    assert.equal(await page.locator('.tf-row[data-tbl-row]').first().getAttribute('data-tbl-row'), '0', '升序：甲(2) 在最前');
    await dirBtns.nth(1).click();
    assert.equal(await dirBtns.nth(1).innerText(), '9→0');
    assert.equal(await dirBtns.nth(1).getAttribute('aria-pressed'), 'true');
    assert.equal(await page.locator('.tf-row[data-tbl-row]').first().getAttribute('data-tbl-row'), '1', '降序：乙(10) 在最前');
    // #214 面板规格照飞书实时量取：518 宽 / 标题旁 ? 帮助图标 / 选择条件 98×32
    const sortPop = await page.locator('.tbl-pop').evaluate((el) => Math.round(el.getBoundingClientRect().width));
    assert.equal(sortPop, 518, '#214 排序浮层 518 宽（飞书实测）');
    assert.equal(await page.locator('.tbl-pop .tbl-help').count(), 1, '#214 标题旁 ? 帮助图标');
    const addSortBox = await page.locator('[data-tbl-add-sort]').boundingBox();
    assert.equal(Math.round(addSortBox.width), 98, '#214 选择条件按钮 98 宽（飞书实测）');
    // #214 自动排序真开关：关闭后改值行序冻结；重新打开立刻重排
    const autoSw = page.locator('.tbl-autosort [role="switch"]');
    assert.equal(await autoSw.getAttribute('aria-checked'), 'true', '#214 自动排序默认开');
    await autoSw.click();
    assert.equal(await autoSw.getAttribute('aria-checked'), 'false');
    await closePop();
    await page.locator('[data-cell="0:qty"]').fill('20');
    await page.waitForTimeout(150);
    assert.equal(await page.locator('.tf-row[data-tbl-row]').first().getAttribute('data-tbl-row'), '1', '#214 自动排序关闭：改值后行序冻结（乙仍最前）');
    await openTool('sort');
    await page.locator('.tbl-autosort [role="switch"]').click();
    await closePop();
    await page.waitForTimeout(150);
    assert.equal(await page.locator('.tf-row[data-tbl-row]').first().getAttribute('data-tbl-row'), '0', '#214 自动排序打开：立刻按新值重排（甲 20 最前）');
    await page.locator('[data-cell="0:qty"]').fill('2');
    await page.waitForTimeout(150);

    // E：筛选 → 条件生效 + 表尾按可见行统计（E4）
    await openTool('filter');
    await page.locator('[data-tbl-add-cond]').click();
    await page.locator('.tbl-condval input').fill('乙');
    await page.waitForTimeout(120);
    assert.equal(await page.locator('.tf-row[data-tbl-row]').count(), 1, '筛选只剩乙');
    const totalText = await page.locator('.tf-total').innerText();
    assert.ok(totalText.includes('10'), '表尾统计按可见行算：只剩乙的 qty=10');
    assert.equal(totalText.includes('17'), false, '不再显示全表合计 17');
    await page.locator('.tbl-pop').getByRole('button', { name: '清空' }).click();
    await page.waitForTimeout(120);
    assert.equal(await page.locator('.tf-row[data-tbl-row]').count(), 3);
    await closePop();

    // G2–G6：视图配置 → 属性可见性 → 隐藏「完成」列
    await openTool('view');
    assert.equal(await page.locator('[data-tbl-view-row]').count(), 7, 'H3：布局/属性可见性/筛选/排序/分组/行高/填色');
    await page.locator('[data-tbl-view-row="visibility"]').click();
    assert.equal(await page.locator('.tbl-pophd .tbl-poptitle').innerText(), '属性可见性');
    // G4：全部隐藏 / 全部显示；主列（第一列）不可隐藏
    const hideAll = page.locator('.tbl-subhead-row .btn');
    await hideAll.click();
    assert.equal(await hideAll.innerText(), '全部显示');
    assert.equal(await page.locator('[data-tbl-vis="name"] button[aria-label*="主列"]').isDisabled(), true, 'G3：主列不可隐藏');
    await hideAll.click();
    assert.equal(await hideAll.innerText(), '全部隐藏');
    await page.locator('.tbl-pop .tbl-search-input').fill('完成');
    assert.equal(await page.locator('.tbl-visrow').count(), 1);
    await page.locator('[data-tbl-vis="done"] button[aria-label*="隐藏"]').click();
    assert.equal(await page.locator('[data-tbl-vis="done"] button[aria-label*="显示"]').count(), 1, '眼睛切换为隐藏态');
    await page.locator('.tbl-pop .tbl-back').click();
    await closePop();
    assert.equal((await page.locator('.tf-head').innerText()).includes('完成'), false, '隐藏列不在表头出现');

    // F：分组（select）→ 组头 / 折叠（#214 照飞书：选择条件 ▾ → 字段选择器 → 条件行 + 选项顺序/倒序）
    await openTool('group');
    assert.equal(await page.locator('.tbl-pophd .tbl-poptitle').innerText(), '设置分组条件');
    assert.equal(await page.locator('.tbl-pop').evaluate((el) => Math.round(el.getBoundingClientRect().width)), 518, '#214 分组浮层 518 宽');
    await page.locator('[data-tbl-group-add]').click();
    await page.locator('.tbl-pop [data-tbl-pick="state"]').click();
    assert.equal(await page.locator('.tbl-sortrow [data-tbl-group-field="state"]').count(), 1, '#214 分组条件行显示字段按钮');
    assert.equal(await page.locator('[data-tbl-groupdir]').count(), 2, '#214 分组方向两段：选项顺序 / 选项倒序');
    await closePop();
    const heads = await page.locator('.tbl-grouphead').allInnerTexts();
    assert.equal(heads.length, 3, 'select 按 options 分组：未开始 / 进行中 / 已完成');
    assert.ok(heads[0].includes('未开始') && heads[1].includes('进行中') && heads[2].includes('已完成'));
    // #214：选项倒序 → 组序反转为 已完成 / 进行中 / 未开始
    await openTool('group');
    await page.locator('[data-tbl-groupdir="desc"]').click();
    await closePop();
    const headsDesc = await page.locator('.tbl-grouphead').allInnerTexts();
    assert.ok(headsDesc[0].includes('已完成') && headsDesc[2].includes('未开始'), '选项倒序：组序反转');
    await openTool('group');
    await page.locator('[data-tbl-groupdir="asc"]').click();
    await closePop();
    assert.ok(heads[0].includes('条记录'), '#211 分组计数照飞书用「N 条记录」');
    await page.locator('.tbl-grouphead').first().click();
    assert.equal(await page.locator('.tf-row[data-tbl-row]').count(), 2, '折叠组头后组内行隐藏');
    await page.locator('.tbl-grouphead').first().click();
    // 清除分组
    await openTool('group');
    await page.locator('[data-tbl-group-clear]').click();
    await closePop();
    assert.equal(await page.locator('.tbl-grouphead').count(), 0);

    // G7：行高 → 高
    await openTool('rowHeight');
    await page.locator('[data-tbl-rowheight="tall"]').click();
    await closePop();
    assert.equal(await page.locator('.tf-body').getAttribute('data-row-height'), 'tall');

    // G8：填色 → 「已完成」蓝（#214 照飞书：518 宽 / 标题「设置填色条件」+ ?）
    await openTool('color');
    assert.equal(await page.locator('.tbl-pophd .tbl-poptitle').innerText(), '设置填色条件');
    assert.equal(await page.locator('.tbl-pop .tbl-help').count(), 1, '#214 填色面板标题旁 ? 图标');
    assert.equal(await page.locator('.tbl-pop').evaluate((el) => Math.round(el.getBoundingClientRect().width)), 518, '#214 填色面板 518 宽');
    const colorRow = page.locator('.tbl-colorrow[data-tbl-color="state"]').filter({ hasText: '已完成' });
    await colorRow.locator('button[aria-label*="填蓝"]').click();
    await closePop();
    assert.ok(await page.locator('.tf-row[data-tbl-row="2"] .tf-td.tbl-fill-blue').count() >= 1, '已完成 格子着色');

    // #209：单选格 = 胶囊 + × + 可搜索下拉「查找或创建选项」（选已有 / 创建新选项）
    const stateCell = page.locator('[data-cell="0:state"]');
    await stateCell.click();
    await page.locator('.tf-pick .tbl-search-input').waitFor({ timeout: 5000 });
    assert.equal(await page.locator('.tf-pick .tbl-search-input').getAttribute('placeholder'), '查找或创建选项');
    assert.equal(await page.locator('.tf-pick [data-tf-option]').count(), 3, '下拉列出全部选项');
    assert.equal(await page.locator('.tf-pick .tf-optrow .tbl-check').count(), 0, '#211 下拉选项不画右侧对勾（选中项用灰底）');
    assert.equal(await page.locator('.tf-pick [data-tf-option="进行中"]').evaluate((el) => getComputedStyle(el).backgroundColor), 'rgb(237, 238, 240)', '#211 选中项灰底 #EDEEF0');
    assert.equal(await page.locator('.tf-pick .tf-optrow .tf-pill').first().evaluate((el) => getComputedStyle(el).height), '24px', '#211 下拉里的编辑胶囊仍是 24 高');
    await page.locator('.tf-pick [data-tf-option="已完成"]').click();
    await page.waitForTimeout(100);
    assert.ok((await page.locator('[data-cell="0:state"]').innerText()).includes('已完成'), '选中后胶囊显示选项');
    // #210：未激活的单选格没有常显的 × / 箭头；点格子中线只打开下拉，不会误清空
    await page.locator('[data-cell="1:state"]').click();
    await page.locator('.tf-pick').waitFor({ timeout: 3000 });
    assert.ok((await page.locator('[data-cell="1:state"]').innerText()).includes('未开始'), '点单选格打开下拉、值没被隐藏的 × 误清');
    await page.keyboard.press('Escape');
    await page.locator('.tbl-pop').waitFor({ state: 'detached', timeout: 3000 });
    await page.locator('[data-cell="0:state"]').click();
    await page.locator('.tf-pick .tbl-search-input').fill('新选项');
    await page.locator('.tf-pick [data-tf-create-option="新选项"]').waitFor({ timeout: 3000 });
    await page.locator('.tf-pick [data-tf-create-option="新选项"]').click();
    await page.waitForTimeout(120);
    assert.ok((await page.locator('[data-cell="0:state"]').innerText()).includes('新选项'), '创建并选中新选项');
    // 清空按钮 ×（照飞书：× 只在激活单元格出现——先点开下拉再点 ×）
    await page.locator('[data-cell="0:state"]').click();
    await page.locator('[data-cell="0:state"] .tf-pill-x').click();
    await page.waitForTimeout(100);
    assert.ok((await page.locator('[data-cell="0:state"]').innerText()).includes('（未选）'), '× 清空回（未选）');
    // 再选回已完成（后面保存断言用）
    await page.locator('.tf-pick [data-tf-option="已完成"]').click();
    await page.waitForTimeout(100);

    // I：记录详情（Peek 列视图）：行菜单「打开记录」→ Peek → 编辑同步 → 深链 → 关闭
    await page.locator('.tf-row[data-tbl-row="0"] .tf-row-more').click();
    await page.locator('[data-tbl-row-open]').click();
    await page.locator('.tbl-peek').waitFor({ timeout: 10_000 });
    assert.ok((await page.locator('.tbl-peek .peek-crumb-field').innerText()).includes('甲'), 'Peek 头部标题 = 主列值');
    assert.equal(await page.locator('.tbl-rec [data-tbl-recfield]').count(), 4, '记录详情按当前视图可见列（完成 已隐藏）');
    const hashOpen = await page.evaluate(() => location.hash);
    assert.ok(hashOpen.includes(`peek=${encodeURIComponent(tableKey)}`), 'Peek 深链写入 ?peek=');
    await page.locator('.tbl-rec [data-tbl-recfield="name"] input').fill('甲改');
    await page.waitForTimeout(120);
    assert.equal(await page.locator('.tf-body .tf-row[data-tbl-row="0"] [data-cell="0:name"]').inputValue(), '甲改', 'I6：详情改值 → 主表立刻变');
    await saveNow();
    await page.reload({ waitUntil: 'networkidle' });
    await page.locator('.tbl-peek').waitFor({ timeout: 20_000 });
    assert.ok((await page.locator('.tbl-peek .peek-crumb-field').innerText()).includes('甲改'), '刷新后 Peek 深链重开且值保留');
    await page.locator('.peek-close').click();
    await page.locator('.tbl-peek').waitFor({ state: 'detached', timeout: 5000 });
    assert.equal((await page.evaluate(() => location.hash)).includes('peek='), false, '关闭 Peek 清掉 peek 参数');

    // #210：双击行（非控件区）也能打开这一行的 Peek 列视图；单选值在 Peek 里是胶囊
    await page.locator('.tf-row[data-tbl-row="1"] .tf-td.tf-calc').dblclick();
    await page.locator('.tbl-peek').waitFor({ timeout: 10_000 });
    assert.ok((await page.locator('.tbl-peek .peek-crumb-field').innerText()).includes('乙'), '双击行打开的是这一行记录');
    assert.ok(await page.locator('.tbl-rec .tf-pill').count() >= 1, 'Peek 列视图里单选值是胶囊');
    await page.locator('.peek-close').click();
    await page.locator('.tbl-peek').waitFor({ state: 'detached', timeout: 5000 });

    // H：视图新建 / 重命名 / 切换 / 保存持久化
    await page.locator('.tbl-vadd').click();
    await page.waitForTimeout(100);
    assert.equal(await page.locator('.tbl-vtab').count(), 2, '＋ 新建视图 2');
    assert.ok((await page.locator('.tbl-vtab.on').innerText()).includes('视图 2'));
    await page.locator('.tbl-vtab.on').dblclick();
    await page.locator('.tbl-vrename').fill('第二阶段');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(100);
    assert.ok((await page.locator('.tbl-vtab').nth(1).innerText()).includes('第二阶段'));
    // H5：在视图 2 改行高 = 短 → 切回视图 1 仍是高
    await openTool('rowHeight');
    await page.locator('[data-tbl-rowheight="short"]').click();
    await closePop();
    assert.equal(await page.locator('.tf-body').getAttribute('data-row-height'), 'short');
    await page.locator('.tbl-vtab').first().click();
    await page.waitForTimeout(100);
    assert.ok((await page.locator('.tbl-vtab.on').innerText()).includes('视图 1'));
    assert.equal(await page.locator('.tf-body').getAttribute('data-row-height'), 'tall', '切视图立刻按该视图配置呈现');
    // 切回视图 2 再切回视图 1 后保存
    await page.locator('.tbl-vtab').nth(1).click();
    await page.waitForTimeout(80);
    assert.equal(await page.locator('.tf-body').getAttribute('data-row-height'), 'short');
    await page.locator('.tbl-vtab').first().click();
    await page.waitForTimeout(80);
    await saveNow();
    const saved = await api(`/api/entries/${id}`);
    const doc = saved.values[tableKey];
    assert.equal(doc.views.length, 2, '两个视图写回字段值（H6 / J2）');
    assert.equal(doc.activeView, 'v1');
    assert.equal(doc.views[0].rowHeight, 'tall');
    assert.deepEqual(doc.views[0].hiddenFields, ['done']);
    assert.deepEqual(doc.views[0].sorts, [{ field: 'qty', dir: 'desc' }]);
    assert.deepEqual(doc.views[0].colors, { state: { 已完成: 'blue' } });
    assert.deepEqual(doc.views[1].hiddenFields, ['done'], '新建视图复制当前配置（H4）');
    assert.equal(doc.views[1].name, '第二阶段');
    assert.equal(doc.views[1].rowHeight, 'short', '视图 2 改了行高低');
    assert.equal(doc.views[0].rowHeight, 'tall');
    assert.equal(typeof doc.columns[1].width, 'number', 'A7：列宽写回列定义 width');
    assert.deepEqual(doc.rows.length, 3, '视图配置不影响行数据');
    // 刷新后保持
    await page.reload({ waitUntil: 'networkidle' });
    await page.locator('.tablefield .tf-head').waitFor({ timeout: 20_000 });
    assert.equal(await page.locator('.tbl-vtab').count(), 2, '刷新后视图还在');
    assert.ok((await page.locator('.tbl-vtab').nth(1).innerText()).includes('第二阶段'));
    // 删除视图：删一个剩一个；只剩一个时删除项禁用
    await page.locator('.tbl-vmore').click();
    await page.locator('.tbl-rowmenu .tbl-row.danger').click();
    await page.waitForTimeout(150);
    assert.equal(await page.locator('.tbl-vtab').count(), 1, '删除一个视图');
    await page.locator('.tbl-vmore').click();
    assert.equal(await page.locator('.tbl-rowmenu .tbl-row.danger').isDisabled(), true, 'H4：不能删除最后一个视图');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(100);

    // #214 另存为新视图：带排序条件的面板底部出现蓝色链接，点击复制当前视图并切过去
    await openTool('sort');
    assert.equal(await page.locator('.tbl-saveas').innerText(), '另存为新视图');
    await page.locator('.tbl-saveas').click();
    await page.waitForTimeout(200);
    assert.equal(await page.locator('.tbl-vtab').count(), 2, '#214 另存为新视图：新增一个视图并切过去');
    assert.ok((await page.locator('.tbl-vtab.on').innerText()).includes('视图 2'));
    await page.keyboard.press('Escape');

    // #214 添加记录分体 ▾：弹真实菜单（添加并打开详情 / 仅添加一行）
    const rowsBefore = await page.locator('.tf-body .tf-row[data-tbl-row]').count();
    await page.locator('.tbl-tool-caret').click();
    await page.locator('.tbl-rowmenu [role="menuitem"]').first().waitFor({ timeout: 5000 });
    assert.ok((await page.locator('.tbl-rowmenu').innerText()).includes('仅添加一行'));
    // #214：▾ 再点一次应关闭菜单（data-popover-ignore 防 pointerdown 先关后 onClick 重开）
    await page.locator('.tbl-tool-caret').click();
    await page.locator('.tbl-rowmenu').waitFor({ state: 'detached', timeout: 3000 });
    await page.locator('.tbl-tool-caret').click();
    await page.locator('.tbl-rowmenu [role="menuitem"]', { hasText: '仅添加一行' }).click();
    await page.waitForTimeout(150);
    assert.equal(await page.locator('.tf-body .tf-row[data-tbl-row]').count(), rowsBefore + 1, '#214 ▾ 菜单「仅添加一行」真实加一行');
    // 「添加记录并打开详情」真实打开新行 Peek
    await page.locator('.tbl-tool-caret').click();
    await page.locator('.tbl-rowmenu [role="menuitem"]', { hasText: '添加记录并打开详情' }).click();
    await page.locator('.tbl-peek').waitFor({ timeout: 10_000 });
    await page.locator('.peek-close').click();
    await page.locator('.tbl-peek').waitFor({ state: 'detached', timeout: 5000 });

    assert.deepEqual(errors, [], `浏览器报错：${errors.join(' | ')}`);
  } catch (e) {
    throw new Error(`${e?.message || e}\n服务端日志:\n${log.join('')}`);
  } finally {
    if (browser) await browser.close();
    child.kill();
  }
});
