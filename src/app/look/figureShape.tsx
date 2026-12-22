/**
 * 「図の形」: 結果の図を、どんな形で描くか（中身は同じ。枠・ふきだし・ふせん…）。
 * 形はスタイルごとに決まっているので、はじめは「スタイルに合わせる」。形だけを変えたいときに、ここで選ぶ。
 *
 * 店は読みこむたびに theme.figure を補う（sanitizeTheme）ので、「値が無い」は残らない。
 * だから「スタイルに合わせる」= もとのスタイルの形にすること。いまの形がそれと同じなら、適用中と見なす
 * （そのとき、その形のカードも適用中になる。どちらも本当のこと）。
 * 形を変えても図の大きさは変わらないので、文字の大きさは測り直さない（LookPick の keepSize）。
 */
import type { ComponentChildren } from 'preact';
import { isSceneFigure } from '../../contracts/content.ts';
import type { ContentPack } from '../../contracts/content.ts';
import { figureSkinOf } from '../../contracts/design.ts';
import type { FigureSkin, Orientation, ThemeTokens } from '../../contracts/design.ts';
import { packFor } from '../../content/orientation.ts';
import type { LookPick } from '../ask/look.ts';
import { mixHex } from '../../poster/theme.ts';
import type { AppContextX } from '../context.ts';
import { sameTokens } from '../parts/draft.ts';
import { withLineage } from './logic.ts';

/** 画面に出す名前。「活字」はスタイルの名前にもあるので使わない。「ネオン」は、明るい紙ではそう見えないので使わない */
export const SHAPE_NAMES: Record<FigureSkin, string> = {
  waku: '枠線',
  fukidashi: 'ふきだし',
  kappan: '大きな数字',
  fusen: 'ふせん',
  mado: 'ウィンドウ',
  akari: 'ひかり',
};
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

/** 履歴の文。店（store/lookLabel.ts）は「◯◯の形を変更」の形だけをそのまま通すので、形の名前は本人へのお知らせで言う */
export const SHAPE_HISTORY = '図の形を変更';
export const shapeToast = (skin: FigureSkin): string => `図の形を「${SHAPE_NAMES[skin]}」に変更しました`;

/** 図の形だけがちがうか（言葉でリクエストの案・「部分ごと」で選んだもの。「図の形」で選んだのと同じ扱いにする） */
export function shapeOnly(before: ThemeTokens, after: ThemeTokens): FigureSkin | null {
  const skin = figureSkinOf(after);
  return skin !== figureSkinOf(before) && sameTokens(before, after, ['density', 'figure']) ? skin : null;
}

/** 形だけを変える選びもの。id・名前・ほかの値は、いまのスタイルのまま */
export function shapePick(theme: ThemeTokens, skin: FigureSkin, key: string, name: string, toast = shapeToast(skin)): LookPick {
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
  applied: boolean;
  pick: LookPick;
}

export function shapeItems(theme: ThemeTokens): ShapeItem[] {
  const now = figureSkinOf(theme);
  const own = ownShape(theme);
  const item = (key: string, name: string, skin: FigureSkin, toast?: string): ShapeItem => ({
    key,
    name,
    skin,
    applied: skin === now,
    pick: shapePick(theme, skin, key, `図の形：${name}`, toast),
  });
  return [
    item('shape:follow', FOLLOW_NAME, own, '図の形をスタイルに合わせました'),
    ...SHAPE_ORDER.map((k) => item(`shape:${k}`, SHAPE_NAMES[k], k)),
  ];
}

// ───── 小さな絵: どの形でも、置き場所と中身は同じ（矢印の帯・項目 1〜3・色のついた区画）。色は今のスタイル ─────

const W = 160;
const H = 100;
const CARDS = [
  { x: 9, y: 42, w: 44, h: 46, n: 1, on: false },
  { x: 59, y: 42, w: 44, h: 46, n: 2, on: false },
  { x: 113, y: 42, w: 38, h: 46, n: 3, on: true },
] as const;

export function ShapeArt({ skin, theme }: { skin: FigureSkin; theme: ThemeTokens }) {
  const { paper, ink, accent, mark, soft } = theme.palette;
  // 紙と同じ色の面は見えないので、薄い色 → 強調を薄めた色の順に替える（図の描き方と同じ考え）
  const face = [mark, soft].find((c) => c.toLowerCase() !== paper.toLowerCase()) ?? mixHex(accent, paper, 0.14);
  const none = { fill: 'none' } as const;
  const bars = (x: number, y: number, w: number) => (
    <g fill={ink}>
      <rect x={x} y={y} width={w * 0.9} height="4" rx="1" />
      <rect x={x} y={y + 9} width={w} height="2.4" rx="1" opacity=".5" />
      <rect x={x} y={y + 14.5} width={w * 0.7} height="2.4" rx="1" opacity=".5" />
    </g>
  );
  const num = (x: number, y: number, n: number, color: string, size = 9) => (
    <text x={x} y={y + size * 0.36} text-anchor="middle" font-size={size} font-weight="800" fill={color} font-family="var(--ui-font)">
      {n}
    </text>
  );
  // 帯（左から右への矢印）
  const arrow = 'M9 13H103L112 22L103 31H9Z';
  const flow: Record<FigureSkin, ComponentChildren> = {
    waku: <path d={arrow} fill={paper} stroke={ink} stroke-width="1.2" />,
    fukidashi: <path d="M18 13H103L112 22L103 31H18A9 9 0 0 1 18 13Z" fill={face} />,
    kappan: <path d="M9 13H103L112 22L103 31H9" {...none} stroke={ink} stroke-width="1" />,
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
  const zone: Record<FigureSkin, ComponentChildren> = {
    waku: <rect x="108" y="6" width="47" height="88" rx="5" fill={accent} opacity=".13" />,
    fukidashi: <rect x="108" y="6" width="47" height="88" rx="13" fill={accent} opacity=".13" />,
    kappan: (
      <>
        <rect x="108" y="6" width="47" height="88" fill={accent} opacity=".08" />
        <rect x="108" y="6" width="47" height="3" fill={accent} />
      </>
    ),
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
    if (skin === 'kappan') {
      return (
        <g>
          <rect x={x} y={y} width={w} height="2.4" fill={c} />
          {num(x + 6, y + 14, n, c, 19)}
          {bars(x + 1, y + 26, w - 6)}
        </g>
      );
    }
    if (skin === 'fukidashi') {
      return (
        <g>
          <path d={`M${x + 14} ${y + 1}L${x + 15} ${y - 7}L${x + 23} ${y + 1}Z`} fill={on ? accent : face} />
          <rect x={x} y={y} width={w} height={h} rx="10" fill={on ? paper : face} stroke={on ? accent : 'none'} stroke-width="1.4" />
          <circle cx={x + 5} cy={y + 5} r="7" fill={paper} />
          <circle cx={x + 5} cy={y + 5} r="5.6" fill={c} />
          {num(x + 5, y + 5, n, paper, 8)}
          {bars(x + 7, y + 19, w - 15)}
        </g>
      );
    }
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
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid meet" width="100%" height="100%" style={{ display: 'block', background: paper }} aria-hidden="true">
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
    </svg>
  );
}
