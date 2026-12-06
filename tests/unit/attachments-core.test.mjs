// 附件库测试：本机路径移动/复制导入、去重、Web 上传、改分类、还原（可逆）、
// 以及简历（job）条目模板的 file 字段读写 + 附件中心「由条目模板驱动」的分组。
import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { useTempHome } from '../helpers.mjs';

const home = await useTempHome();

const svc = await import('../../src/modules/files/service.ts');
const core = await import('../../src/core/attachments.ts');
const { filesDir } = await import('../../src/core/paths.ts');
const entries = await import('../../src/modules/entries/service.ts');

async function makeSource(dir, name, content) {
  await fsp.mkdir(join(home, dir), { recursive: true });
  const p = join(home, dir, name);
  await fsp.writeFile(p, content);
  return p;
}

test('本机路径导入默认移动原件，台账记录物理路径与链接', async () => {
  const src = await makeSource('incoming', '张三-简历.pdf', 'resume-pdf-bytes');
  const r = await svc.addFile({ path: src, category: 'resume' });
  assert.equal(r.status, 'ok');
  assert.equal(r.created, true);
  assert.equal(r.moved, true);
  assert.equal(r.category, 'resume');
  // 原件已不在原位
  await assert.rejects(fsp.access(src), /ENOENT/);
  // 库内物理文件存在
  const stored = join(filesDir(), ...r.rel.split('/'));
  assert.equal(await fsp.readFile(stored, 'utf8'), 'resume-pdf-bytes');
  assert.equal(r.url, `/api/files/${r.id}/content`);
  assert.equal(r.downloadUrl, `${r.url}?download=1`);
  assert.equal(r.sourceDisplay.includes('张三-简历.pdf'), true);
});

test('相同内容再次导入自动去重，不重复存储', async () => {
  const src = await makeSource('incoming2', 'copy.pdf', 'resume-pdf-bytes');
  const r = await svc.addFile({ path: src });
  assert.equal(r.duplicated, true);
  // 去重时原件保留在原位（不擅自删用户文件）
  await fsp.access(src);
  const list = await svc.listFiles({});
  assert.equal(list.total, 1);
});

test('--copy 只复制、保留原件', async () => {
  const src = await makeSource('incoming3', '成绩单.png', 'transcript-image');
  const r = await svc.addFile({ path: src, copy: true, category: 'transcript' });
  assert.equal(r.moved, false);
  await fsp.access(src); // 原件仍在
  assert.equal(r.category, 'transcript');
});

test('Web 上传（base64 / data URL）写入附件库', async () => {
  const b64 = Buffer.from('avatar-binary', 'utf8').toString('base64');
  const r = await svc.addFile({ content: `data:image/png;base64,${b64}`, name: '头像.png', category: 'avatar' });
  assert.equal(r.created, true);
  assert.equal(r.isImage, true);
  assert.equal(r.mode, 'upload');
  const stored = join(filesDir(), ...r.rel.split('/'));
  assert.equal(await fsp.readFile(stored, 'utf8'), 'avatar-binary');
});

test('分类与名称过滤、搜索生效', async () => {
  const byCat = await svc.listFiles({ category: 'avatar' });
  assert.equal(byCat.count, 1);
  const byQ = await svc.listFiles({ q: '头像' });
  assert.equal(byQ.count, 1);
  const none = await svc.listFiles({ q: '不存在的关键字xyz' });
  assert.equal(none.count, 0);
});

test('改分类会把物理文件搬到新目录', async () => {
  const list = await svc.listFiles({ q: '成绩单' });
  const target = list.files[0];
  const oldAbs = join(filesDir(), ...target.rel.split('/'));
  const r = await svc.updateFile(target.id, { category: 'certificate' });
  assert.equal(r.category, 'certificate');
  await assert.rejects(fsp.access(oldAbs), /ENOENT/);
  const newAbs = join(filesDir(), ...r.rel.split('/'));
  await fsp.access(newAbs);
});

test('file restore 把移动导入的附件还原回原始位置并撤销台账', async () => {
  // 第一个用例移动导入的简历，原始位置是 incoming/
  const list = await svc.listFiles({ q: '张三-简历' });
  const f = list.files[0];
  const r = await svc.restoreFileAction(f.id, {});
  assert.equal(r.status, 'ok');
  const after = await svc.listFiles({});
  assert.equal(after.files.some((x) => x.id === f.id), false);
  await fsp.access(join(home, 'incoming', '张三-简历.pdf'));
});

test('Web 上传件无原始位置时，restore 要求 --to；给目录后导出并撤销', async () => {
  const list = await svc.listFiles({ category: 'avatar' });
  const f = list.files[0];
  await assert.rejects(svc.restoreFileAction(f.id, {}), /原始位置/);
  const outDir = join(home, 'restored');
  const r = await svc.restoreFileAction(f.id, { to: outDir });
  assert.equal(r.displayPath.includes('头像.png'), true);
  await fsp.access(join(outDir, '头像.png'));
});

test('restore --copy 只导出副本，库中保留', async () => {
  const src = await makeSource('incoming4', 'note.txt', 'keep-me');
  const added = await svc.addFile({ path: src, copy: true, category: 'document' });
  const outDir = join(home, 'exported-copy');
  const r = await svc.restoreFileAction(added.id, { to: outDir, copy: true });
  assert.equal(r.exported, true);
  const stillThere = await svc.getFile(added.id);
  assert.equal(stillThere.id, added.id);
  await fsp.access(join(outDir, 'note.txt'));
});

test('删除附件连物理原件一起删除', async () => {
  const list0 = await svc.listFiles({ q: 'note.txt' });
  const f = list0.files[0];
  const abs = join(filesDir(), ...f.rel.split('/'));
  await svc.removeFile(f.id, {});
  await assert.rejects(fsp.access(abs), /ENOENT/);
});

test('dry-run 不移动、不写台账', async () => {
  const src = await makeSource('incoming5', 'dry.pdf', 'dry-content');
  const r = await svc.addFile({ path: src, 'dry-run': true });
  assert.equal(r.status, 'skipped');
  await fsp.access(src); // 原件仍在
  const list = await svc.listFiles({});
  assert.equal(list.files.some((x) => x.name === 'dry.pdf'), false);
});

