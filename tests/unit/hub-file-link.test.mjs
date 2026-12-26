// html-hub 文件链接模式（任务 #177）：值模型 / 路径归一 / 导入与读盘 / put 写回 / 历史回滚 / unlink。
//
// 钉住：
//   ① 文件根目录 ~/nx-sk/html-hub/ 与附件中心 ~/nx-sk/files/ 并列；
//   ② HubStyle.link 在 parse 后保留，非法相对路径 / 绝对路径 / .. 被丢弃（脏输入不抛）；
//   ③ 简单模式：add --file 单个 .html（连带引用的 css/js）导入并按链接加载；
//   ④ 复杂模式：link --file 目录组（index.html + css/js）整目录导入；
//   ⑤ get 按链接读盘（改磁盘文件后能读到新内容）；put 写回文件并进历史；history restore 写回文件；
//   ⑥ unlink 把源码落回 JSON、去掉 link；内联模式与 svg-hub 行为不变；
//   ⑦ scenario 明确指出两种模式与文件位置；预览原样流路由通配能匹配嵌套相对路径。
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { test } from 'node:test';
import { useTempHome } from '../helpers.mjs';

const home = await useTempHome('nx-sk-hublink-');

const shared = await import('../../src/shared/hub.ts');
const linkShared = await import('../../src/shared/hub-link.ts');
const linkOps = await import('../../src/shared/hub-link-ops.ts');
const { fieldScenarioText } = await import('../../src/shared/fieldScenario.ts');
const { htmlHubDir, filesDir } = await import('../../src/core/paths.ts');
const { hubFileInfo, hubFilesRoot } = await import('../../src/core/hub-files.ts');
const { addEntry, addEntryField, getEntry } = await import('../../src/modules/entries/service.ts');
const htmlHub = await import('../../src/modules/html-hub/service.ts');
const svgHub = await import('../../src/modules/svg-hub/service.ts');
const { matchRoute } = await import('../../src/runtime/api.ts');


test('根目录：html-hub 与附件中心 files/ 并列（都在 NX_SK_HOME 下）', () => {
  assert.equal(dirname(htmlHubDir()), home);
  assert.equal(dirname(filesDir()), home);
  assert.equal(basename(htmlHubDir()), 'html-hub');
  assert.notEqual(htmlHubDir(), filesDir());
  assert.equal(hubFilesRoot(), htmlHubDir());
});

test('链接归一：合法相对路径保留；绝对路径 / .. / 非 html / 脏值丢弃；svg-hub 不认 link', () => {
  const ok = linkShared.normalizeHubLink({ html: './login\\index.html', css: 'style.css', js: './app.js' });
  assert.deepEqual(ok, { html: 'login/index.html', css: 'style.css', js: 'app.js' });
  for (const bad of [
    null, undefined, 'x', [], [], { html: '' }, { html: '../x.html' }, { html: '/etc/x.html' },
    { html: 'C:/x.html' }, { html: 'login/index.php' }, { html: 'http://x/y.html' },
  ]) {
    assert.equal(linkShared.normalizeHubLink(bad), undefined, JSON.stringify(bad));
  }
  assert.equal(linkShared.normalizeHubRelPath('a/../b'), null);
  assert.equal(linkShared.normalizeHubRelPath('a//b'), null);

  const doc = shared.parseHubDoc({
    demos: [{
      name: 'x',
      styles: [
        { name: 'file', slots: {}, link: { html: 'x/index.html', css: '../escape.css' } },
        { name: 'bad', slots: {}, link: { html: '../escape.html' } },
      ],
    }],
  }, 'html-hub');
  assert.deepEqual(doc.demos[0].styles[0].link, { html: 'x/index.html' }, '非法 css 被丢，html 保留');
  assert.equal(doc.demos[0].styles[1].link, undefined, '越界 html 链接被丢弃');
  assert.equal(shared.formatHubDoc(doc, 'html-hub').some((l) => l.includes('文件链接 → x/index.html')), true);

  const svgDoc = shared.parseHubDoc({
    demos: [{ name: 'x', styles: [{ name: 's', slots: { svg: '<svg/>' }, link: { html: 'x/a.html' } }] }],
  }, 'svg-hub');
  assert.equal(svgDoc.demos[0].styles[0].link, undefined, 'svg-hub 忽略 link');
});

test('纯算子：hubAddDemo（带 link）清空 slots；hubLinkStyle 把内联源码推入历史；hubUnlinkStyle 落回内联', () => {
  let doc = shared.parseHubDoc(null, 'html-hub');
  let res = shared.hubAddDemo(doc, { name: 'btn', style: 'minimal', slots: { html: '<b>x</b>' }, link: { html: 'btn/x.html' } }, 'html-hub');
  assert.equal(res.status, 'ok');
  doc = res.doc;
  assert.deepEqual(doc.demos[0].styles[0].link, { html: 'btn/x.html' });
  assert.equal(doc.demos[0].styles[0].slots.html, '', 'link 模式不存内联 slots');

  // 内联 → link：旧内联源码进历史
  res = shared.hubAddDemo(shared.parseHubDoc(null, 'html-hub'), { name: 'card', style: 'minimal', slots: { html: '<i>c</i>' } }, 'html-hub');
  const inlineDoc = res.doc;
  res = linkOps.hubLinkStyle(inlineDoc, { demo: 'card', style: 'minimal', link: { html: 'card/c.html' } }, 'html-hub');
  assert.equal(res.status, 'ok');
  assert.equal(res.doc.demos[0].styles[0].history.length, 1);
  assert.equal(res.doc.demos[0].styles[0].history[0].slots.html, '<i>c</i>');
  assert.equal(res.doc.demos[0].styles[0].slots.html, '');
  // 同一链接再来 → skipped
  assert.equal(linkOps.hubLinkStyle(res.doc, { demo: 'card', style: 'minimal', link: { html: 'card/c.html' } }, 'html-hub').status, 'skipped');
  // unlink 落回内联
  res = linkOps.hubUnlinkStyle(res.doc, { demo: 'card', style: 'minimal', slots: { html: '<i>c2</i>', css: '.c{}' } }, 'html-hub');
  assert.equal(res.status, 'ok');
  assert.equal(res.doc.demos[0].styles[0].link, undefined);
  assert.equal(res.doc.demos[0].styles[0].slots.html, '<i>c2</i>');
  // 非链接风格 unlink → blocked
  assert.equal(linkOps.hubUnlinkStyle(res.doc, { demo: 'card', style: 'minimal', slots: {} }, 'html-hub').status, 'blocked');
  // svg-hub 不支持
  assert.equal(linkOps.hubLinkStyle(shared.parseHubDoc(null, 'svg-hub'), { demo: 'x', link: { html: 'x/a.html' } }, 'svg-hub').status, 'blocked');
});

test('scenario：明确指出两种模式 + 文件位置（~/nx-sk/html-hub/ 与附件中心并列）', () => {
  const text = fieldScenarioText({ entryId: 'e_1', key: 'f_1', label: '原型库', type: 'html-hub' }, { value: null });
  assert.match(text, /内联模式/);
  assert.match(text, /文件链接模式/);
  assert.match(text, /~\/nx-sk\/html-hub\//);
  assert.match(text, /附件中心/);
  assert.match(text, /并列/);
  assert.match(text, /html-hub add .* --file/);
  assert.match(text, /html-hub link/);
  assert.match(text, /html-hub unlink/);
  assert.equal(/undefined|null/.test(text), false);
});

test('CLI service 全链路：单文件 add --file → 按链接读盘 → put 写回文件进历史 → restore 写回 → unlink', async () => {
  const entry = await addEntry({ title: '文件链接原型', desc: 'html-hub 文件链接模式测试' });
  await addEntryField(entry.id, { name: '原型库', type: 'html-hub' });
  const field = { entry: entry.id, field: '原型库' };

  // 准备一个外部本地单文件（引用同目录 style.css / app.js）
  const srcDir = await mkdtemp(join(tmpdir(), 'nx-sk-hublink-src-'));
  const srcHtml = join(srcDir, 'login.html');
  await writeFile(srcHtml, '<!doctype html><html><head><link rel="stylesheet" href="style.css"></head><body><button id="go">登录</button><script src="app.js"></script></body></html>', 'utf8');
  await writeFile(join(srcDir, 'style.css'), '#go{color:red}', 'utf8');
  await writeFile(join(srcDir, 'app.js'), 'console.log(1)', 'utf8');

  // dry-run 不复制不落盘
  const dry = await htmlHub.addDemo({ ...field, demo: 'login', 'file': srcHtml, 'dry-run': true });
  assert.equal(dry.status, 'skipped');
  assert.equal(dry.dryRun, true);
  assert.equal(existsSync(join(home, 'html-hub')), false, 'dry-run 不应创建 html-hub 目录');

  // add --file：导入 + 落盘链接
  const added = await htmlHub.addDemo({ ...field, demo: 'login', label: '登录按钮', style: 'minimal', 'file': srcHtml, 'dry-run': false });
  assert.equal(added.status, 'ok');
  assert.deepEqual(added.link, { html: 'login/login.html', css: 'login/style.css', js: 'login/app.js' });
  assert.equal(added.copied, true);
  assert.equal(existsSync(join(home, 'html-hub', 'login', 'login.html')), true);
  assert.equal(existsSync(join(home, 'html-hub', 'login', 'style.css')), true);
  assert.equal(existsSync(join(home, 'html-hub', 'login', 'app.js')), true);
  // 落盘 JSON 里只有 link、没有内联 slots
  const rawEntry = await getEntry(entry.id);
  const rawDoc = Object.values(rawEntry.values).find((v) => v && v.schema === 'nx-sk/html-hub@1');
  assert.deepEqual(rawDoc.demos[0].styles[0].link, { html: 'login/login.html', css: 'login/style.css', js: 'login/app.js' });
  assert.equal(rawDoc.demos[0].styles[0].slots.html, '');

  // get 按链接读盘
  let got = await htmlHub.getHub({ ...field, demo: 'login', style: 'minimal' });
  assert.equal(got.mode, 'file');
  assert.deepEqual(got.link, { html: 'login/login.html', css: 'login/style.css', js: 'login/app.js' });
  assert.match(got.slots.html, /<button id="go">登录<\/button>/);
  assert.equal(got.slots.css, '#go{color:red}');
  assert.equal(got.slots.js, 'console.log(1)');
  assert.equal(got.missing.length, 0);
  assert.match(got.fileRoot, /html-hub$/);

  // 改磁盘文件后 get 读到新内容（证明是真按链接加载，不是快照）
  await writeFile(join(home, 'html-hub', 'login', 'login.html'), '<button id="go">登录中</button>', 'utf8');
  got = await htmlHub.getHub({ ...field, demo: 'login', style: 'minimal' });
  assert.equal(got.slots.html, '<button id="go">登录中</button>');

  // list / 整份 get 的简报带 mode / link 与按链接算出的大小
  const listed = await htmlHub.listDemos({ ...field });
  assert.equal(listed.demos[0].styles[0].mode, 'file');
  assert.equal(listed.demos[0].styles[0].link.html, 'login/login.html');
  assert.ok(listed.demos[0].styles[0].sizes.css > 0);
  const whole = await htmlHub.getHub({ ...field });
  assert.equal(whole.demos[0].styles[0].mode, 'file');

  // put 改 css：写回本地文件 + 进历史
  const put = await htmlHub.putSlots({ ...field, demo: 'login', style: 'minimal', 'code-css': '#go{color:blue}' });
  assert.equal(put.status, 'ok');
  assert.equal(put.historyCount, 1);
  assert.ok(put.filesWritten.includes('login/style.css'));
  assert.equal(await readFile(join(home, 'html-hub', 'login', 'style.css'), 'utf8'), '#go{color:blue}');
  got = await htmlHub.getHub({ ...field, demo: 'login', style: 'minimal' });
  assert.equal(got.slots.css, '#go{color:blue}');
  // JSON 仍不存 slots / 历史快照（v17：整张卡片内容在 long-data，字段里只在演示上留链接与计数）
  const afterPut = Object.values((await getEntry(entry.id)).values).find((v) => v && v.schema === 'nx-sk/html-hub@1');
  assert.equal(afterPut.demos[0].styles[0].slots.css, '');
  assert.match(afterPut.demos[0].data, /^long-data:ld_/);
  assert.equal(afterPut.demos[0].styles[0].data, undefined, '风格不再持有 long-data 链接');
  assert.equal(afterPut.demos[0].styles[0].history.length, 0, '紧凑字段值不含历史快照');
  assert.equal(afterPut.demos[0].styles[0].historyCount, 1);

  // put 无变化 → skipped；dry-run → 不写盘
  assert.equal((await htmlHub.putSlots({ ...field, demo: 'login', style: 'minimal', 'code-css': '#go{color:blue}' })).status, 'skipped');
  const dryPut = await htmlHub.putSlots({ ...field, demo: 'login', style: 'minimal', 'code-css': '#go{color:green}', 'dry-run': true });
  assert.equal(dryPut.dryRun, true);
  assert.equal(await readFile(join(home, 'html-hub', 'login', 'style.css'), 'utf8'), '#go{color:blue}');

  // history list / restore：快照写回本地文件
  const hl = await htmlHub.historyList({ ...field, demo: 'login', style: 'minimal' });
  assert.equal(hl.history.length, 1);
  const restored = await htmlHub.historyRestore({ ...field, demo: 'login', style: 'minimal', snapshot: hl.history[0].id });
  assert.equal(restored.status, 'ok');
  assert.equal(await readFile(join(home, 'html-hub', 'login', 'style.css'), 'utf8'), '#go{color:red}');
  got = await htmlHub.getHub({ ...field, demo: 'login', style: 'minimal' });
  assert.equal(got.slots.css, '#go{color:red}');
  const afterRestore = Object.values((await getEntry(entry.id)).values).find((v) => v && v.schema === 'nx-sk/html-hub@1');
  assert.equal(afterRestore.demos[0].styles[0].slots.css, '');
  assert.equal(afterRestore.demos[0].styles[0].history.length, 0);
  assert.equal(afterRestore.demos[0].styles[0].historyCount, 2);

  // 新增风格并 copy-from 文件链接风格：复制到内联源码
  const st = await htmlHub.addStyle({ ...field, demo: 'login', style: 'inline-copy', 'copy-from': 'minimal' });
  assert.equal(st.status, 'ok');
  const copied = await htmlHub.getHub({ ...field, demo: 'login', style: 'inline-copy' });
  assert.equal(copied.mode, 'inline');
  assert.equal(copied.slots.css, '#go{color:red}');

  // unlink：文件内容落回 JSON slots，link 去掉；文件仍保留
  const un = await htmlHub.unlinkStyle({ ...field, demo: 'login', style: 'minimal' });
  assert.equal(un.status, 'ok');
  const afterUn = Object.values((await getEntry(entry.id)).values).find((v) => v && v.schema === 'nx-sk/html-hub@1');
  const unStyle = afterUn.demos[0].styles.find((s) => s.name === 'minimal');
  assert.equal(unStyle.link, undefined);
  assert.equal(unStyle.slots.css, '', '紧凑字段值不存源码（内容在 long-data）');
  assert.match(afterUn.demos[0].data, /^long-data:ld_/);
  const unGot = await htmlHub.getHub({ ...field, demo: 'login', style: 'minimal' });
  assert.equal(unGot.mode, 'inline');
  assert.equal(unGot.slots.css, '#go{color:red}');
  assert.ok(unGot.slots.html.includes('登录中'));
  assert.equal(existsSync(join(home, 'html-hub', 'login', 'login.html')), true);
  // 再次 unlink → 报错可读
  await assert.rejects(() => htmlHub.unlinkStyle({ ...field, demo: 'login', style: 'minimal' }), /不是文件链接模式/);

  // --file 与 --code-* 互斥
  await assert.rejects(() => htmlHub.addDemo({ ...field, demo: 'both', 'file': srcHtml, 'code-html': '<b/>' }), /互斥/);
});

test('目录组 link --file：整目录导入（index.html + style.css + script.js）；引用根目录内已有文件不复制', async () => {
  const entry = await addEntry({ title: '目录组原型', desc: 'html-hub 目录组测试' });
  await addEntryField(entry.id, { name: '原型库', type: 'html-hub' });
  const field = { entry: entry.id, field: '原型库' };

  // 内联新建一个演示，再 link 成目录组
  await htmlHub.addDemo({ ...field, demo: 'pricing', style: 'minimal', 'code-html': '<p>old</p>' });
  const groupDir = await mkdtemp(join(tmpdir(), 'nx-sk-hublink-dir-'));
  await writeFile(join(groupDir, 'index.html'), '<!doctype html><html><head><link rel="stylesheet" href="style.css"></head><body><section id="price">¥9</section><script src="script.js"></script></body></html>', 'utf8');
  await writeFile(join(groupDir, 'style.css'), '#price{font-weight:700}', 'utf8');
  await writeFile(join(groupDir, 'script.js'), 'document.title="pricing"', 'utf8');

  const dry = await htmlHub.linkStyle({ ...field, demo: 'pricing', style: 'minimal', 'file': groupDir, 'dry-run': true });
  assert.equal(dry.dryRun, true);
  assert.equal(existsSync(join(home, 'html-hub', 'pricing')), false, 'dry-run 不应复制目录');

  const linked = await htmlHub.linkStyle({ ...field, demo: 'pricing', style: 'minimal', 'file': groupDir });
  assert.equal(linked.status, 'ok');
  assert.deepEqual(linked.link, { html: 'pricing/index.html', css: 'pricing/style.css', js: 'pricing/script.js' });
  assert.equal(linked.copied, true);
  assert.equal(existsSync(join(home, 'html-hub', 'pricing', 'index.html')), true);
  const got = await htmlHub.getHub({ ...field, demo: 'pricing', style: 'minimal' });
  assert.equal(got.mode, 'file');
  assert.match(got.slots.html, /¥9/);
  assert.equal(got.slots.css, '#price{font-weight:700}');
  // 内联 → link 时旧内联源码进了历史
  assert.equal(got.history.length, 1);

  // 引用已在 ~/nx-sk/html-hub/ 里的相对路径：不复制、直接链接
  await mkdir(join(home, 'html-hub', 'custom'), { recursive: true });
  await writeFile(join(home, 'html-hub', 'custom', 'demo.html'), '<h1 id="custom">自定义</h1>', 'utf8');
  const existing = await htmlHub.addDemo({ ...field, demo: 'custom', 'file': 'custom/demo.html' });
  assert.equal(existing.status, 'ok');
  assert.equal(existing.copied, false);
  assert.deepEqual(existing.link, { html: 'custom/demo.html' });
  const gotCustom = await htmlHub.getHub({ ...field, demo: 'custom' });
  assert.equal(gotCustom.slots.html, '<h1 id="custom">自定义</h1>');

  // 越界路径拒绝
  await assert.rejects(() => hubFileInfo('../../etc/passwd'), /非法文件路径|越界/);
  await assert.rejects(() => hubFileInfo('nope/missing.html'), /不存在/);
  const info = await hubFileInfo('custom/demo.html');
  assert.equal(info.url, '/api/html-hub/files/custom/demo.html');

  // svg-hub 仍不支持 --file
  const entry2 = await addEntry({ title: 'SVG 对照', desc: 'svg-hub 保持内联' });
  await addEntryField(entry2.id, { name: '演示库', type: 'svg-hub' });
  await assert.rejects(() => svgHub.addDemo({ entry: entry2.id, field: '演示库', demo: 'x', 'file': groupDir }), /只有 html-hub/);
});

test('预览原样流路由：通配 :path* 能匹配嵌套相对路径，并解析回 html-hub.file', () => {
  const hit = matchRoute('GET', '/api/html-hub/files/login/style.css');
  assert.ok(hit, '嵌套路径应命中');
  assert.equal(hit.route.action.id, 'html-hub.file');
  assert.equal(hit.params[0], 'login/style.css');
  const direct = matchRoute('GET', '/api/html-hub/files/custom/demo.html');
  assert.equal(direct.route.action.id, 'html-hub.file');
  assert.equal(direct.params[0], 'custom/demo.html');
});
