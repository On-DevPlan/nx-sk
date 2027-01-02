// 文档模式的页面链接块（任务 #218）：底层是 `reference`（资源引用）字段，docStyle='ref'。
//
// 值 = `{ v: 1, refs: ['nx-sk://entry/<id>'] }`（reference 字段的标准形状）；这里把 refs
// 解析成可点的页面 chip：主文本是被引用条目的实时标题（resolve-batch），点击经导航守卫
// 打开那个条目页；失效链标灰并退回复制定位符。去掉芯片 = 从 refs 里删掉这一条。
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { FieldDef } from '../../../../shared/fields/types.ts';
import { refLocatorsOf } from '../../../../shared/docLinks.ts';
import { parseLocator } from '../../../../shared/locator.ts';
import { parseRefUrl } from '../../../../shared/ref.ts';
import { api } from '../../api/client.ts';
import { Icon } from '../../asset/icon/index.tsx';
import { useStore } from '../../store.tsx';
import { copyText, ENTRY_VIEW_ID, entryHash } from '../../util/entryRef.ts';
import { requestNavigate } from '../../util/navigateGuard.ts';

interface ResolveInfo {
  locator: string;
  kind: string;
  title?: string;
  entryId?: string;
  key?: string;
  [k: string]: unknown;
}

type ResolveState = ResolveInfo | false | 'error';

function chipLabel(loc: string, info: ResolveState | undefined): string {
  if (info && info !== 'error') {
    const title = String(info.title ?? '').trim();
    if (title) return title;
    return info.kind === 'entry' ? '（无标题）' : loc;
  }
  return loc;
}

export default function DocRefBlock({
  def, value, onChange, entryId,
}: {
  def: FieldDef;
  value: unknown;
  onChange: (v: unknown) => void;
  entryId?: string;
}) {
  const { patchUi, toast } = useStore();
  const refs = useMemo(() => refLocatorsOf(value), [value]);
  const refsKey = refs.join('\n');
  const [resolved, setResolved] = useState<Record<string, ResolveState>>({});

  useEffect(() => {
    if (!refs.length) { setResolved({}); return undefined; }
    let dead = false;
    void api<{ items: Array<{ locator: string; ok: boolean; info?: ResolveInfo }> }>(
      '/api/resources/resolve-batch',
      { method: 'POST', body: { refs } },
    ).then((d) => {
      if (dead) return;
      const next: Record<string, ResolveState> = {};
      for (const x of d.items) next[x.locator] = x.ok && x.info ? x.info : false;
      for (const r of refs) if (next[r] === undefined) next[r] = false;
      setResolved(next);
    }).catch(() => {
      if (dead) return;
      setResolved((prev) => {
        const next = { ...prev };
        for (const r of refs) if (next[r] === undefined) next[r] = 'error';
        return next;
      });
    });
    return () => { dead = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refsKey]);

  const copyLoc = useCallback(async (loc: string) => {
    const ok = await copyText(loc);
    toast(ok ? `已复制定位符：${loc}` : '复制失败：浏览器拒绝了剪贴板访问', ok ? 'ok' : 'bad');
  }, [toast]);

  const openLoc = useCallback((loc: string) => {
    const url = parseRefUrl(loc);
    if (url) {
      if (url.scheme === 'file') { void copyLoc(url.href); return; }
      window.open(url.href, '_blank', 'noopener,noreferrer');
      return;
    }
    const p = parseLocator(loc);
    if (!p) { void copyLoc(loc); return; }
    const info = resolved[loc];
    if (info === false || info === 'error') { void copyLoc(loc); return; }
    if ((p.kind === 'entry' || p.kind === 'field') && p.entryId) {
      const target = p.entryId;
      const go = () => {
        patchUi({ view: ENTRY_VIEW_ID, entry: target, focus: p.kind === 'field' ? (p.key || '') : '' });
        window.location.hash = entryHash(target);
      };
      if (String(entryId || '') === target) go();
      else requestNavigate(go);
      return;
    }
    void copyLoc(loc);
  }, [copyLoc, entryId, patchUi, resolved]);

  const removeRef = (loc: string) => {
    const next = refs.filter((r) => r !== loc);
    onChange({ v: 1, refs: next });
  };

  return (
    <div className="doc-ref-block" data-doc-ref="1">
      {refs.length ? refs.map((loc) => {
        const info = resolved[loc];
        const dead = info === false;
        const errored = info === 'error';
        const label = chipLabel(loc, info);
        const hint = dead ? `引用已失效：${loc}（点击复制）`
          : errored ? `${loc}（解析失败，点击复制）` : `${label}\n${loc}\n点击打开页面`;
        return (
          <span
            key={loc}
            className={`doc-ref-chip${dead ? ' is-dead' : ''}${errored ? ' is-error' : ''}`}
            data-locator={loc}
            title={String(def.label || '')}
          >
            <button
              type="button"
              className="doc-ref-open"
              title={hint}
              onClick={(e) => { e.stopPropagation(); openLoc(loc); }}
            >
              <span className="doc-ref-glyph" aria-hidden>@</span>
              <span className="doc-ref-title nowrap">{label}</span>
              {dead ? <span className="doc-ref-bad nowrap">已失效</span> : null}
            </button>
            <button
              type="button"
              className="doc-ref-x"
              title="移除这个页面链接"
              aria-label="移除这个页面链接"
              onClick={(e) => { e.stopPropagation(); removeRef(loc); }}
            >
              <Icon name="x" size="sm" />
            </button>
          </span>
        );
      }) : <span className="hint">空页面链接（在文字块里输入 @ 选一个页面）</span>}
    </div>
  );
}
