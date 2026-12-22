/** 場面の図の、DOM を持たない小さな決まり（どのスキンで、どの色と大きさで描くか） */
import type { Rect, SceneLabel } from '../../contracts/content.ts';
import { contrast, hasGround, sameHex } from '../../contracts/design.ts';
import type { FigureSkin, FontId, ThemeTokens } from '../../contracts/design.ts';
import { TYPE } from '../../contracts/poster.ts';
import { FONTS } from '../fonts.ts';
import { rng, seedOf } from '../rough.ts';
import { mixHex } from '../theme.ts';

/**
 * 図の組み立て（構図）。
 *   basho   … 内容包の四角どおり（場所が左から右へ）
 *   ichiran … 場所が行で、上から下へ流れる、番号つきの一覧
 *   koma    … まんがのコマ
 */
export type Composition = 'basho' | 'ichiran' | 'koma';

/**
 * スキン → 構図（yoko = 横向きのポスター／tate = 縦向きのポスター）。スキンの構図を替えるときは、ここだけを書きかえる。
 * 縦向きは、紙を上から下へ読む向きに図の流れをそろえる: ichiran（場所が行）。ふきだしだけは、下の大ゴマで終わる縦用のコマ。
 */
export const COMPOSITION_OF: Record<FigureSkin, { yoko: Composition; tate: Composition }> = {
  waku: { yoko: 'basho', tate: 'ichiran' },
  fukidashi: { yoko: 'koma', tate: 'koma' },
  kappan: { yoko: 'ichiran', tate: 'ichiran' },
  fusen: { yoko: 'basho', tate: 'ichiran' },
  mado: { yoko: 'basho', tate: 'ichiran' },
  akari: { yoko: 'basho', tate: 'ichiran' },
};

export function compositionOf(skin: FigureSkin, portrait: boolean): Composition {
  return COMPOSITION_OF[skin]?.[portrait ? 'tate' : 'yoko'] ?? 'basho';
}

export interface SceneLook {
  skin: FigureSkin;
  /** 同じスキンの中の顔のちがい（スタイルの値から決まる）。base.css の data-variant */
  variant: string;
  /** 強調の色に色みが無い（白黒・灰色）。色のかわりに、番号のしるしの白抜きで「1 つだけちがう」を見せる */
  mono: boolean;
  /** タイトルの書体が、太い字の無い筆や明朝。ひとことを、同じ色のふちで少し太らせる */
  brush: boolean;
  /** 絵の置き場のうち、絵が使う割合（残りは、うしろの丸やふちのため） */
  artRoom: number;
  /** スキンが使う色など（図の根に付ける CSS 変数） */
  vars: Record<string, string>;
}

/** 文字が読める（7 以上）うちで、いちばん濃く混ぜた面の色 */
function readableMix(over: string, base: string, amount: number, ink: string): string {
  for (let t = amount; t > 0.01; t -= 0.03) {
    const c = mixHex(over, base, t);
    if (contrast(c, ink) >= 7) return c;
  }
  return base;
}

/** 「 や 、。 が、もともと半字ほどに詰まっている書体（測って確かめた）。空きをつめると、字が外へ出る */
const TIGHT: readonly FontId[] = ['biz-udp', 'dela', 'wdxl'];
export const trimOf = (font: FontId): string => (TIGHT.includes(font) ? '0px' : '-0.5em');

/** 色あい（0〜360）。ほぼ無彩色なら null */
function hueOf(hex: string): number | null {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  const max = Math.max(r, g, b);
  const c = max - Math.min(r, g, b);
  if (c < 14) return null;
  const h = max === r ? ((g - b) / c) % 6 : max === g ? (b - r) / c + 2 : (r - g) / c + 4;
  return (h * 60 + 360) % 360;
}

/**
 * 区画（強調の色）と見分けのつく、もう 1 つの色。候補の先のものから、強調の色と色あいが 40 度以上はなれたものを選ぶ。
 * どれも近ければ null（ふつうの面は、色あいの無い灰色にする）。「1 つだけちがう」が、いつも色で分かるように。
 */
function secondColor(accent: string, list: readonly string[]): string | null {
  const a = hueOf(accent);
  for (const c of list) {
    const h = hueOf(c);
    if (h === null) continue;
    if (a === null) return c;
    const d = Math.abs(h - a) % 360;
    if (Math.min(d, 360 - d) >= 40) return c;
  }
  return null;
}

export function sceneLook(theme: ThemeTokens, skin: FigureSkin): SceneLook {
  const p = theme.palette;
  const ground = hasGround(theme);
  const card = theme.panel === 'fill' ? p.soft : p.paper;
  const title = FONTS[theme.fonts.title] ?? FONTS['noto-sans'];
  const look: SceneLook = {
    skin,
    variant: '',
    mono: hueOf(p.accent) === null,
    brush: title.kind !== 'gothic' && Math.max(...title.weights) < 500,
    artRoom: 1,
    vars: {},
  };
  if (skin === 'fukidashi') {
    const comic = theme.shape.radius <= 6;
    look.variant = comic ? 'comic' : theme.panel === 'box' ? 'line' : 'soft';
    look.artRoom = 0.78;
    // ふきだしの面は、そのスタイルの色（台紙・マーカーの色）をうすく。強調の色と似た色あいのものは避ける
    const second = secondColor(p.accent, ground ? [p.ground, p.mark, p.ground2] : [p.mark, p.soft]);
    const face = comic ? p.paper : second ? readableMix(second, p.paper, 0.45, p.ink) : readableMix(p.ink, p.paper, 0.07, p.ink);
    // 帯は区画の中へ入っていくので、区画と似た色なら使わない
    const ribbon = secondColor(p.accent, [p.mark]) ?? (second ? readableMix(second, p.paper, 0.75, p.ink) : readableMix(p.ink, p.paper, 0.12, p.ink));
    look.vars = {
      '--sc-face': face,
      '--sc-face-accent': readableMix(p.accent, p.paper, 0.14, p.ink),
      // 線つきの顔は文字の色。線なしの顔は、面と同じ色あいの少し濃い細い線（しっぽの形が読めるように）
      '--sc-line': look.variant === 'soft' ? mixHex(p.ink, second ? mixHex(second, p.paper, 0.9) : ribbon, 0.16) : p.ink,
      '--sc-ribbon': ribbon,
      '--sc-wave': mixHex(p.ink, second ?? ribbon, 0.1),
      '--sc-round': comic ? `${theme.shape.radius}px` : `${Math.min(56, Math.max(32, Math.round(theme.shape.radius * 1.35)))}px`,
    };
  } else if (skin === 'kappan') {
    look.variant = theme.heading === 'bar' ? 'bar' : theme.panel === 'line' ? 'double' : ground ? 'hair' : 'rule';
    look.artRoom = 0.86;
  } else if (skin === 'fusen') {
    look.artRoom = 0.72;
    // ふせんの面: マーカーの色（紙と同じ・強調の色と似ているときは、うすい面 → 灰色の順）
    const pad = [p.mark, p.soft].find((c) => !sameHex(c, p.paper) && contrast(c, p.ink) >= 7 && secondColor(p.accent, [c])) ?? readableMix(p.ink, p.paper, 0.08, p.ink);
    look.vars = {
      '--sc-face': readableMix(pad, p.paper, 0.72, p.ink),
      '--sc-face-accent': readableMix(p.accent, p.paper, 0.16, p.ink),
      '--sc-marker': pad,
      '--sc-shade': mixHex(p.ink, card, 0.16),
      '--sc-tape': mixHex(p.line, card, 0.32),
    };
  } else if (skin === 'mado') {
    // pixel = ふちが二重の、ゲームの会話の窓（ブロックに枠のあるスタイル）／bar = 上に帯のある窓
    look.variant = theme.panel === 'box' ? 'pixel' : 'bar';
    look.artRoom = 0.72;
    look.vars = {
      '--sc-face': theme.card.fill === 'soft' ? p.soft : p.paper,
      '--sc-face-accent': p.paper,
      '--sc-under': look.mono || !secondColor(p.accent, [p.mark]) ? (contrast(p.mark, card) >= 1.12 ? p.mark : mixHex(p.ink, card, 0.2)) : p.mark,
    };
  } else if (skin === 'akari') {
    look.artRoom = 0.68;
    // ふつうの灯りは、線の色を明るくした色。強調の色の灯りは、区画と 4 つめだけ
    const cool = mixHex(p.line, p.ink, 0.55);
    look.vars = {
      '--sc-light': contrast(cool, card) >= 3 ? cool : p.ink,
      '--sc-face': p.soft,
      '--sc-face-accent': readableMix(p.accent, p.soft, 0.08, p.ink),
      '--sc-flow-a': mixHex(p.line, card, 0.18),
      '--sc-flow-b': readableMix(p.accent, card, 0.34, p.ink),
    };
  }
  // 図のいちばん下の面の色が soft のスタイルでも、上で混ぜる元は紙の色（card は CSS の --card と同じ）
  look.vars['--sc-bg'] = card;
  look.vars['--sc-trim-body'] = trimOf(theme.fonts.body);
  look.vars['--sc-trim-voice'] = trimOf(theme.fonts.voice);
  return look;
}

/** 絵の縦横比のまま、置き場の中（room = 使う割合）に収めた大きさ */
export function fitInside(r: Rect, meta: { w: number; h: number } | null, room: number): { width: string; height: string } {
  const W = r.w * room;
  const H = r.h * room;
  const a = meta && meta.w > 0 && meta.h > 0 ? meta.w / meta.h : 1;
  const w = Math.min(W, H * a);
  return { width: `${Math.round(w)}px`, height: `${Math.round(w / a)}px` };
}

/** ふきだしのしっぽの左はし（項目の中の x）。ふつうは 96。すぐ上に段の名前があるときは、その右へよける */
export function tailX(kind: Rect, labels: readonly SceneLabel[]): number {
  let x = 96;
  for (const l of labels) {
    const bottom = l.at[1] + TYPE.scene.tag[1];
    if (bottom > kind.y || bottom < kind.y - 46) continue;
    const right = l.at[0] + [...l.text].length * TYPE.scene.tag[0];
    if (l.at[0] < kind.x + x + 52 && right > kind.x + x - 12) x = right - kind.x + 24;
  }
  return Math.min(x, kind.w - 110);
}

/**
 * 丸つき数字（①〜⑳）を切り出す。太字の印（**）をまたぐ行は、印がこわれないように、切らずにそのまま返す。
 */
export function splitCircled(text: string): { text: string; no?: string }[] {
  if (text.includes('**')) return [{ text }];
  return text
    .split(/([\u2460-\u2473])/)
    .filter((s) => s !== '')
    .map((s) => (/^[\u2460-\u2473]$/.test(s) ? { text: s, no: String(s.charCodeAt(0) - 0x245f) } : { text: s }));
}

/**
 * 矢じりの長さ。先が区画の中にあるなら、区画のふちから矢じりが始まるようにする（「ここから中へ入る」が形で分かる）。
 */
export function headDepth(flow: { x: number; w: number; h: number }, zones: readonly { rect: { x: number; w: number } }[]): number {
  const tip = flow.x + flow.w;
  const z = zones.find((q) => q.rect.x < tip && tip <= q.rect.x + q.rect.w);
  const d = z ? tip - z.rect.x : flow.h * 0.33;
  return Math.min(flow.h * 0.6, Math.max(flow.h * 0.24, d));
}

/** 手で貼ったような、小さな傾き（度）。id から決まる。はしの上下のずれが 8px をこえないように、広いものほど小さく */
export function tiltOf(id: string, w: number, max = 1.2): number {
  const r = rng(seedOf(`tilt-${id}`));
  const sign = r() < 0.5 ? -1 : 1;
  const cap = Math.min(max, (Math.atan(16 / Math.max(1, w)) * 180) / Math.PI);
  return Math.round(sign * cap * (0.6 + 0.4 * r()) * 100) / 100;
}
