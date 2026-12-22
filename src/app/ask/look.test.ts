/**
 * ためす前に「おさまる文字の大きさ」をさがす流れ（look.ts）を、にせの ctx と にせの測る係で確かめる。
 */
import { signal } from '@preact/signals';
import { describe, expect, it, vi } from 'vitest';
import type { TryState } from '../../contracts/app.ts';
import { makeDesign } from '../../contracts/design.ts';
import type { DesignState } from '../../contracts/design.ts';
import { LAYOUT_PRESETS } from '../../presets/layouts.ts';
import { THEMES } from '../../presets/themes.ts';
import type { AppContextX } from '../context.ts';
import { fittingKey, tryLook, tryPreset } from './look.ts';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function fakeCtx(opts: { fit?: (d: DesignState) => { typeScale: number; fits: boolean; overflowY: number; cancelled?: boolean }; delay?: number; probe?: boolean } = {}) {
  const design = signal<DesignState>(makeDesign(LAYOUT_PRESETS[0]!, THEMES[0]!));
  const trying = signal<TryState | null>(null);
  const panel = signal('funiki');
  const applyLook = vi.fn();
  const applyPreset = vi.fn();
  const toast = vi.fn();
  const fitCalls: DesignState[] = [];
  const probe =
    opts.probe === false
      ? null
      : {
          async fitTypeScale(d: DesignState) {
            fitCalls.push(d);
            await sleep(opts.delay ?? 5);
            return (opts.fit ?? (() => ({ typeScale: d.type.scale, fits: true, overflowY: -10 })))(d);
          },
          async render() {
            return { metrics: null, png: null };
          },
          destroy() {},
        };
  const ctx = {
    store: { design, applyLook, applyPreset },
    packs: { pack: signal({ v: 1, kind: 'dummy', name: 'x' }) },
    probe: signal(probe),
    trying,
    panel,
    tryOut(t: TryState) {
      trying.value = { label: t.label, patch: { ...t.patch }, apply: t.apply };
    },
    toast,
  } as unknown as AppContextX;
  return { ctx, design, trying, panel, applyLook, applyPreset, toast, fitCalls };
}

describe('look: ふんいきをためす', () => {
  it('測る係が無ければ、すぐ今の大きさでためす', async () => {
    const f = fakeCtx({ probe: false });
    await tryLook(f.ctx, { key: 'k', name: 'のれん', look: { theme: THEMES[1]! } });
    expect(f.trying.value?.label).toBe('スタイル「のれん」');
    expect(f.trying.value?.patch.type?.scale).toBe(1);
  });
  it('おさまる大きさに下げてためし、当てると applyLook（大きさつき）とお知らせ', async () => {
    const f = fakeCtx({ fit: () => ({ typeScale: 0.9, fits: true, overflowY: -3 }) });
    const p = tryLook(f.ctx, { key: 'k', name: 'のれん', look: { theme: THEMES[1]! } });
    expect(fittingKey(f.ctx).value).toBe('k');
    await p;
    expect(fittingKey(f.ctx).value).toBeNull();
    expect(f.trying.value?.label).toBe('「のれん」・文字10.6→9.5mm');
    expect(f.trying.value?.patch.type?.scale).toBe(0.9);
    f.trying.value!.apply();
    expect(f.applyLook).toHaveBeenCalledWith({ theme: THEMES[1], typeScale: 0.9 }, 'のれん', 'style');
    expect(f.toast.mock.calls[0]![0].text).toBe('用紙に収まるように、文字サイズを小さくしました（10.6→9.5mm）');
  });
  it('大きさが変わらなければ、typeScale を付けない', async () => {
    const f = fakeCtx();
    await tryLook(f.ctx, { key: 'k', name: 'のれん', look: { theme: THEMES[1]! } });
    f.trying.value!.apply();
    expect(f.applyLook).toHaveBeenCalledWith({ theme: THEMES[1] }, 'のれん', 'style');
    expect(f.toast).not.toHaveBeenCalled();
  });
  it('下限でもおさまらなければ、そう言う', async () => {
    const f = fakeCtx({ fit: () => ({ typeScale: 0.85, fits: false, overflowY: 120 }) });
    await tryLook(f.ctx, { key: 'k', name: 'のれん', look: { theme: THEMES[1]! } });
    expect(f.trying.value?.label).toBe('「のれん」は収まりません');
    f.trying.value!.apply();
    expect(f.toast.mock.calls.some((c) => /はみ出して/.test(c[0].text))).toBe(true);
  });
  it('続けて押したら、最後のものだけ', async () => {
    const f = fakeCtx({ delay: 30 });
    const a = tryLook(f.ctx, { key: 'a', name: 'のれん', look: { theme: THEMES[1]! } });
    const b = tryLook(f.ctx, { key: 'b', name: 'わさび', look: { theme: THEMES[5]! } });
    await Promise.all([a, b]);
    expect(f.trying.value?.label).toBe('スタイル「わさび」');
  });
  it('待っているあいだにパネルが替わったら、ためしを始めない', async () => {
    const f = fakeCtx({ delay: 30 });
    const a = tryLook(f.ctx, { key: 'a', name: 'のれん', look: { theme: THEMES[1]! } });
    f.panel.value = 'sushi';
    await a;
    expect(f.trying.value).toBeNull();
    expect(fittingKey(f.ctx).value).toBeNull();
  });
  it('待っているあいだに ほかのものをためしはじめたら、じゃましない', async () => {
    const f = fakeCtx({ delay: 30 });
    const a = tryLook(f.ctx, { key: 'a', name: 'のれん', look: { theme: THEMES[1]! } });
    f.ctx.tryOut({ label: 'タイトル', patch: { titleVariant: 'katari' }, apply: () => undefined });
    await a;
    expect(f.trying.value?.label).toBe('タイトル');
  });
  it('時間がかかるときは、先に見せてから差しかえる', async () => {
    const f = fakeCtx({ delay: 1200, fit: () => ({ typeScale: 0.95, fits: true, overflowY: -1 }) });
    const a = tryLook(f.ctx, { key: 'a', name: 'のれん', look: { theme: THEMES[1]! } });
    await sleep(1000);
    expect(f.trying.value?.label).toContain('サイズを確認中');
    await a;
    expect(f.trying.value?.label).toBe('「のれん」・文字10.6→10.1mm');
  });
  it('打ち切られた答えは使わない', async () => {
    const f = fakeCtx({ fit: (d) => ({ typeScale: d.type.scale, fits: false, overflowY: Number.NaN, cancelled: true }) });
    await tryLook(f.ctx, { key: 'a', name: 'のれん', look: { theme: THEMES[1]! } });
    expect(f.trying.value).toBeNull();
  });
});

describe('look: ならべ方をためす', () => {
  it('ならべ方の大きさから さがし、当てるとおさまる大きさで applyPreset（1 回）', async () => {
    const f = fakeCtx({ fit: () => ({ typeScale: 0.85, fits: true, overflowY: -2 }) });
    const tate = LAYOUT_PRESETS[1]!;
    await tryPreset(f.ctx, tate);
    expect(f.fitCalls[0]!.orientation).toBe('portrait');
    expect(f.fitCalls[0]!.type.scale).toBe(tate.type!.scale);
    expect(f.trying.value?.patch.orientation).toBe('portrait');
    expect(f.trying.value?.patch.layout).toBeTruthy();
    expect(f.trying.value?.patch.figure).toEqual(tate.figure);
    f.trying.value!.apply();
    expect(f.applyPreset).toHaveBeenCalledTimes(1);
    expect(f.applyPreset.mock.calls[0]![0].type).toEqual({ scale: 0.85 });
  });
});

/** 測る係のにせもの: 始まりの大きさ（d.type.scale）から下に探し、limit より大きい倍率は収まらない */
const fitBelow = (limit: number) => (d: DesignState) => {
  const s = Math.min(d.type.scale, limit);
  return { typeScale: Math.max(0.85, Math.round(s * 100) / 100), fits: limit >= 0.85, overflowY: limit >= 0.85 ? -1 : 50 };
};
const withScale = (f: ReturnType<typeof fakeCtx>, scale: number) => {
  f.design.value = { ...f.design.value, type: { scale } };
};

describe('look: スタイルを替えても、文字が小さいままにならない', () => {
  it('0.9 が反映されているときに、標準で収まるスタイルを選ぶと 1.0 でプレビューし、反映すると typeScale: 1', async () => {
    const f = fakeCtx({ fit: fitBelow(1.15) });
    withScale(f, 0.9);
    await tryLook(f.ctx, { key: 'k', name: 'ミント', look: { theme: THEMES[2]! } });
    expect(f.fitCalls[0]!.type.scale).toBe(1);
    expect(f.trying.value?.patch.type?.scale).toBe(1);
    expect(f.trying.value?.label).toBe('「ミント」・文字9.5→10.6mm');
    f.trying.value!.apply();
    expect(f.applyLook).toHaveBeenCalledWith({ theme: THEMES[2], typeScale: 1 }, 'ミント', 'style');
    expect(f.toast.mock.calls[0]![0].text).toBe('用紙に余裕があるので、文字サイズを大きくしました（9.5→10.6mm）');
  });
  it('1.1 が反映されているときは、1.1 から探す（メンバーが大きくした分は引きつぐ）', async () => {
    const f = fakeCtx({ fit: fitBelow(1.15) });
    withScale(f, 1.1);
    await tryLook(f.ctx, { key: 'k', name: 'ミント', look: { theme: THEMES[2]! } });
    expect(f.fitCalls[0]!.type.scale).toBe(1.1);
    expect(f.trying.value?.patch.type?.scale).toBe(1.1);
    expect(f.trying.value?.label).toBe('スタイル「ミント」');
    f.trying.value!.apply();
    expect(f.applyLook).toHaveBeenCalledWith({ theme: THEMES[2] }, 'ミント', 'style');
    expect(f.toast).not.toHaveBeenCalled();
  });
  it('収まらないスタイルは、今までどおり下に探す（いま反映されている大きさとくらべて言う）', async () => {
    const f = fakeCtx({ fit: fitBelow(0.95) });
    withScale(f, 0.9);
    await tryLook(f.ctx, { key: 'k', name: 'よる', look: { theme: THEMES[3]! } });
    expect(f.fitCalls[0]!.type.scale).toBe(1);
    expect(f.trying.value?.patch.type?.scale).toBe(0.95);
    expect(f.trying.value?.label).toBe('「よる」・文字9.5→10.1mm');
    f.trying.value!.apply();
    expect(f.applyLook).toHaveBeenCalledWith({ theme: THEMES[3], typeScale: 0.95 }, 'よる', 'style');
  });
  it('標準でも収まらないなら、いまの大きさより小さくして、そう言う', async () => {
    const f = fakeCtx({ fit: fitBelow(0.9) });
    await tryLook(f.ctx, { key: 'k', name: 'よる', look: { theme: THEMES[3]! } });
    expect(f.trying.value?.patch.type?.scale).toBe(0.9);
    f.trying.value!.apply();
    expect(f.toast.mock.calls[0]![0].text).toBe('用紙に収まるように、文字サイズを小さくしました（10.6→9.5mm）');
  });
  it('リクエストの案が大きさも決めているときは、その大きさから探す（今のまま）', async () => {
    const f = fakeCtx({ fit: fitBelow(1.15) });
    withScale(f, 1.1);
    await tryLook(f.ctx, { key: 'k', name: '案', look: { theme: THEMES[2]!, typeScale: 0.95 } });
    expect(f.fitCalls[0]!.type.scale).toBe(0.95);
    expect(f.trying.value?.patch.type?.scale).toBe(0.95);
  });
  it('レイアウトの tryPreset は、今のまま（レイアウトの大きさから探す）', async () => {
    const f = fakeCtx({ fit: fitBelow(1.15) });
    withScale(f, 0.9);
    await tryPreset(f.ctx, LAYOUT_PRESETS[0]!);
    expect(f.fitCalls[0]!.type.scale).toBe(1);
    withScale(f, 1.1);
    await tryPreset(f.ctx, LAYOUT_PRESETS[1]!);
    expect(f.fitCalls[1]!.type.scale).toBe(0.85);
  });
  it('測る係が無いときも、テーマだけの案は標準より小さいままにしない', async () => {
    const f = fakeCtx({ probe: false });
    withScale(f, 0.9);
    await tryLook(f.ctx, { key: 'k', name: 'ミント', look: { theme: THEMES[2]! } });
    expect(f.trying.value?.patch.type?.scale).toBe(0.9);
  });
});

describe('look: 色だけ・フォントだけ（what）', () => {
  it('色だけは測らず、大きさはそのまま。帯は「色「いちご」」、反映は applyLook(…, \'color\')', async () => {
    const f = fakeCtx({ fit: fitBelow(1.15) });
    withScale(f, 0.9);
    await tryLook(f.ctx, { key: 'c', name: 'いちご', look: { theme: THEMES[2]! }, what: 'color' });
    expect(f.fitCalls.length).toBe(0);
    expect(f.trying.value?.patch.type?.scale).toBe(0.9);
    expect(f.trying.value?.label).toBe('色「いちご」');
    f.trying.value!.apply();
    expect(f.applyLook).toHaveBeenCalledWith({ theme: THEMES[2] }, 'いちご', 'color');
    expect(f.toast).not.toHaveBeenCalled();
  });
  it('フォントは、スタイルと同じ道で max(いまの倍率, 1) から合わせ直す', async () => {
    const f = fakeCtx({ fit: fitBelow(0.95) });
    withScale(f, 0.9);
    await tryLook(f.ctx, { key: 'f', name: '明朝', look: { theme: THEMES[2]! }, what: 'font' });
    expect(f.fitCalls[0]!.type.scale).toBe(1);
    expect(f.trying.value?.label).toBe('「明朝」・文字9.5→10.1mm');
    f.trying.value!.apply();
    expect(f.applyLook).toHaveBeenCalledWith({ theme: THEMES[2], typeScale: 0.95 }, '明朝', 'font');
  });
  it('フォントで大きさが同じなら「フォント「明朝」」', async () => {
    const f = fakeCtx({ fit: fitBelow(1.15) });
    await tryLook(f.ctx, { key: 'f', name: '明朝', look: { theme: THEMES[2]! }, what: 'font' });
    expect(f.trying.value?.label).toBe('フォント「明朝」');
  });
});
