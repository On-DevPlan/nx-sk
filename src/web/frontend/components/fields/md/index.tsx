// 图文字段（`type: 'md'`）：一段 markdown 文字，里面可以嵌图片、写待办。
//
// 存在理由：部署 SOP 这类内容天然是「说明 + 截屏」混排。用 textarea 存不了图；
// 用 file 字段又只有一堆附件、没有步骤叙述。所以这里让**正文即真相**：
//
//   ![截图](f_xxx)      ← 标准 markdown，导出/贴进仓库 README 都能直接渲染
//   - [ ] 改完配置重启   ← 任务列表：编辑器里点一下勾，写回正文的 `[x]`
//
// 任务 #159 起，正页里的 md 字段收成**一个实时编辑面**（`./live.tsx`）：
//   · 不再有「编辑框 + 预览框」两块：边写边按 markdown 排版，光标所在行露出源码；
//   · 贴图不离场：Ctrl+V / 拖进来 / 选文件 → 上传到附件库 → 插到光标处；
//   · 图片统一列在下方：长文里不用翻找，点开就是大图（滚轮缩放、拖动看细节）。
//
// 渲染/编辑交给 `./live.tsx`（CodeMirror 6 + live preview 装饰）；
// 这里只管「附件表怎么加载」「上传后插到哪」「下方图库与放大镜」。
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../../../api/client.ts';
import { fileToDataUrl, listAttachments, mergeFiles, refreshAttachments } from '../../../api/files.ts';
import { Icon } from '../../../asset/icon/index.tsx';
import { copyText } from '../../ui/index.tsx';
import { Lightbox } from '../../lightbox/index.tsx';
import { imageRecord } from '../../mdView/index.tsx';
import { imageRefs, linkCount } from '../../../../../shared/fields/md/inline.ts';
import { smartStats } from '../../../../../shared/fields/md/smart.ts';
import { taskStats } from '../../../../../shared/fields/md/source.ts';
import { useStore } from '../../../store.tsx';
import { MdLiveEditor } from '../../mdLive/index.tsx';
import type { MdLiveApi } from '../../mdLive/index.tsx';
import { Peek, peekDefault } from '../../peek/index.tsx';
import type { PeekMode } from '../../peek/index.tsx';
import { peekHash, useFieldPeek } from '../../peek/route.ts';
import type { ControlProps } from '../types.ts';

/** 粘贴来的截图往往没有可用文件名。这个名字会进正文说明文字，也进附件库。 */
function pastedName(file: any, index = 0) {
  const raw = String(file.name || '').trim();
  const generic = !raw || /^image\.(png|jpe?g)$/i.test(raw) || /^blob$/i.test(raw);
  if (!generic) return raw;
  const m = /^image\/(png|jpe?g|gif|webp|bmp|svg\+xml)$/i.exec(file.type || '');
  const ext = m ? `.${m[1].toLowerCase().replace('jpeg', 'jpg').replace('svg+xml', 'svg')}` : '.png';
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `粘贴截图-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}${index ? `-${index + 1}` : ''}${ext}`;
}

/** 文档视图里的 md：先给一个按钮，点开 Peek 才是完整编辑面（任务 #216：重字段 = 按钮）。 */
export function MdControl(props: ControlProps) {
  const { def, value, ctx } = props;
  const doc = ctx?.doc === true;
  // Peek 子页开关走地址栏路由（`?entry=<id>&peek=<字段 key>`）：刷新后直达同一字段的 Peek 子页。
  const [open, setOpen] = useFieldPeek(String(def?.key || ''), ctx);
  const [mode, setMode] = useState<PeekMode>(() => peekDefault('md', 'fullpage'));
  if (!doc) return <MdEditor {...props} />;
  const text = String(value ?? '');
  const firstLine = text.split(/\r?\n/).map((s) => s.trim()).find(Boolean) || '';
  const label = def?.label && def.label !== def.key ? String(def.label) : '图文';
  const entryId = typeof ctx?.entryId === 'string' ? ctx.entryId : '';
  const entryTitle = typeof ctx?.entryTitle === 'string' ? ctx.entryTitle : undefined;
  const summary = firstLine ? `${firstLine.slice(0, 48)}${firstLine.length > 48 ? '…' : ''}` : '空';
  const meta = text.trim() ? `${text.split(/\r?\n/).length} 行 · ${text.length} 字` : '还没有内容';
  return (
    <div className="doc-peek-field doc-md-chip-wrap">
      <button
        type="button"
        className="doc-peek-btn"
        onClick={() => setOpen(true)}
        aria-expanded={open}
        title={`打开「${label}」：${firstLine || '还没有内容'}`}
      >
        <span className="doc-peek-title">{label}</span>
        <span className="doc-peek-summary">{summary}</span>
        <span className="doc-peek-meta">{meta}</span>
        <span className="doc-peek-go" aria-hidden>{'→'}</span>
      </button>
      {open ? (
        <Peek
          ariaLabel={label}
          title={label}
          entryTitle={entryTitle}
          subtitle="图文"
          fieldCopy={entryId ? { def, entryId, entryTitle, value } : undefined}
          mode={mode}
          onMode={setMode}
          onClose={() => setOpen(false)}
          className="doc-md-peek"
          persistKey="md"
          defaultMode="fullpage"
          sideWeight={62}
          newTabHref={entryId ? peekHash(entryId, String(def?.key || '')) : undefined}
        >
          <div className="doc-md-peek-body">
            <MdEditor {...props} ctx={{ ...(ctx || {}), doc: false, inPeek: true }} />
          </div>
        </Peek>
      ) : null}
    </div>
  );
}

/** md 的完整编辑面（卡片模式直接铺开；文档模式装进 Peek 里）。 */
function MdEditor({ value, onChange }: ControlProps) {
  // store 目前还是 JSX（P5 才迁 TS），`createContext(null)` 让 TS 把它推成 never。
  const { toast, guard } = useStore() as any;
  const [lib, setLib] = useState<any[]>([]);
  const [libReady, setLibReady] = useState(false);
  const [zoom, setZoom] = useState<any>(null);
  const [busy, setBusy] = useState<any>(null);
  const [dragOver, setDragOver] = useState(false);
  const editorRef = useRef<MdLiveApi | null>(null);
  const fileRef = useRef<any>(null);
  const dragDepth = useRef(0);

  const text = String(value ?? '');

  const loadImages = useCallback(async (force = false) => {
    try {
      const d = await listAttachments(force);
      return (d?.files || []).filter((f: any) => f.isImage);
    } catch {
      return [];
    }
  }, []);
  // 首次挂载**强制拉一次**：正文里的图片可能是 CLI 批量导入的（如整份 SOP），
  // 浏览器里那份缓存比它们更早，按缓存渲染就会整篇「图片缺失」。
  // libReady 用来区分「还没拉到」和「真的不存在」—— 前者不该报警。
  useEffect(() => {
    let alive = true;
    loadImages(true).then((list) => {
      if (!alive) return;
      setLib(list);
      setLibReady(true);
    });
    return () => { alive = false; };
  }, [loadImages]);

  const byId = useMemo(() => new Map((lib || []).map((f: any) => [f.id, f])), [lib]);
  const refs = useMemo(() => imageRefs(text), [text]);
  const links = useMemo(() => linkCount(text), [text]);
  const tasks = useMemo(() => taskStats(text), [text]);
  const smart = useMemo(() => smartStats(text), [text]);
  // 同一张图在正文里出现两次只列一次：下方是「这个字段用到了哪些图」，不是出现次数
  const uniqueRefs = useMemo(() => {
    const seen = new Set<string>();
    return refs.filter((r: any) => (seen.has(r.id) ? false : (seen.add(r.id), true)));
  }, [refs]);

  const uploadImages = guard(async (fileList: any, at?: number) => {
    const all = [...(fileList || [])];
    const picked = all.filter((f: any) => f && String(f.type || '').startsWith('image/'));
    if (!picked.length) {
      toast(all.length ? '只支持图片：截图直接 Ctrl+V 粘进来即可' : '没有可插入的文件', 'bad');
      return;
    }
    setBusy({ done: 0, total: picked.length });
    try {
      const parts: string[] = [];
      const fresh: any[] = [];
      for (let i = 0; i < picked.length; i += 1) {
        setBusy({ done: i + 1, total: picked.length });
        const name = pastedName(picked[i], i);
        const content = await fileToDataUrl(picked[i]);
        const r = await api('/api/files', { method: 'POST', body: { content, name } });
        // 先把刚上传的记录攒下来：编辑器里内联图与下方图库都靠 byId 解析，而 lib 来自
        // **带缓存**的附件列表（挂载时那份）。只靠上传后再拉列表，刚贴的图会一直显示
        // 「图片缺失」——图明明已经在库里了（「复制到了附件中心但预览不出来」的根因）。
        fresh.push({ id: r.id, name: r.name || name, url: r.url, isImage: true });
        parts.push(`![${name}](${r.id})`);
      }
      setLib((prev) => mergeFiles(prev, fresh));
      // 一次插入全部：连续插入会跟光标位置打架（第一张插完光标还没移到下一位）
      editorRef.current?.insert(parts.join(' '), at);
      const skipped = all.length - picked.length;
      toast(`已插入 ${parts.length} 张图${skipped ? `（忽略 ${skipped} 个非图片文件）` : ''}`);
      // 再把完整台账换成服务端的（强制失效缓存：默认参数会直接返回挂载时那份旧列表）
      refreshAttachments()
        .then((d: any) => setLib((d?.files || []).filter((f: any) => f.isImage)))
        .catch(() => { /* 拉不到就沿用上面并进去的那份，内联图不受影响 */ });
    } finally {
      setBusy(null);
    }
  });

  const onDrop = (e: any) => {
    dragDepth.current = 0;
    setDragOver(false);
    const files = [...(e.dataTransfer?.files || [])];
    if (!files.length) return;
    e.preventDefault();
    // 拖到编辑器哪一行就插到哪（落点取样在异步上传之前）
    const at = editorRef.current?.posAtCoords(e.clientX, e.clientY) ?? undefined;
    uploadImages(files, at);
  };

  const insertFromLib = (id: string) => {
    const rec = byId.get(id);
    if (rec) editorRef.current?.insert(`![${rec.name}](${rec.id})`);
  };

  const openZoom = useCallback((rec: any) => setZoom(rec), []);

  // 正文里的 IP「Ctrl / ⌘ + 点击」复制：反馈与 Copyable 同一套，用户不用再去别处找「复制」按钮
  const copyMd = useCallback(async (value: string) => {
    const ok = await copyText(value);
    if (ok) toast(`已复制 ${value}`);
    else toast('复制失败：浏览器拒绝了剪贴板访问', 'bad');
  }, [toast]);

  // 一行说清「这篇里有什么」：图片张数 / 待办进度 / 可点链接数（含自动补协议的裸域名）/ IP 数
  const stats = [
    `图片 ${uniqueRefs.length} 张`,
    tasks.total ? `待办 ${tasks.done}/${tasks.total}` : '',
    links + smart.url ? `链接 ${links + smart.url} 个` : '',
    smart.copy ? `IP ${smart.copy} 个（Ctrl+点击复制）` : '',
  ].filter(Boolean).join(' · ');

  return (
    <div
      className={`md-field ${dragOver ? 'drag' : ''}`}
      onDragEnter={(e) => { e.preventDefault(); dragDepth.current += 1; setDragOver(true); }}
      onDragOver={(e) => e.preventDefault()}
      onDragLeave={() => { dragDepth.current -= 1; if (dragDepth.current <= 0) { dragDepth.current = 0; setDragOver(false); } }}
      onDrop={onDrop}
    >
      <div className="md-tools">
        {busy
          ? <span className="hint nowrap">上传中 {busy.done}/{busy.total}…</span>
          : (
            <button type="button" className="btn small ghost icon-btn" onClick={() => fileRef.current?.click()} title="插入图片（Ctrl+V 同效）" aria-label="插入图片">
              <Icon name="image" size="sm" />
            </button>
          )}
        <select value="" disabled={!lib.length} onChange={(e) => { insertFromLib(e.target.value); e.target.value = ''; }}>
          <option value="">{lib.length ? '从附件库插入…' : '附件库里还没有图片'}</option>
          {lib.map((f: any) => <option key={f.id} value={f.id}>{f.name}</option>)}
        </select>
        <span className="hint">{stats}</span>
        <span className="grow" />
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          multiple
          style={{ display: 'none' }}
          onChange={(e) => {
            // FileList 是活的：先拷成数组再清 value，否则 uploadImages 收到的是空列表
            const picked = [...(e.target.files || [])];
            e.target.value = '';
            uploadImages(picked);
          }}
        />
      </div>

      <MdLiveEditor
        ref={editorRef}
        value={text}
        onChange={onChange}
        byId={byId}
        onOpenImage={openZoom}
        onCopy={copyMd}
        onPasteImages={(files) => uploadImages(files)}
        placeholder="步骤说明…（直接写 markdown：## 标题、- 列表、- [ ] 待办、![说明](f_xxx) 图片）"
      />

      {/* 有图才出图库：没有图片时整块只是「图片（0）」的噪音（文档模式另有 CSS 隐藏） */}
      {uniqueRefs.length ? (
        <div className="md-gallery">
          <div className="md-gallery-head">
            <span>图片（{uniqueRefs.length}）</span>
          </div>
          {!libReady ? <span className="hint">正在加载图片…</span> : (
            <div className="md-thumbs">
              {uniqueRefs.map((r: any) => {
                const rec = imageRecord(byId, r.id, r.alt);
                if (!rec) {
                  return <span key={r.id} className="md-thumb missing" title="这条引用指向的附件已不在库里（可能已在附件中心删除）">缺</span>;
                }
                return (
                  <button type="button" key={r.id} className="md-thumb" title={`${rec.name}（点击放大）`} onClick={() => openZoom(rec)}>
                    <img src={rec.url} alt={rec.name} />
                    <span className="md-thumb-name">{r.alt || rec.name}{r.remote ? '（外链）' : ''}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      ) : null}

      {zoom ? <Lightbox item={zoom} onClose={() => setZoom(null)} /> : null}
    </div>
  );
}
