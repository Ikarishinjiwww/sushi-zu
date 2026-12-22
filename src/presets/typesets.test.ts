import { describe, expect, it } from 'vitest';
import { BODY_FONT_IDS, sanitizeTheme } from '../contracts/design.ts';
import type { ThemeTokens } from '../contracts/design.ts';
import { FONTS } from '../poster/fonts.ts';
import { COLORWAYS, recolor } from './colorways.ts';
import { SHIROKURO, THEMES } from './themes.ts';
import { TYPESETS, isOriginalFonts, originalFonts, retype, typesetById, typesetOf } from './typesets.ts';

const strip = (t: ThemeTokens) => {
  const { fonts: _f, titleWeight: _w, ...rest } = t;
  return rest;
};

describe('フォントの組', () => {
  it('8〜10 個・id が重ならない', () => {
    expect(TYPESETS.length).toBeGreaterThanOrEqual(8);
    expect(TYPESETS.length).toBeLessThanOrEqual(10);
    expect(new Set(TYPESETS.map((t) => t.id)).size).toBe(TYPESETS.length);
    expect(new Set(TYPESETS.map((t) => JSON.stringify([t.fonts, t.titleWeight]))).size).toBe(TYPESETS.length);
  });

  it('本文は BODY_FONT_IDS から・題目の太さは、その書体にある太さ', () => {
    for (const ts of TYPESETS) {
      expect(BODY_FONT_IDS, ts.id).toContain(ts.fonts.body);
      expect(FONTS[ts.fonts.title].weights, ts.id).toContain(ts.titleWeight);
    }
  });

  for (const t of THEMES) {
    it(`${t.id}: fonts と titleWeight のほかは変えない・sanitizeTheme で変わらない・最後に押した組になる`, () => {
      for (const a of TYPESETS) {
        const ra = retype(t, a);
        expect(strip(ra)).toEqual(strip(t));
        expect(sanitizeTheme(ra, SHIROKURO)).toEqual(ra);
        expect(typesetOf(ra)).toBe(a.id);
        expect(retype(ra, a)).toEqual(ra);
        for (const b of TYPESETS) expect(retype(ra, b)).toEqual(retype(t, b));
        // 色の組とまぜても、互いに消しあわない
        for (const c of COLORWAYS) expect(retype(recolor(t, c), a)).toEqual(recolor(retype(t, a), c));
      }
      expect(originalFonts(retype(t, TYPESETS[3]))).toEqual(t);
      expect(isOriginalFonts(t)).toBe(true);
    });
  }

  it('一覧にないスタイルには、もとの書体が無い', () => {
    expect(originalFonts({ ...THEMES[2], id: 'custom' })).toBeNull();
    expect(typesetById('mincho')?.name).toBe('明朝');
  });
});
