/**
 * 部分ごとの選択肢（絵で選ぶ）。1 ページ 2 段まで。ページが 2 つ以上なら、上に切りかえを出す。
 * どの部分も、最後のページは色の段（その部分で変えられる色）で終わる。
 * 画面に出すことばは、やさしい呼び名だけ（値の名前は出さない）。
 */
import type { ComponentChildren } from 'preact';
import { figureSkinOf, BODY_FONT_IDS, FONT_GROUPS, FONT_IDS, TYPE_SCALE, contrast, onColor, sameHex, sanitizeTheme } from '../../contracts/design.ts';
import type { FigureSkin, FontId, ThemeTokens } from '../../contracts/design.ts';
import { PART_TOKENS } from '../../contracts/poster.ts';
import type { PosterPart } from '../../contracts/poster.ts';
import { FONTS } from '../../poster/index.ts';
import { SWATCHES } from '../../presets/themes.ts';
import { SHAPE_ORDER, ShapeArt, shapeName } from '../look/figureShape.tsx';
import { deepMerge } from './draft.ts';
import type { ThemePatch } from './draft.ts';
import { compositionOf } from '../../poster/scene/skin.ts';
import { mixHex } from '../../poster/theme.ts';
import {
  AlignArt,
  CardFillArt,
  CardShadowArt,
  DensityArt,
  FontArt,
  GroundArt,
  HeadingArt,
  LabelArt,
  PanelArt,
  PanelShadowArt,
  PatternArt,
  RadiusArt,
  StrengthArt,
  StrokeStyleArt,
  StrokeWeightArt,
  StrongArt,
  TitleBandArt,
  TitleStyleArt,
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

/** 書体の組（FONT_GROUPS の 5 つ）。画面には組の呼び名と、組の中の書体（書体そのものの名前 + 見本の字）を出す */
export interface FontGroupView {
  id: FontGroupId;
  label: string;
  fonts: Tile[];
}

export type Row =
  | { kind: 'tiles'; id: string; label: string; /** 上の切りかえに出す短い名前（無ければ label） */ short?: string; tiles: Tile[] }
  | { kind: 'fonts'; id: string; label: string; groups: FontGroupView[]; current: FontId }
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
  /** 場面の図が出ているか（図の形を選べる） */
  scene?: boolean;
  /** 縦のポスターか（図の構図が変わる） */
  portrait?: boolean;
}

// ───── 画面に出す名前 ─────

export type FontGroupId = (typeof FONT_GROUPS)[number]['id'];

/** 書体の組の呼び名（Canva などと同じ、ふつうの分け方の名前） */
export const FONT_GROUP_NAMES: Record<FontGroupId, string> = {
  gothic: 'ゴシック',
  round: '丸ゴシック',
  mincho: '明朝',
  hand: '手書き',
  display: 'デザイン',
};

/** その書体が入っている組（どこにも無ければ、最初の組） */
export function fontGroupOf(f: FontId): FontGroupId {
  return (FONT_GROUPS.find((g) => g.fonts.includes(f)) ?? FONT_GROUPS[0]!).id;
}

/** 書体の名前は、書体そのものの名前（Canva や Google スライドと同じ見せ方。愛称は付けない）。見本の字は横に出る */
export const FONT_NAMES = Object.fromEntries(Object.entries(FONTS).map(([id, f]) => [id, f.family])) as Record<FontId, string>;

export const ROLE_NAMES: Record<PaletteRole, string> = {
  paper: '紙',
  ink: '文字',
  accent: '強調',
  mark: 'マーカー',
  soft: '薄い色',
  line: '線',
  ground: 'ブロックの外側',
  ground2: 'グラデーションの色',
};

/** 小さな丸で見くらべて、見分けがつかないほど近い色か（目の感じ方に近い重みをつけた RGB の差） */
function looksSame(a: string, b: string): boolean {
  const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const [r1, g1, b1] = rgb(a) as [number, number, number];
  const [r2, g2, b2] = rgb(b) as [number, number, number];
  const rm = (r1 + r2) / 2;
  const d = Math.sqrt((2 + rm / 256) * (r1 - r2) ** 2 + 4 * (g1 - g2) ** 2 + (2 + (255 - rm) / 256) * (b1 - b2) ** 2);
  // 明るい色どうしは小さな差でも見える。暗い色どうしは、大きくちがわないと同じに見える
  return d < (Math.max(r1, g1, b1, r2, g2, b2) < 40 ? 60 : Math.min(r1, g1, b1, r2, g2, b2) > 200 ? 9 : 50);
}

/** その色の役に出す色の一覧（いまの色が一覧に無ければ先頭に足す） */
export function swatchesFor(role: PaletteRole, current: string): string[] {
  const list: readonly string[] =
    role === 'paper'
      ? SWATCHES.paper
      : role === 'ink'
        ? SWATCHES.ink
        : role === 'accent' || role === 'line'
          ? SWATCHES.accent
          : role === 'ground'
            ? [...SWATCHES.accent, '#12172b', '#0f380f', '#ffd43b']
            : SWATCHES.mark;
  // ほとんど同じに見える色（黒に近い 3 つ・赤 2 つなど）は 1 つだけ出す。今の色は必ず残す
  const out: string[] = list.some((c) => sameHex(c, current)) ? [] : [current];
  for (const c of list) if (sameHex(c, current) || !out.some((o) => looksSame(o, c))) out.push(c);
  return out.filter((c) => sameHex(c, current) || !looksSame(c, current));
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
  if (s < 0.18 || max - min < 0.06) return l > 0.9 ? '白' : l < 0.15 ? '黒' : l > 0.75 ? '薄いグレー' : 'グレー';
  let h = 0;
  if (max === r) h = ((g - b) / (max - min)) % 6;
  else if (max === g) h = (b - r) / (max - min) + 2;
  else h = (r - g) / (max - min) + 4;
  h = (h * 60 + 360) % 360;
  const pre = l > 0.82 ? '薄い' : l < 0.3 ? '濃い' : '';
  const name = h < 15 || h >= 345 ? '赤' : h < 40 ? (l < 0.45 ? '茶色' : 'オレンジ') : h < 65 ? '黄色' : h < 160 ? '緑' : h < 195 ? '青緑' : h < 255 ? '青' : h < 290 ? '紫' : 'ピンク';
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
      // 台紙: 台紙の上の文字（紙の色か文字の色）が読めて、紙と見分けがつくこと（sanitizeTheme と同じ決まり）
      case 'ground': {
        if (sameHex(color, p.paper)) return true;
        return contrast(color, onColor(color, p.paper, p.ink)) >= 4.5 && contrast(color, p.paper) >= 1.1;
      }
      case 'ground2':
        return sameHex(p.ground, p.paper) ? contrast(color, p.ink) >= 7 : contrast(color, onColor(p.ground, p.paper, p.ink)) >= 4.5;
    }
  } catch {
    return true;
  }
}

// ───── 段を作る ─────

const RADII = [
  { v: 0, caption: 'なし' },
  { v: 8, caption: '小' },
  { v: 20, caption: '中' },
  { v: 36, caption: '大' },
];
const DENSITIES = [
  { v: 0.92, caption: '狭め' },
  { v: 1, caption: '標準' },
  { v: 1.08, caption: '広め' },
];
const LINE_W = [
  { v: 2, caption: '細い' },
  { v: 3, caption: '標準' },
  { v: 5, caption: '太い' },
];
const STRONG_W = [
  { v: 6, caption: '細い' },
  { v: 9, caption: '標準' },
  { v: 13, caption: '太い' },
];
const STRENGTH = [
  { v: 0.25, caption: '薄い' },
  { v: 0.5, caption: '標準' },
  { v: 0.85, caption: '濃い' },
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

/**
 * 書体の段: FONT_GROUPS の組に分ける（ids に無い書体・空の組は出さない）。
 * FONT_GROUPS に入っていない書体が ids にあれば、最後の組に足す（選べない書体を作らない）。
 */
function fontRow(id: string, label: string, ids: readonly FontId[], cur: FontId, sample: string, p: ThemeTokens['palette'], weight: number, patch: (f: FontId) => ThemePatch): Row {
  const allowed = new Set(ids);
  const placed = new Set<FontId>();
  const tile = (f: FontId): Tile => ({ id: `${id}:${f}`, caption: FONT_NAMES[f], art: <FontArt font={f} sample={sample} weight={weight} p={p} />, selected: f === cur, patch: patch(f) });
  const groups: FontGroupView[] = FONT_GROUPS.map((g) => {
    const fonts = g.fonts.filter((f) => allowed.has(f) && !placed.has(f));
    fonts.forEach((f) => placed.add(f));
    return { id: g.id, label: FONT_GROUP_NAMES[g.id], fonts: fonts.map(tile) };
  });
  const rest = ids.filter((f) => !placed.has(f));
  if (rest.length > 0) groups[groups.length - 1]!.fonts.push(...rest.map(tile));
  return { kind: 'fonts', id, label, groups: groups.filter((g) => g.fonts.length > 0), current: cur };
}

const WEIGHTS = [
  { v: 400, caption: '標準' },
  { v: 700, caption: '太字' },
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

const otherColors = (): Row | null => {
  const r = colorsRow('paper', ['paper']);
  return r ? { ...r, label: 'ほかの色' } : null;
};

function pages(...list: (Row | null)[][]): Page[] {
  return list
    .map((rows) => rows.filter((r): r is Row => !!r))
    .filter((rows) => rows.length > 0)
    .map((rows) => ({ label: rows.map((r) => ('short' in r && r.short) || r.label).join('・'), rows }));
}

/** patch を当てて sanitizeTheme を通したテーマ（選んだら必ず読める、を確かめるため） */
function tryPatch(t: ThemeTokens, patch: ThemePatch): ThemeTokens {
  return sanitizeTheme(deepMerge(t, patch), t);
}

/**
 * 台紙の候補（いまの色から作る）。なし・目立つ色・こい色・マーカーの色・うすい面の色。
 * sanitizeTheme を通しても台紙として残るもの（台紙の上の文字が読める・紙と見分けがつく）だけを出す。
 */
export function groundChoices(t: ThemeTokens): { id: string; caption: string; ground: string }[] {
  const p = t.palette;
  const deep = mixHex(p.accent, '#0b0d14', 0.42);
  const cands = [
    { id: 'none', caption: '紙と同じ', ground: p.paper },
    { id: 'accent', caption: '強調の色', ground: p.accent },
    { id: 'deep', caption: '濃い色', ground: deep },
    { id: 'mark', caption: 'マーカー', ground: p.mark },
    { id: 'soft', caption: '薄い色', ground: p.soft },
  ];
  const out: { id: string; caption: string; ground: string }[] = [];
  for (const c of cands) {
    const got = tryPatch(t, { palette: { ground: c.ground } }).palette.ground;
    if (!sameHex(got, c.ground)) continue;
    if (c.id !== 'none' && sameHex(got, p.paper)) continue;
    if (out.some((o) => sameHex(o.ground, got))) continue;
    out.push(c);
  }
  return out;
}

/** グラデーションの行き先（いまの値が使えなければ、マーカー・うすい面・目立つ色を薄めた色の順に、読めるものを選ぶ） */
export function gradientTarget(t: ThemeTokens): string | null {
  const p = t.palette;
  const start = sameHex(p.ground, p.paper) ? p.paper : p.ground;
  // 最後は、出発の色を紙の色・文字の色へ少し寄せた色（しろくろの黒い台紙など、色が 1 つしかないとき）
  const cands = [p.ground2, p.mark, p.soft, mixHex(p.accent, start, 0.3), mixHex(p.accent, start, 0.5), mixHex(p.paper, start, 0.3), mixHex(p.ink, start, 0.3)];
  for (const c of cands) {
    if (sameHex(c, start)) continue;
    const got = tryPatch(t, { palette: { ground2: c } }).palette.ground2;
    if (sameHex(got, c)) return c;
  }
  return null;
}

/** 図の形（場面の図のときだけ）。スタイルのタブの「図の形」と同じ 6 つで、入る場所も同じ（theme.figure.skin） */
const shapeRow = (env: RowEnv): Row | null =>
  env.scene
    ? {
        kind: 'tiles',
        id: 'figure-shape',
        label: '図の形',
        tiles: SHAPE_ORDER.map((k) => ({
          id: `figure-shape:${k}`,
          caption: shapeName(k, !!env.portrait),
          art: <ShapeArt skin={k} theme={env.theme} portrait={!!env.portrait} />,
          selected: figureSkinOf(env.theme) === k,
          patch: { figure: { skin: k } },
        })),
      }
    : null;

/**
 * 場面の図で、その形のときに効く段だけ（描き方は poster/scene の css と skin.ts。形が枠や影を自分で決めるものが多い）。
 * 効くのは、項目を箱で描く構図（basho）だけ。まんがのコマと一覧（縦のぜんぶ）は、箱を持たない。
 * 効かない段を出すと、押しても図が何も変わらず、壊れているように見える。
 */
const SCENE_ROWS: Record<'card' | 'relation', Record<string, readonly FigureSkin[]>> = {
  card: { 'card-fill': ['waku', 'mado'], 'card-shadow': ['waku'], line: ['waku'], strong: ['waku'] },
  relation: { line: ['waku'], stroke: [] },
};
function worksInScene(part: 'card' | 'relation', env: RowEnv, row: Row | null): Row | null {
  if (!row || !env.scene) return row;
  const skin = figureSkinOf(env.theme);
  const ok = SCENE_ROWS[part][row.id];
  if (ok && !(ok.includes(skin) && compositionOf(skin, !!env.portrait) === 'basho')) return null;
  // ウィンドウの面は、紙の色か薄い色。「なし」は紙の色と同じに見えるので出さない
  if (row.id === 'card-fill' && skin === 'mado' && row.kind === 'tiles') return { ...row, tiles: row.tiles.filter((x) => x.id !== 'card-fill:none') };
  return row;
}

/** その部分の選択肢（ページに分けたもの） */
export function pagesFor(part: PosterPart, env: RowEnv): Page[] {
  if (part === 'card' || part === 'relation') return pages(...partPages(part, env).map((x) => x.rows.map((r) => worksInScene(part, env, r))));
  return partPages(part, env);
}

function partPages(part: PosterPart, env: RowEnv): Page[] {
  const t = env.theme;
  const p = t.palette;
  const r = t.shape.radius;
  switch (part) {
    case 'title': {
      const sample = env.titleSample || 'すしーず';
      return pages(
        [fontRow('title-font', 'フォント', FONT_IDS, t.fonts.title, sample, p, t.titleWeight, (f) => ({ fonts: { title: f } })), weightRow(t, sample)],
        [
          {
            kind: 'tiles',
            id: 'title-style',
            label: '文字の飾り',
            tiles: (['plain', 'marker', 'shadow', 'outline'] as const).map((k) => ({
              id: `title-style:${k}`,
              caption: { plain: 'なし', marker: 'マーカー', shadow: '影', outline: '縁取り' }[k],
              art: <TitleStyleArt style={k} p={p} />,
              selected: t.titleStyle === k,
              patch: { titleStyle: k },
            })),
          },
          {
            kind: 'tiles',
            id: 'band',
            label: '帯',
            tiles: (['plain', 'filled', 'boxed'] as const).map((b) => ({ id: `band:${b}`, caption: { plain: 'なし', filled: '色の帯', boxed: '枠線' }[b], art: <TitleBandArt band={b} p={p} />, selected: t.titleBand === b, patch: { titleBand: b } })),
          },
        ],
        [
          {
            kind: 'tiles',
            id: 'align',
            label: '文字揃え',
            tiles: (['left', 'center'] as const).map((a) => ({ id: `align:${a}`, caption: a === 'left' ? '左揃え' : '中央揃え', art: <AlignArt align={a} p={p} />, selected: t.titleAlign === a, patch: { titleAlign: a } })),
          },
          colorsRow('title'),
        ],
      );
    }
    case 'heading':
      return pages(
        [
          fontRow('heading-font', 'フォント', FONT_IDS, t.fonts.heading, '見出し', p, 700, (f) => ({ fonts: { heading: f } })),
          {
            kind: 'tiles',
            id: 'heading',
            label: '飾り',
            tiles: (['plain', 'underline', 'band', 'tab', 'marker', 'bar'] as const).map((k) => ({
              id: `heading:${k}`,
              caption: { plain: 'なし', underline: '下線', band: '帯', tab: 'タブ', marker: 'マーカー', bar: '上に短い線' }[k],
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
          tiles: (['plain', 'pill', 'number'] as const).map((k) => ({ id: `label:${k}`, caption: { plain: 'なし', pill: '丸', number: '番号' }[k], art: <LabelArt kind={k} p={p} />, selected: t.label === k, patch: { label: k } })),
        },
        colorsRow('label'),
      ]);
    case 'body':
      return pages([fontRow('body-font', 'フォント', BODY_FONT_IDS, t.fonts.body, 'あア字', p, 400, (f) => ({ fonts: { body: f } })), { kind: 'size', id: 'size', label: 'サイズ' }], [colorsRow('body')]);
    case 'voice':
      return pages(
        [
          fontRow('voice-font', 'フォント', FONT_IDS, t.fonts.voice, '言葉', p, 400, (f) => ({ fonts: { voice: f } })),
          {
            kind: 'tiles',
            id: 'voice',
            label: '飾り',
            tiles: (['plain', 'bubble', 'marker', 'tape'] as const).map((k) => ({
              id: `voice:${k}`,
              caption: { plain: 'なし', bubble: '吹き出し', marker: 'マーカー', tape: 'テープ' }[k],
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
            label: '枠と塗り',
            tiles: (['open', 'line', 'box', 'fill'] as const).map((k) => ({
              id: `panel:${k}`,
              caption: { open: 'なし', line: '上線', box: '枠', fill: '塗り' }[k],
              art: <PanelArt kind={k} p={p} radius={r} />,
              selected: t.panel === k,
              patch: { panel: k },
            })),
          },
          steps('radius', '角の丸み', RADII, r, (v) => <RadiusArt r={v} p={p} />, (v) => ({ shape: { radius: v } })),
        ],
        [
          {
            kind: 'tiles',
            id: 'panel-shadow',
            label: 'カードの影',
            tiles: (['none', 'hard', 'soft'] as const).map((k) => ({
              id: `panel-shadow:${k}`,
              caption: { none: 'なし', hard: 'くっきり', soft: 'ふんわり' }[k],
              art: <PanelShadowArt shadow={k} p={p} radius={r} />,
              selected: t.panelShadow === k,
              patch: { panelShadow: k },
            })),
          },
          steps('density', '余白', DENSITIES, t.density, (v) => <DensityArt d={v} p={p} />, (v) => ({ density: v })),
        ],
        [colorsRow('panel')],
      );
    case 'card':
      return pages(
        [
          {
            kind: 'tiles',
            id: 'card-fill',
            label: '塗り',
            tiles: (['paper', 'soft', 'none'] as const).map((k) => ({
              id: `card-fill:${k}`,
              caption: { paper: '紙の色', soft: '薄い色', none: 'なし' }[k],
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
          steps('strong', '強調の枠', STRONG_W, t.shape.strong, (v) => <StrongArt w={v / 2.2} p={p} radius={r} />, (v) => ({ shape: { strong: v } })),
        ],
        [colorsRow('card')],
        [shapeRow(env)],
      );
    case 'relation':
      return pages(
        [
          steps('line', '線の太さ', LINE_W, t.shape.line, (v) => <StrokeWeightArt w={v} p={p} />, (v) => ({ shape: { line: v } })),
          {
            kind: 'tiles',
            id: 'stroke',
            label: '線の種類',
            tiles: (['solid', 'rough'] as const).map((k) => ({
              id: `stroke:${k}`,
              caption: k === 'solid' ? '直線' : '手書き風',
              art: <StrokeStyleArt rough={k === 'rough'} p={p} w={Math.max(1.6, t.shape.line * 0.8)} />,
              selected: t.shape.stroke === k,
              patch: { shape: { stroke: k } },
            })),
          },
        ],
        [colorsRow('relation')],
        [shapeRow(env)],
      );
    case 'place':
      return pages([colorsRow('place')], [shapeRow(env)]);
    case 'paper': {
      const grounds = groundChoices(t);
      const g2 = gradientTarget(t);
      const kinds = (['plain', 'grid', 'dots', 'stripe', 'washi', 'gradient'] as const).filter((k) => k !== 'gradient' || g2 !== null);
      return pages(
        [
          { kind: 'colors', id: 'paper-color', label: '紙の色', roles: ['paper'] },
          {
            kind: 'tiles',
            id: 'ground',
            label: 'ブロックの外側の色',
            short: '外側',
            tiles: grounds.map((g) => ({
              id: `ground:${g.id}`,
              caption: g.caption,
              art: <GroundArt ground={g.id === 'none' ? null : g.ground} p={p} />,
              selected: sameHex(p.ground, g.ground),
              // 台紙をやめるときは、グラデーションの行き先も紙の側で読めるか sanitizeTheme が見直す
              patch: { palette: { ground: g.ground } },
            })),
          },
        ],
        [
          {
            kind: 'tiles',
            id: 'pattern',
            label: '模様',
            tiles: kinds.map((k) => ({
              id: `pattern:${k}`,
              caption: { plain: 'なし', grid: '方眼', dots: 'ドット', stripe: 'ストライプ', washi: '和紙', gradient: 'グラデーション' }[k],
              art: <PatternArt kind={k} strength={Math.max(0.5, t.background.strength)} p={k === 'gradient' && g2 ? { ...p, ground: sameHex(p.ground, p.paper) ? p.paper : p.ground, ground2: g2 } : p} />,
              selected: t.background.kind === k,
              patch:
                k === 'gradient' && g2
                  ? { background: { kind: k, strength: t.background.kind === 'gradient' ? t.background.strength : 1 }, palette: { ground2: g2 } }
                  : { background: { kind: k, strength: k !== 'plain' && t.background.strength < 0.1 ? 0.5 : t.background.strength } },
            })),
          },
          t.background.kind === 'plain'
            ? null
            : steps(
                'strength',
                t.background.kind === 'gradient' ? 'グラデーションの強さ' : '模様の濃さ',
                STRENGTH,
                t.background.strength,
                (v) => <StrengthArt strength={v} kind={t.background.kind} p={p} />,
                (v) => ({ background: { strength: v } }),
              ),
        ],
        // 1 枚目の「背景色」とまぎれないように、呼び名を変える
        [otherColors()],
      );
    }
  }
}

export const TYPE_STEP = TYPE_SCALE.step;
