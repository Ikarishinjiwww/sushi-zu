/**
 * 「図の形」: 結果の図を、どんな形で描くか（中身は同じ。枠・ふきだし・ふせん…）。
 * 形はスタイルごとに決まっているので、はじめは「スタイルに合わせる」。形だけを変えたいときに、ここで選ぶ。
 *
 * 店は読みこむたびに theme.figure を補う（sanitizeTheme）ので、「値が無い」は残らない。
 * だから「スタイルに合わせる」= もとのスタイルの形にすること。いまの形がそれと同じなら「スタイルに合わせる」だけを適用中にし、
 * その形のカードには「スタイルの形」と控えめに付ける。
 * 形を変えても図の大きさは変わらないので、文字の大きさは測り直さない（LookPick の keepSize）。
 */
import type { ComponentChildren } from 'preact';
import { isSceneFigure } from '../../contracts/content.ts';
import type { ContentPack } from '../../contracts/content.ts';
import { contrast, figureSkinOf } from '../../contracts/design.ts';
import type { FigureSkin, Orientation, ThemeTokens } from '../../contracts/design.ts';
import { packFor } from '../../content/orientation.ts';
import type { LookPick } from '../ask/look.ts';
import { compositionOf, sceneLook } from '../../poster/scene/skin.ts';
import { mixHex } from '../../poster/theme.ts';
import type { AppContextX } from '../context.ts';
import { sameTokens } from '../parts/draft.ts';
import { withLineage } from './logic.ts';

/**
 * 画面に出す名前（横のポスター）。「活字」はスタイルの名前にもあるので使わない。「ネオン」は、明るい紙ではそう見えないので使わない。
 * src/ai/prompts.ts の SKIN_NAMES と同じ（scene.test.ts が見はる）。
 */
export const SHAPE_NAMES: Record<FigureSkin, string> = {
  waku: '枠線',
  fukidashi: 'ふきだし',
  kappan: '大きな数字',
  fusen: 'ふせん',
  mado: 'ウィンドウ',
  akari: 'ひかり',
};
/** 縦では、ふきだしのほかは上から下への一覧になり、枠・ふせん・窓は出ない。そのとき見えている違いで呼ぶ */
const TALL_NAMES: Partial<Record<FigureSkin, string>> = { waku: '細い線', fusen: 'マーカー', mado: '影つき数字' };
export function shapeName(skin: FigureSkin, portrait: boolean): string {
  return (portrait && TALL_NAMES[skin]) || SHAPE_NAMES[skin];
}
/** 縦のときだけ、欄のいちばん上に出す 1 行 */
export const TALL_NOTE = '縦向きでは、どの形も上から下へ読む並びになります';
/** そのスタイルがもともと使う形のカードに付ける、控えめな印 */
export const OWN_MARK = 'スタイルの形';
export const SHAPE_ORDER: readonly FigureSkin[] = ['waku', 'fukidashi', 'kappan', 'fusen', 'mado', 'akari'];
export const FOLLOW_NAME = 'スタイルに合わせる';

/** いまの向きで出ている図が、形を選べる図か（もとの図なら、欄を出さない） */
export function canShape(pack: ContentPack, orientation: Orientation): boolean {
  return isSceneFigure(packFor(pack, orientation).blocks.kekka);
}

/** いま舞台に出ている図が、形を選べる図か（signal を読むので、描くときに呼べば追いつく） */
export function sceneNow(ctx: AppContextX): boolean {
  return canShape(ctx.packs.pack.value, ctx.store.design.value.orientation);
}

export function tallNow(ctx: AppContextX): boolean {
  return ctx.store.design.value.orientation === 'portrait';
}

/** 履歴の文。店（store/lookLabel.ts）は「◯◯の形を変更」の形だけをそのまま通すので、形の名前は本人へのお知らせで言う */
export const SHAPE_HISTORY = '図の形を変更';
/**
 * 本人へのお知らせ。スタイルの形を選んだときは「戻しました」と言う。その形は「スタイルに合わせる」と同じ値で、
 * 適用中の札もそちらに付くため（「◯◯に変更しました」では、札の場所と食いちがって見える）。
 */
export const shapeToast = (theme: ThemeTokens, skin: FigureSkin, portrait: boolean): string =>
  skin === ownShape(theme) ? `図の形を、スタイルの形「${shapeName(skin, portrait)}」に戻しました` : `図の形を「${shapeName(skin, portrait)}」に変更しました`;

/** 図の形だけがちがうか（言葉でリクエストの案・「部分ごと」で選んだもの。「図の形」で選んだのと同じ扱いにする） */
export function shapeOnly(before: ThemeTokens, after: ThemeTokens): FigureSkin | null {
  const skin = figureSkinOf(after);
  return skin !== figureSkinOf(before) && sameTokens(before, after, ['density', 'figure']) ? skin : null;
}

/** 形だけを変える選びもの。id・名前・ほかの値は、いまのスタイルのまま */
export function shapePick(theme: ThemeTokens, skin: FigureSkin, key: string, name: string, toast: string): LookPick {
  return { key, name, look: { theme: { ...theme, figure: { skin } } }, toast, history: SHAPE_HISTORY, keepSize: true };
}

/** そのスタイルの、もとの形 */
export function ownShape(theme: ThemeTokens): FigureSkin {
  return figureSkinOf({ ...withLineage(theme), figure: undefined });
}

export interface ShapeItem {
  key: string;
  name: string;
  skin: FigureSkin;
  /** 「適用中」の札を出す（いつも 1 枚だけ） */
  applied: boolean;
  /** いま出ている形と同じ（押しても何も変わらないので、プレビューも変更もしない） */
  same: boolean;
  /** そのスタイルがもともと使う形（控えめな印を付ける） */
  own: boolean;
  pick: LookPick;
}

export function shapeItems(theme: ThemeTokens, portrait: boolean): ShapeItem[] {
  const now = figureSkinOf(theme);
  const own = ownShape(theme);
  const list = SHAPE_ORDER.map((skin): ShapeItem => {
    const name = shapeName(skin, portrait);
    const key = `shape:${skin}`;
    return { key, name, skin, applied: skin === now && skin !== own, same: skin === now, own: skin === own, pick: shapePick(theme, skin, key, `図の形：${name}`, shapeToast(theme, skin, portrait)) };
  });
  const follow: ShapeItem = {
    key: 'shape:follow',
    name: FOLLOW_NAME,
    skin: own,
    applied: now === own,
    same: now === own,
    own: false,
    pick: shapePick(theme, own, 'shape:follow', `図の形：${FOLLOW_NAME}`, '図の形をスタイルに合わせました'),
  };
  return [follow, ...list];
}

// ───── 小さな絵: 本物と同じ 3 つの構図（compositionOf）で描く。色は今のスタイル。中身はどれも同じ（項目 1・2 と、色のついた 3）─────

const W = 160;
const H = 100;

/** 文字のかわりの線（太い 1 本 = 言葉、細い 2 本 = 説明） */
function Bars({ x, y, w, fill }: { x: number; y: number; w: number; fill: string }) {
  return (
    <g fill={fill}>
      <rect x={x} y={y} width={w * 0.9} height="4" rx="1" />
      <rect x={x} y={y + 9} width={w} height="2.4" rx="1" opacity=".5" />
      <rect x={x} y={y + 14.5} width={w * 0.7} height="2.4" rx="1" opacity=".5" />
    </g>
  );
}
const num = (x: number, y: number, n: number, color: string, size = 9, weight = 800) => (
  <text x={x} y={y + size * 0.36} text-anchor="middle" font-size={size} font-weight={weight} fill={color} font-family="var(--ui-font)">
    {n}
  </text>
);

// 構図 1: 3 つの場所を左から右へ（枠線・ふせん・ウィンドウ・ひかりの横）
const CARDS = [
  { x: 9, y: 42, w: 44, h: 46, n: 1, on: false },
  { x: 59, y: 42, w: 44, h: 46, n: 2, on: false },
  { x: 113, y: 42, w: 38, h: 46, n: 3, on: true },
] as const;

function BashoArt({ skin, theme }: { skin: FigureSkin; theme: ThemeTokens }) {
  const { paper, ink, accent, mark, soft } = theme.palette;
  // 紙と同じ色の面は見えないので、薄い色 → 強調を薄めた色の順に替える（図の描き方と同じ考え）
  const face = [mark, soft].find((c) => c.toLowerCase() !== paper.toLowerCase()) ?? mixHex(accent, paper, 0.14);
  const none = { fill: 'none' } as const;
  const bars = (x: number, y: number, w: number) => <Bars x={x} y={y} w={w} fill={ink} />;
  // 帯（左から右への矢印）
  const arrow = 'M9 13H103L112 22L103 31H9Z';
  const flow: Partial<Record<FigureSkin, ComponentChildren>> = {
    waku: <path d={arrow} fill={paper} stroke={ink} stroke-width="1.2" />,
    fusen: <path d="M9 14C40 12 70 15 103 13L112 22L103 31C70 29 40 32 10 30Z" {...none} stroke={ink} stroke-width="1.2" stroke-linejoin="round" />,
    mado: <path d="M9 13H103V17H107V20H111V24H107V27H103V31H9Z" fill={paper} stroke={ink} stroke-width="2" />,
    akari: (
      <>
        <defs>
          <linearGradient id="shape-glow">
            <stop offset="0" stop-color={accent} stop-opacity=".1" />
            <stop offset="1" stop-color={accent} stop-opacity=".65" />
          </linearGradient>
        </defs>
        <path d={arrow} fill="url(#shape-glow)" />
      </>
    ),
  };
  // 区画（右の、色のついた所）
  const zone: Partial<Record<FigureSkin, ComponentChildren>> = {
    waku: <rect x="108" y="6" width="47" height="88" rx="5" fill={accent} opacity=".13" />,
    fusen: <path d="M110 7C125 5 140 9 154 7C156 35 153 65 155 93C140 95 125 92 109 94C107 65 110 35 110 7Z" {...none} stroke={accent} stroke-width="1.2" stroke-dasharray="5 3" />,
    mado: (
      <>
        <rect x="109" y="7" width="45" height="86" fill={accent} fill-opacity=".1" stroke={accent} stroke-width="2" />
        <rect x="109" y="7" width="45" height="6" fill={accent} />
      </>
    ),
    akari: (
      <>
        <rect x="109" y="7" width="45" height="86" rx="7" {...none} stroke={accent} stroke-width="5" opacity=".16" />
        <rect x="109" y="7" width="45" height="86" rx="7" {...none} stroke={accent} stroke-width="1" />
      </>
    ),
  };
  const card = ({ x, y, w, h, n, on }: (typeof CARDS)[number]) => {
    const c = on ? accent : ink;
    if (skin === 'fusen') {
      return (
        <g transform={`rotate(${n === 2 ? 2 : -2.4} ${x + w / 2} ${y + h / 2})`}>
          <rect x={x + 1.5} y={y + 2} width={w} height={h} fill={ink} opacity=".14" />
          <rect x={x} y={y} width={w} height={h} fill={paper} />
          <rect x={x} y={y} width={w} height={h} fill={on ? accent : face} fill-opacity={on ? 0.2 : 1} />
          <rect x={x + w / 2 - 8} y={y - 3.5} width="16" height="7" fill={ink} opacity=".28" />
          <circle cx={x + 9} cy={y + 11} r="5.6" {...none} stroke={c} stroke-width="1.1" />
          {num(x + 9, y + 11, n, c, 8)}
          {bars(x + 6, y + 21, w - 13)}
        </g>
      );
    }
    if (skin === 'mado') {
      return (
        <g>
          <rect x={x + 3} y={y + 3} width={w} height={h} fill={c} opacity={on ? 1 : 0.35} />
          <rect x={x} y={y} width={w} height={h} fill={paper} stroke={c} stroke-width="2" />
          <rect x={x} y={y} width={w} height="5" fill={c} />
          <rect x={x} y={y} width="12" height="12" fill={c} />
          {num(x + 6, y + 6, n, paper, 8.5)}
          {bars(x + 6, y + 21, w - 13)}
        </g>
      );
    }
    const glow = skin === 'akari';
    return (
      <g>
        {glow && <rect x={x} y={y} width={w} height={h} rx="6" {...none} stroke={accent} stroke-width={on ? 8 : 5} opacity={on ? 0.3 : 0.16} />}
        <rect x={x} y={y} width={w} height={h} rx={glow ? 6 : 3} fill={paper} stroke={glow && !on ? ink : c} stroke-width={on ? 2.2 : 1.1} />
        <circle cx={x + 3} cy={y + 3} r="6" fill={glow ? paper : c} stroke={c} stroke-width="1.1" />
        {num(x + 3, y + 3, n, glow ? c : paper, 8)}
        {bars(x + 7, y + 17, w - 14)}
      </g>
    );
  };
  return (
    <>
      {zone[skin]}
      {flow[skin]}
      <g fill={ink}>
        <rect x="17" y="18" width="26" height="3.4" rx="1" />
        <rect x="17" y="24" width="20" height="2.2" rx="1" opacity=".5" />
        <rect x="59" y="18" width="28" height="3.4" rx="1" />
        <rect x="59" y="24" width="22" height="2.2" rx="1" opacity=".5" />
        <rect x="118" y="20" width="26" height="3.4" rx="1" />
      </g>
      {CARDS.map(card)}
    </>
  );
}

// 構図 2: まんがのコマ（ふきだし）。横は右に縦長の大ゴマ、縦は下に横長の大ゴマ
function KomaArt({ theme, portrait }: { theme: ThemeTokens; portrait: boolean }) {
  const { paper, ink, accent } = theme.palette;
  const look = sceneLook(theme, 'fukidashi');
  const pan = look.variant === 'comic' ? paper : look.vars['--sc-face'];
  const edge = look.variant === 'soft' ? 0 : 1.4;
  const comic = look.variant === 'comic';
  const bubble = (x: number, y: number, w: number, h: number, tail: string) => (
    <g>
      <path d={tail} fill={paper} stroke={ink} stroke-width="1.2" stroke-linejoin="round" />
      <rect x={x} y={y} width={w} height={h} rx={comic ? 3 : h / 2} fill={paper} stroke={ink} stroke-width="1.2" />
      <path d={tail} fill={paper} />
      <rect x={x + 7} y={y + h / 2 - 4} width={w - 16} height="3.2" rx="1" fill={ink} />
      <rect x={x + 7} y={y + h / 2 + 1.5} width={(w - 16) * 0.7} height="3.2" rx="1" fill={ink} />
    </g>
  );
  const lines = (x: number, y: number, w: number) => (
    <g fill={ink}>
      <rect x={x} y={y} width={w} height="3" rx="1" />
      <rect x={x} y={y + 6} width={w * 0.75} height="2" rx="1" opacity=".5" />
    </g>
  );
  if (portrait) {
    return (
      <>
        <path d="M5 5H56V20H5ZM60 5H155V20H60Z" fill="none" stroke={theme.palette.line} stroke-width="1" />
        <path d="M5 5H28L24 20H5ZM60 5H96L92 20H60Z" fill={ink} />
        <g fill={paper}>
          <rect x="9" y="10" width="12" height="4.6" rx="1" />
          <rect x="65" y="10" width="22" height="4.6" rx="1" />
        </g>
        <g fill={ink}>
          <rect x="33" y="11" width="18" height="3" rx="1" />
          <rect x="101" y="11" width="36" height="3" rx="1" />
        </g>
        <path d="M5 23.5L79 25L77 54H5Z" fill={pan} stroke={ink} stroke-width={edge} />
        <path d="M82.5 25L155 23.5V54H80.5Z" fill={pan} stroke={ink} stroke-width={edge} />
        <circle cx="13" cy="32" r="5.4" fill={ink} />
        {num(13, 32, 1, paper, 7.6)}
        <rect x="21.5" y="30" width="24" height="3.4" rx="1" fill={ink} />
        {bubble(20, 36.5, 53, 15, 'M56 38L64 31L63 38.5Z')}
        <circle cx="90.5" cy="32" r="5.4" fill={ink} />
        {num(90.5, 32, 2, paper, 7.6)}
        <rect x="99" y="30" width="24" height="3.4" rx="1" fill={ink} />
        {bubble(97, 36.5, 53, 15, 'M133 38L141 31L140 38.5Z')}
        <path d="M5 57H155V64.5H5Z" fill={ink} />
        <rect x="11" y="59" width="76" height="3.6" rx="1" fill={paper} />
        <path d="M5 67.5H155V95H5Z" fill={mixHex(accent, paper, 0.14)} />
        <path d="M46 67.5H155V83H43Z" fill={accent} />
        <path d="M42.6 85.5H116L114 95H41Z" fill={accent} />
        <path d="M5 67.5H155V95H5Z" fill="none" stroke={accent} stroke-width="1.6" />
        <path d="M5 67.5H31V73H5Z" fill={accent} />
        <rect x="10" y="78" width="27" height="5.4" rx="1" fill={ink} />
        <rect x="10" y="87" width="24" height="3" rx="1" fill={accent} />
        <circle cx="54" cy="75" r="5.6" fill={paper} />
        {num(54, 75, 3, accent, 8.2)}
        <rect x="63" y="73.3" width="20" height="3.6" rx="1" fill={paper} />
        {bubble(92, 68.8, 52, 13, 'M93 74L85.5 71.5L94 78Z')}
        <rect x="48" y="88" width="56" height="4.6" rx="1" fill={paper} />
      </>
    );
  }
  return (
    <>
      <path d="M5 5H106L105 24L5 22Z" fill="none" stroke={theme.palette.line} stroke-width="1" />
      <g fill={ink}>
        <rect x="11" y="9.5" width="24" height="4.6" rx="1" />
        <rect x="58" y="9.5" width="28" height="4.6" rx="1" />
      </g>
      <path d="M11 27L104.5 29L103 53L11 51Z" fill={pan} stroke={ink} stroke-width={edge} />
      <path d="M11 54.5L103 56.5L101.5 80L11 78Z" fill={pan} stroke={ink} stroke-width={edge} />
      <path d="M5 26.5H10V51H5ZM5 54.5H10V78H5Z" fill={ink} />
      {bubble(15, 31, 50, 17, 'M18 36L11.5 33.5L17 42Z')}
      <circle cx="74" cy="36.5" r="5.4" fill={ink} />
      {num(74, 36.5, 1, paper, 7.6)}
      {lines(82, 35, 17)}
      <circle cx="20" cy="63" r="5.4" fill={ink} />
      {num(20, 63, 2, paper, 7.6)}
      {lines(28, 61.5, 15)}
      {bubble(48, 58.5, 49, 17, 'M80 60L88 53.5L88 61Z')}
      <path d="M5 83H101L100 95H5Z" fill={ink} />
      <rect x="11" y="87" width="62" height="4.4" rx="1" fill={paper} />
      <path d="M111 5H155V95H105Z" fill={mixHex(accent, paper, 0.14)} />
      <path d="M109.4 33L155 28V72H106.6Z" fill={accent} />
      <path d="M106.4 75H155V95H105Z" fill={accent} />
      <path d="M111 5H155V95H105Z" fill="none" stroke={accent} stroke-width="1.6" />
      <path d="M111 5H133V11H110.6Z" fill={accent} />
      <rect x="116" y="16" width="31" height="5.4" rx="1" fill={ink} />
      <circle cx="118" cy="39" r="5.8" fill={paper} />
      {num(118, 39, 3, accent, 8.2)}
      <rect x="127" y="36.5" width="23" height="4" rx="1" fill={paper} />
      {bubble(106.5, 49, 46, 17, 'M136 50.5L145 43.5L144 52Z')}
      <rect x="112" y="82.5" width="36" height="5.4" rx="1" fill={paper} />
    </>
  );
}

// 構図 3: 上から下への一覧（大きな数字の横と、縦のふきだしのほか）。罫・札・数字の飾りだけが、形ごとにちがう
function IchiranArt({ skin, theme, portrait }: { skin: FigureSkin; theme: ThemeTokens; portrait: boolean }) {
  const { paper, ink, accent, line } = theme.palette;
  const look = sceneLook(theme, skin);
  const v = look.variant;
  const tint = mixHex(accent, paper, 0.14);
  const right = portrait ? 154 : 128;
  // 罫（1 段目の上は、いちばん上の罫）
  const rule = (y: number, top: boolean) => {
    const seg = (d: string, w: number, color: string, more: Record<string, string> = {}) => <path d={d} fill="none" stroke={color} stroke-width={w} {...more} />;
    const d = `M6 ${y}H34M44 ${y}H${right}`;
    if (skin === 'fusen') return seg(d, 1.4, line, { 'stroke-dasharray': '4 2.5' });
    if (skin === 'mado') return seg(d, 1.8, ink);
    if (skin === 'kappan' && top && v === 'double') return seg(`${d}M6 ${y + 2.6}H34M44 ${y + 2.6}H${right}`, 1.2, ink);
    if (skin === 'kappan' && top && v === 'rule') return seg(d, 3, ink);
    return (
      <>
        {seg(d, 1, skin === 'akari' ? line : ink)}
        {skin === 'kappan' && v === 'bar' && seg(`M44 ${y + 1}H60`, 3.4, ink)}
      </>
    );
  };
  // 小さい絵では、紙に近い色のマーカーと影は見えないので、そのときだけ濃くする
  const seen = (c: string) => (contrast(c, paper) >= 1.2 ? c : mixHex(ink, paper, 0.22));
  const weight = v === 'hair' ? 300 : 800;
  const row = (y: number, n: number) => (
    <g>
      {rule(y, n === 1)}
      {skin === 'mado' && num(55.8, y + 16.4, n, seen(look.vars['--sc-under']), 23, weight)}
      {num(53, y + 14, n, ink, 23, weight)}
      <g fill={ink}>
        <rect x="6" y={y + 6} width="20" height="4" rx="1" />
        <rect x="6" y={y + 13} width="25" height="2.2" rx="1" opacity=".5" />
      </g>
      {quote(y + 5, ink)}
    </g>
  );
  // 言葉（太い線）と説明（細い線）。縦は言葉が右の列に並ぶ
  const quote = (y: number, color: string) => {
    const x = portrait ? 108 : 68;
    const w = portrait ? 44 : 54;
    return (
      <g>
        {skin === 'fusen' && <path d={`M${x - 3} ${y - 1.6}H${x + w + 1}V${y + 5.8}H${x - 3}ZM${x - 3} ${y + 6.4}H${x + w * 0.75}V${y + 13.6}H${x - 3}Z`} fill={seen(look.vars['--sc-marker'])} />}
        <g fill={color}>
          <rect x={x} y={y} width={w - 2} height="3.6" rx="1" />
          <rect x={x} y={y + 7.5} width={w * 0.68} height="3.6" rx="1" />
        </g>
        <g fill={ink} opacity=".5">
          <rect x="68" y={portrait ? y : y + 15} width="30" height="2.2" rx="1" />
          {portrait && <rect x="68" y={y + 5.5} width="24" height="2.2" rx="1" />}
        </g>
      </g>
    );
  };
  // ひとことの前の小さい印: 丸か四角
  const square = skin === 'kappan' || skin === 'mado';
  const sayY = 88;
  const glow = skin === 'akari';
  return (
    <>
      {row(6, 1)}
      {row(34, 2)}
      {glow && <rect x="4" y="64" width="152" height="33" fill={accent} opacity=".22" />}
      {skin === 'fusen' ? (
        <path d="M8 66C50 64 110 67 151 65C156 70 153 84 155 93C120 96 50 94 7 96C3 88 6 75 8 66Z" fill={tint} />
      ) : (
        <rect x="4" y="66" width="152" height="29" fill={tint} />
      )}
      {(skin === 'waku' || square) && <rect x="4" y="65" width="152" height="2.6" fill={accent} />}
      {glow && <rect x="4" y="65" width="152" height="1.4" fill={accent} />}
      {skin === 'mado' && <rect x="4" y="94" width="152" height="2.2" fill={accent} />}
      {skin === 'fusen' ? (
        <path d="M8 62.5H33L31.5 64.5L33 66.5L31.5 68.5L33 70H8L9.5 68L8 66L9.5 64Z" fill={accent} transform="rotate(-3 20 66)" />
      ) : (
        <rect x="4" y="65" width="24" height="7.4" fill={accent} />
      )}
      <rect x="9" y="77" width="22" height="4" rx="1" fill={ink} />
      {glow && <circle cx="53" cy="77" r="11" fill={accent} opacity=".22" />}
      {look.mono && <rect x="45" y="68.5" width="16" height="17" fill={accent} />}
      {num(53, 77.5, 3, look.mono ? paper : accent, look.mono ? 16 : 21, weight)}
      {quote(70, ink)}
      {portrait ? (
        <>
          {glow && <rect x="50" y={sayY - 3} width="78" height="9" rx="4" fill={accent} opacity=".25" />}
          {square ? <rect x="66" y={sayY - 1.4} width="5.6" height="5.6" fill={accent} /> : <circle cx="69" cy={sayY + 1.4} r="2.6" fill={glow || skin === 'fusen' ? 'none' : accent} stroke={accent} stroke-width="1" />}
          <rect x="75" y={sayY - 1} width="50" height="4.8" rx="1" fill={accent} />
        </>
      ) : (
        <>
          {/* 横は、ひとことが右はしに縦書きで立つ */}
          <path d="M132 8H135V60H132" fill="none" stroke={ink} stroke-width="1" />
          <rect x="146" y="8" width="6" height="6" fill={ink} />
          <rect x="146" y="17" width="5.4" height="38" rx="1" fill={ink} />
          <rect x="138.5" y="8" width="4.6" height="28" rx="1" fill={ink} />
          <rect x="146" y="70" width="5.4" height="21" rx="1" fill={accent} />
          <rect x="138.5" y="70" width="4.6" height="15" rx="1" fill={accent} />
        </>
      )}
    </>
  );
}

export function ShapeArt({ skin, theme, portrait }: { skin: FigureSkin; theme: ThemeTokens; portrait: boolean }) {
  const comp = compositionOf(skin, portrait);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid meet" width="100%" height="100%" style={{ display: 'block', background: theme.palette.paper }} data-comp={comp} aria-hidden="true">
      {comp === 'koma' ? <KomaArt theme={theme} portrait={portrait} /> : comp === 'ichiran' ? <IchiranArt skin={skin} theme={theme} portrait={portrait} /> : <BashoArt skin={skin} theme={theme} />}
    </svg>
  );
}
