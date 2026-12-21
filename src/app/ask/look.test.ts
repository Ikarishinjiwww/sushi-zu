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
    expect(f.trying.value?.label).toBe('ふんいき「のれん」');
    expect(f.trying.value?.patch.type?.scale).toBe(1);
  });
  it('おさまる大きさに下げてためし、当てると applyLook（大きさつき）とお知らせ', async () => {
    const f = fakeCtx({ fit: () => ({ typeScale: 0.9, fits: true, overflowY: -3 }) });
    const p = tryLook(f.ctx, { key: 'k', name: 'のれん', look: { theme: THEMES[1]! } });
    expect(fittingKey(f.ctx).value).toBe('k');
    await p;
    expect(fittingKey(f.ctx).value).toBeNull();
    expect(f.trying.value?.label).toBe('「のれん」文字を2段小さく');
    expect(f.trying.value?.patch.type?.scale).toBe(0.9);
    f.trying.value!.apply();
    expect(f.applyLook).toHaveBeenCalledWith({ theme: THEMES[1], typeScale: 0.9 }, 'のれん');
    expect(f.toast.mock.calls[0]![0].text).toBe('おさまるように、文字を2段小さくした');
  });
  it('大きさが変わらなければ、typeScale を付けない', async () => {
    const f = fakeCtx();
    await tryLook(f.ctx, { key: 'k', name: 'のれん', look: { theme: THEMES[1]! } });
    f.trying.value!.apply();
    expect(f.applyLook).toHaveBeenCalledWith({ theme: THEMES[1] }, 'のれん');
    expect(f.toast).not.toHaveBeenCalled();
  });
  it('下限でもおさまらなければ、そう言う', async () => {
    const f = fakeCtx({ fit: () => ({ typeScale: 0.85, fits: false, overflowY: 120 }) });
    await tryLook(f.ctx, { key: 'k', name: 'のれん', look: { theme: THEMES[1]! } });
    expect(f.trying.value?.label).toContain('はみ出す');
    f.trying.value!.apply();
    expect(f.toast.mock.calls.some((c) => /はみ出して/.test(c[0].text))).toBe(true);
  });
  it('続けて押したら、最後のものだけ', async () => {
    const f = fakeCtx({ delay: 30 });
    const a = tryLook(f.ctx, { key: 'a', name: 'のれん', look: { theme: THEMES[1]! } });
    const b = tryLook(f.ctx, { key: 'b', name: 'わさび', look: { theme: THEMES[5]! } });
    await Promise.all([a, b]);
    expect(f.trying.value?.label).toBe('ふんいき「わさび」');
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
    f.ctx.tryOut({ label: '題目', patch: { titleVariant: 'katari' }, apply: () => undefined });
    await a;
    expect(f.trying.value?.label).toBe('題目');
  });
  it('時間がかかるときは、先に見せてから差しかえる', async () => {
    const f = fakeCtx({ delay: 1200, fit: () => ({ typeScale: 0.95, fits: true, overflowY: -1 }) });
    const a = tryLook(f.ctx, { key: 'a', name: 'のれん', look: { theme: THEMES[1]! } });
    await sleep(1000);
    expect(f.trying.value?.label).toContain('はかっている');
    await a;
    expect(f.trying.value?.label).toBe('「のれん」文字を1段小さく');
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
