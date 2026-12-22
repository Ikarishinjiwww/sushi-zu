/**
 * デザインの状態（DesignState）— 同期するのはこれだけ。文字（内容）は入らない。
 *
 * 座標はすべて「ポスター座標」: A0 を 96dpi で表した CSS px。
 *   横: 4494 × 3179　縦: 3179 × 4494　（1px = 0.2646mm。4494px = 1189mm）
 * そのまま等倍で印刷すれば実寸になる。
 *
 * ならべ方の考え方:
 *   文字のブロックと図は「タイル」（LayoutNode の木）でならべる。重ならない。すき間もそろう。
 *   テーマで文字の形が変わっても、ブロックを動かしても、全体が流れ直す。
 *   絵（ステッカー）だけは自由に置ける。
 */
import { BLOCK_IDS, PARTICIPANT_KEYS } from './content.ts';
import { SUSHI_AVATARS, SUSHI_LABEL } from './room.ts';
import type { BlockId, ContentPack, ParticipantKey, TitleVariantId } from './content.ts';

export type Orientation = 'landscape' | 'portrait';

export const POSTER_SIZE: Record<Orientation, { w: number; h: number }> = {
  landscape: { w: 4494, h: 3179 },
  portrait: { w: 3179, h: 4494 },
};

/** 紙のふちの余白（左右 110、上下 100） */
export const POSTER_PAD = { x: 110, y: 100 };

// ───────────── ならべ方（タイルの木） ─────────────

/**
 * row = 横にならべる（子の幅は weights の比）。col = 縦に積む（子の高さは中身で決まる）。
 * 根は必ず col。葉はブロック 1 つ。ブロックはどれも木の中にちょうど 1 回だけ出る。
 */
export interface LayoutSplit {
  /** 木の中で重ならない id（'s1' など） */
  id: string;
  dir: 'row' | 'col';
  children: LayoutNode[];
  /** children と同じ長さ。row のときの幅の比。col のときは使わない（全部 1） */
  weights: number[];
}
export interface LayoutLeaf {
  block: BlockId;
}
export type LayoutNode = LayoutSplit | LayoutLeaf;

export function isLeaf(n: LayoutNode): n is LayoutLeaf {
  return (n as LayoutLeaf).block !== undefined;
}

/** ブロックごとの幅の下限（これより狭いと読みにくい）。ならべかえのとき、これを割る置き方は選べない */
export const BLOCK_MIN_W: Record<BlockId, number> = {
  title: 2300,
  toi: 720,
  houhou: 720,
  kekka: 2261,
  dokomade: 860,
  chuumoku: 1040,
  kousatsu: 720,
  genkai: 720,
  anata: 640,
  refs: 800,
  shaji: 480,
};

/**
 * ブロックの幅の下限（内容包を見て決める版）。図（kekka）は、内容包の図の幅 × 図の下限の倍率（FIGURE_SCALE.min）。
 * 図は内容包ごと・向きごとに大きさがちがってよいので、決め打ちの BLOCK_MIN_W.kekka（= 2380 × 0.95）ではなく、これを使う。
 * pack は、その向きで描く内容包（packFor を当てたもの）。図が無い・大きさが読めないときは BLOCK_MIN_W のまま。
 */
export function blockMinWidth(id: BlockId, pack?: { blocks?: { kekka?: { size?: { w?: number } } } } | null): number {
  if (id === 'kekka') {
    const w = pack?.blocks?.kekka?.size?.w;
    if (typeof w === 'number' && Number.isFinite(w) && w > 0) return Math.round(w * FIGURE_SCALE.min);
  }
  return BLOCK_MIN_W[id];
}

/** すき間（px。density と type.scale は掛けない固定の基準値。描く側で density を掛ける） */
export const GAP = {
  /** 根の col の子どうし */
  rootY: 32,
  /** 根の直下の row の子どうし（大きな段のあいだ） */
  colX: 67,
  /** それより深い row の子どうし */
  innerX: 60,
  /** 根より深い col の子どうしの最小 */
  innerY: 48,
};

export interface LayoutPreset {
  id: string;
  /** 日本語の短い名前 */
  name: string;
  /** ひとことの説明（20字以内） */
  hint: string;
  orientation: Orientation;
  layout: LayoutNode;
  /** このならべ方に合う初期値（なければ今の値のまま） */
  type?: { scale: number };
  figure?: { maxScale: number };
}

// ───────────── テーマ（見た目のトークン） ─────────────

export const FONT_IDS = [
  'noto-sans',
  'zen-kaku',
  'zen-maru',
  'biz-udp',
  'mplus-rounded',
  'shippori',
  'zen-old-mincho',
  'klee',
  'yusei',
  'dela',
  'kaisei-decol',
  'mochiy',
  // ここから下は 12/22 に足した書体（どれも Google Fonts にあり、日本語の字がそろっているもの）
  'line-seed',
  'ibm-plex',
  'noto-serif',
  'kaisei-tokumin',
  'zen-antique',
  'shippori-antique',
  'yuji-syuku',
  'kiwi-maru',
  'hachi-maru',
  'potta',
  'rocknroll',
  'reggae',
  'wdxl',
  'dotgothic',
  'rampart',
] as const;
export type FontId = (typeof FONT_IDS)[number];

/** 本文に使ってよい書体（細すぎる・くせが強いものは本文にしない） */
export const BODY_FONT_IDS: FontId[] = [
  'noto-sans',
  'zen-kaku',
  'zen-maru',
  'biz-udp',
  'mplus-rounded',
  'shippori',
  'zen-old-mincho',
  'klee',
  'line-seed',
  'ibm-plex',
  'noto-serif',
];

/** 書体を選ぶ画面での分け方（画面に出す呼び名は UI の側で持つ） */
export const FONT_GROUPS: { id: 'gothic' | 'round' | 'mincho' | 'hand' | 'display'; fonts: FontId[] }[] = [
  { id: 'gothic', fonts: ['noto-sans', 'zen-kaku', 'line-seed', 'ibm-plex', 'biz-udp'] },
  { id: 'round', fonts: ['zen-maru', 'mplus-rounded', 'kiwi-maru'] },
  { id: 'mincho', fonts: ['shippori', 'zen-old-mincho', 'noto-serif', 'kaisei-tokumin', 'zen-antique'] },
  { id: 'hand', fonts: ['klee', 'yusei', 'yuji-syuku', 'hachi-maru', 'shippori-antique'] },
  { id: 'display', fonts: ['dela', 'mochiy', 'kaisei-decol', 'potta', 'rocknroll', 'reggae', 'wdxl', 'dotgothic', 'rampart'] },
];

export const THEME_ENUMS = {
  titleWeight: [400, 500, 700, 800, 900],
  stroke: ['solid', 'rough'],
  heading: ['plain', 'underline', 'band', 'tab', 'marker', 'bar'],
  label: ['plain', 'pill', 'number'],
  panel: ['open', 'line', 'box', 'fill'],
  panelShadow: ['none', 'hard', 'soft'],
  cardFill: ['paper', 'soft', 'none'],
  cardShadow: ['none', 'hard', 'soft'],
  voice: ['plain', 'bubble', 'marker', 'tape'],
  background: ['plain', 'grid', 'dots', 'stripe', 'washi', 'gradient'],
  titleBand: ['plain', 'filled', 'boxed'],
  titleStyle: ['plain', 'marker', 'shadow', 'outline'],
  titleAlign: ['left', 'center'],
  figureSkin: ['waku', 'fukidashi', 'kappan', 'fusen', 'mado', 'akari'],
} as const;

/** 場面の図（form: 'scene'）の描き方。わく / ふきだし / 活字 / ふせん / ウィンドウ / ネオン（src/poster/scene） */
export type FigureSkin = (typeof THEME_ENUMS.figureSkin)[number];

export interface ThemeTokens {
  v: 1;
  /** 'cobalt' など。メンバーが手を入れたら 'custom'、リクエストから来たものは 'x-' で始める */
  id: string;
  /** 日本語の短い名前（12字以内） */
  name: string;
  palette: {
    /** 紙 */
    paper: string;
    /** 文字 */
    ink: string;
    /** 強調: 太い枠・太い矢印・見出しの飾り（紙とのコントラスト 3 以上） */
    accent: string;
    /** マーカーの色: 文字のうしろに引く・テープ・ふきだし（文字とのコントラスト 7 以上） */
    mark: string;
    /** うすい面: カードの地・帯・パネル（文字とのコントラスト 7 以上） */
    soft: string;
    /** 細い線 */
    line: string;
    /**
     * 台紙（紙のうしろの面）。paper と同じ色なら「台紙なし」＝これまでどおり、紙に直接組む。
     * paper とちがう色なら「台紙あり」: 紙ぜんたいを ground でぬり、題目のほかのブロックは paper の色のカードにのせる。
     * 台紙の上に直接のる文字（題目まわり）は、paper と ink のうち読みやすいほうで描く（描く側が選ぶ）。
     */
    ground: string;
    /** 台紙のグラデーションの行き先（background.kind = 'gradient' のときだけ使う）。使わないときは ground と同じ */
    ground2: string;
  };
  /** 協力者の色（札や語りの印に使う） */
  participants: Record<ParticipantKey, string>;
  fonts: { title: FontId; heading: FontId; body: FontId; voice: FontId };
  titleWeight: 400 | 500 | 700 | 800 | 900;
  shape: {
    /** 角の丸み 0..40 */
    radius: number;
    /** 細い線の太さ 2..6 */
    line: number;
    /** 太い枠の太さ 6..14 */
    strong: number;
    /** rough = 手がき風のゆらぎ */
    stroke: 'solid' | 'rough';
  };
  /** 見出しの飾り。bar = 見出しの上に、短く太い線 */
  heading: 'plain' | 'underline' | 'band' | 'tab' | 'marker' | 'bar';
  /** 小さいラベル（1 問い など）の形 */
  label: 'plain' | 'pill' | 'number';
  /** 文字のブロックの囲み: open = なし、line = 上に線、box = 枠、fill = うすい面 */
  panel: 'open' | 'line' | 'box' | 'fill';
  /** ブロックの面（box・fill と、台紙ありのときのカード）の影。hard = ずらした色の面、soft = うすい色の面 */
  panelShadow: 'none' | 'hard' | 'soft';
  /** 図の中のカード */
  card: { fill: 'paper' | 'soft' | 'none'; shadow: 'none' | 'hard' | 'soft' };
  /** 場面の図の描き方。無ければ figureSkinOf が、ほかの値から決める */
  figure?: { skin: FigureSkin };
  /** 語りの見せ方 */
  voice: 'plain' | 'bubble' | 'marker' | 'tape';
  /** gradient = ground から ground2 へ、ななめにうつる色（strength = どこまで ground2 に寄せるか） */
  background: { kind: 'plain' | 'grid' | 'dots' | 'stripe' | 'washi' | 'gradient'; strength: number };
  titleBand: 'plain' | 'filled' | 'boxed';
  /**
   * 題目の文字そのものの飾り。
   *   marker  … 行のうしろに、太いマーカーの線
   *   shadow  … ずらした色の影（レトロなポップ）
   *   outline … ふくろ文字（中を明るく、ふちを文字の色で。影つき）
   * どれも、読めなくなる色の組み合わせでは、描く側が飾りを弱めるか、やめる。
   */
  titleStyle: 'plain' | 'marker' | 'shadow' | 'outline';
  titleAlign: 'left' | 'center';
  /** 余白の倍率 0.9..1.1 */
  density: number;
}

// ───────────── 絵の置き場所 ─────────────

/** 図の中などの決まった場所。絵を割り当てると、その場所に出る */
export type SlotId =
  | 'participant:A'
  | 'participant:B'
  | 'participant:C'
  | 'place:self'
  | 'place:screen'
  | 'place:beyond'
  | 'group'
  /** タイトルの横の、大きい絵の場所（作り直し 2。描く側は poster/Title.tsx） */
  | 'hero';

export const SLOT_IDS: SlotId[] = [
  'participant:A',
  'participant:B',
  'participant:C',
  'place:self',
  'place:screen',
  'place:beyond',
  'group',
  'hero',
];

/** ポスターの上に自由に置いた絵 */
export interface Sticker {
  id: string;
  assetId: string;
  /**
   * 'page' = 紙の左上から測る。ブロックの id = そのブロックの左上から測る（ブロックが動くと一緒に動く）。
   * そのブロックが描かれていないときは、紙の左上から測ったものとして扱う。
   */
  anchor: 'page' | BlockId;
  x: number;
  y: number;
  /** 幅（高さは絵の縦横比から） */
  w: number;
  /** 回転（度。-180..180） */
  rot: number;
  /** front = 文字の上、back = 文字の下 */
  layer: 'front' | 'back';
  /** 同じ layer の中の重なりの順（大きいほど手前） */
  z: number;
  /** 置いた人の uid */
  by: string;
}

export const STICKER_LIMITS = { minW: 60, maxW: 2400, max: 60 };

// ───────────── デザインの状態 ─────────────

export interface DesignState {
  v: 1;
  orientation: Orientation;
  titleVariant: TitleVariantId;
  layout: LayoutNode;
  theme: ThemeTokens;
  /** 文字の大きさの倍率（図の外の文字）。0.85..1.15。1 = 本文 40px（10.6mm） */
  type: { scale: number };
  /** 図の大きさの上限（図の内側の座標系に対する倍率）。0.95..1.3 */
  figure: { maxScale: number };
  flags: {
    /** 「シールの欄」を出すか */
    anata: boolean;
    /** 協力者の呼び方 */
    participantNames: 'letter' | 'sushi';
  };
  slots: Partial<Record<SlotId, string>>;
  stickers: Record<string, Sticker>;
  /** ブロックごとの文字の倍率（無ければ 1。kekka は持たない）。BLOCK_SCALE の範囲・きざみ */
  blockScale?: Partial<Record<BlockId, number>>;
  /**
   * 協力者 3 人の呼び名（すし）。選び直した人だけが入る。無い人は内容包の初めの値。
   * 読むときは、直接見ずに participantSushi(design, pack) を使う（初めの値と、重なりを直す所が 1 つになる）
   */
  sushiNames?: Partial<Record<ParticipantKey, ParticipantSushi>>;
  /** 「やること」の印: 最初にやった人の uid（1 回書いたら変えない。元に戻す・保存から戻すで消えてもよい） */
  jobs?: Partial<Record<JobId, string>>;
}

/** 協力者の呼び名に使えるすし（メンバーのアイコンと同じ 8 種類。ホストだけのシャリは入れない） */
export type ParticipantSushi = (typeof SUSHI_AVATARS)[number];
const SUSHI_DEFAULT: Record<ParticipantKey, ParticipantSushi> = { A: 'maguro', B: 'ebi', C: 'tamago' };

export function isParticipantSushi(v: unknown): v is ParticipantSushi {
  return typeof v === 'string' && (SUSHI_AVATARS as readonly string[]).includes(v);
}

/** 知らない人・8 種類でない値・先の人と同じすしを落とす。空なら undefined */
export function normalizeSushiNames(v: unknown): Partial<Record<ParticipantKey, ParticipantSushi>> | undefined {
  const r = rec(v);
  const out: Partial<Record<ParticipantKey, ParticipantSushi>> = {};
  for (const k of PARTICIPANT_KEYS) {
    const x = r[k];
    if (isParticipantSushi(x) && !Object.values(out).includes(x)) out[k] = x;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/**
 * 協力者 3 人の、いまの呼び名（画面に出す名前は SUSHI_LABEL[kind]）。3 人は必ずちがうすしになる。
 * 選んだもの → 内容包の participants.X.sushi（8 種類の名前のとき）→ まぐろ・えび・たまご の順で決める。
 * 初めの値が、ほかの人の選んだものと重なったら、空いているものにする（2 人が同時に選んだときなど）。
 */
export function participantSushi(
  design: Pick<DesignState, 'sushiNames'> | null | undefined,
  pack?: { participants?: Partial<Record<ParticipantKey, { sushi?: string }>> } | Pick<ContentPack, 'participants'> | null,
): Record<ParticipantKey, ParticipantSushi> {
  const chosen = normalizeSushiNames(design?.sushiNames) ?? {};
  const used = new Set<ParticipantSushi>(Object.values(chosen));
  const out = {} as Record<ParticipantKey, ParticipantSushi>;
  for (const k of PARTICIPANT_KEYS) {
    let v = chosen[k];
    if (!v) {
      const word = pack?.participants?.[k]?.sushi;
      const byPack = SUSHI_AVATARS.find((s) => SUSHI_LABEL[s] === word);
      v = [byPack, SUSHI_DEFAULT[k], ...SUSHI_AVATARS].find((s): s is ParticipantSushi => !!s && !used.has(s))!;
      used.add(v);
    }
    out[k] = v;
  }
  return out;
}

/** 「やること」のうち、店の印で終わりを見るもの（タイトル・向きは決定で見る） */
export type JobId = 'layout' | 'style' | 'stamp' | 'art' | 'check';
export const JOB_IDS: readonly JobId[] = ['layout', 'style', 'stamp', 'art', 'check'];

/** 知らない job・文字でない値（1〜64 字でない）を落とす。空なら undefined */
export function normalizeJobs(v: unknown): Partial<Record<JobId, string>> | undefined {
  const r = rec(v);
  const out: Partial<Record<JobId, string>> = {};
  let n = 0;
  for (const j of JOB_IDS) {
    const x = r[j];
    if (typeof x === 'string' && x.length > 0 && x.length <= 64) {
      out[j] = x;
      n += 1;
    }
  }
  return n > 0 ? out : undefined;
}

export const TYPE_SCALE = { min: 0.85, max: 1.15, step: 0.05 };
/** ブロックごとの文字の倍率の範囲（全体の type.scale に掛ける）。図（kekka）は持たない */
export const BLOCK_SCALE = { min: 0.7, max: 1.6, step: 0.05 };

/** ブロックごとの倍率を、範囲・5% きざみに丸める。1（ふつう）・知らない id・kekka・数でないものは落とす（無ければ undefined） */
export function normalizeBlockScale(v: unknown): Partial<Record<BlockId, number>> | undefined {
  const r = rec(v);
  const out: Partial<Record<BlockId, number>> = {};
  let n = 0;
  for (const [id, x] of Object.entries(r)) {
    if (id === 'kekka' || !BLOCK_SET.has(id)) continue;
    if (typeof x !== 'number' || !Number.isFinite(x)) continue;
    const c = Math.min(BLOCK_SCALE.max, Math.max(BLOCK_SCALE.min, x));
    const s = Math.round(Math.round(c / BLOCK_SCALE.step) * BLOCK_SCALE.step * 100) / 100;
    if (Math.abs(s - 1) < 1e-9) continue;
    out[id as BlockId] = s;
    n += 1;
  }
  return n > 0 ? out : undefined;
}
export const FIGURE_SCALE = { min: 0.95, max: 1.3 };

// ───────────── 安全弁（だれが・何が書いても、読める・こわれない範囲に収める） ─────────────

const HEX = /^#[0-9a-fA-F]{6}$/;

export function isHex(c: unknown): c is string {
  return typeof c === 'string' && HEX.test(c);
}

function channel(v: number): number {
  const s = v / 255;
  return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

export function luminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
}

/** 色の面 bg の上に置く文字の色を、a と b のうち読みやすいほうから選ぶ */
export function onColor(bg: string, a: string, b: string): string {
  return contrast(bg, a) >= contrast(bg, b) ? a : b;
}

/** WCAG のコントラスト比（1..21） */
export function contrast(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

export function sameHex(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase();
}

/** 台紙あり（紙ぜんたいが ground の色で、ブロックが paper のカードにのる）か */
export function hasGround(theme: Pick<ThemeTokens, 'palette'>): boolean {
  const g = theme.palette.ground;
  return isHex(g) && !sameHex(g, theme.palette.paper);
}

/** 台紙の上に直接のる文字の色（台紙なしなら ink） */
export function onGround(theme: Pick<ThemeTokens, 'palette'>): string {
  const p = theme.palette;
  return hasGround(theme) ? onColor(p.ground, p.paper, p.ink) : p.ink;
}

export function clampNum(v: unknown, lo: number, hi: number, fallback: number): number {
  const n = typeof v === 'number' && Number.isFinite(v) ? v : fallback;
  return Math.min(hi, Math.max(lo, n));
}

function oneOf<T extends string | number>(v: unknown, list: readonly T[], fallback: T): T {
  return (list as readonly unknown[]).includes(v) ? (v as T) : fallback;
}

function rec(v: unknown): Record<string, unknown> {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

/** 決まったスタイルのスキン。figure を持たない古いデータを、id で補うため（themes.ts の値と同じことを単体で確かめる） */
const SKIN_BY_ID: Readonly<Record<string, FigureSkin>> = {
  shirokuro: 'kappan', shinya: 'kappan',
  lemon: 'fukidashi', yuuyake: 'fukidashi', mint: 'fukidashi', soda: 'fukidashi', retro: 'fukidashi',
  cobalt: 'kappan', katsuji: 'kappan', ai: 'kappan', gallery: 'kappan', shinbun: 'kappan',
  note: 'fusen', keiko: 'mado', retrogame: 'mado', yoru: 'akari',
};

/**
 * 場面の図をどのスキンで描くか。figure.skin があればそれ、無ければ id が決まったスタイルなら対応表、
 * それも無ければ（手を入れたテーマ・リクエストで届いたテーマ）ほかの値から決める: 手がき・テープ → fusen、ふきだし → fukidashi、暗い紙 → akari、ずらした影 → mado、角ばり → kappan、ほか → waku
 */
export function figureSkinOf(theme: Pick<ThemeTokens, 'id' | 'palette' | 'shape' | 'card' | 'voice' | 'figure'>): FigureSkin {
  const own = theme.figure?.skin;
  if (own && (THEME_ENUMS.figureSkin as readonly string[]).includes(own)) return own;
  if (Object.hasOwn(SKIN_BY_ID, theme.id)) return SKIN_BY_ID[theme.id];
  if (theme.shape.stroke === 'rough' || theme.voice === 'tape') return 'fusen';
  if (theme.voice === 'bubble') return 'fukidashi';
  if (luminance(theme.palette.paper) < 0.18) return 'akari';
  if (theme.card.shadow === 'hard') return 'mado';
  if (theme.shape.radius <= 2) return 'kappan';
  return 'waku';
}

/**
 * どんな入力（たのみごとの返事、こわれたデータ）からでも、読めるテーマを返す。
 * - 文字と紙のコントラストは 7 以上、強調色と紙は 3 以上にする（足りなければ base の色に戻す）
 * - 数値は範囲に収め、列挙は一覧にあるものだけ通す
 * - 本文の書体は BODY_FONT_IDS にあるものだけ
 */
export function sanitizeTheme(input: unknown, base: ThemeTokens): ThemeTokens {
  const t = rec(input);
  const p = rec(t.palette);
  const pick = (key: keyof ThemeTokens['palette']): string => (isHex(p[key]) ? (p[key] as string) : base.palette[key]);

  let paper = pick('paper');
  let ink = pick('ink');
  if (contrast(paper, ink) < 7) {
    paper = base.palette.paper;
    ink = base.palette.ink;
  }
  let accent = pick('accent');
  if (contrast(paper, accent) < 3) accent = base.palette.accent;
  if (contrast(paper, accent) < 3) accent = ink;
  let soft = pick('soft');
  if (contrast(soft, ink) < 7) soft = base.palette.soft;
  if (contrast(soft, ink) < 7) soft = paper;
  let mark = pick('mark');
  if (contrast(mark, ink) < 7) mark = base.palette.mark;
  if (contrast(mark, ink) < 7) mark = soft;
  let line = pick('line');
  if (contrast(paper, line) < 3) line = ink;

  // 台紙: 書いてなければ紙と同じ（＝台紙なし）。base から借りない（古いデータに、よその台紙がつかないように）
  let ground = isHex(p.ground) ? (p.ground as string) : paper;
  if (!sameHex(ground, paper)) {
    const on = onColor(ground, paper, ink);
    // 台紙の上の文字が読めない・紙と見分けがつかない → 台紙なし
    if (contrast(ground, on) < 4.5 || contrast(ground, paper) < 1.1) ground = paper;
  }
  const flat = sameHex(ground, paper);
  let ground2 = isHex(p.ground2) ? (p.ground2 as string) : ground;
  // グラデーションの先でも読めること。台紙なしなら本文がじかにのるので 7、台紙ありなら題目まわりだけなので 4.5
  if (contrast(ground2, flat ? ink : onColor(ground, paper, ink)) < (flat ? 7 : 4.5)) ground2 = ground;

  const parts = rec(t.participants);
  const part = (k: ParticipantKey): string => {
    const c = isHex(parts[k]) ? (parts[k] as string) : base.participants[k];
    if (contrast(paper, c) >= 2.5) return c;
    return contrast(paper, base.participants[k]) >= 2.5 ? base.participants[k] : accent;
  };

  const f = rec(t.fonts);
  const s = rec(t.shape);
  const c = rec(t.card);
  const b = rec(t.background);

  // 色の面（accent）の上の文字は、紙の色と文字の色のうち読みやすいほうを描く側が選ぶ（onColor）
  const titleBand = oneOf(t.titleBand, THEME_ENUMS.titleBand, base.titleBand);

  const out: ThemeTokens = {
    v: 1,
    id: typeof t.id === 'string' && t.id.length > 0 && t.id.length <= 40 ? t.id : base.id,
    name: typeof t.name === 'string' && t.name.length > 0 ? t.name.slice(0, 12) : base.name,
    palette: { paper, ink, accent, mark, soft, line, ground, ground2 },
    participants: { A: part('A'), B: part('B'), C: part('C') },
    fonts: {
      title: oneOf(f.title, FONT_IDS, base.fonts.title),
      heading: oneOf(f.heading, FONT_IDS, base.fonts.heading),
      body: oneOf(f.body, BODY_FONT_IDS, base.fonts.body),
      voice: oneOf(f.voice, FONT_IDS, base.fonts.voice),
    },
    titleWeight: oneOf(t.titleWeight, THEME_ENUMS.titleWeight, base.titleWeight),
    shape: {
      radius: Math.round(clampNum(s.radius, 0, 40, base.shape.radius)),
      line: Math.round(clampNum(s.line, 2, 6, base.shape.line)),
      strong: Math.round(clampNum(s.strong, 6, 14, base.shape.strong)),
      stroke: oneOf(s.stroke, THEME_ENUMS.stroke, base.shape.stroke),
    },
    heading: oneOf(t.heading, THEME_ENUMS.heading, base.heading),
    label: oneOf(t.label, THEME_ENUMS.label, base.label),
    panel: oneOf(t.panel, THEME_ENUMS.panel, base.panel),
    // 書いてなければ「なし」（古いデータの見た目を変えない）
    panelShadow: oneOf(t.panelShadow, THEME_ENUMS.panelShadow, 'none'),
    card: {
      fill: oneOf(c.fill, THEME_ENUMS.cardFill, base.card.fill),
      shadow: oneOf(c.shadow, THEME_ENUMS.cardShadow, base.card.shadow),
    },
    // 下で決める（ここに置くのは、欄の順を themes.ts とそろえるため。JSON の文字列でくらべる所がある）
    figure: undefined,
    voice: oneOf(t.voice, THEME_ENUMS.voice, base.voice),
    background: {
      kind: oneOf(b.kind, THEME_ENUMS.background, base.background.kind),
      strength: clampNum(b.strength, 0, 1, base.background.strength),
    },
    titleBand,
    titleStyle: oneOf(t.titleStyle, THEME_ENUMS.titleStyle, 'plain'),
    titleAlign: oneOf(t.titleAlign, THEME_ENUMS.titleAlign, base.titleAlign),
    density: clampNum(t.density, 0.9, 1.1, base.density),
  };
  // 図の描き方: 書いてなければ、できあがった値から決める（base からは借りない）
  out.figure = { skin: oneOf(rec(t.figure).skin, THEME_ENUMS.figureSkin, figureSkinOf(out)) };
  return out;
}

const BLOCK_SET = new Set<string>(BLOCK_IDS);

/**
 * どんな入力からでも、正しい木を返す。
 * - 知らないブロック・重複した葉を捨てる
 * - 空の枝を消し、子が 1 つの枝をつぶし、同じ向きの入れ子をならす
 * - 足りないブロックは根の最後に足す
 * - 根は col。枝の id は重ならない。weights は children と同じ長さの正の数
 * 入力が文字列なら JSON として読む（データベースには文字列で入れている）。
 */
export function normalizeLayout(input: unknown, fallback?: LayoutNode): LayoutNode {
  let raw: unknown = input;
  if (typeof raw === 'string') {
    try {
      raw = JSON.parse(raw);
    } catch {
      raw = null;
    }
  }
  const seen = new Set<string>();
  const usedIds = new Set<string>();
  let counter = 0;
  const freshId = (want: unknown): string => {
    if (typeof want === 'string' && /^[A-Za-z0-9_-]{1,24}$/.test(want) && !usedIds.has(want)) {
      usedIds.add(want);
      return want;
    }
    let id = '';
    do {
      counter += 1;
      id = `s${counter}`;
    } while (usedIds.has(id));
    usedIds.add(id);
    return id;
  };

  const walk = (node: unknown, depth: number): LayoutNode | null => {
    if (depth > 12) return null;
    const n = rec(node);
    if (typeof n.block === 'string') {
      if (!BLOCK_SET.has(n.block) || seen.has(n.block)) return null;
      seen.add(n.block);
      return { block: n.block as BlockId };
    }
    const dir = n.dir === 'row' || n.dir === 'col' ? n.dir : null;
    // データベースは配列を {0:…,1:…} で返すことがある
    const kidsRaw = Array.isArray(n.children) ? n.children : Object.values(rec(n.children));
    const wRaw = Array.isArray(n.weights) ? n.weights : Object.values(rec(n.weights));
    if (!dir) return null;
    const children: LayoutNode[] = [];
    const weights: number[] = [];
    kidsRaw.forEach((kid, i) => {
      const child = walk(kid, depth + 1);
      if (!child) return;
      const w = clampNum(wRaw[i], 0.01, 100000, 1);
      if (!isLeaf(child) && child.dir === dir) {
        // 同じ向きの入れ子をならす（row のときは幅の比を引きつぐ）
        const sum = child.weights.reduce((a, v) => a + v, 0) || 1;
        child.children.forEach((g, j) => {
          children.push(g);
          weights.push(dir === 'row' ? (w * child.weights[j]) / sum : 1);
        });
        usedIds.delete(child.id);
      } else {
        children.push(child);
        weights.push(dir === 'row' ? w : 1);
      }
    });
    if (children.length === 0) return null;
    if (children.length === 1) return children[0];
    return { id: freshId(n.id), dir, children, weights };
  };

  let root = walk(raw, 0);
  if (!root && fallback) {
    seen.clear();
    usedIds.clear();
    root = walk(fallback, 0);
  }
  const missing = BLOCK_IDS.filter((id) => !seen.has(id));
  if (!root) {
    return { id: freshId('root'), dir: 'col', children: missing.map((block) => ({ block })), weights: missing.map(() => 1) };
  }
  if (isLeaf(root) || root.dir !== 'col') {
    root = { id: freshId('root'), dir: 'col', children: [root], weights: [1] };
  }
  for (const block of missing) {
    root.children.push({ block });
    root.weights.push(1);
  }
  return root;
}

/** 木の中の葉を、読む順（上→下、左→右）にならべる */
export function layoutLeaves(node: LayoutNode): BlockId[] {
  return isLeaf(node) ? [node.block] : node.children.flatMap(layoutLeaves);
}

const TITLE_VARIANTS: TitleVariantId[] = ['toi', 'ketsuron', 'katari', 'jibun'];
const ANCHORS = new Set<string>(['page', ...BLOCK_IDS]);

/**
 * データベースから読んだ値・保存したファイルから読んだ値を、正しい DesignState にする。
 * こわれた部分は fallback の値で埋める。例外を投げない。
 */
export function normalizeDesign(input: unknown, fallback: DesignState): DesignState {
  const d = rec(input);
  const orientation = oneOf(d.orientation, ['landscape', 'portrait'] as const, fallback.orientation);
  const flags = rec(d.flags);
  const slotsRaw = rec(d.slots);
  const slots: Partial<Record<SlotId, string>> = {};
  for (const id of SLOT_IDS) {
    const v = slotsRaw[id.replace(':', '_')] ?? slotsRaw[id];
    if (typeof v === 'string' && v.length > 0 && v.length <= 64) slots[id] = v;
  }
  const stickers: Record<string, Sticker> = {};
  const size = POSTER_SIZE[orientation];
  let count = 0;
  for (const [id, value] of Object.entries(rec(d.stickers))) {
    const s = rec(value);
    if (typeof s.assetId !== 'string' || s.assetId.length === 0) continue;
    if (count >= STICKER_LIMITS.max) break;
    count += 1;
    const w = clampNum(s.w, STICKER_LIMITS.minW, STICKER_LIMITS.maxW, 400);
    stickers[id] = {
      id,
      assetId: s.assetId,
      anchor: typeof s.anchor === 'string' && ANCHORS.has(s.anchor) ? (s.anchor as Sticker['anchor']) : 'page',
      x: Math.round(clampNum(s.x, -w, size.w, 200)),
      y: Math.round(clampNum(s.y, -w * 2, size.h, 200)),
      w: Math.round(w),
      rot: clampNum(s.rot, -180, 180, 0),
      layer: s.layer === 'back' ? 'back' : 'front',
      z: Math.round(clampNum(s.z, 0, 100000, 1)),
      by: typeof s.by === 'string' ? s.by.slice(0, 64) : '',
    };
  }
  return {
    v: 1,
    orientation,
    titleVariant: oneOf(d.titleVariant, TITLE_VARIANTS, fallback.titleVariant),
    layout: normalizeLayout(d.layout, fallback.layout),
    theme: sanitizeTheme(d.theme, fallback.theme),
    type: { scale: clampNum(rec(d.type).scale, TYPE_SCALE.min, TYPE_SCALE.max, fallback.type.scale) },
    figure: { maxScale: clampNum(rec(d.figure).maxScale, FIGURE_SCALE.min, FIGURE_SCALE.max, fallback.figure.maxScale) },
    flags: {
      anata: typeof flags.anata === 'boolean' ? flags.anata : fallback.flags.anata,
      // 協力者は、いつもすしの名前で出す（どのすしかは sushiNames）。前に 'letter' だったルームや保存も、すしの名前で開く
      participantNames: 'sushi',
    },
    slots,
    stickers,
    ...(() => {
      const bs = normalizeBlockScale(d.blockScale);
      return bs ? { blockScale: bs } : {};
    })(),
    ...(() => {
      const sushiNames = normalizeSushiNames(d.sushiNames);
      return sushiNames ? { sushiNames } : {};
    })(),
    ...(() => {
      const jobs = normalizeJobs(d.jobs);
      return jobs ? { jobs } : {};
    })(),
  };
}

/**
 * 紙の向きが変わるとき、紙から測っている絵（anchor: 'page'）を、新しい紙の同じ割合の場所へ移す（純粋な処理）。
 * そのままにすると、よこの紙の右のほうに置いた絵が、たての紙では外（右のふち）に固まる。
 * 絵のまんなかの位置の割合を保ち、紙の中に収まるように止める。大きさ・向き・重なりは変えない。
 * ブロックから測っている絵は変えない（ブロックといっしょに動くので）。
 * 返すのは、新しい一式（all）と、場所が変わった絵の id（ids）。
 */
export function remapPageStickers(
  stickers: Record<string, Sticker>,
  from: Orientation,
  to: Orientation,
): { all: Record<string, Sticker>; ids: string[] } {
  const all: Record<string, Sticker> = { ...stickers };
  const ids: string[] = [];
  if (from === to) return { all, ids };
  const a = POSTER_SIZE[from];
  const b = POSTER_SIZE[to];
  for (const [id, s] of Object.entries(stickers)) {
    if (!s || s.anchor !== 'page') continue;
    // 高さは絵の縦横比で決まり、ここでは分からない。正方形として、まんなかを測る
    const half = s.w / 2;
    const cx = ((s.x + half) / a.w) * b.w;
    const cy = ((s.y + half) / a.h) * b.h;
    const x = Math.round(Math.min(Math.max(cx - half, 0), Math.max(0, b.w - s.w)));
    const y = Math.round(Math.min(Math.max(cy - half, 0), Math.max(0, b.h - s.w)));
    if (x === s.x && y === s.y) continue;
    all[id] = { ...s, x, y };
    ids.push(id);
  }
  return { all, ids };
}

/** ならべ方とテーマから、最初のデザインを作る */
export function makeDesign(preset: LayoutPreset, theme: ThemeTokens): DesignState {
  return {
    v: 1,
    orientation: preset.orientation,
    titleVariant: 'toi',
    layout: normalizeLayout(preset.layout),
    theme,
    type: { scale: preset.type?.scale ?? 1 },
    figure: { maxScale: preset.figure?.maxScale ?? FIGURE_SCALE.max },
    flags: { anata: true, participantNames: 'sushi' },
    slots: {},
    stickers: {},
  };
}
