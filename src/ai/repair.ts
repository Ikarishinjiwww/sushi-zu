/**
 * 色の手直し（純粋な処理）。
 *
 * 読みとり役の色が、design.ts のコントラストの決まりに少し足りないとき、sanitizeTheme はその色を
 * 基準のテーマの色に置きかえてしまう（案がにぶくなる）。ここでは、その前に色の明るさだけを
 * 「ちょうど通るところ（＋少しの余裕）」まで動かす。色相と彩度は OKLCH でできるだけ残す。
 *
 * 決まり（design.ts の sanitizeTheme と同じ順に見る）:
 *   ink 対 paper ≥ 7（ink を paper から遠ざける。足りなければ paper も動かす）
 *   soft / mark 対 ink ≥ 7（paper の側へ動かす）
 *   accent / line 対 paper ≥ 3
 *   participants 対 paper ≥ 2.5
 * #rrggbb でない値は触らない（sanitizeTheme が基準の色にする）。
 */
import { contrast, isHex, luminance, onColor, sameHex } from '../contracts/design.ts';
import type { ThemeTokens } from '../contracts/design.ts';

/** 通すときの余裕 */
export const REPAIR_TARGET = { ink: 7.2, surface: 7.2, accent: 3.1, participant: 2.6 } as const;

// ───── OKLab / OKLCH ─────

export interface Oklch {
  L: number;
  C: number;
  h: number;
}

const toLinear = (c: number): number => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
const fromLinear = (c: number): number => (c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055);

function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export function hexToOklch(hex: string): Oklch {
  const [r, g, b] = hexToRgb(hex).map(toLinear);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  const C = Math.sqrt(A * A + B * B);
  let h = (Math.atan2(B, A) * 180) / Math.PI;
  if (h < 0) h += 360;
  return { L, C, h };
}

/** OKLCH → 線形でない sRGB（0..1、範囲の外に出ることがある） */
function oklchToRgb({ L, C, h }: Oklch): [number, number, number] {
  const hr = (h * Math.PI) / 180;
  const A = C * Math.cos(hr);
  const B = C * Math.sin(hr);
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
  const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

const inGamut = (rgb: [number, number, number]): boolean => rgb.every((v) => v >= -1e-6 && v <= 1 + 1e-6);

function rgbToHex(lin: [number, number, number]): string {
  return (
    '#' +
    lin
      .map((v) => Math.round(Math.min(1, Math.max(0, fromLinear(Math.min(1, Math.max(0, v))))) * 255).toString(16).padStart(2, '0'))
      .join('')
  );
}

/** 明るさ L・色相 h で、彩度をできるだけ C に近く保った sRGB の色（範囲に入るまで彩度を下げる） */
export function oklchToHex(c: Oklch): string {
  const L = Math.min(1, Math.max(0, c.L));
  if (L <= 0) return '#000000';
  if (L >= 1) return '#ffffff';
  const first = oklchToRgb({ L, C: c.C, h: c.h });
  if (inGamut(first)) return rgbToHex(first);
  let lo = 0;
  let hi = c.C;
  for (let i = 0; i < 22; i += 1) {
    const mid = (lo + hi) / 2;
    if (inGamut(oklchToRgb({ L, C: mid, h: c.h }))) lo = mid;
    else hi = mid;
  }
  return rgbToHex(oklchToRgb({ L, C: lo, h: c.h }));
}

// ───── 明るさを動かして、決まりを通す ─────

/**
 * color の明るさを dir（+1 = 明るく、-1 = 暗く）へ、ref とのコントラストが target 以上になる
 * いちばん近いところまで動かす。端（白・黒）でも届かなければ null。
 */
function moveUntil(color: string, ref: string, target: number, dir: 1 | -1): string | null {
  const start = hexToOklch(color);
  const at = (t: number): string => oklchToHex({ L: start.L + (dir > 0 ? (1 - start.L) * t : -start.L * t), C: start.C, h: start.h });
  const ok = (hex: string): boolean => contrast(hex, ref) >= target;
  if (!ok(at(1))) return null;
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 26; i += 1) {
    const mid = (lo + hi) / 2;
    if (ok(at(mid))) hi = mid;
    else lo = mid;
  }
  // 丸めと、範囲に収めるときの彩度の変化で、通らないことがある。少しずつ進めて確かめる
  for (let t = hi; t < 1; t = Math.min(1, t + 0.004)) {
    const hex = at(t);
    if (ok(hex)) return hex;
  }
  return at(1);
}

/** ref から遠ざかる向き（同じ明るさなら、届く側） */
function awayDir(color: string, ref: string): 1 | -1 {
  return luminance(color) >= luminance(ref) ? 1 : -1;
}

/** prefer の向きで通せなければ、逆の向きで通す。どちらでも無理なら、いちばん高くなる端 */
function passAgainst(color: string, ref: string, rule: number, target: number, prefer: 1 | -1): string {
  if (contrast(color, ref) >= rule) return color;
  return (
    moveUntil(color, ref, target, prefer) ??
    moveUntil(color, ref, target, prefer === 1 ? -1 : 1) ??
    (contrast('#ffffff', ref) >= contrast('#000000', ref) ? '#ffffff' : '#000000')
  );
}

/** 白か黒の端で、ref とのコントラストがいちばん高いもの */
const bestEnd = (ref: string): number => Math.max(contrast('#ffffff', ref), contrast('#000000', ref));

/**
 * 紙と文字。ink を paper から遠ざける。端まで動かしても届かない（紙が中くらいの明るさ）ときは、
 * 先に paper を、ink の行く側と反対へ、届くところまで動かす。
 * paperFixed / inkFixed = その色は（形がこわれていて）動かせない。
 */
function repairInkPaper(paper: string, ink: string, paperFixed: boolean, inkFixed: boolean): { paper: string; ink: string } {
  const T = REPAIR_TARGET.ink;
  if (contrast(paper, ink) >= 7) return { paper, ink };
  if (inkFixed && paperFixed) return { paper, ink };
  if (inkFixed) {
    return { paper: passAgainst(paper, ink, 7, T, awayDir(paper, ink)), ink };
  }
  // ink の行く向き: いま居る側。届かなければ逆側。どちらも届かなければ、紙を動かす
  const side = awayDir(ink, paper);
  let p = paper;
  if (!paperFixed && moveUntil(ink, p, T, side) === null && moveUntil(ink, p, T, side === 1 ? -1 : 1) === null) {
    // 紙を ink と反対の側へ。ink の端（黒か白）に対して、少し上の余裕まで
    const end = side === 1 ? '#ffffff' : '#000000';
    p = moveUntil(p, end, T + 0.6, side === 1 ? -1 : 1) ?? (side === 1 ? '#000000' : '#ffffff');
  }
  if (paperFixed && bestEnd(p) < T) return { paper: p, ink };
  return { paper: p, ink: passAgainst(ink, p, 7, T, side) };
}

type Palette = ThemeTokens['palette'];

/**
 * テーマ（またはその形に近いもの）の色を手直しして返す。ほかの値はそのまま。
 * base を渡すと、形のこわれた紙・文字の代わりに base の色を相手にして測る（sanitizeTheme と同じ振る舞い）。
 */
export function repairColors<T>(tokens: T, base?: Pick<ThemeTokens, 'palette'>): T {
  if (!tokens || typeof tokens !== 'object') return tokens;
  const t = tokens as Record<string, unknown>;
  const pal = t.palette && typeof t.palette === 'object' ? (t.palette as Record<string, unknown>) : null;
  if (!pal) return tokens;
  const val = (k: keyof Palette): string | null => (isHex(pal[k]) ? (pal[k] as string) : null);

  const paperIn = val('paper');
  const inkIn = val('ink');
  const paperEff = paperIn ?? base?.palette.paper ?? null;
  const inkEff = inkIn ?? base?.palette.ink ?? null;
  const out: Record<string, unknown> = { ...pal };
  if (!paperEff || !inkEff) return tokens;

  const { paper, ink } = repairInkPaper(paperEff, inkEff, paperIn === null, inkIn === null);
  if (paperIn !== null) out.paper = paper;
  if (inkIn !== null) out.ink = ink;
  // ここから先は、紙と文字が通っていることを前提にする（通っていなければ sanitizeTheme が両方を戻すので、触らない）
  if (contrast(paper, ink) < 7) return { ...t, palette: out } as T;

  const towardPaper: 1 | -1 = luminance(paper) >= luminance(ink) ? 1 : -1;
  for (const k of ['soft', 'mark'] as const) {
    const c = val(k);
    if (c) out[k] = passAgainst(c, ink, 7, REPAIR_TARGET.surface, towardPaper);
  }
  for (const k of ['accent', 'line'] as const) {
    const c = val(k);
    if (c) out[k] = passAgainst(c, paper, 3, REPAIR_TARGET.accent, awayDir(c, paper));
  }

  // 台紙: 紙と同じ（＝台紙なし）なら、直した紙について行く。台紙ありなら、台紙の上の文字（紙か文字の色）と 4.5 以上に
  const gIn = val('ground');
  const g2In = val('ground2');
  const flat = !gIn || (paperIn !== null && sameHex(gIn, paperIn));
  if (gIn) {
    if (flat) out.ground = paper;
    else {
      const on = onColor(gIn, paper, ink);
      if (contrast(gIn, on) < 4.5) out.ground = passAgainst(gIn, on, 4.5, 4.7, awayDir(gIn, on));
    }
  }
  if (g2In) {
    if (paperIn !== null && sameHex(g2In, paperIn)) out.ground2 = paper;
    else if (gIn && sameHex(g2In, gIn)) out.ground2 = out.ground;
    else {
      // グラデーションの行き先: 台紙なしなら本文がじかにのる（文字と 7）、台紙ありなら台紙の上の文字と 4.5
      const g = (out.ground as string | undefined) ?? paper;
      const on = flat ? ink : onColor(g, paper, ink);
      const rule = flat ? 7 : 4.5;
      if (contrast(g2In, on) < rule) out.ground2 = passAgainst(g2In, on, rule, rule + 0.2, awayDir(g2In, on));
    }
  }

  const res: Record<string, unknown> = { ...t, palette: out };
  if (t.participants && typeof t.participants === 'object') {
    const parts = { ...(t.participants as Record<string, unknown>) };
    for (const k of ['A', 'B', 'C']) {
      const c = isHex(parts[k]) ? (parts[k] as string) : null;
      if (c) parts[k] = passAgainst(c, paper, 2.5, REPAIR_TARGET.participant, awayDir(c, paper));
    }
    res.participants = parts;
  }
  return res as T;
}

/** 二つの色相の差（度、0..180） */
export function hueDistance(a: number, b: number): number {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}
