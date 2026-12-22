/**
 * 「色」「フォント」のカードにならべるもの（純粋な処理。部品とテストが使う）。
 *
 * もとにするテーマ（base）: プレビュー中ならプレビュー中のテーマ、そうでなければ、いま反映されているテーマ。
 * カードは「元の色（元のフォント）」+ 組の一覧。元の色は、一覧のスタイルで、そのもとの色がどの組ともカードの絵で見分けがつくときだけ出す
 * （ミントのもとの色は、色の組「ミント」と同じなので、二重に出さない。そのときは、その組のカードが「適用中」になる）。
 */
import type { ThemeTokens } from '../../contracts/design.ts';
import { DISTINCT_MIN, availableColorways, lookDistance, originalColors, recolor } from '../../presets/colorways.ts';
import { TYPESETS, originalFonts, retype, typesetOf } from '../../presets/typesets.ts';

export type LookWhat = 'color' | 'font';

export interface LookItem {
  /** 'color:<id>'・'font:<id>'・'color:base'・'font:base' */
  key: string;
  name: string;
  theme: ThemeTokens;
  /** 色の組の 2 色の丸（フォントには無い） */
  dots?: [string, string];
  /** いま全員のポスターに反映されている */
  applied: boolean;
}

export const BASE_NAME: Record<LookWhat, string> = { color: '元の色', font: '元のフォント' };

/** すき間（density）と名前のちがいは見ないで、同じ見た目か */
export function sameLook(a: ThemeTokens, b: ThemeTokens): boolean {
  try {
    return JSON.stringify({ ...a, density: 0, name: '' }) === JSON.stringify({ ...b, density: 0, name: '' });
  } catch {
    return false;
  }
}

export function lookItems(base: ThemeTokens, applied: ThemeTokens, what: LookWhat): LookItem[] {
  const out: LookItem[] = [];
  const push = (key: string, name: string, theme: ThemeTokens, dots?: [string, string]) =>
    out.push({ key, name, theme, ...(dots ? { dots } : {}), applied: sameLook(theme, applied) });
  if (what === 'color') {
    const list = availableColorways(base).map((cw) => ({ cw, theme: recolor(base, cw) }));
    const orig = originalColors(base);
    // 元の色とカードの絵で見分けのつかない組（コバルトのスタイル × コバルトなど）があれば、元の色のカードは出さず、
    // その組のカードを「元の色」の代わりにする（同じに見えるカードを 2 枚ならべない）
    const twin = orig ? list.find((x) => lookDistance(x.theme, orig) < DISTINCT_MIN) : undefined;
    if (orig && !twin) push('color:base', BASE_NAME.color, orig, [orig.palette.accent, orig.palette.ground !== orig.palette.paper ? orig.palette.ground : orig.palette.mark]);
    for (const { cw, theme } of list) {
      push(`color:${cw.id}`, cw.name, theme, cw.dots);
      if (twin && orig && twin.cw === cw && sameLook(orig, applied)) out[out.length - 1].applied = true;
    }
  } else {
    const orig = originalFonts(base);
    if (orig && !typesetOf(orig)) push('font:base', BASE_NAME.font, orig);
    for (const ts of TYPESETS) push(`font:${ts.id}`, ts.name, retype(base, ts));
  }
  return out;
}

/** カードの上に出す、ひとことの案内 */
export function lookLead(base: ThemeTokens, what: LookWhat): string {
  const name = base.name ? `スタイル「${base.name}」` : 'いまのスタイル';
  return what === 'color' ? `${name}のまま、色だけを替えます。` : `${name}のまま、フォントだけを替えます。`;
}
