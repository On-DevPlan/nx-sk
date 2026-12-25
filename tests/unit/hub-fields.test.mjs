// svg-hub / html-hub 两个演示库字段的契约测试（任务 #169）。
//
// 钉住：
//   ① 值模型：多演示 × 多风格 × 最近 5 条编辑历史；脏输入不抛；
//   ② 保存：有变化才进历史、无变化 skipped、历史最多 5 条；恢复会先把当前推入历史；
//   ③ 风格：新增（可 copy-from）、切换、删除（至少保留一套）；非法操作返回 blocked；
//   ④ 字段行为：空文档 coerce 成 null、有演示落盘；预览壳拼装（html 补壳 / svg 撑满）；
//   ⑤ CLI service：add / put / style / history / update / rm 全链路写入字段值并在条目里读得回来。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { useTempHome } from '../helpers.mjs';

await useTempHome('nx-sk-hubfields-');

const shared = await import('../../src/shared/hub.ts');
const htmlField = await import('../../src/shared/fields/html-hub/index.ts');
const svgField = await import('../../src/shared/fields/svg-hub/index.ts');
const { behavior: htmlBehavior } = await import('../../src/core/fields/html-hub/index.ts');
const { behavior: svgBehavior } = await import('../../src/core/fields/svg-hub/index.ts');
const { inferFieldType } = await import('../../src/core/fields/policy.ts');
const { fieldScenarioText } = await import('../../src/shared/fieldScenario.ts');
const { addEntry, getEntry, addEntryField } = await import('../../src/modules/entries/service.ts');
const htmlHub = await import('../../src/modules/html-hub/service.ts');
const svgHub = await import('../../src/modules/svg-hub/service.ts');

const HTML_DEF = { key: 'f_hh', label: '原型库', type: 'html-hub' };
const SVG_DEF = { key: 'f_sh', label: '演示库', type: 'svg-hub' };

test('解析与归一：空 / 脏输入给空文档；字符串 JSON 能读回；同名演示只留第一个', () => {
  const blank = htmlField.parseHtmlHub(null);
  assert.equal(blank.schema, 'nx-sk/html-hub@1');
  assert.equal(htmlField.htmlHubHasContent(blank), false);
  assert.deepEqual(htmlField.parseHtmlHub('{bad json'), blank);
  assert.deepEqual(htmlField.parseHtmlHub({ bad: true }), blank);
  assert.deepEqual(htmlField.parseHtmlHub([1, 2]), blank);

  const doc = htmlField.parseHtmlHub(JSON.stringify({
    title: '库',
    demos: [
      { name: 'a', label: 'A', styles: [{ name: 'minimal', slots: { html: '<b>x</b>', css: '.x{}' } }] },
      { name: 'a', label: '重复', styles: [] },
      { name: 'b', styles: [{ name: 'dark', slots: { html: 'hi' }, history: Array.from({ length: 9 }, (_, i) => ({ id: 'h' + i, at: 'x', slots: {} })) }] },
    ],
  }));
  assert.equal(htmlField.htmlHubHasContent(doc), true);
  assert.equal(doc.demos.length, 2, '同名演示应去重');
  assert.equal(doc.demos[1].styles[0].history.length, 5, '历史最多保留 5 条');
  assert.equal(htmlField.htmlHubSummary(doc), '2 个演示 · 2 套风格');
  // 只有 svg 槽位有内容的文档：svg-hub 认，html-hub 不认它的槽位
  const svgDoc = svgField.parseSvgHub({ demos: [{ name: 'i', styles: [{ name: 'line', slots: { svg: '<svg/>' } }] }] });
  assert.equal(svgDoc.demos[0].styles[0].slots.svg, '<svg/>');
  assert.equal(svgDoc.demos[0].styles[0].slots.html, undefined);
});

test('字段行为：空文档 coerce 成 null；有演示按 doc 落盘；format 给人读行；inferFieldType 认 schema', () => {
  assert.equal(htmlBehavior.coerce(HTML_DEF, ''), null);
  assert.equal(htmlBehavior.coerce(HTML_DEF, { demos: [] }), null);
  assert.equal(svgBehavior.coerce(SVG_DEF, null), null);
  const doc = htmlBehavior.coerce(HTML_DEF, { demos: [{ name: 'btn', styles: [{ name: 'minimal', slots: { html: '<button/>' } }] }] });
  assert.equal(doc.demos[0].name, 'btn');
  const lines = htmlBehavior.format(HTML_DEF, doc, {});
  assert.ok(lines.some((l) => l.includes('btn')));
  assert.equal(htmlBehavior.format(HTML_DEF, null, {}), null, '空值走通用兜底（返回 null）');
  assert.equal(inferFieldType({ v: 1, schema: 'nx-sk/html-hub@1', demos: [] }), 'html-hub');
  assert.equal(inferFieldType({ v: 1, schema: 'nx-sk/svg-hub@1', demos: [] }), 'svg-hub');
  assert.equal(inferFieldType({ demos: [] }), 'text', '没有显式 schema 不猜 hub，避免误伤普通行对象');
  assert.equal(htmlBehavior.cell, false);
  assert.ok(htmlBehavior.describe.short.includes('HTML 原型库'));
  assert.ok(svgBehavior.describe.subcommands.some((s) => s.cli === 'svg-hub history restore'));
});

test('纯算子：加演示 → put 进历史（有变化才进、最多 5 条）→ 风格并存 / 切换 / 删除 → 回滚', () => {
  let doc = shared.parseHubDoc(null, 'html-hub');
  let res = shared.hubAddDemo(doc, { name: 'btn', label: '按钮', style: 'minimal', slots: { html: '<button>A</button>', css: '.a{}' } }, 'html-hub');
  assert.equal(res.status, 'ok');
  doc = res.doc;
  // 重名 → skipped
  res = shared.hubAddDemo(doc, { name: 'btn' }, 'html-hub');
  assert.equal(res.status, 'skipped');

  // 无变化 → skipped，不产生历史
  res = shared.hubPutSlots(doc, { demo: 'btn', style: 'minimal', slots: { html: '<button>A</button>' } }, 'html-hub');
  assert.equal(res.status, 'skipped');
  assert.equal(res.doc.demos[0].styles[0].history.length, 0);

  // 有变化 → 历史里推入「改动前」
  res = shared.hubPutSlots(doc, { demo: 'btn', style: 'minimal', slots: { html: '<button>B</button>' } }, 'html-hub');
  assert.equal(res.status, 'ok');
  assert.deepEqual(res.changed, ['html']);
  doc = res.doc;
  assert.equal(doc.demos[0].styles[0].slots.html, '<button>B</button>');
  assert.equal(doc.demos[0].styles[0].history.length, 1);
  assert.equal(doc.demos[0].styles[0].history[0].slots.html, '<button>A</button>', '历史存的是改动前');
  const firstHistoryId = doc.demos[0].styles[0].history[0].id;

  // 连续 7 次改动：历史最多留 5 条
  for (let i = 0; i < 7; i += 1) {
    res = shared.hubPutSlots(doc, { demo: 'btn', style: 'minimal', slots: { html: `<button>${i}</button>` } }, 'html-hub');
    doc = res.doc;
  }
  assert.equal(doc.demos[0].styles[0].history.length, 5);

  // 自动建新风格（put 到不存在的风格）
  res = shared.hubPutSlots(doc, { demo: 'btn', style: 'dark', slots: { html: '<button>dark</button>' } }, 'html-hub');
  assert.equal(res.status, 'ok');
  doc = res.doc;
  assert.equal(doc.demos[0].styles.length, 2);
  assert.equal(doc.demos[0].activeStyle, 'dark');

  // 新增风格可 copy-from
  res = shared.hubAddStyle(doc, { demo: 'btn', style: 'glass', copyFrom: 'dark', desc: '玻璃' }, 'html-hub');
  assert.equal(res.status, 'ok');
  doc = res.doc;
  assert.equal(shared.hubStyleOf(doc.demos[0], 'glass').slots.html, '<button>dark</button>');
  assert.equal(shared.hubStyleOf(doc.demos[0], 'glass').desc, '玻璃');

  // 切换风格
  res = shared.hubSwitchStyle(doc, { demo: 'btn', style: 'minimal' });
  assert.equal(res.status, 'ok');
  doc = res.doc;
  assert.equal(doc.demos[0].activeStyle, 'minimal');
  assert.equal(shared.hubSwitchStyle(doc, { demo: 'btn', style: 'minimal' }).status, 'skipped');

  // 删除风格
  res = shared.hubRemoveStyle(doc, { demo: 'btn', style: 'glass' });
  assert.equal(res.status, 'ok');
  doc = res.doc;
  assert.equal(doc.demos[0].styles.length, 2);

  // 只剩一套时不给删
  doc = shared.hubRemoveStyle(doc, { demo: 'btn', style: 'dark' }).doc;
  assert.equal(doc.demos[0].styles.length, 1);
  const blocked = shared.hubRemoveStyle(doc, { demo: 'btn', style: 'minimal' });
  assert.equal(blocked.status, 'blocked');
  assert.match(blocked.reason, /唯一/);

  // 旧快照不在历史里了（超过 5 条被挤掉）→ blocked
  const stale = shared.hubRestoreHistory(doc, { demo: 'btn', style: 'minimal', snapshot: firstHistoryId }, 'html-hub');
  assert.equal(stale.status, 'blocked');

  // 恢复最新快照：先推当前进历史，再写回快照内容
  const latest = doc.demos[0].styles[0].history[0];
  const beforeRestore = doc.demos[0].styles[0].slots.html;
  res = shared.hubRestoreHistory(doc, { demo: 'btn', style: 'minimal', snapshot: latest.id }, 'html-hub');
  assert.equal(res.status, 'ok');
  doc = res.doc;
  assert.equal(doc.demos[0].styles[0].slots.html, latest.slots.html);
  assert.equal(doc.demos[0].styles[0].history[0].slots.html, beforeRestore, '恢复前状态应入历史');
});

test('预览壳：html 片段补壳居中 / 整页文档只补缺失部分；svg 撑满并在空时给占位', () => {
  const frag = shared.buildHtmlPreview({ html: '<button>x</button>', css: '.b{}', js: 'console.log(1)' });
  assert.ok(frag.includes('<!doctype html>'));
  assert.ok(frag.includes('<style>\n.b{}\n</style>'));
  assert.ok(frag.includes('<button>x</button>'));
  assert.ok(frag.includes('<script>\nconsole.log(1)\n</script>'));
  const full = shared.buildHtmlPreview({ html: '<!doctype html><html><head></head><body><p>p</p></body></html>', css: '.b{}', js: 'x()' });
  assert.ok(full.includes('<style>\n.b{}\n</style>\n</head>'));
  assert.ok(full.includes('<script>\nx()\n</script>\n</body>'));
  assert.equal((full.match(/<html/g) || []).length, 1, '整页文档不应再套一层壳');

  const svg = shared.buildSvgPreview({ svg: '<svg viewBox="0 0 24 24"></svg>', css: '.s{}' });
  assert.ok(svg.includes('#app>svg'));
  assert.ok(svg.includes('<svg viewBox="0 0 24 24"></svg>'));
  assert.ok(svg.includes('.s{}'));
  const blank = shared.hubPreviewDocument('svg-hub', { svg: '', css: '', js: '' });
  assert.ok(blank.includes('还没有代码'));
});

test('scenario：两个 hub 都有业务场景与专用定位（不出现空值字样）', () => {
  for (const type of ['svg-hub', 'html-hub']) {
    const text = fieldScenarioText({ entryId: 'e_1', key: 'f_1', label: '库', type }, { value: null });
    assert.ok(text.includes(`nx-sk ${type} get --entry e_1 --field f_1 --json`), `${type} 定位命令不对`);
    assert.ok(text.includes(`nx-sk ${type} put`), `${type} 缺 put SOP`);
    assert.ok(text.includes(`nx-sk ${type} history restore`), `${type} 缺 history SOP`);
    assert.equal(/undefined|null/.test(text), false, `${type} 场景文本里出现空值字样`);
  }
});

test('CLI service 全链路（html-hub）：字段建好后 add / put / style / history / update / rm 写入条目并可读回', async () => {
  const entry = await addEntry({ title: 'HTML 原型测试', desc: '演示库字段测试' });
  await addEntryField(entry.id, { name: '原型库', type: 'html-hub' });

  // add（dry-run 不落盘）
  const dry = await htmlHub.addDemo({ entry: entry.id, field: '原型库', demo: 'login-btn', label: '登录按钮', style: 'minimal', 'code-html': '<button>登录</button>', 'dry-run': true });
  assert.equal(dry.status, 'skipped');
  const before = await htmlHub.listDemos({ entry: entry.id, field: '原型库' });
  assert.equal(before.total, 0, 'dry-run 不应落盘');

  const added = await htmlHub.addDemo({
    entry: entry.id, field: '原型库', demo: 'login-btn', label: '登录按钮', desc: '登录场景',
    style: 'minimal', tags: ['button', 'login'], 'code-html': '<button class="btn">登录</button>', 'code-css': '.btn{padding:8px}',
  });
  assert.equal(added.status, 'ok');
  assert.equal(added.demo.name, 'login-btn');

  // 省略 --field 也能定位（条目里只有一个 html-hub）
  const listed = await htmlHub.listDemos({ entry: entry.id });
  assert.equal(listed.total, 1);
  assert.deepEqual(listed.demos[0].tags, ['button', 'login']);
  const filtered = await htmlHub.listDemos({ entry: entry.id, search: '登录' });
  assert.equal(filtered.count, 1);
  const noHit = await htmlHub.listDemos({ entry: entry.id, tag: ['nope'] });
  assert.equal(noHit.count, 0);

  // put：无变化 skipped / 有变化进历史 / dry-run 不落盘
  const same = await htmlHub.putSlots({ entry: entry.id, field: '原型库', demo: 'login-btn', style: 'minimal', 'code-html': '<button class="btn">登录</button>' });
  assert.equal(same.status, 'skipped');
  const dryPut = await htmlHub.putSlots({ entry: entry.id, field: '原型库', demo: 'login-btn', style: 'minimal', 'code-html': '<button>改</button>', 'dry-run': true });
  assert.equal(dryPut.status, 'skipped');
  assert.equal(dryPut.dryRun, true);
  const put = await htmlHub.putSlots({ entry: entry.id, field: '原型库', demo: 'login-btn', style: 'minimal', 'code-html': '<button class="btn">登录中</button>' });
  assert.equal(put.status, 'ok');
  assert.equal(put.historyCount, 1);

  // style add（copy-from）→ switch → 历史独立 → rm
  const st = await htmlHub.addStyle({ entry: entry.id, field: '原型库', demo: 'login-btn', style: 'dark', 'copy-from': 'minimal', desc: '深色版' });
  assert.equal(st.status, 'ok');
  assert.deepEqual(st.styles, ['minimal', 'dark']);
  const sw = await htmlHub.switchStyle({ entry: entry.id, field: '原型库', demo: 'login-btn', style: 'minimal' });
  assert.equal(sw.status, 'ok');
  assert.equal(sw.activeStyle, 'minimal');
  const stRm = await htmlHub.rmStyle({ entry: entry.id, field: '原型库', demo: 'login-btn', style: 'dark' });
  assert.equal(stRm.status, 'ok');

  // history list / read / restore
  const hl = await htmlHub.historyList({ entry: entry.id, field: '原型库', demo: 'login-btn', style: 'minimal' });
  assert.equal(hl.history.length, 1);
  const hr = await htmlHub.historyRead({ entry: entry.id, field: '原型库', demo: 'login-btn', style: 'minimal', snapshot: hl.history[0].id });
  assert.equal(hr.slots.html, '<button class="btn">登录</button>');
  const restore = await htmlHub.historyRestore({ entry: entry.id, field: '原型库', demo: 'login-btn', style: 'minimal', snapshot: hl.history[0].id });
  assert.equal(restore.status, 'ok');
  assert.equal(restore.historyCount, 2, '恢复前状态也入历史');

  // get：整份 / 演示 / 风格
  const got = (await htmlHub.getHub({ entry: entry.id, field: '原型库', demo: 'login-btn', style: 'minimal' }));
  assert.equal(got.slots.html, '<button class="btn">登录</button>');
  assert.equal(got.demo.name, 'login-btn');
  const whole = (await htmlHub.getHub({ entry: entry.id, field: '原型库' }));
  assert.equal(whole.doc.demos.length, 1);


  // update：改名 + 标签
  const upd = await htmlHub.updateDemo({ entry: entry.id, field: '原型库', demo: 'login-btn', to: 'login-button', label: '登录按钮 v2', tags: 'button,form' });
  assert.equal(upd.status, 'ok');
  assert.equal(upd.demo.name, 'login-button');
  assert.deepEqual(upd.demo.tags, ['button', 'form']);

  // 条目里读得回来（CLI 看到的形状与 entry get --json 同一份）
  const entryNow = await getEntry(entry.id);
  const values = Object.values(entryNow.values).filter(Boolean);
  assert.equal(values.length, 1);
  assert.equal(values[0].schema, 'nx-sk/html-hub@1');
  assert.equal(values[0].demos[0].name, 'login-button');

  // rm
  const rm = await htmlHub.rmDemo({ entry: entry.id, field: '原型库', demo: 'login-button' });
  assert.equal(rm.status, 'ok');
  assert.equal((await htmlHub.listDemos({ entry: entry.id, field: '原型库' })).total, 0);
});

test('CLI service（svg-hub）：槽位用 svg / css / js，错误定位可读', async () => {
  const entry = await addEntry({ title: 'SVG 演示测试', desc: '演示库字段测试' });
  await addEntryField(entry.id, { name: '演示库', type: 'svg-hub' });
  const added = await svgHub.addDemo({
    entry: entry.id, field: '演示库', demo: 'search', label: '搜索', style: 'line',
    'code-svg': '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/></svg>',
  });
  assert.equal(added.status, 'ok');

  // html 槽位对 svg-hub 无效 → 没有可保存内容 → 报可读错误
  await assert.rejects(
    () => svgHub.putSlots({ entry: entry.id, field: '演示库', demo: 'search', style: 'line', 'code-html': '<div/>' }),
    /没有要保存的内容/,
  );
  // 不存在的演示 / 风格 → notFound 文案列出可选项
  await assert.rejects(
    () => svgHub.getHub({ entry: entry.id, field: '演示库', demo: 'nope' }),
    /演示不存在.*search/,
  );
  await assert.rejects(
    () => svgHub.switchStyle({ entry: entry.id, field: '演示库', demo: 'search', style: 'nope' }),
    /风格不存在.*line/,
  );
  // 字段类型不匹配时报清楚
  await assert.rejects(
    () => htmlHub.listDemos({ entry: entry.id, field: '演示库' }),
    /没有字段|不是 html-hub/,
  );
});
