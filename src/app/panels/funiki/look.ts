/**
 * 「スタイル」の純粋な処理。
 */
import { hasGround, luminance } from '../../../contracts/design.ts';
import type { ThemeTokens } from '../../../contracts/design.ts';
import { sameTokens } from '../../parts/draft.ts';

/**
 * 印刷でインクを多く使うスタイルか: こい色の紙、または台紙が濃い・色が強い（色の面が紙の大部分をしめる）。
 * 台紙の色の強さは、彩度（最大と最小のちがい）と明るさで見る。
 */
export function isDarkPaper(t: ThemeTokens): boolean {
  try {
    if (luminance(t.palette.paper) < 0.2) return true;
    if (!hasGround(t)) return false;
    const g = t.palette.ground;
    if (luminance(g) < 0.2) return true;
    const n = parseInt(g.slice(1), 16);
    const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    return Math.max(...ch) - Math.min(...ch) >= 110;
  } catch {
    return false;
  }
}

/** すき間（density）は「ならべる」で決めるもの。ふんいきを替えても、いまのすき間を引きつぐ */
export function withDensity(t: ThemeTokens, density: number): ThemeTokens {
  return Math.abs(t.density - density) < 1e-6 ? t : { ...t, density };
}

/** 一覧のどのふんいきが、いま紙に当たっているか（すき間のちがいは見ない） */
export function currentPresetId(list: readonly ThemeTokens[], sheet: ThemeTokens): string | null {
  const hit = list.find((t) => sameTokens(t, sheet, ['density']));
  return hit ? hit.id : null;
}

/** そのふんいきを、いまためしているか */
export function isTryingTheme(trying: ThemeTokens | undefined | null, t: ThemeTokens): boolean {
  return !!trying && sameTokens(trying, t, ['density']);
}

/** 色の面が広い・濃いスタイルの印（しずく）の文。カードには印だけ、文はプレビューしたときだけ出す */
export const INK_NOTE = '印刷するとインクを多く使います';
/** 古い名前（ほかの所が使っていれば読めるように残す） */
export const DARK_NOTE = INK_NOTE;
