import { describe, expect, it } from 'vitest';
import { contrast, hasGround, sanitizeTheme } from '../contracts/design.ts';
import type { ThemeTokens } from '../contracts/design.ts';
import { lineOnDark, isDark, themeVars } from '../poster/theme.ts';
import { COLORWAYS, availableColorways, colorwayById, colorwayOf, PRESET_ROLE_IDS, isOriginalColors, originalColors, recolor, roleMapFor } from './colorways.ts';
import { SHIROKURO, THEMES } from './themes.ts';

const cw = (id: string) => colorwayById(id)!;
/** 一覧にないスタイルとして扱う（id だけ替える。色の段を、色の明るさから決める道を通す） */
const asCustom = (t: ThemeTokens): ThemeTokens => ({ ...t, id: `x-${t.id}` });
const ALL = [...THEMES, ...THEMES.map(asCustom)];
const strip = (t: ThemeTokens) => {
  const { palette: _p, ...rest } = t;
  return rest;
};

describe('色の組', () => {
  it('10 個前後・id が重ならない・名前と 2 色の丸がある', () => {
    expect(COLORWAYS.length).toBeGreaterThanOrEqual(8);
    expect(new Set(COLORWAYS.map((c) => c.id)).size).toBe(COLORWAYS.length);
    for (const c of COLORWAYS) {
      expect(c.name.length).toBeGreaterThan(0);
      expect(c.dots).toHaveLength(2);
      for (const [k, v] of Object.entries(c)) if (k !== 'id' && k !== 'name' && k !== 'dots') expect(v, `${c.id}.${k}`).toMatch(/^#[0-9a-f]{6}$/);
    }
  });

  it('一覧のスタイルは、手で決めた段の表を持つ', () => {
    expect([...PRESET_ROLE_IDS].sort()).toEqual(THEMES.map((t) => t.id).sort());
    for (const t of THEMES) expect(roleMapFor(asCustom(t))).toBeNull();
  });

  for (const t of ALL) {
    describe(`${t.id}`, () => {
      it('palette のほかは 1 つも変えない', () => {
        for (const c of COLORWAYS) expect(strip(recolor(t, c))).toEqual(strip(t));
      });
      it('sanitizeTheme を通しても変わらない（読めない色を作らない）', () => {
        for (const c of COLORWAYS) {
          const r = recolor(t, c);
          expect(sanitizeTheme(r, SHIROKURO), `${t.id} × ${c.id}`).toEqual(r);
        }
      });
      it('どの順に押しても、最後に押した組の色になる', () => {
        for (const a of COLORWAYS) {
          const ra = recolor(t, a);
          expect(recolor(ra, a), `${t.id} × ${a.id} × ${a.id}`).toEqual(ra);
          for (const b of COLORWAYS) expect(recolor(ra, b), `${t.id} × ${a.id} → ${b.id}`).toEqual(recolor(t, b));
        }
      });
      it('当てた組が colorwayOf で分かる', () => {
        for (const c of COLORWAYS) expect(colorwayOf(recolor(t, c)), `${t.id} × ${c.id}`).toBe(c.id);
      });
      it('ぜんぶの組の色が、たがいにちがう', () => {
        const keys = COLORWAYS.map((c) => JSON.stringify(recolor(t, c).palette));
        expect(new Set(keys).size).toBe(keys.length);
      });
      it('濃い紙では、細い線が紙と 3 以上', () => {
        for (const c of COLORWAYS) {
          const r = recolor(t, c);
          if (!isDark(r)) continue;
          expect(contrast(themeVars(r, 1)['--line'], r.palette.paper), `${t.id} × ${c.id}`).toBeGreaterThanOrEqual(3);
          expect(contrast(lineOnDark(r.palette.line, r.palette.paper), r.palette.paper)).toBeGreaterThanOrEqual(3);
        }
      });
      it('台紙の有無は変わらない', () => {
        for (const c of COLORWAYS) expect(hasGround(recolor(t, c)), `${t.id} × ${c.id}`).toBe(hasGround(t));
      });
    });
  }

  it('一覧のスタイルのもとの色は、どの組でもない・元に戻せる', () => {
    for (const t of THEMES) {
      // もとの色が、ちょうどどれかの組と同じこともある（ミント × ミント）。そのときは、その組が「適用中」になる
      const of = colorwayOf(t);
      if (of) expect(recolor(t, colorwayById(of)!)).toEqual(t);
      expect(isOriginalColors(t)).toBe(true);
      for (const c of COLORWAYS) {
        const r = recolor(t, c);
        expect(isOriginalColors(r)).toBe(colorwayOf(t) === c.id);
        expect(originalColors(r)).toEqual(t);
      }
    }
    expect(originalColors(asCustom(THEMES[1]))).toBeNull();
  });

  it('でたらめな色のスタイル 300 個（手を入れた・リクエストの案）でも、読める・最後に押した色になる・台紙の段が変わらない', () => {
    let seed = 7;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
    const hex = () => '#' + Math.floor(rnd() * 0xffffff).toString(16).padStart(6, '0');
    let n = 0;
    for (let i = 0; i < 300; i += 1) {
      const base = THEMES[i % THEMES.length];
      const raw = { ...base, id: `x-r${i}`, palette: { paper: rnd() < 0.7 ? hex() : base.palette.paper, ink: hex(), accent: hex(), mark: hex(), soft: hex(), line: rnd() < 0.3 ? 'same' : hex(), ground: rnd() < 0.4 ? 'same' : hex(), ground2: hex() } };
      if (raw.palette.line === 'same') raw.palette.line = raw.palette.ink;
      if (raw.palette.ground === 'same') raw.palette.ground = raw.palette.paper;
      const t = sanitizeTheme(raw, base);
      n += 1;
      for (const a of COLORWAYS) {
        const ra = recolor(t, a);
        expect(sanitizeTheme(ra, SHIROKURO), `${i} × ${a.id}`).toEqual(ra);
        expect(hasGround(ra)).toBe(hasGround(t));
        for (const b of COLORWAYS) expect(recolor(ra, b), `${i} × ${a.id} → ${b.id}`).toEqual(recolor(t, b));
      }
    }
    expect(n).toBe(300);
  });

  it('ミント × ぶどう は、外した「ぶどうソーダ」の色', () => {
    const mint = THEMES.find((t) => t.id === 'mint')!;
    const p = recolor(mint, cw('budou')).palette;
    expect(p).toMatchObject({ ground: '#d9ccff', ink: '#2a1650', accent: '#6c2bd9', mark: '#ffe66d', soft: '#f6f1ff' });
  });

  it('深夜営業 × トマト は、外した「トマト」の色', () => {
    const shinya = THEMES.find((t) => t.id === 'shinya')!;
    const p = recolor(shinya, cw('tomato')).palette;
    expect(p).toMatchObject({ ground: '#d7263d', ink: '#1a1113', mark: '#ffe45c' });
    expect(contrast(p.paper, '#ffffff')).toBeLessThan(1.1);
  });

  it('出す組は、どのスタイルにも 8 個以上（濃い紙の「よる」だけは、暗くても見分けのつく 5 個）', () => {
    for (const t of THEMES) expect(availableColorways(t).length, t.id).toBeGreaterThanOrEqual(t.id === 'yoru' ? 5 : 8);
  });
});
