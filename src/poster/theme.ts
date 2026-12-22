/**
 * テーマ（ThemeTokens）→ CSS 変数と data-* 属性（純粋な処理）。
 * 見た目の数字はここと poster.css にだけある。描く部品は変数を参照するだけ。
 */
import { TYPE, BASELINE } from '../contracts/poster.ts';
import { BLOCK_SCALE, TYPE_SCALE, contrast, hasGround, luminance, onColor, onGround } from '../contracts/design.ts';
import type { DesignState, ThemeTokens } from '../contracts/design.ts';
import type { BlockId } from '../contracts/content.ts';
import { fontStack, nearestWeight, hasDistinctBold, lacksHeavy } from './fonts.ts';
import { GROUND_CARD } from './layout.ts';
import type { Sides } from './layout.ts';

export type CssVars = Record<string, string>;

const px = (n: number) => `${Math.round(n * 100) / 100}px`;

/**
 * 文字のブロックの囲みの寸法（px）。図の倍率の計算にも使う。
 * 面のある囲み（box・fill）は、面をすき間の側へ少し張り出させる（bleed）。
 * こうすると、文字の幅と高さは囲みの無いブロックとほとんど変わらない（幅 −24px、高さ +16px ほど）。
 */
export function panelInset(theme: ThemeTokens, optional: boolean): { x: number; y: number; border: number; bleedX: number; bleedY: number } {
  const d = theme.density;
  // 台紙あり: どの囲みでも、ブロックはカード（面）にのる。余白はどれも同じ。
  // 張り出しは「紙のふち側」の値（となりのカードの側は cardBleed で、すき間に合わせて減らす）
  if (hasGround(theme)) {
    const border = theme.panel === 'box' ? theme.shape.line : optional ? BASELINE.card.border : 0;
    const g = groundCard(theme);
    // 枠の太さも余白に数える（カードのふちから文字までが、枠があってもなくても同じ）
    return { x: g.padX - border, y: g.padY - border, border, bleedX: g.padX, bleedY: g.padY };
  }
  if (theme.panel === 'box' || theme.panel === 'fill') {
    const border = theme.panel === 'box' ? theme.shape.line : 0;
    return { x: Math.round(26 * d), y: Math.round(22 * d), border, bleedX: 14, bleedY: 14 };
  }
  if (optional) return { x: 22, y: 17, border: BASELINE.card.border, bleedX: 0, bleedY: 0 };
  return { x: 0, y: 0, border: 0, bleedX: 0, bleedY: 0 };
}

/** 台紙ありのカードの寸法（density を掛けたもの） */
export function groundCard(theme: ThemeTokens): { padX: number; padY: number; gutter: number } {
  const d = theme.density;
  return { padX: Math.round(GROUND_CARD.padX * d), padY: Math.round(GROUND_CARD.padY * d), gutter: GROUND_CARD.gutter * d };
}

/**
 * 台紙ありのカードの、四辺の張り出し（px）。
 * となりのカードとのあいだでは、見える台紙の幅が gutter になるだけ張り出す（縦も横も同じすき間に見える）。
 * 流れのふち（紙の余白の側）では、余白の分だけ張り出す（文字の位置は台紙なしと同じ。紙のふちから 70px ほどにカードのふち）。
 */
export function cardBleed(theme: ThemeTokens, sides: Sides | undefined): { l: number; r: number; t: number; b: number } {
  const g = groundCard(theme);
  const s = sides ?? { l: null, r: null, t: null, b: null };
  const inner = (gap: number) => Math.max(0, Math.round(((gap - g.gutter) / 2) * 100) / 100);
  // 横: となりの側で足りない分（padX − 張り出し）は、紙のふちの側でよけいに張り出して取りもどす。
  // こうすると、文字の幅は台紙なしと同じ（日本語は 1 字ぶん狭くなるだけで、行が増える）。文字は紙のふちへ少し寄る（70px より内側）
  let l = s.l == null ? g.padX : inner(s.l);
  let r = s.r == null ? g.padX : inner(s.r);
  if (s.l == null && s.r != null) l += g.padX - r;
  if (s.r == null && s.l != null) r += g.padX - l;
  return { l, r, t: s.t == null ? g.padY : inner(s.t), b: s.b == null ? g.padY : inner(s.b) };
}

/** グラデーションの行き先の色（strength 0 = 出発の色のまま、1 = ground2） */
export function gradientEnd(theme: ThemeTokens): string {
  const p = theme.palette;
  const from = hasGround(theme) ? p.ground : p.paper;
  return mixHex(p.ground2, from, Math.min(1, Math.max(0, theme.background.strength)));
}

export function isGroundDark(theme: ThemeTokens): boolean {
  return hasGround(theme) && luminance(theme.palette.ground) < 0.18;
}

/**
 * 題目の文字の色と、そのうしろの地の色（1 つか、グラデーションなら 2 つ）。
 * 帯（filled）の上 → 強調の色の上、台紙あり（boxed 以外）→ 台紙の上、それ以外 → 紙の上。
 */
export function titleGround(theme: ThemeTokens): { fg: string; bg: string[] } {
  const p = theme.palette;
  const grad = theme.background.kind === 'gradient';
  if (theme.titleBand === 'filled') return { fg: onColor(p.accent, p.paper, p.ink), bg: [p.accent] };
  if (hasGround(theme) && theme.titleBand !== 'boxed') return { fg: onGround(theme), bg: grad ? [p.ground, gradientEnd(theme)] : [p.ground] };
  // boxed の台紙ありは、紙の色のカードの上
  if (hasGround(theme)) return { fg: p.ink, bg: [p.paper] };
  return { fg: p.ink, bg: grad ? [p.paper, gradientEnd(theme)] : [p.paper] };
}

const minC = (c: string, list: string[]) => list.reduce((m, b) => Math.min(m, contrast(c, b)), Infinity);

/**
 * 題目の文字の飾りの、実際に使う形と色。読めなくなる組み合わせでは飾らない（style = 'plain'）。
 *   marker  … mark と accent のうち、文字の色とのコントラストが高いほう（3 以上）。地と見分けがつくこと
 *   shadow  … accent（文字の色・地の色の両方と 1.6 以上）、だめなら mark、それもだめなら飾らない
 *   outline … 中は明るい色、ふちは濃い色（紙の色と文字の色の明るいほう・濃いほう）、影は accent（だめならふちの色）
 */
export function titleDecor(theme: ThemeTokens): { style: ThemeTokens['titleStyle']; vars: CssVars } {
  const p = theme.palette;
  const { fg, bg } = titleGround(theme);
  const want = theme.titleStyle;
  // スタイルの色がそのまま使えないとき（濃い紙・帯の上など）は、強調の色や mark を地の色に混ぜた色をさがす。
  // 文字と同じ系統の色にはしない（混ぜる相手は、文字の色の反対側の色 opp）
  const opp = fg === p.ink ? p.paper : p.ink;
  const g0 = bg[0];
  // 混ぜる順: 強調の色を地に寄せた色 → 地を反対側の色に寄せた色（帯の上なら、帯の濃い色）→ …（灰色ににごる組み合わせは後ろ）
  const derived = [mixHex(p.accent, g0, 0.6), mixHex(opp, g0, 0.4), mixHex(p.accent, g0, 0.4), mixHex(p.mark, g0, 0.5), mixHex(p.accent, opp, 0.5)];
  if (want === 'marker') {
    // マーカーは上の文字が読めること（3）。mark・accent は、うすい蛍光ペンのように地と近くてもよい（1.15）。
    // 混ぜて作った色は、地から見えること（淡い色 1.25・そのほか 1.5）
    // 順: mark → 強調の色を地に寄せた淡い色（強い色をそのまま敷くと重たい）→ 強調の色 → そのほか混ぜた色
    const tints = [mixHex(p.accent, g0, 0.45), mixHex(p.accent, g0, 0.6)];
    const pick =
      [p.mark].find((c) => contrast(c, fg) >= 3 && minC(c, bg) >= 1.15) ??
      tints.find((c) => contrast(c, fg) >= 3 && minC(c, bg) >= 1.25) ??
      [p.accent].find((c) => contrast(c, fg) >= 3 && minC(c, bg) >= 1.15) ??
      derived.find((c) => contrast(c, fg) >= 3 && minC(c, bg) >= 1.5);
    return pick ? { style: 'marker', vars: { '--title-mark': pick } } : { style: 'plain', vars: {} };
  }
  if (want === 'shadow') {
    const pick = [p.accent, p.mark, ...derived].find((c) => contrast(c, fg) >= 1.6 && minC(c, bg) >= 1.6);
    return pick ? { style: 'shadow', vars: { '--title-shadow': pick } } : { style: 'plain', vars: {} };
  }
  if (want === 'outline') {
    const light = luminance(p.paper) >= luminance(p.ink) ? p.paper : p.ink;
    const dark = light === p.paper ? p.ink : p.paper;
    const shadow = [p.accent, dark].find((c) => minC(c, bg) >= 1.6 && contrast(c, light) >= 1.6) ?? dark;
    return { style: 'outline', vars: { '--title-fill': light, '--title-stroke': dark, '--title-out-shadow': shadow, '--title-outline': outlineShadows(dark, shadow) } };
  }
  return { style: 'plain', vars: {} };
}

/**
 * ふくろ文字の text-shadow。ふち = 文字のまわりに、ぼかさない影を 16 方向に置いた輪（太さ 0.04em。線の幅にすると 0.08em）。
 * その下に、同じ輪を右下へずらした影の色の面。
 * -webkit-text-stroke は使わない: 書体の輪郭の重なり（字の中の線）が出る・paint-order が HTML の文字に効かないブラウザがある。
 * 影はどれも文字の外側に塗られるので、字の中は塗りの色のまま。幅も変わらない（1 行に収める測りがずれない）。
 */
export function outlineShadows(edge: string, drop: string, ring = 0.04, offset = 0.075): string {
  const n = 16;
  const pts: [number, number][] = [];
  for (let i = 0; i < n; i += 1) {
    const a = (i / n) * Math.PI * 2;
    pts.push([Math.cos(a) * ring, Math.sin(a) * ring]);
  }
  const em = (v: number) => `${Math.round(v * 10000) / 10000}em`;
  const front = pts.map(([x, y]) => `${em(x)} ${em(y)} 0 ${edge}`);
  const back = pts.map(([x, y]) => `${em(x + offset)} ${em(y + offset)} 0 ${drop}`);
  return [...front, ...back].join(', ');
}

/** ブロックの面の影の色（hard = ずらした濃い面、soft = うすい色の面）。地（台紙か紙）の上で見えること */
export function panelShadowColors(theme: ThemeTokens): { hard: string; soft: string } {
  const p = theme.palette;
  if (!hasGround(theme)) return { hard: p.ink, soft: mixHex(p.accent, p.soft, 0.24) };
  const g = p.ground;
  const hard = contrast(p.ink, g) >= 2 ? p.ink : contrast(p.accent, g) >= 2 ? p.accent : mixHex(onGround(theme), g, 0.5);
  let soft = mixHex(p.accent, g, 0.32);
  if (contrast(soft, g) < 1.18) soft = mixHex(luminance(g) < 0.18 ? '#ffffff' : '#000000', g, 0.16);
  return { hard, soft };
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

/**
 * こい色の紙の細い線（カードの枠・関係の線・罫）: 紙の色に少し寄せる（白く光りすぎない）。
 * ただし、紙とのコントラスト 3 は下回らない。線の色がもともと中間の濃さ（紙と 4 くらい）のスタイルでは、
 * いつもの寄せ方（62%）だと 2.3 まで落ちて線が消えかけるので、3 を保てる所まで寄せ方を弱める。
 */
export function lineOnDark(line: string, paper: string): string {
  for (const t of [0.62, 0.72, 0.82, 0.92]) {
    const c = mixHex(line, paper, t);
    if (contrast(c, paper) >= 3) return c;
  }
  return line;
}

/** 線だけの絵のふちどり（CSS の filter）。台紙なし・台紙の上でも ink が読める（3 以上）なら 'none' */
export function artHalo(theme: ThemeTokens): string {
  const p = theme.palette;
  if (!hasGround(theme)) return 'none';
  const weakest = Math.min(contrast(p.ink, p.ground), contrast(p.ink, p.ground2 || p.ground));
  if (weakest >= 3) return 'none';
  const c = p.paper;
  const w = 5;
  return [`${w}px 0`, `-${w}px 0`, `0 ${w}px`, `0 -${w}px`].map((o) => `drop-shadow(${o} 0 ${c})`).join(' ');
}

export function themeVars(theme: ThemeTokens, scale: number): CssVars {
  const p = theme.palette;
  const v: CssVars = {};
  v['--paper'] = p.paper;
  v['--ink'] = p.ink;
  v['--accent'] = p.accent;
  v['--mark'] = p.mark;
  v['--soft'] = p.soft;
  // こい色の紙では、細い線（カードの枠・関係の線・罫）を紙の色に少し寄せる（白く光りすぎない。3 は下回らない）
  v['--line'] = isDark(theme) ? lineOnDark(p.line, p.paper) : p.line;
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
  // 線だけの絵は文字の色（ink）で描く。濃い台紙（深夜営業など）の上に置くと、ink と台紙がほぼ同じ色で見えなくなる。
  // そのときだけ、紙の色のふちどりを付ける（カードの上では紙と同じ色なので目立たない。台紙の上ではシールのように見える）
  v['--art-halo'] = artHalo(theme);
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
  // ── 台紙・グラデーション・題目の飾り・面の影（12/22 に足した値。今までのスタイルには効かない）
  const og = onGround(theme);
  v['--ground'] = p.ground;
  v['--ground2'] = p.ground2;
  v['--on-ground'] = og;
  v['--on-ground-60'] = hexA(og, 0.62);
  v['--on-ground-30'] = hexA(og, 0.3);
  v['--on-ground-12'] = hexA(og, 0.12);
  // 台紙にじかにのせる強調の色（台紙と見分けにくければ、台紙の上の文字の色）
  const groundBg = hasGround(theme) ? p.ground : p.paper;
  v['--accent-g'] = contrast(groundBg, p.accent) < 2.2 ? og : p.accent;
  v['--card'] = theme.panel === 'fill' ? p.soft : p.paper;
  if (theme.background.kind === 'gradient') v['--ground-fill'] = `linear-gradient(160deg, ${groundBg}, ${gradientEnd(theme)})`;
  const sh = panelShadowColors(theme);
  v['--shadow-hard'] = sh.hard;
  v['--shadow-soft-g'] = sh.soft;
  v['--title-fg'] = titleGround(theme).fg;
  Object.assign(v, titleDecor(theme).vars);
  return v;
}

/**
 * そのブロックの文字の倍率 = clamp(type.scale × blockScale[id], TYPE_SCALE.min, BLOCK_SCALE.max)。
 * 読める下限（type.scale の下限 = 本文 9.0mm）より小さくはしない。図（kekka）は持たない（type.scale のまま）。
 * 古いデータ（blockScale が無い）では type.scale と同じ。
 */
export function blockTypeScale(design: Pick<DesignState, 'type' | 'blockScale'>, id: BlockId): number {
  const base = design.type.scale;
  const k = id === 'kekka' ? 1 : design.blockScale?.[id];
  if (typeof k !== 'number' || !Number.isFinite(k) || k === 1) return base;
  return Math.min(BLOCK_SCALE.max, Math.max(TYPE_SCALE.min, base * k));
}

/** 文字まわりの CSS 変数（themeVars の、scale を掛けて作るものだけ）。ブロックの根に付けて、そのブロックだけ大きさを変える */
export function scaleVars(scale: number): CssVars {
  const v: CssVars = {};
  v['--s'] = String(scale);
  for (const [k, [fs, lh]] of Object.entries(TYPE.block)) {
    v[`--t-${k}`] = px(fs * scale);
    v[`--l-${k}`] = px(lh * scale);
  }
  for (const [k, [fs, lh]] of Object.entries(TYPE.title)) {
    v[`--t-title-${k}`] = px(fs * scale);
    v[`--l-title-${k}`] = px(lh * scale);
  }
  v['--gap-s'] = px(14 * scale);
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
    'data-ground': hasGround(theme) ? '1' : '0',
    'data-ground-dark': isGroundDark(theme) ? '1' : '0',
    'data-title-style': titleDecor(theme).style,
    'data-panel-shadow': theme.panelShadow,
    'data-mono': isMono(theme) ? '1' : '0',
    'data-bold-body': hasDistinctBold(theme.fonts.body) ? '1' : '0',
    'data-thin-body': lacksHeavy(theme.fonts.body) ? '1' : '0',
    'data-bold-heading': hasDistinctBold(theme.fonts.heading) ? '1' : '0',
    'data-bold-voice': hasDistinctBold(theme.fonts.voice) ? '1' : '0',
  };
}
