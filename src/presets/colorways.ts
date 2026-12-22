/**
 * 色の組（どのスタイルにも当てられる「色」）。スタイルの構成・書体・形はそのまま、色だけを替える。
 *
 * 考え方:
 *   スタイルの色の役（paper・ink・accent・mark・soft・line・ground・ground2）は、それぞれ「段」を持っている
 *   （白い紙にのる濃い文字／白い紙の上の強い色／うすい色の台紙／濃い台紙／濃い紙…）。
 *   色の組は、段ごとに 1 色ずつ、その組のために選んだ色を持つ。recolor は、スタイルの役を、組の同じ段の色に置きかえる。
 *   どの役がどの段かは、一覧のスタイルなら手で決めた表（ROLE_MAP）で、それ以外（手を入れたスタイル・リクエストの案）は、
 *   色の明るさから決める（guessPalette）。どちらも「組の色を当てたあとでも、同じ段に読める」ように作ってあるので、
 *   どの順に何回押しても、最後に押した組の色になる（単体テストで、16 のスタイル × ぜんぶの組 × ぜんぶの組を確かめる）。
 *
 *   台紙と差し色の色相がはなれているスタイル（深夜営業・レモンスカッシュ・クリームソーダ）は、その「2 色の関係」が個性なので、
 *   台紙 = 組の色、差し色 = 組の相手の色（partner・deepPop）にする。
 *   みかん・レモンのように、濃くすると茶色・オリーブ色ににごる色相は、濃い段を同じ色相にしない（紺・墨にする）。
 *   生成り + 朱色・テラコッタ・茶色に寄る色は、どの組にも置かない（持ち主が「いちばん AI っぽい」と不合格にした色）。
 *
 * 守ること（テストで確かめる）:
 *   - palette のほかは 1 つも変えない
 *   - recolor(recolor(t, a), b) = recolor(t, b)
 *   - sanitizeTheme(recolor(t, cw), SHIROKURO) = recolor(t, cw)（読めない色を作らない）
 */
import { contrast, isHex, luminance, onColor, sameHex } from '../contracts/design.ts';
import type { ThemeTokens } from '../contracts/design.ts';
import { THEMES } from './themes.ts';

/** 組が持つ色の段 */
export interface ColorwayColors {
  /** 白い紙にのる文字（濃い・その組の色みを少し） */
  ink: string;
  /** 白い紙の上の強い色（紙と 3 以上） */
  accent: string;
  /** 色の台紙（うすい・強い）の上の白いカードにのせる、相手の色（紙と 3 以上） */
  partner: string;
  /** 濃い台紙のときの差し色（白いカードの上で 3 以上・濃い台紙からも見える） */
  deepPop: string;
  /** マーカー（文字のうしろ・テープ・ふきだし。文字と 7 以上） */
  mark: string;
  /** うすいマーカー（その組の色をうすく） */
  markPale: string;
  /** けいこうペンの色（黒い文字と 7 以上） */
  neon: string;
  /** ごくうすい面 */
  soft: string;
  /** 細い線（白い紙と 3 以上。文字の色とはちがう色） */
  line: string;
  /** うすい色の台紙 */
  pastel: string;
  /** グラデーションの行き先（相手の色をうすく） */
  pastel2: string;
  /** 強い色の台紙 */
  bold: string;
  /** 濃い台紙 */
  deep: string;
  /** ほぼ無彩色の台紙（ギャラリーの壁） */
  wall: string;
  /** うすく色づいた紙と、その上の文字・強い色・マーカー・面 */
  tint: string;
  tintInk: string;
  tintAccent: string;
  tintMark: string;
  tintSoft: string;
  /** 濃い紙と、その上の差し色・マーカー・面・線 */
  night: string;
  nightPop: string;
  nightMark: string;
  nightSoft: string;
  nightLine: string;
}

export interface Colorway extends ColorwayColors {
  id: string;
  /** 画面に出す名前 */
  name: string;
  /** カードの名前の左に出す 2 色の丸（主の色・相手の色） */
  dots: [string, string];
}

/**
 * 色の組。ならび順は、色相の輪を一周する順（青 → 緑 → 赤 → 紫 → 橙 → 黄 → 墨）。
 * 色の値は、OKLCH で段ごとに明るさをそろえた下書きから、絵にして見て、1 つずつ手で直した。
 */
export const COLORWAYS: readonly Colorway[] = [
  {
    id: 'cobalt',
    name: 'コバルト色',
    dots: ['#1f3fe0', '#ffe45c'],
    ink: '#0e1116',
    accent: '#1f3fe0',
    partner: '#e8336f',
    deepPop: '#e8336f',
    mark: '#ffe45c',
    markPale: '#dfe5ff',
    neon: '#5ce1ff',
    soft: '#eef2ff',
    line: '#7c88a3',
    pastel: '#c2dcff',
    pastel2: '#ffd6e4',
    bold: '#1f46e0',
    deep: '#1f46e0',
    wall: '#dfe4f0',
    tint: '#e6ecff',
    tintInk: '#0d1d66',
    tintAccent: '#2a48d0',
    tintMark: '#c4d1ff',
    tintSoft: '#d5dfff',
    night: '#0b1748',
    nightPop: '#ffe45c',
    nightMark: '#232d66',
    nightSoft: '#141c45',
    nightLine: '#6a78b8',
  },
  {
    id: 'ai',
    name: '藍色',
    dots: ['#1b3a8c', '#2f8a7f'],
    ink: '#14223b',
    accent: '#1b3a8c',
    partner: '#2f8a7f',
    deepPop: '#2f8a7f',
    mark: '#bfe6e0',
    markPale: '#e4e9f7',
    neon: '#a9c4ff',
    soft: '#f3f5fa',
    line: '#7684ad',
    pastel: '#b9c8e8',
    pastel2: '#cdebe6',
    bold: '#23408f',
    deep: '#0f1d3d',
    wall: '#e2e5ec',
    tint: '#e3eef0',
    tintInk: '#142456',
    tintAccent: '#2b4a9e',
    tintMark: '#c9d3ec',
    tintSoft: '#d8dff0',
    night: '#0d1526',
    nightPop: '#e9d48a',
    nightMark: '#24314f',
    nightSoft: '#172036',
    nightLine: '#6878a0',
  },
  {
    id: 'mint',
    name: 'ミント色',
    dots: ['#0e8f6a', '#ffd3e0'],
    ink: '#12352b',
    accent: '#0e8f6a',
    partner: '#e04a7a',
    deepPop: '#e04a7a',
    mark: '#ffd3e0',
    markPale: '#d3f0e4',
    neon: '#7dffc8',
    soft: '#eef9f4',
    line: '#3f9f83',
    pastel: '#bfe8d8',
    pastel2: '#ffdbe6',
    bold: '#2ec99a',
    deep: '#0b7a5a',
    wall: '#dcebe5',
    tint: '#def7ec',
    tintInk: '#0b3d2f',
    tintAccent: '#0d7a5a',
    tintMark: '#b9ead6',
    tintSoft: '#ccf1e2',
    night: '#05291d',
    nightPop: '#6ee8bd',
    nightMark: '#174a39',
    nightSoft: '#0d3a2b',
    nightLine: '#4f8f7a',
  },
  {
    id: 'matcha',
    name: '抹茶色',
    dots: ['#4f7a1f', '#e6f2a6'],
    ink: '#1f2b12',
    accent: '#4f7a1f',
    partner: '#c74b7c',
    deepPop: '#c74b7c',
    mark: '#e6f2a6',
    markPale: '#e3edd0',
    neon: '#c8ff3a',
    soft: '#f3f7ea',
    line: '#7e9660',
    pastel: '#d4e4b4',
    pastel2: '#f8dbe5',
    bold: '#93c24f',
    deep: '#1f4028',
    wall: '#e3e8da',
    tint: '#eef5dc',
    tintInk: '#1f3d1a',
    tintAccent: '#4a6e1c',
    tintMark: '#d2e4ae',
    tintSoft: '#e0ecc4',
    night: '#0f1f14',
    nightPop: '#c9e27f',
    nightMark: '#244530',
    nightSoft: '#17301f',
    nightLine: '#5f8a68',
  },
  {
    id: 'tomato',
    name: 'トマト色',
    dots: ['#d7263d', '#ffe45c'],
    ink: '#1a1113',
    accent: '#d7263d',
    partner: '#1f3a93',
    deepPop: '#1f3a93',
    mark: '#ffe45c',
    markPale: '#ffe1e1',
    neon: '#ff9a8a',
    soft: '#fff3f1',
    line: '#b8707a',
    pastel: '#ffc9c4',
    pastel2: '#fff0b3',
    bold: '#e0303f',
    deep: '#d7263d',
    wall: '#f6dadd',
    tint: '#ffe9e6',
    tintInk: '#5a1015',
    tintAccent: '#c0182f',
    tintMark: '#ffc9c4',
    tintSoft: '#ffd9d5',
    night: '#1f0d0e',
    nightPop: '#ff6b6b',
    nightMark: '#46201f',
    nightSoft: '#2f1516',
    nightLine: '#a0605f',
  },
  {
    id: 'ichigo',
    name: 'いちご色',
    dots: ['#e0306a', '#1f8a4c'],
    ink: '#3a1020',
    accent: '#e0306a',
    partner: '#1f8a4c',
    deepPop: '#1f8a4c',
    mark: '#ffd0dc',
    markPale: '#ffe0e8',
    neon: '#ff7ab6',
    soft: '#fff3f6',
    line: '#c86a8a',
    pastel: '#fcbfe0',
    pastel2: '#d9f2dc',
    bold: '#f7517f',
    deep: '#cc2d64',
    wall: '#f1e1e6',
    tint: '#ffd9ee',
    tintInk: '#5c0f2e',
    tintAccent: '#c8245a',
    tintMark: '#ffc6d7',
    tintSoft: '#ffd7e3',
    night: '#2a0b1a',
    nightPop: '#ff8fb3',
    nightMark: '#4a1d2d',
    nightSoft: '#31121e',
    nightLine: '#a65a76',
  },
  {
    id: 'budou',
    name: 'ぶどう色',
    dots: ['#6c2bd9', '#ffe66d'],
    ink: '#2a1650',
    accent: '#6c2bd9',
    partner: '#d6336c',
    deepPop: '#d6336c',
    mark: '#ffe66d',
    markPale: '#ece4ff',
    neon: '#c9a6ff',
    soft: '#f6f1ff',
    line: '#8d76c4',
    pastel: '#d9ccff',
    pastel2: '#ffd6ea',
    bold: '#7b3ff2',
    deep: '#241048',
    wall: '#e7e3f0',
    tint: '#efe9ff',
    tintInk: '#2c1466',
    tintAccent: '#6a2fd0',
    tintMark: '#d8c9ff',
    tintSoft: '#e3d9ff',
    night: '#170d2e',
    nightPop: '#ffe66d',
    nightMark: '#33225c',
    nightSoft: '#221640',
    nightLine: '#7d6bb0',
  },
  {
    id: 'mikan',
    name: 'みかん色',
    dots: ['#f26a10', '#1d4e89'],
    ink: '#1c2340',
    accent: '#d9560b',
    partner: '#1d4e89',
    deepPop: '#1d4e89',
    mark: '#ffd27a',
    markPale: '#ffe6d1',
    neon: '#ffb03a',
    soft: '#fff4ea',
    line: '#8090b3',
    pastel: '#ffd5ad',
    pastel2: '#d7e8ff',
    bold: '#ff8a1f',
    deep: '#ff8a1f',
    wall: '#e3e7ee',
    tint: '#ffe3c2',
    tintInk: '#1c2a4a',
    tintAccent: '#c24e0a',
    tintMark: '#ffcc94',
    tintSoft: '#ffd8ab',
    night: '#141c30',
    nightPop: '#ff9a3c',
    nightMark: '#2a3555',
    nightSoft: '#1d2640',
    nightLine: '#6878a0',
  },
  {
    id: 'lemon',
    name: 'レモン色',
    dots: ['#ffd83a', '#222326'],
    ink: '#1b1b1f',
    accent: '#222326',
    partner: '#e02a3a',
    deepPop: '#e02a3a',
    mark: '#ffe94d',
    markPale: '#ffec80',
    neon: '#ffef3a',
    soft: '#fff6c2',
    line: '#8a8a8a',
    pastel: '#fff0a6',
    pastel2: '#d8f0ff',
    bold: '#ffd83a',
    deep: '#ffd83a',
    wall: '#e4e6e9',
    tint: '#fdf6c4',
    tintInk: '#222222',
    tintAccent: '#4a4a4a',
    tintMark: '#f5e27a',
    tintSoft: '#f8ec9e',
    night: '#1b1b1f',
    nightPop: '#ffd83a',
    nightMark: '#33333a',
    nightSoft: '#26262b',
    nightLine: '#77777f',
  },
  {
    id: 'sumi',
    name: '墨色',
    dots: ['#111111', '#d6d6d6'],
    ink: '#111111',
    accent: '#111111',
    partner: '#111111',
    deepPop: '#111111',
    mark: '#dcdcdc',
    markPale: '#ececec',
    neon: '#cfcfcf',
    soft: '#f4f4f4',
    line: '#6e6e6e',
    pastel: '#e2e2e2',
    pastel2: '#f2f2f2',
    bold: '#161616',
    deep: '#1a1a1a',
    wall: '#e4e4e4',
    tint: '#ececec',
    tintInk: '#111111',
    tintAccent: '#444444',
    tintMark: '#d6d6d6',
    tintSoft: '#e0e0e0',
    night: '#050505',
    nightPop: '#ffffff',
    nightMark: '#2e2e2e',
    nightSoft: '#1f1f1f',
    nightLine: '#7a7a7a',
  },
];

// ───────────── 役 → 段 ─────────────

type PaletteKey = keyof ThemeTokens['palette'];
/** keep = いまの色のまま。'=paper' = 紙と同じ（台紙なし）。'=ground' = 台紙と同じ（グラデーションなし） */
export type Role = 'keep' | '=paper' | '=ground' | keyof ColorwayColors;
export type RoleMap = Record<PaletteKey, Role>;

const FLAT = { ground: '=paper', ground2: '=ground' } as const;

/**
 * 一覧のスタイルの、役 → 段の表（手で決めた）。
 * 黒い文字で組んであるスタイル（活字・けいこうペン・ギャラリー・しんぶん・レモンスカッシュ）は、文字を黒のまま残す。
 * 黒い文字そのものが、そのスタイルの声だから。
 */
const ROLE_MAP: Record<string, RoleMap> = {
  // プレーン: 白と黒のまま、強い色とうすい面だけを組の色に（「プレーンを、青で」）
  // 線まで黒のままだと、強い色が小さなラベルにしか出ず、カードの絵ではどの組も同じに見えた。線も組の色にする
  // 文字も組の濃い色（紺・深緑・ワイン…）にする。黒のままだと、カードの絵では、どの組もほとんど同じに見えた
  shirokuro: { paper: 'keep', ink: 'ink', accent: 'accent', mark: 'markPale', soft: 'soft', line: 'line', ...FLAT },
  cobalt: { paper: 'keep', ink: 'ink', accent: 'accent', mark: 'mark', soft: 'soft', line: 'line', ...FLAT },
  // 強い色の台紙 + 白いカード + 相手の色の差し色
  lemon: { paper: 'keep', ink: 'keep', accent: 'partner', mark: 'markPale', soft: 'soft', line: 'keep', ground: 'bold', ground2: '=ground' },
  yuuyake: { paper: 'keep', ink: 'ink', accent: 'accent', mark: 'markPale', soft: 'soft', line: 'line', ground: 'pastel', ground2: 'pastel2' },
  // 濃い台紙 + 白いカード + 差し色
  shinya: { paper: 'keep', ink: 'ink', accent: 'deepPop', mark: 'mark', soft: 'keep', line: 'ink', ground: 'deep', ground2: '=ground' },
  katsuji: { paper: 'keep', ink: 'keep', accent: 'accent', mark: 'markPale', soft: 'soft', line: 'keep', ...FLAT },
  mint: { paper: 'keep', ink: 'ink', accent: 'accent', mark: 'mark', soft: 'soft', line: 'line', ground: 'pastel', ground2: '=ground' },
  ai: { paper: 'keep', ink: 'ink', accent: 'accent', mark: 'markPale', soft: 'soft', line: 'line', ...FLAT },
  // けいこうペン: 黒と灰色のまま、けいこうペンの色だけを替える（黒 + 1 色が、このスタイルの声）
  keiko: { paper: 'keep', ink: 'keep', accent: 'keep', mark: 'neon', soft: 'keep', line: 'keep', ...FLAT },
  soda: { paper: 'keep', ink: 'ink', accent: 'partner', mark: 'markPale', soft: 'soft', line: 'ink', ground: 'pastel', ground2: '=ground' },
  retro: { paper: 'keep', ink: 'ink', accent: 'accent', mark: 'markPale', soft: 'soft', line: 'ink', ...FLAT },
  note: { paper: 'keep', ink: 'ink', accent: 'accent', mark: 'mark', soft: 'soft', line: 'line', ...FLAT },
  // レトロゲーム: 色づいた紙の 1 色刷り
  retrogame: { paper: 'tint', ink: 'tintInk', accent: 'tintAccent', mark: 'tintMark', soft: 'tintSoft', line: 'tintInk', ground: 'tintInk', ground2: '=ground' },
  // ギャラリー: 壁の色とマーカーだけ（白いカードと黒い文字が、このスタイルの声）。
  // 壁を灰色寄りの色（wall）にすると、カードの小さな絵ではどれも同じに見えたので、うすい色の台紙（pastel）にした
  gallery: { paper: 'keep', ink: 'keep', accent: 'keep', mark: 'mark', soft: 'keep', line: 'keep', ground: 'pastel', ground2: '=ground' },
  // しんぶん: 紙と黒はそのまま。強い色（枠・見出しの線）が組の色になる「2 色刷り」
  shinbun: { paper: 'keep', ink: 'keep', accent: 'accent', mark: 'mark', soft: 'keep', line: 'keep', ...FLAT },
  yoru: { paper: 'night', ink: 'keep', accent: 'nightPop', mark: 'nightMark', soft: 'nightSoft', line: 'nightLine', ...FLAT },
};

/** 段の表を手で決めたスタイルの id（テスト用） */
export const PRESET_ROLE_IDS: readonly string[] = Object.keys(ROLE_MAP);

const isDarkHex = (hex: string) => luminance(hex) < 0.18;

/** a を t、b を 1 − t の割合で混ぜた色（poster/theme.ts の mixHex と同じ。presets から poster を読まないように、ここにも置く） */
function mixHex(a: string, b: string, t: number): string {
  const pa = parseInt(a.slice(1), 16);
  const pb = parseInt(b.slice(1), 16);
  const ch = (sh: number) => Math.round(((pa >> sh) & 255) * t + ((pb >> sh) & 255) * (1 - t));
  return `#${[16, 8, 0].map((sh) => ch(sh).toString(16).padStart(2, '0')).join('')}`;
}

/**
 * 一覧にないスタイル（手を入れたもの・リクエストの案）の色。色の明るさから段を決めて、組の色を当てる。
 * ここで見る「段」は、紙が濃いか・台紙があるか・台紙の上の文字が紙の色か文字の色か・グラデーションか・線が文字と同じ色か、だけ。
 * どの段でも、組の色が読めないとき（紙がめずらしい色のとき）は、候補を順にためして、最後は必ず読める色（黒・白・紙）に落とす。
 * 候補を選ぶのは「紙（残す）」と「組」だけで決まり、選んだ色はどれも同じ段に読めるので、何回当てても、最後に押した組の色になる。
 */
function guessPalette(theme: ThemeTokens, cw: Colorway): ThemeTokens['palette'] {
  const p = theme.palette;
  const first = (list: string[], ok: (c: string) => boolean, last: string) => list.find(ok) ?? last;
  if (isDarkHex(p.paper)) {
    // 濃い紙: 文字（明るい色）は残す
    const ink = p.ink;
    const parts = Object.values(theme.participants);
    const paper = first([cw.night], (c) => isDarkHex(c) && contrast(c, ink) >= 7 && parts.every((x) => contrast(c, x) >= 2.5), '#000000');
    // 濃い紙に台紙があるとき（一覧には無い形）: 紙と見分けがつき、上の文字が読める色を、組の色から選ぶ
    const flatDark = !isHex(p.ground) || sameHex(p.ground, p.paper);
    const ground = flatDark
      ? paper
      : first([cw.nightMark, cw.deep, cw.bold, cw.pastel], (c) => contrast(c, paper) >= 1.1 && contrast(c, onColor(c, paper, ink)) >= 4.5, '#ffffff');
    return {
      paper,
      ink,
      accent: first([cw.nightPop], (c) => contrast(c, paper) >= 3, ink),
      mark: first([cw.nightMark], (c) => contrast(c, ink) >= 7, paper),
      soft: first([cw.nightSoft], (c) => contrast(c, ink) >= 7, paper),
      line: first([cw.nightLine], (c) => contrast(c, paper) >= 3, ink),
      ground,
      ground2: ground,
    };
  }
  const paper = p.paper;
  const ink = first([cw.ink], (c) => contrast(c, paper) >= 7, '#000000');
  const lineLikeInk = sameHex(p.line, p.ink);
  const flat = !isHex(p.ground) || sameHex(p.ground, p.paper);
  const darkGround = !flat && onColor(p.ground, p.paper, p.ink) === p.paper;
  // 強調の色が帯の大きな面になるときは、差し色（deepPop。組と反対の色のことがある）ではなく、組の色そのものを使う
  const bigAccent = theme.heading === 'band' || theme.titleBand === 'filled';
  const accent = first([darkGround && !bigAccent ? cw.deepPop : cw.accent, cw.accent, cw.tintAccent], (c) => contrast(c, paper) >= 3, ink);
  const mark = first([cw.mark, cw.markPale, cw.soft], (c) => contrast(c, ink) >= 7, '#ffffff');
  const soft = first([cw.soft, cw.markPale], (c) => contrast(c, ink) >= 7, '#ffffff');
  const line = lineLikeInk ? ink : first([cw.line, mixHex(cw.line, ink, 0.5)], (c) => contrast(c, paper) >= 3 && !sameHex(c, ink), ink);
  let ground = paper;
  let ground2 = paper;
  if (darkGround) {
    ground = first([cw.deep, cw.night, cw.tintInk], (c) => onColor(c, paper, ink) === paper && contrast(c, paper) >= 4.5, '#000000');
    ground2 = ground;
  } else if (!flat) {
    ground = first(
      [cw.pastel, cw.wall, cw.markPale, mixHex(ink, paper, 0.12)],
      (c) => onColor(c, paper, ink) === ink && contrast(c, ink) >= 4.5 && contrast(c, paper) >= 1.1,
      mixHex(ink, paper, 0.12),
    );
    const grad = isHex(p.ground2) && !sameHex(p.ground2, p.ground);
    ground2 = grad ? first([cw.pastel2, cw.soft], (c) => contrast(c, ink) >= 4.5 && !sameHex(c, ground), ground) : ground;
  }
  return { paper, ink, accent, mark, soft, line, ground, ground2 };
}

/** 一覧のスタイルの、役 → 段の表（一覧にないスタイルなら null） */
export function roleMapFor(theme: ThemeTokens): RoleMap | null {
  return ROLE_MAP[theme.id] ?? null;
}

/**
 * スタイルごとに出さない組（絵にして見て、どう直しても合わなかった組み合わせ）。理由はそれぞれの行に。
 */
const HIDE: Record<string, string[]> = {
  // プレーン × 墨: 白と黒のまま、線が灰色になるだけで、元の色とほとんど同じ（同じものが 2 枚ならぶ）
  shirokuro: ['sumi'],
  // けいこうペン × 墨: けいこうペンが灰色になり、このスタイルの声（黒 + 蛍光色 1 色）が消えて、くすんで見える。
  // × 抹茶: 抹茶の蛍光色が、元の色（ライム）とほとんど同じ
  keiko: ['sumi', 'matcha'],
  // ギャラリー × 墨: 壁が灰色になり、元の色（灰色の壁）とほとんど同じ
  gallery: ['sumi'],
  // しんぶん × 墨: 元から黒の 1 色刷りなので、マーカーが灰色になるだけ。元の色より弱く見える
  shinbun: ['sumi'],
  // クリームソーダ × ミント: 元の色（ミントの台紙）とほとんど同じ
  soda: ['mint'],
  // 深夜営業 × 藍: 元の色（紺の台紙）とほとんど同じ
  shinya: ['ai'],
  // ゆうやけ × トマト・いちご: 元の色（ピンク → 黄のグラデーション）とほとんど同じ
  yuuyake: ['tomato', 'ichigo'],
  // レトロゲーム × 抹茶: 元の色（緑の 1 色刷り）とほとんど同じ。× 藍: うすい色の紙がコバルトとほとんど同じ
  retrogame: ['matcha', 'ai'],
  // よる: 紙そのものが暗いので、暗くても色が分かる組だけ（深い青・深い緑・紫・ワイン・黒）。
  // 藍・抹茶・トマト・みかん・レモンは、暗くすると元の色や、ほかの組（紺・深緑・こげ茶）と見分けがつかなかった
  yoru: ['ai', 'matcha', 'tomato', 'mikan', 'lemon'],
};

// ───────────── 見分けがつくか ─────────────

const toLin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
function oklab(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => toLin(v / 255));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
function deltaE(a: string, b: string): number {
  const x = oklab(a);
  const y = oklab(b);
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
}

/**
 * カードの小さな絵で目に入る、広い面の色。
 * 濃い紙 → 紙。台紙あり → 台紙・グラデーションの先・紙。台紙なし（白い紙）→ 強い色とマーカー（面が白なので、目に入るのはこの 2 つ）。
 */
function cardColors(t: ThemeTokens): string[] {
  const p = t.palette;
  if (isDarkHex(p.paper)) return [p.paper];
  if (!sameHex(p.ground, p.paper)) return [p.ground, p.ground2, p.paper];
  return [p.accent, p.mark];
}

/** 2 つのテーマの色が、カードの絵でどれだけちがって見えるか（広い面の色の OKLab の距離の、いちばん大きいもの） */
export function lookDistance(a: ThemeTokens, b: ThemeTokens): number {
  const ka = cardColors(a);
  const kb = cardColors(b);
  if (ka.length !== kb.length) return 1;
  return Math.max(...ka.map((k, i) => deltaE(k, kb[i])));
}

/**
 * これより近いと、カードの絵で同じに見える。
 * 統括と目で見て「同じに見える」と言った組（深夜営業のコバルトと藍の紺 0.027、ミントの台紙のコバルトと藍 0.021、
 * よるのミントと抹茶 0.010、トマトといちごのうすい台紙 0.022）が落ち、見分けのつく組（ミントと抹茶のうすい台紙 0.048 など）が通る所。
 */
export const DISTINCT_MIN = 0.045;

/** このテーマに出す色の組 */
export function availableColorways(theme: ThemeTokens): Colorway[] {
  const hide = HIDE[theme.id] ?? [];
  return COLORWAYS.filter((cw) => !hide.includes(cw.id));
}

export function colorwayById(id: string): Colorway | null {
  return COLORWAYS.find((c) => c.id === id) ?? null;
}

/** 構成・書体・形はそのまま、色だけを、その組に替える。返す値は sanitizeTheme を通しても変わらない */
export function recolor(theme: ThemeTokens, cw: Colorway): ThemeTokens {
  const map = roleMapFor(theme);
  if (!map) return { ...theme, palette: guessPalette(theme, cw) };
  const p = theme.palette;
  const pick = (k: PaletteKey): string => {
    const r = map[k];
    if (r === 'keep') return p[k];
    if (r === '=paper' || r === '=ground') return '';
    return cw[r];
  };
  const paper = pick('paper');
  const ground = map.ground === '=paper' ? paper : pick('ground');
  const ground2 = map.ground2 === '=ground' ? ground : map.ground2 === '=paper' ? paper : pick('ground2');
  return {
    ...theme,
    palette: { paper, ink: pick('ink'), accent: pick('accent'), mark: pick('mark'), soft: pick('soft'), line: pick('line'), ground, ground2 },
  };
}

const samePalette = (a: ThemeTokens['palette'], b: ThemeTokens['palette']) =>
  (Object.keys(a) as PaletteKey[]).every((k) => isHex(a[k]) && isHex(b[k]) && sameHex(a[k], b[k]));

/** いまのテーマの色が、どの組のものか（recolor した結果と同じ色なら、その id。どれでもなければ null） */
export function colorwayOf(theme: ThemeTokens): string | null {
  for (const cw of COLORWAYS) {
    if (samePalette(recolor(theme, cw).palette, theme.palette)) return cw.id;
  }
  return null;
}

/** 一覧のスタイルの、もとの色に戻したテーマ（一覧にないスタイルなら null） */
export function originalColors(theme: ThemeTokens): ThemeTokens | null {
  const base = THEMES.find((t) => t.id === theme.id);
  if (!base) return null;
  return { ...theme, palette: { ...base.palette } };
}

/** いまの色が、一覧のスタイルのもとの色か */
export function isOriginalColors(theme: ThemeTokens): boolean {
  const o = originalColors(theme);
  return !!o && samePalette(o.palette, theme.palette);
}
