/**
 * 舞台の操作口（ctx.editor）と、選んでいる絵のそろえ方。
 * 結合で見つかったこと: 代わりの舞台が外れるときの ref(null) が、先に入った本物の操作口を消していた。
 */
import { signal } from '@preact/signals';
import { describe, expect, it } from 'vitest';
import type { PosterEditorHandle } from '../../contracts/poster.ts';
import { makeHandleRefs } from './handle.ts';

const fakeHandle = (name: string): PosterEditorHandle =>
  ({ name, fit() {}, zoomBy() {}, toPoster: () => ({ x: 0, y: 0 }), dropAsset: () => null }) as unknown as PosterEditorHandle;

describe('舞台の操作口', () => {
  it('代わり → 本物 に替わるとき、代わりの null で本物の操作口を消さない（本物が先に入っても）', () => {
    const target = signal<PosterEditorHandle | null>(null);
    const r = makeHandleRefs(target);
    const fb = fakeHandle('fallback');
    const ed = fakeHandle('editor');
    r.fallback(fb);
    expect(target.value).toBe(fb);
    // 本物が先に入り、そのあと代わりの片づけが null を送る（結合で起きていた順）
    r.editor(ed);
    r.fallback(null);
    expect(target.value).toBe(ed);
  });

  it('代わりの片づけが先でも、本物が入る', () => {
    const target = signal<PosterEditorHandle | null>(null);
    const r = makeHandleRefs(target);
    r.fallback(fakeHandle('fallback'));
    r.fallback(null);
    expect(target.value).toBe(null);
    const ed = fakeHandle('editor');
    r.editor(ed);
    expect(target.value).toBe(ed);
  });

  it('入れた舞台が外れたら、操作口も消える', () => {
    const target = signal<PosterEditorHandle | null>(null);
    const r = makeHandleRefs(target);
    const ed = fakeHandle('editor');
    r.editor(ed);
    r.editor(null);
    expect(target.value).toBe(null);
  });

  it('本物がこけて代わりに替わると、代わりの操作口になり、本物の片づけでは消えない', () => {
    const target = signal<PosterEditorHandle | null>(null);
    const r = makeHandleRefs(target);
    r.editor(fakeHandle('editor'));
    const rescue = fakeHandle('rescue');
    r.rescue(rescue);
    r.editor(null);
    expect(target.value).toBe(rescue);
  });
});
