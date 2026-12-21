/**
 * 「紙におさめる」の計算。にせの測る係（倍率・すき間・図から、高さと文字の大きさを出す式）で確かめる。
 * 直しの波で見つかったこと: 〔文字を1段小さく〕を何回も押させていた（17cm なら 6 回）。いまは測って 1 回で当てる。
 */
import { describe, expect, it } from 'vitest';
import { FIGURE_SCALE, TYPE_SCALE, makeDesign } from '../contracts/design.ts';
import type { DesignState } from '../contracts/design.ts';
import type { PosterMetrics } from '../contracts/poster.ts';
import { LAYOUT_PRESETS } from '../presets/layouts.ts';
import { THEMES } from '../presets/themes.ts';
import { createFitPlanner, knobLadder, planFit, readable } from './fitplan.ts';

const yoko = LAYOUT_PRESETS[0]!;
const tate = LAYOUT_PRESETS[1]!;
const design = (p: { type?: number; density?: number; fig?: number; anata?: boolean; preset?: typeof yoko } = {}): DesignState => {
  const d = makeDesign(p.preset ?? yoko, THEMES[0]!);
  return {
    ...d,
    type: { scale: p.type ?? 1 },
    theme: { ...d.theme, density: p.density ?? 1 },
    figure: { maxScale: p.fig ?? 1.3 },
    flags: { ...d.flags, anata: p.anata ?? true },
  };
};

interface Model {
  /** 文字 1・すき間 1・図 1.3 のときの はみ出し（px） */
  base: number;
  perType?: number;
  perDensity?: number;
  perFig?: number;
  anataPx?: number;
  /** 図の倍率の上限（紙の幅で決まる） */
  figCap?: number;
  /** 本文の下限（mm）を一律に下げる（縮んだ行がある、の代わり） */
  bodyPenalty?: number;
  fontsReady?: boolean;
  portraitPx?: number;
}

function fake(model: Model) {
  const calls: DesignState[] = [];
  const measure = async (d: DesignState): Promise<PosterMetrics | null> => {
    calls.push(d);
    const fig = Math.min(d.figure.maxScale, model.figCap ?? 9);
    const over =
      model.base -
      (1 - d.type.scale) * (model.perType ?? 2000) -
      (1 - d.theme.density) * (model.perDensity ?? 1000) -
      (1.3 - fig) * (model.perFig ?? 600) -
      (d.flags.anata ? 0 : (model.anataPx ?? 0)) +
      (d.orientation === 'portrait' ? (model.portraitPx ?? 0) : 0);
    const body = 10.58 * d.type.scale - (model.bodyPenalty ?? 0);
    return {
      blocks: {},
      splits: {},
      overflowY: Math.round(over * 10) / 10,
      tooNarrow: [],
      figureScale: fig,
      fit: { shrunk: 0, broken: 0 },
      minBodyMm: body,
      minTextMm: Math.min(body * 0.9, 9 * fig),
      fontsReady: model.fontsReady ?? true,
    };
  };
  return { measure, calls };
}

describe('readable', () => {
  it('本文 9mm・読む文字 8mm（0.05mm の幅）。無い（0）は数えない', () => {
    expect(readable({ minBodyMm: 8.996, minTextMm: 8 })).toBe(true);
    expect(readable({ minBodyMm: 8.9, minTextMm: 8.5 })).toBe(false);
    expect(readable({ minBodyMm: 10, minTextMm: 7.9 })).toBe(false);
    expect(readable({ minBodyMm: 0, minTextMm: 0 })).toBe(true);
  });
});

describe('knobLadder', () => {
  it('文字 → すき間 → 図 の順。端をこえない。段 2 からは文字はいちばん下', () => {
    const lad = knobLadder({ typeScale: 1.15, density: 1.1, figureMaxScale: 1.3 }, 1.3);
    expect(lad[0]).toEqual({ typeScale: 1.1, density: 1.1, figureMaxScale: 1.3 });
    const types = lad.map((k) => k.typeScale);
    expect(Math.min(...types)).toBe(TYPE_SCALE.min);
    expect(lad.every((k) => k.density >= 0.9 - 1e-9 && k.figureMaxScale >= FIGURE_SCALE.min - 1e-9)).toBe(true);
    const firstDensity = lad.findIndex((k) => k.density < 1.1);
    expect(lad.slice(firstDensity).every((k) => k.typeScale === TYPE_SCALE.min)).toBe(true);
    const firstFig = lad.findIndex((k) => k.figureMaxScale < 1.3);
    expect(lad.slice(firstFig).every((k) => k.density === 0.9)).toBe(true);
    expect(lad[lad.length - 1]).toEqual({ typeScale: 0.85, density: 0.9, figureMaxScale: 0.95 });
  });
  it('図は、見えている倍率から下げる（紙の幅で決まっているとき）', () => {
    const lad = knobLadder({ typeScale: 0.85, density: 0.9, figureMaxScale: 1.3 }, 1.1);
    expect(lad[0]!.figureMaxScale).toBe(1.05);
  });
  it('図が無ければ図の段は無い。すでに端なら空', () => {
    expect(knobLadder({ typeScale: 0.85, density: 0.9, figureMaxScale: 1.3 }, 0)).toEqual([]);
  });
});

describe('planFit', () => {
  it('文字だけでおさまるなら、おさまる中でいちばん大きい文字（すき間・図は変えない）', async () => {
    const { measure } = fake({ base: 150 }); // 0.95 → 50, 0.9 → -50
    const p = await planFit(design({ type: 1 }), measure);
    expect(p?.fits).toBe(true);
    if (!p?.fits) return;
    expect(p.knobs).toEqual({ typeScale: 0.9, density: 1, figureMaxScale: 1.3 });
    expect(p.changes.map((c) => c.text)).toEqual(['文字 10.6 → 9.5mm']);
  });

  it('文字で足りなければ、文字は下限にして、すき間のいちばん変えない値', async () => {
    const { measure } = fake({ base: 330 }); // 文字 0.85 → 30。すき間 0.96 → -10
    const p = await planFit(design({ type: 1 }), measure);
    expect(p?.fits && p.knobs).toEqual({ typeScale: 0.85, density: 0.96, figureMaxScale: 1.3 });
    if (p?.fits) expect(p.changes.map((c) => c.kind)).toEqual(['type', 'density']);
    if (p?.fits) expect(p.changes[1]!.text).toBe('すき間 ふつう → 96%');
  });

  it('図まで使うとき、見えている倍率から下げる', async () => {
    // 文字 0.85・すき間 0.9 で -400。図は紙の幅で 1.1 に頭打ち
    const { measure } = fake({ base: 700, figCap: 1.1, perFig: 600 }); // 1.1: 180 → 0.95: 90。おさまらない
    const p = await planFit(design({ type: 0.85, density: 0.9, fig: 1.3 }), measure);
    expect(p?.fits).toBe(false);
    const { measure: m2 } = fake({ base: 560, figCap: 1.1, perFig: 600 }); // 1.1: 40, 1.05: 10, 1.0: -20
    const p2 = await planFit(design({ type: 0.85, density: 0.9, fig: 1.3 }), m2);
    expect(p2?.fits && p2.knobs.figureMaxScale).toBe(1);
  });

  it('17cm はみ出していても、1 回分の答え（何回も押させない）。測る回数は上限の中', async () => {
    const { measure, calls } = fake({ base: 240 }); // いまの形（文字 1.15・すき間 1.1）で 640px = 17cm
    const p = await planFit(design({ type: 1.15, density: 1.1 }), measure);
    expect(p?.fits).toBe(true);
    expect(calls.length).toBeLessThanOrEqual(12);
  });

  it('読めない形は勝手に選ばない: おさまるが小さすぎる形は、えらぶ道にして返す', async () => {
    const { measure } = fake({ base: 150, bodyPenalty: 1 }); // 0.9 で 9.5 - 1 = 8.5mm
    const p = await planFit(design({ type: 1 }), measure);
    expect(p?.fits).toBe(false);
    if (p && !p.fits) {
      const small = p.options.find((o) => o.id === 'small');
      expect(small?.fits).toBe(true);
      expect(small?.readable).toBe(false);
      expect(small?.apply).toEqual({ kind: 'knobs', knobs: { typeScale: 0.9, density: 1, figureMaxScale: 1.3 } });
    }
  });

  it('おさまらないとき: いちばん端の形とはみ出し、それぞれ測った道（シールの欄・さいしょのならべ方・よこ）', async () => {
    const { measure } = fake({ base: 700, anataPx: 200, portraitPx: 0 });
    const d = { ...design({ preset: tate, type: 0.85, fig: 1 }), layout: { ...tate.layout, weights: [1, 1, 1, 1, 1, 2] } };
    const p = await planFit(d, measure, { presets: LAYOUT_PRESETS });
    expect(p?.fits).toBe(false);
    if (!p || p.fits) return;
    expect(p.best.knobs).toEqual({ typeScale: 0.85, density: 0.9, figureMaxScale: 0.95 });
    expect(p.best.overflowCm).toBeGreaterThan(0);
    expect(p.options.map((o) => o.id)).toEqual(['anata', 'preset', 'landscape']);
    const anata = p.options[0]!;
    expect(anata.fits).toBe(false); // いまの目もりのまま: 700 - 300 - 180 - 200 = 20px
    expect(anata.overflowCm).toBeCloseTo(0.5, 1);
    // しまったうえで目もりを端まで使えば おさまる（〔紙におさめる〕は、そのあと）
    expect(anata.thenFits).toBe(true);
    const land = p.options[2]!;
    expect(land.apply).toMatchObject({ kind: 'preset', presetId: 'yoko-3dan' });
  });

  it('よこの道は、おさまるいちばん大きい文字で当てる', async () => {
    const { measure } = fake({ base: 150, portraitPx: 2000 });
    const p = await planFit(design({ preset: tate, type: 0.85, fig: 1 }), measure, { presets: LAYOUT_PRESETS });
    if (!p || p.fits) throw new Error('fits');
    const land = p.options.find((o) => o.id === 'landscape')!;
    expect(land.fits).toBe(true);
    expect(land.apply).toEqual({ kind: 'preset', presetId: 'yoko-3dan', typeScale: 0.9, figureMaxScale: 1.3 });
  });

  it('書体が読めきる前の測りものは使わない（null）', async () => {
    const { measure } = fake({ base: 150, fontsReady: false });
    expect(await planFit(design(), measure)).toBeNull();
  });

  it('打ち切られたら null', async () => {
    let n = 0;
    const { measure } = fake({ base: 150 });
    const p = await planFit(design(), measure, { cancelled: () => ++n > 2 });
    expect(p).toBeNull();
  });
});

describe('createFitPlanner', () => {
  it('同じ形は覚えておく（2 回目は測らない）。いま探している形なら同じ答え', async () => {
    const { measure, calls } = fake({ base: 150 });
    const pl = createFitPlanner(measure);
    const [a, b] = await Promise.all([pl.plan(design()), pl.plan({ ...design(), stickers: {} })]);
    expect(a).toBe(b);
    const n = calls.length;
    await pl.plan(design());
    expect(calls.length).toBe(n);
    expect(pl.peek(design())).toBe(a);
  });
  it('ちがう形が来たら、古い計算はやめる', async () => {
    const { measure } = fake({ base: 150 });
    const pl = createFitPlanner(measure);
    const old = pl.plan(design({ type: 1 }));
    const neu = pl.plan(design({ type: 1.05 }));
    expect(await old).toBeNull();
    expect((await neu)?.fits).toBe(true);
  });
});
