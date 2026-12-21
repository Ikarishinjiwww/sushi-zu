/**
 * 「ふんいき」の純粋な処理。
 */
import { luminance } from '../../../contracts/design.ts';
import type { ThemeTokens } from '../../../contracts/design.ts';
import { sameTokens } from '../../parts/draft.ts';

/** こい色の紙（印刷でインクを多く使う） */
export function isDarkPaper(t: ThemeTokens): boolean {
  try {
    return luminance(t.palette.paper) < 0.2;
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

export const DARK_NOTE = 'こい色の紙。印刷でインクを多く使う';
