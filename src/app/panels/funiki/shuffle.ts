/**
 * 〔シャッフル〕: スタイル × 色 × フォントの組み合わせを 1 つ、でたらめに選んで、みんなのポスターに当てる。
 * 何から選べばよいか分からない人が、1 回押すだけで「こんなに変わる」と分かり、そこから②③④で直していけるように。
 *
 * ひどい組み合わせを出さないために:
 *   - 色は、そのスタイルに出してよい色の組（availableColorways）からだけ。もとの色のままのことも多め（作った人が合わせた色）
 *   - 最後に sanitizeTheme（読めない色の組を直す）を通す。文字の大きさは、クリックと同じく収まる大きさを探してから当てる
 *   - 直前と同じスタイルは出さない
 */
import { sanitizeTheme } from '../../../contracts/design.ts';
import type { ThemeTokens } from '../../../contracts/design.ts';
import { availableColorways, recolor } from '../../../presets/colorways.ts';
import { THEMES } from '../../../presets/themes.ts';
import { TYPESETS, retype } from '../../../presets/typesets.ts';
import { lookComboLabel, lookHistoryLabel } from '../../../store/lookLabel.ts';
import { withDensity } from './look.ts';

export interface ShuffleResult {
  theme: ThemeTokens;
  /** 名前（「ゆうやけ／ミント色／モダン」） */
  names: string[];
  /** 履歴の名前 */
  label: string;
}

const pick = <T>(list: readonly T[], rnd: () => number): T | undefined => list[Math.floor(rnd() * list.length)];

export function shuffleLook(current: ThemeTokens, lastId: string | null, rnd: () => number = Math.random): ShuffleResult | null {
  const pool = THEMES.filter((t) => t.id !== lastId && t.id !== current.id);
  const base = pick(pool.length > 0 ? pool : THEMES, rnd);
  if (!base) return null;
  let theme: ThemeTokens = base;
  const parts: { what: 'style' | 'color' | 'font'; name: string }[] = [{ what: 'style', name: base.name }];
  // 色: 6 割は替える（残りは、そのスタイルのもとの色）
  if (rnd() < 0.6) {
    const cw = pick(availableColorways(base), rnd);
    if (cw) {
      theme = recolor(theme, cw);
      parts.push({ what: 'color', name: cw.name });
    }
  }
  // フォント: 6 割は替える
  if (rnd() < 0.6) {
    const ts = pick(TYPESETS, rnd);
    if (ts && (ts.fonts.title !== base.fonts.title || ts.fonts.body !== base.fonts.body)) {
      theme = retype(theme, ts);
      parts.push({ what: 'font', name: ts.name });
    }
  }
  let safe: ThemeTokens;
  try {
    safe = sanitizeTheme(theme, base);
  } catch {
    safe = base;
  }
  safe = withDensity({ ...safe, id: parts.length > 1 ? 'custom' : base.id, name: base.name }, current.density);
  const names = parts.map((p) => p.name);
  // 履歴は 1 件。店が「シャッフル（…）」をそのまま通すならそれ、通さなければ重ねて変えたときの文
  const want = `シャッフル（${names.join('／')}）`;
  const label = lookHistoryLabel('style', want) === want ? want : lookComboLabel(parts);
  return { theme: safe, names, label };
}
