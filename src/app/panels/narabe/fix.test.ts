import { describe, expect, it } from 'vitest';
import { TYPE_SCALE, makeDesign } from '../../../contracts/design.ts';
import type { DesignState } from '../../../contracts/design.ts';
import { LAYOUT_PRESETS } from '../../../presets/layouts.ts';
import { THEMES } from '../../../presets/themes.ts';
import { bodyMm, densityText, figureStepper, fitTolerance, growCandidate, overflowCm, snapTo } from './fix.ts';
import { snapStep } from '../../../ui/primitives/inputs.tsx';

const design = (patch: Partial<DesignState> = {}): DesignState => ({ ...makeDesign(LAYOUT_PRESETS[0]!, THEMES[0]!), ...patch });

describe('narabe: 余っているとき', () => {
  it('はっきり余っていて、上限でなければ 1 段大きくを候補にする', () => {
    expect(growCandidate(design(), { overflowY: -200 })).toBe(1.05);
    expect(growCandidate(design(), { overflowY: -20 })).toBeNull();
    expect(growCandidate(design({ type: { scale: TYPE_SCALE.max } }), { overflowY: -500 })).toBeNull();
  });
});

describe('narabe: 見せ方', () => {
  it('cm は 1 けた', () => {
    expect(overflowCm(100)).toBe(2.6);
    expect(overflowCm(-38)).toBe(-1);
  });
  it('少しでもはみ出したら、ぴったりとは言わない', () => {
    expect(fitTolerance(5)).toBeLessThan(0.2);
    expect(fitTolerance(-5)).toBe(0.5);
  });
  it('本文の mm', () => {
    expect(bodyMm(1)).toBe('10.6');
    expect(bodyMm(0.85)).toBe('9.0');
  });
  it('すき間のことば', () => {
    expect(densityText(1)).toBe('ふつう');
    expect(densityText(0.94)).toBe('94%');
  });
  it('きざみにそろえる', () => {
    expect(snapTo(0.9 + 0.05 + 1e-12, 0.85, 1.15, 0.05)).toBe(0.95);
    expect(snapTo(0.1, 0.9, 1.1, 0.02)).toBe(0.9);
    expect(snapTo(0.98 - 0.02, 0.9, 1.1, 0.02)).toBe(0.96);
  });
});

describe('narabe: 図の大きさの目もり', () => {
  it('上限どおりに見えているときは上限の値。〔大きく〕は 1.3 まで', () => {
    expect(figureStepper(1.1, 1.1)).toEqual({ value: 1.1, max: 1.3, limited: false });
    expect(figureStepper(1.1, 0)).toEqual({ value: 1.1, max: 1.3, limited: false }); // 図が無い
    expect(figureStepper(1.1, null)).toEqual({ value: 1.1, max: 1.3, limited: false });
  });
  it('紙の幅で 0.97〜0.99 に決まっているとき、〔小さく〕が押せて、押すと 0.95 になる（前は 0.95 と出して押せなかった）', () => {
    for (const vis of [0.97, 0.98, 0.99]) {
      const f = figureStepper(1.2, vis);
      expect(f.limited).toBe(true);
      expect(f.value).toBeGreaterThan(0.95); // Stepper の〔小さく〕は value <= min で押せなくなる
      expect(snapStep(f.value - 0.05, 0.95, 1.3, 0.05)).toBe(0.95);
      expect(f.max).toBe(f.value); // 〔大きく〕は押せない（上限を上げても大きくならない）
    }
  });
  it('〔小さく〕はいつも見えている大きさより小さい値になる', () => {
    for (const vis of [1.01, 1.07, 1.13, 1.18, 1.24]) {
      const f = figureStepper(1.3, vis);
      expect(snapStep(f.value - 0.05, 0.95, 1.3, 0.05)).toBeLessThan(vis);
    }
  });
  it('下限より小さく見えていても、下限より下は出さない', () => {
    expect(figureStepper(1.3, 0.9).value).toBe(0.95);
  });
});
