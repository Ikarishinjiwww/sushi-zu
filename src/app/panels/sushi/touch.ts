/**
 * いまのポスターのスタイルに合う、イラストのタッチ（棚の「おすすめ」）。
 *
 * 表は「一覧のスタイルの id → タッチの見本の id」（統括が見て決めたもの）。
 * ただし、いまのスタイルの id が一覧の id と同じとはかぎらない（色だけを替えたもの・手を入れたもの・リクエストの案）。
 * そこで、id ではなく「一覧のどのスタイルと、色（palette）以外が同じか」で引く。
 * 構成・書体・飾りが一覧のどれとも同じでなければ、おすすめは出さない
 * （合うかどうかを、こちらが知らないのに「おすすめ」と言うと、うそになる）。
 */
import type { ThemeTokens } from '../../../contracts/design.ts';
import { ART_STYLES } from '../../../ai/styles.ts';
import { THEMES } from '../../../presets/themes.ts';

export const TOUCH_FOR_THEME: Readonly<Record<string, string>> = {
  cobalt: 'flat',
  katsuji: 'pen',
  keiko: 'pen',
  retro: 'retro',
  ai: 'ukiyoe',
  note: 'yuru',
  shinbun: 'hanko',
  lemon: 'sticker',
  mint: 'clay',
  yuuyake: 'gloss3d',
  soda: 'watercolor',
  gallery: 'real',
  shinya: 'vector',
  retrogame: 'pixel',
  yoru: 'chigiri',
};

/** 色・id・名前・協力者の色を除いた形（構成と書体と飾り）。同じなら同じ文字列になる */
export function shapeKey(t: Partial<ThemeTokens> | null | undefined): string {
  if (!t || typeof t !== 'object') return '';
  const { palette: _p, id: _i, name: _n, participants: _c, ...rest } = t as ThemeTokens;
  return stable(rest);
}

function stable(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v) ?? 'null';
  if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o)
    .sort()
    .filter((k) => o[k] !== undefined)
    .map((k) => `${JSON.stringify(k)}:${stable(o[k])}`)
    .join(',')}}`;
}

/** 一覧のスタイルのうち、いまのスタイルと色以外が同じもの（無ければ null） */
export function baseThemeOf(theme: ThemeTokens | null | undefined, list: readonly ThemeTokens[] = THEMES): ThemeTokens | null {
  if (!theme) return null;
  const same = list.find((x) => x.id === theme.id);
  const key = shapeKey(theme);
  if (same && shapeKey(same) === key) return same;
  return list.find((x) => shapeKey(x) === key) ?? null;
}

/** いまのスタイルから、おすすめのタッチの id（棚に無いもの・分からないものは null） */
export function recommendedTouch(theme: ThemeTokens | null | undefined, list: readonly ThemeTokens[] = THEMES): string | null {
  const base = baseThemeOf(theme, list);
  if (!base || !Object.prototype.hasOwnProperty.call(TOUCH_FOR_THEME, base.id)) return null;
  const id = TOUCH_FOR_THEME[base.id]!;
  return ART_STYLES.some((s) => s.id === id) ? id : null;
}
