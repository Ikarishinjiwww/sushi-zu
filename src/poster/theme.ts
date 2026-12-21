/**
 * テーマ（ThemeTokens）→ CSS 変数と data-* 属性（純粋な処理）。
 * 見た目の数字はここと poster.css にだけある。描く部品は変数を参照するだけ。
 */
import { TYPE, BASELINE } from '../contracts/poster.ts';
import { contrast, luminance, onColor } from '../contracts/design.ts';
import type { ThemeTokens } from '../contracts/design.ts';
import { fontStack, nearestWeight, hasDistinctBold } from './fonts.ts';

export type CssVars = Record<string, string>;

const px = (n: number) => `${Math.round(n * 100) / 100}px`;

/**
 * 文字のブロックの囲みの寸法（px）。図の倍率の計算にも使う。
 * 面のある囲み（box・fill）は、面をすき間の側へ少し張り出させる（bleed）。
 * こうすると、文字の幅と高さは囲みの無いブロックとほとんど変わらない（幅 −24px、高さ +16px ほど）。
 */
export function panelInset(theme: ThemeTokens, optional: boolean): { x: number; y: number; border: number; bleedX: number; bleedY: number } {
  const d = theme.density;
  if (theme.panel === 'box' || theme.panel === 'fill') {
    const border = theme.panel === 'box' ? theme.shape.line : 0;
    return { x: Math.round(26 * d), y: Math.round(22 * d), border, bleedX: 14, bleedY: 14 };
  }
  if (optional) return { x: 22, y: 17, border: BASELINE.card.border, bleedX: 0, bleedY: 0 };
  return { x: 0, y: 0, border: 0, bleedX: 0, bleedY: 0 };
}

export function isDark(theme: ThemeTokens): boolean {
  return luminance(theme.palette.paper) < 0.18;
}

/** 色がほぼ無彩色か（しろくろ・しんぶん。絵文字も灰色にする） */
export function isMono(theme: ThemeTokens): boolean {
  const sat = (hex: string) => {
    const n = parseInt(hex.slice(1), 16);
    const r = (n >> 16) & 255;
    const g = (n >> 8) & 255;
    const b = n & 255;
    return Math.max(r, g, b) - Math.min(r, g, b);
  };
  return sat(theme.palette.accent) < 24 && sat(theme.participants.A) < 24;
}

/** a を t、b を 1 − t の割合で混ぜた色（#rrggbb） */
export function mixHex(a: string, b: string, t: number): string {
  const pa = parseInt(a.slice(1), 16);
  const pb = parseInt(b.slice(1), 16);
  const ch = (sh: number) => Math.round(((pa >> sh) & 255) * t + ((pb >> sh) & 255) * (1 - t));
  return `#${[16, 8, 0].map((sh) => ch(sh).toString(16).padStart(2, '0')).join('')}`;
}

function hexA(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${Math.round(a * 1000) / 1000})`;
}

export function themeVars(theme: ThemeTokens, scale: number): CssVars {
  const p = theme.palette;
  const v: CssVars = {};
  v['--paper'] = p.paper;
  v['--ink'] = p.ink;
  v['--accent'] = p.accent;
  v['--mark'] = p.mark;
  v['--soft'] = p.soft;
  // こい色の紙では、細い線（カードの枠・関係の線・罫）を紙の色に少し寄せる（白く光りすぎない）
  v['--line'] = isDark(theme) ? mixHex(p.line, p.paper, 0.62) : p.line;
  v['--on-accent'] = onColor(p.accent, p.paper, p.ink);
  // 協力者の色: 紙の上で 3 未満なら、文字色に寄せて読めるようにする（印の中の文字には on-色を使う）
  for (const k of ['A', 'B', 'C'] as const) {
    const c = theme.participants[k];
    v[`--p${k}`] = c;
    const dark = luminance(p.paper) < luminance(p.ink) ? p.paper : p.ink;
    v[`--on-p${k}`] = onColor(c, '#ffffff', dark);
    v[`--p${k}-text`] = contrast(p.paper, c) >= 3 ? c : p.ink;
  }
  v['--ink-60'] = hexA(p.ink, 0.62);
  v['--ink-12'] = hexA(p.ink, 0.12);
  v['--ink-08'] = hexA(p.ink, 0.08);
  v['--ink-05'] = hexA(p.ink, 0.05);
  v['--accent-15'] = hexA(p.accent, 0.15);
  v['--accent-30'] = hexA(p.accent, 0.3);
  v['--mark-90'] = hexA(p.mark, 0.92);
  // 見出しの帯の上の文字
  v['--band-ink'] = onColor(p.accent, p.paper, p.ink);
  // 書体
  const f = theme.fonts;
  v['--f-title'] = fontStack(f.title);
  v['--f-heading'] = fontStack(f.heading);
  v['--f-body'] = fontStack(f.body);
  v['--f-voice'] = fontStack(f.voice);
  v['--w-title'] = String(nearestWeight(f.title, theme.titleWeight));
  v['--w-heading'] = String(nearestWeight(f.heading, 700));
  v['--w-body'] = String(nearestWeight(f.body, 400));
  v['--w-bold'] = String(nearestWeight(f.body, 700));
  v['--w-voice'] = String(nearestWeight(f.voice, 400));
  v['--w-voice-bold'] = String(nearestWeight(f.voice, 700));
  v['--w-title-sub'] = String(nearestWeight(f.title, 400));
  v['--w-title-lead'] = String(nearestWeight(f.body, 700));
  // 形
  const s = theme.shape;
  v['--r'] = px(s.radius);
  v['--r-panel'] = px(Math.round(s.radius * 1.35));
  v['--r-group'] = px(Math.min(90, Math.round(s.radius * (BASELINE.group.radius / BASELINE.card.radius))));
  v['--lw'] = px(s.line);
  v['--sw'] = px(s.strong);
  v['--d'] = String(theme.density);
  v['--s'] = String(scale);
  const inset = panelInset(theme, false);
  v['--panel-x'] = px(inset.x);
  v['--panel-y'] = px(inset.y);
  // 文字の大きさ（図の外は type.scale を掛ける）
  for (const [k, [fs, lh]] of Object.entries(TYPE.block)) {
    v[`--t-${k}`] = px(fs * scale);
    v[`--l-${k}`] = px(lh * scale);
  }
  for (const [k, [fs, lh]] of Object.entries(TYPE.title)) {
    v[`--t-title-${k}`] = px(fs * scale);
    v[`--l-title-${k}`] = px(lh * scale);
  }
  for (const [k, [fs, lh]] of Object.entries(TYPE.figure)) {
    v[`--tf-${k}`] = px(fs);
    v[`--lf-${k}`] = px(lh);
  }
  v['--gap-s'] = px(14 * scale);
  v['--rule'] = px(BASELINE.rule);
  return v;
}

export function themeAttrs(theme: ThemeTokens): Record<string, string> {
  return {
    'data-heading': theme.heading,
    'data-label': theme.label,
    'data-panel': theme.panel,
    'data-card-fill': theme.card.fill,
    'data-card-shadow': theme.card.shadow,
    'data-voice': theme.voice,
    'data-bg': theme.background.kind,
    'data-title-band': theme.titleBand,
    'data-title-align': theme.titleAlign,
    'data-stroke': theme.shape.stroke,
    'data-dark': isDark(theme) ? '1' : '0',
    'data-mono': isMono(theme) ? '1' : '0',
    'data-bold-body': hasDistinctBold(theme.fonts.body) ? '1' : '0',
    'data-bold-heading': hasDistinctBold(theme.fonts.heading) ? '1' : '0',
    'data-bold-voice': hasDistinctBold(theme.fonts.voice) ? '1' : '0',
  };
}
