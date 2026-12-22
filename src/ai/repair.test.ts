import { describe, expect, it } from 'vitest';
import { contrast, sanitizeTheme } from '../contracts/design.ts';
import type { ThemeTokens } from '../contracts/design.ts';
import { SHIROKURO, THEMES } from '../presets/themes.ts';
import { hexToOklch, hueDistance, oklchToHex, repairColors } from './repair.ts';

/** 決まった種から作る乱数（落ちたときに同じ色で再現できる） */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const hex = (r: () => number): string =>
  '#' + [0, 0, 0].map(() => Math.floor(r() * 256).toString(16).padStart(2, '0')).join('');

/** OKLCH で作る（ありそうな色の偏り: 明るい紙・暗い文字が多いが、どれでも出る） */
function plausible(r: () => number, L: number): string {
  return oklchToHex({ L, C: r() * 0.2, h: r() * 360 });
}

function themeWith(palette: Omit<ThemeTokens['palette'], 'ground' | 'ground2'>, participants: ThemeTokens['participants']): ThemeTokens {
  // 台紙なし（ground = paper）
  return { ...THEMES[1], palette: { ...palette, ground: palette.paper, ground2: palette.paper }, participants };
}

const KEYS = ['paper', 'ink', 'accent', 'mark', 'soft', 'line'] as const;
// （ground・ground2 は紙について行くか、台紙として読めるように直す。下の「台紙」の確かめを見る）

function checkOne(input: ThemeTokens, base: ThemeTokens) {
  const out = repairColors(input, base);
  const clean = sanitizeTheme(out, base);
  expect(clean.palette).toEqual(out.palette);
  expect(clean.participants).toEqual(out.participants);
  // 色相がほとんど動かない（彩度が十分に残っている色だけ測る。無彩色に近いと色相は意味を持たない）
  const worst = { d: 0 };
  for (const k of KEYS) {
    const a = hexToOklch(input.palette[k]);
    const b = hexToOklch(out.palette[k]);
    if (input.palette[k] === out.palette[k]) continue;
    if (a.C > 0.04 && b.C > 0.04) worst.d = Math.max(worst.d, hueDistance(a.h, b.h));
  }
  for (const k of ['A', 'B', 'C'] as const) {
    const a = hexToOklch(input.participants[k]);
    const b = hexToOklch(out.participants[k]);
    if (input.participants[k] === out.participants[k]) continue;
    if (a.C > 0.04 && b.C > 0.04) worst.d = Math.max(worst.d, hueDistance(a.h, b.h));
  }
  return { out, hueShift: worst.d };
}

describe('repairColors', () => {
  it('OKLCH を行き来しても色がほぼ変わらない', () => {
    const r = rng(1);
    for (let i = 0; i < 500; i += 1) {
      const c = hex(r);
      expect(oklchToHex(hexToOklch(c))).toBe(c);
    }
  });

  it('すでに通る色は 1 字も変えない（手で作ったふんいき）', () => {
    for (const t of THEMES) expect(repairColors(t, SHIROKURO)).toEqual(t);
  });

  it('まったくでたらめな色 3000 組: sanitizeTheme が何も変えず、色相のずれは小さい', () => {
    const r = rng(42);
    let maxShift = 0;
    for (let i = 0; i < 3000; i += 1) {
      const input = themeWith(
        { paper: hex(r), ink: hex(r), accent: hex(r), mark: hex(r), soft: hex(r), line: hex(r) },
        { A: hex(r), B: hex(r), C: hex(r) },
      );
      const { hueShift } = checkOne(input, THEMES[i % THEMES.length]);
      maxShift = Math.max(maxShift, hueShift);
    }
    expect(maxShift).toBeLessThan(6);
  });

  it('ありそうな色（明るい紙と、少し足りない文字・強調）3000 組', () => {
    const r = rng(7);
    let maxShift = 0;
    let moved = 0;
    for (let i = 0; i < 3000; i += 1) {
      const dark = r() < 0.15;
      const paperL = dark ? 0.15 + r() * 0.2 : 0.85 + r() * 0.14;
      const inkL = dark ? 0.75 + r() * 0.2 : 0.2 + r() * 0.35;
      const input = themeWith(
        {
          paper: plausible(r, paperL),
          ink: plausible(r, inkL),
          accent: plausible(r, 0.3 + r() * 0.5),
          mark: plausible(r, dark ? 0.2 + r() * 0.3 : 0.75 + r() * 0.2),
          soft: plausible(r, dark ? 0.15 + r() * 0.3 : 0.8 + r() * 0.18),
          line: plausible(r, 0.3 + r() * 0.5),
        },
        { A: plausible(r, 0.4 + r() * 0.4), B: plausible(r, 0.5 + r() * 0.4), C: plausible(r, 0.6 + r() * 0.3) },
      );
      const { out, hueShift } = checkOne(input, THEMES[1]);
      if (out.palette.ink !== input.palette.ink) moved += 1;
      maxShift = Math.max(maxShift, hueShift);
    }
    expect(moved).toBeGreaterThan(100);
    expect(maxShift).toBeLessThan(4);
  });

  it('ちょうど通るところで止まる（動かしすぎない）', () => {
    const t = themeWith(
      { paper: '#f6f1e4', ink: '#5a5a70', accent: '#d8b8a0', mark: '#e9dcb8', soft: '#ece4cf', line: '#c8c0b0' },
      { A: '#f0d0c0', B: '#cf7340', C: '#b08a2e' },
    );
    const out = repairColors(t, SHIROKURO);
    const c = contrast(out.palette.ink, out.palette.paper);
    expect(c).toBeGreaterThanOrEqual(7);
    expect(c).toBeLessThan(7.6);
    expect(out.palette.paper).toBe('#f6f1e4');
    const a = contrast(out.palette.accent, out.palette.paper);
    expect(a).toBeGreaterThanOrEqual(3);
    expect(a).toBeLessThan(3.4);
    // 色相（暖かい茶）が残る
    expect(hueDistance(hexToOklch(out.palette.accent).h, hexToOklch('#d8b8a0').h)).toBeLessThan(4);
  });

  it('中くらいの灰色の紙は、紙も動かして通す', () => {
    const t = themeWith(
      { paper: '#777777', ink: '#888888', accent: '#777777', mark: '#777777', soft: '#777777', line: '#777777' },
      { A: '#777777', B: '#777777', C: '#777777' },
    );
    const out = repairColors(t, SHIROKURO);
    expect(sanitizeTheme(out, SHIROKURO).palette).toEqual(out.palette);
    expect(out.palette.paper).not.toBe('#777777');
  });

  it('形のこわれた色は触らず、sanitizeTheme にまかせる', () => {
    const t = { ...THEMES[1], palette: { ...THEMES[1].palette, accent: 'red', ink: '#123' } };
    const out = repairColors(t, THEMES[1]);
    expect(out.palette.accent).toBe('red');
    expect(out.palette.ink).toBe('#123');
    expect(repairColors(null, SHIROKURO)).toBe(null);
    expect(repairColors({ palette: 3 }, SHIROKURO)).toEqual({ palette: 3 });
  });
});

describe('repairColors: 台紙', () => {
  it('台紙なし（ground = paper）は、直した紙について行く（sanitizeTheme で台紙が生まれない）', () => {
    const t = themeWith({ paper: '#777777', ink: '#888888', accent: '#777777', mark: '#777777', soft: '#777777', line: '#777777' }, { A: '#777777', B: '#777777', C: '#777777' });
    const out = repairColors(t, SHIROKURO);
    expect(out.palette.ground).toBe(out.palette.paper);
    expect(out.palette.ground2).toBe(out.palette.paper);
    expect(sanitizeTheme(out, SHIROKURO).palette).toEqual(out.palette);
  });
  it('台紙ありで、台紙の上の文字が読めない色は、読める台紙に直す（台紙は残る）', () => {
    const base = themeWith({ paper: '#ffffff', ink: '#111111', accent: '#c2185b', mark: '#fde2ec', soft: '#f5f5f5', line: '#111111' }, { A: '#c2185b', B: '#1f46e0', C: '#2b8a3e' });
    const t = { ...base, palette: { ...base.palette, ground: '#8a8a8a', ground2: '#8a8a8a' } };
    const out = repairColors(t, SHIROKURO);
    expect(out.palette.ground).not.toBe(out.palette.paper);
    const clean = sanitizeTheme(out, SHIROKURO);
    expect(clean.palette.ground).toBe(out.palette.ground);
  });
});

