/**
 * 部分ごとの選択肢（絵で選ぶ）。1 ページ 2 段まで。ページが 2 つ以上なら、上に切りかえを出す。
 * どの部分も、最後のページは色の段（その部分で変えられる色）で終わる。
 * 画面に出すことばは、やさしい呼び名だけ（値の名前は出さない）。
 */
import type { ComponentChildren } from 'preact';
import { BODY_FONT_IDS, FONT_IDS, TYPE_SCALE, contrast } from '../../contracts/design.ts';
import type { FontId, ThemeTokens } from '../../contracts/design.ts';
import { PART_TOKENS } from '../../contracts/poster.ts';
import type { PosterPart } from '../../contracts/poster.ts';
import { FONTS } from '../../poster/index.ts';
import { SWATCHES } from '../../presets/themes.ts';
import type { ThemePatch } from './draft.ts';
import {
  AlignArt,
  CardFillArt,
  CardShadowArt,
  DensityArt,
  FontArt,
  HeadingArt,
  LabelArt,
  PanelArt,
  PatternArt,
  RadiusArt,
  StrengthArt,
  StrokeStyleArt,
  StrokeWeightArt,
  StrongArt,
  TitleBandArt,
  VoiceArt,
} from './art.tsx';

export type PaletteRole = keyof ThemeTokens['palette'];

/** 1 つの選択肢 */
export interface Tile {
  id: string;
  caption: string;
  art: ComponentChildren;
  selected: boolean;
  patch: ThemePatch;
}

export type Row =
  | { kind: 'tiles'; id: string; label: string; tiles: Tile[] }
  | { kind: 'colors'; id: string; label: string; roles: PaletteRole[] }
  | { kind: 'size'; id: string; label: string };

export interface Page {
  label: string;
  rows: Row[];
}

export interface RowEnv {
  theme: ThemeTokens;
  /** 題目の見本の文字 */
  titleSample: string;
}

// ───── やさしい呼び名 ─────

export const FONT_NAMES: Record<FontId, string> = {
  'noto-sans': 'すっきり',
  'zen-kaku': 'きりっと',
  'zen-maru': 'まるい',
  'biz-udp': 'はっきり',
  'mplus-rounded': 'ころころ',
  shippori: '明朝',
  'zen-old-mincho': '古風',
  klee: 'えんぴつ',
  yusei: 'マジック',
  dela: 'ずっしり',
  'kaisei-decol': 'かざり',
  mochiy: 'ぽってり',
};

export const ROLE_NAMES: Record<PaletteRole, string> = {
  paper: '紙',
  ink: '文字',
  accent: '目立つ色',
  mark: 'マーカー',
  soft: 'うすい面',
  line: '細い線',
};

/** その色の役に出す色の一覧（いまの色が一覧に無ければ先頭に足す） */
export function swatchesFor(role: PaletteRole, current: string): string[] {
  const list: readonly string[] = role === 'paper' ? SWATCHES.paper : role === 'ink' ? SWATCHES.ink : role === 'accent' || role === 'line' ? SWATCHES.accent : SWATCHES.mark;
  const cur = current.toLowerCase();
  return list.some((c) => c.toLowerCase() === cur) ? [...list] : [current, ...list];
}

/** 色のやさしい名前（読み上げとヒント用） */
export function colorName(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  if (!Number.isFinite(n)) return '色';
  const r = ((n >> 16) & 255) / 255;
  const g = ((n >> 8) & 255) / 255;
  const b = (n & 255) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const s = max === min ? 0 : l > 0.5 ? (max - min) / (2 - max - min) : (max - min) / (max + min);
  if (s < 0.18 || max - min < 0.06) return l > 0.9 ? 'しろ' : l < 0.15 ? 'くろ' : l > 0.75 ? 'うすいはいいろ' : 'はいいろ';
  let h = 0;
  if (max === r) h = ((g - b) / (max - min)) % 6;
  else if (max === g) h = (b - r) / (max - min) + 2;
  else h = (r - g) / (max - min) + 4;
  h = (h * 60 + 360) % 360;
  const pre = l > 0.82 ? 'うすい' : l < 0.3 ? 'こい' : '';
  const name = h < 15 || h >= 345 ? 'あか' : h < 40 ? (l < 0.45 ? 'ちゃいろ' : 'だいだい') : h < 65 ? 'きいろ' : h < 160 ? 'みどり' : h < 195 ? 'あおみどり' : h < 255 ? 'あお' : h < 290 ? 'むらさき' : 'ピンク';
  return pre + name;
}

/** この色を、その役に使ったら読めるか（読めない色は、選ぶと直される） */
export function readableFor(role: PaletteRole, color: string, t: ThemeTokens): boolean {
  const p = t.palette;
  try {
    switch (role) {
      case 'paper':
        return true; // 紙は、文字の色のほうを合わせる
      case 'ink':
        return contrast(p.paper, color) >= 7;
      case 'accent':
        return contrast(p.paper, color) >= 3;
      case 'line':
        return contrast(p.paper, color) >= 3;
      case 'mark':
      case 'soft':
        return contrast(color, p.ink) >= 7;
    }
  } catch {
    return true;
  }
}

// ───── 段を作る ─────

const RADII = [
  { v: 0, caption: 'かく' },
  { v: 8, caption: 'すこし' },
  { v: 20, caption: 'まるい' },
  { v: 36, caption: 'とても' },
];
const DENSITIES = [
  { v: 0.92, caption: 'つめる' },
  { v: 1, caption: 'ふつう' },
  { v: 1.08, caption: 'ゆったり' },
];
const LINE_W = [
  { v: 2, caption: '細い' },
  { v: 3, caption: 'ふつう' },
  { v: 5, caption: '太い' },
];
const STRONG_W = [
  { v: 6, caption: '細い' },
  { v: 9, caption: 'ふつう' },
  { v: 13, caption: '太い' },
];
const STRENGTH = [
  { v: 0.25, caption: 'うすい' },
  { v: 0.5, caption: 'ふつう' },
  { v: 0.85, caption: 'こい' },
];

/** いまの値にいちばん近い段 */
export function nearest(list: { v: number }[], v: number): number {
  let best = 0;
  for (let i = 1; i < list.length; i += 1) if (Math.abs(list[i]!.v - v) < Math.abs(list[best]!.v - v)) best = i;
  return best;
}

function steps(id: string, label: string, list: { v: number; caption: string }[], cur: number, art: (v: number) => ComponentChildren, patch: (v: number) => ThemePatch): Row {
  const sel = nearest(list, cur);
  return { kind: 'tiles', id, label, tiles: list.map((x, i) => ({ id: `${id}:${x.v}`, caption: x.caption, art: art(x.v), selected: i === sel, patch: patch(x.v) })) };
}

function fontRow(id: string, label: string, ids: readonly FontId[], cur: FontId, sample: string, p: ThemeTokens['palette'], weight: number, patch: (f: FontId) => ThemePatch): Row {
  return {
    kind: 'tiles',
    id,
    label,
    tiles: ids.map((f) => ({ id: `${id}:${f}`, caption: FONT_NAMES[f], art: <FontArt font={f} sample={sample} weight={weight} p={p} />, selected: f === cur, patch: patch(f) })),
  };
}

const WEIGHTS = [
  { v: 400, caption: 'ふつう' },
  { v: 700, caption: '太い' },
  { v: 900, caption: '極太' },
];

/** 書体にある太さだけを出す（同じに見えるものは 1 つに） */
function weightRow(t: ThemeTokens, sample: string): Row | null {
  const f = t.fonts.title;
  const have = FONTS[f]?.weights ?? [400];
  const near = (w: number) => have.reduce((b, x) => (Math.abs(x - w) < Math.abs(b - w) || (Math.abs(x - w) === Math.abs(b - w) && x > b) ? x : b), have[0]!);
  const seen = new Set<number>();
  const opts = WEIGHTS.filter((w) => {
    const n = near(w.v);
    if (seen.has(n)) return false;
    seen.add(n);
    return true;
  });
  if (opts.length < 2) return null;
  const curNear = near(t.titleWeight);
  return {
    kind: 'tiles',
    id: 'weight',
    label: '太さ',
    tiles: opts.map((w) => ({
      id: `weight:${w.v}`,
      caption: w.caption,
      art: <FontArt font={f} sample={sample.slice(0, 2)} weight={w.v} p={t.palette} />,
      selected: near(w.v) === curNear,
      patch: { titleWeight: w.v as ThemeTokens['titleWeight'] },
    })),
  };
}

const colorsRow = (part: PosterPart, skip: PaletteRole[] = []): Row | null => {
  const roles = (PART_TOKENS[part]?.palette ?? []).filter((r): r is PaletteRole => !skip.includes(r as PaletteRole)) as PaletteRole[];
  return roles.length > 0 ? { kind: 'colors', id: 'colors', label: '色', roles } : null;
};

function pages(...list: (Row | null)[][]): Page[] {
  return list
    .map((rows) => rows.filter((r): r is Row => !!r))
    .filter((rows) => rows.length > 0)
    .map((rows) => ({ label: rows.map((r) => r.label).join('・'), rows }));
}

/** その部分の選択肢（ページに分けたもの） */
export function pagesFor(part: PosterPart, env: RowEnv): Page[] {
  const t = env.theme;
  const p = t.palette;
  const r = t.shape.radius;
  switch (part) {
    case 'title': {
      const sample = env.titleSample || 'すしーず';
      return pages(
        [fontRow('title-font', '書体', FONT_IDS, t.fonts.title, sample, p, t.titleWeight, (f) => ({ fonts: { title: f } })), weightRow(t, sample)],
        [
          {
            kind: 'tiles',
            id: 'band',
            label: '帯',
            tiles: (['plain', 'filled', 'boxed'] as const).map((b) => ({ id: `band:${b}`, caption: { plain: 'なし', filled: '色の帯', boxed: '枠' }[b], art: <TitleBandArt band={b} p={p} />, selected: t.titleBand === b, patch: { titleBand: b } })),
          },
          {
            kind: 'tiles',
            id: 'align',
            label: 'そろえ方',
            tiles: (['left', 'center'] as const).map((a) => ({ id: `align:${a}`, caption: a === 'left' ? '左' : 'まんなか', art: <AlignArt align={a} p={p} />, selected: t.titleAlign === a, patch: { titleAlign: a } })),
          },
        ],
        [colorsRow('title')],
      );
    }
    case 'heading':
      return pages(
        [
          fontRow('heading-font', '書体', FONT_IDS, t.fonts.heading, '見出し', p, 700, (f) => ({ fonts: { heading: f } })),
          {
            kind: 'tiles',
            id: 'heading',
            label: '飾り',
            tiles: (['plain', 'underline', 'band', 'tab', 'marker'] as const).map((k) => ({
              id: `heading:${k}`,
              caption: { plain: 'なし', underline: '下線', band: '帯', tab: 'つまみ', marker: 'マーカー' }[k],
              art: <HeadingArt kind={k} p={p} />,
              selected: t.heading === k,
              patch: { heading: k },
            })),
          },
        ],
        [colorsRow('heading')],
      );
    case 'label':
      return pages([
        {
          kind: 'tiles',
          id: 'label',
          label: '形',
          tiles: (['plain', 'pill', 'number'] as const).map((k) => ({ id: `label:${k}`, caption: { plain: 'そのまま', pill: 'まる', number: '番号' }[k], art: <LabelArt kind={k} p={p} />, selected: t.label === k, patch: { label: k } })),
        },
        colorsRow('label'),
      ]);
    case 'body':
      return pages([fontRow('body-font', '書体', BODY_FONT_IDS, t.fonts.body, 'あア字', p, 400, (f) => ({ fonts: { body: f } })), { kind: 'size', id: 'size', label: '大きさ' }], [colorsRow('body')]);
    case 'voice':
      return pages(
        [
          fontRow('voice-font', '書体', FONT_IDS, t.fonts.voice, '語り', p, 400, (f) => ({ fonts: { voice: f } })),
          {
            kind: 'tiles',
            id: 'voice',
            label: '見せ方',
            tiles: (['plain', 'bubble', 'marker', 'tape'] as const).map((k) => ({
              id: `voice:${k}`,
              caption: { plain: 'そのまま', bubble: 'ふきだし', marker: 'マーカー', tape: 'テープ' }[k],
              art: <VoiceArt kind={k} p={p} />,
              selected: t.voice === k,
              patch: { voice: k },
            })),
          },
        ],
        [colorsRow('voice')],
      );
    case 'panel':
      return pages(
        [
          {
            kind: 'tiles',
            id: 'panel',
            label: '囲み',
            tiles: (['open', 'line', 'box', 'fill'] as const).map((k) => ({
              id: `panel:${k}`,
              caption: { open: 'なし', line: '上に線', box: '枠', fill: '色の面' }[k],
              art: <PanelArt kind={k} p={p} radius={r} />,
              selected: t.panel === k,
              patch: { panel: k },
            })),
          },
          steps('radius', '角', RADII, r, (v) => <RadiusArt r={v} p={p} />, (v) => ({ shape: { radius: v } })),
        ],
        [steps('density', 'すき間', DENSITIES, t.density, (v) => <DensityArt d={v} p={p} />, (v) => ({ density: v })), colorsRow('panel')],
      );
    case 'card':
      return pages(
        [
          {
            kind: 'tiles',
            id: 'card-fill',
            label: '地',
            tiles: (['paper', 'soft', 'none'] as const).map((k) => ({
              id: `card-fill:${k}`,
              caption: { paper: '紙の色', soft: 'うすい色', none: 'なし' }[k],
              art: <CardFillArt fill={k} p={p} radius={r} />,
              selected: t.card.fill === k,
              patch: { card: { fill: k } },
            })),
          },
          {
            kind: 'tiles',
            id: 'card-shadow',
            label: '影',
            tiles: (['none', 'hard', 'soft'] as const).map((k) => ({
              id: `card-shadow:${k}`,
              caption: { none: 'なし', hard: 'くっきり', soft: 'ふんわり' }[k],
              art: <CardShadowArt shadow={k} p={p} radius={r} />,
              selected: t.card.shadow === k,
              patch: { card: { shadow: k } },
            })),
          },
        ],
        [
          steps('line', '線', LINE_W, t.shape.line, (v) => <StrokeWeightArt w={v} p={p} />, (v) => ({ shape: { line: v } })),
          steps('strong', '目立つ枠', STRONG_W, t.shape.strong, (v) => <StrongArt w={v / 2.2} p={p} radius={r} />, (v) => ({ shape: { strong: v } })),
        ],
        [colorsRow('card')],
      );
    case 'relation':
      return pages(
        [
          steps('line', '線の太さ', LINE_W, t.shape.line, (v) => <StrokeWeightArt w={v} p={p} />, (v) => ({ shape: { line: v } })),
          {
            kind: 'tiles',
            id: 'stroke',
            label: '線の味',
            tiles: (['solid', 'rough'] as const).map((k) => ({
              id: `stroke:${k}`,
              caption: k === 'solid' ? 'まっすぐ' : '手がき',
              art: <StrokeStyleArt rough={k === 'rough'} p={p} w={Math.max(1.6, t.shape.line * 0.8)} />,
              selected: t.shape.stroke === k,
              patch: { shape: { stroke: k } },
            })),
          },
        ],
        [colorsRow('relation')],
      );
    case 'place':
      return pages([colorsRow('place')]);
    case 'paper':
      return pages(
        [
          { kind: 'colors', id: 'paper-color', label: '紙の色', roles: ['paper'] },
          {
            kind: 'tiles',
            id: 'pattern',
            label: 'もよう',
            tiles: (['plain', 'grid', 'dots', 'stripe', 'washi'] as const).map((k) => ({
              id: `pattern:${k}`,
              caption: { plain: 'なし', grid: '方眼', dots: '点', stripe: 'しま', washi: '和紙' }[k],
              art: <PatternArt kind={k} strength={Math.max(0.5, t.background.strength)} p={p} />,
              selected: t.background.kind === k,
              patch: { background: { kind: k, strength: k !== 'plain' && t.background.strength < 0.1 ? 0.5 : t.background.strength } },
            })),
          },
        ],
        [
          t.background.kind === 'plain'
            ? null
            : steps('strength', 'もようのこさ', STRENGTH, t.background.strength, (v) => <StrengthArt strength={v} kind={t.background.kind} p={p} />, (v) => ({ background: { strength: v } })),
          colorsRow('paper', ['paper']),
        ],
      );
  }
}

export const TYPE_STEP = TYPE_SCALE.step;
