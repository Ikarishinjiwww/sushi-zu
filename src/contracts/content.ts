/**
 * 内容包（ContentPack）— ポスターに載る「文字」と「図の構造」のすべて。
 *
 * 原則:
 * - ツールは内容包を書き換えない。道具の中で直した文は「直し」として上に重ねる（src/contracts/edits.ts）。
 * - 公開リポジトリに入れてよいのは「ダミーの内容包」だけ（public/packs/dummy.json）。
 * - 本物の内容包は、各自のブラウザに読みこむファイル。平文のままデータベースに書かない。AI には送らない。
 * - 内容が変わっても、このファイル（JSON）を差しかえるだけで済むようにする。
 *   だから図の座標も内容包に入れる。描く側（src/poster）は、内容に固有の数字を持たない。
 *
 * 文字列の約束（Rich）:
 * - `**太字**` は強調。`_斜体_` は引用文献の誌名・巻。
 * - `{A}` `{B}` `{C}` は協力者の呼び名（A / まぐろ など）に置きかわる。
 * - `{Aさん}` は敬称つき（文字のとき「A」、すし名のとき「まぐろさん」）。
 * - 改行は配列の要素で表す（1要素＝1行）。文字列の中に \n は入れない。
 * - 配列で書いた行は「1要素を1行に収める」約束。収まらないときは描く側が少し縮める（design.ts の fit を見る）。
 */

import type { LayoutNode, Orientation } from './design.ts';

export type ParticipantKey = 'A' | 'B' | 'C';
export const PARTICIPANT_KEYS: ParticipantKey[] = ['A', 'B', 'C'];
export type Rich = string;

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
/** [x, y] */
export type Pt2 = [number, number];

// ───────────── 題目 ─────────────

export type TitleVariantId = 'toi' | 'ketsuron' | 'katari' | 'jibun';

export interface TitleVariant {
  id: TitleVariantId;
  /** ツール上の呼び名: 問いかけ / 結論 / 語り（jibun = 自分たちの案。道具の中で足す） */
  label: string;
  /** 題目。1要素＝1行 */
  h1: string[];
  /** 題目の大きさの倍率。1 = 標準（160px）。短い題目は大きくする（語りは 1.4375 = 230px） */
  h1Scale: number;
  sub: Rich;
  /** 結論の一句。1要素＝1行 */
  lead: string[];
}

export interface TitleBlock {
  kind: 'title';
  id: 'title';
  variants: TitleVariant[];
  /** 所属など。1要素＝1行 */
  identity: Rich[];
}

// ───────────── 文字のブロック ─────────────

export type TextBlockId =
  | 'toi'
  | 'houhou'
  | 'dokomade'
  | 'chuumoku'
  | 'kousatsu'
  | 'genkai'
  | 'anata'
  | 'refs'
  | 'shaji';

export type TextItem =
  /** 本文の段落 */
  | { t: 'p'; text: Rich }
  /** 小さい注 */
  | { t: 'small'; text: Rich }
  /** 短い行のならび（1要素＝1行） */
  | { t: 'lines'; lines: Rich[] }
  /** キーつきの行（{A} と、その説明 など） */
  | { t: 'rows'; caption?: Rich; rows: { key: Rich; text: Rich }[] }
  /** 対比（a を受けて b を言う）。a は小さめ、b は本文の大きさ */
  | { t: 'pair'; a: { label: Rich; text: Rich }; b: { label: Rich; text: Rich } }
  /** 横にならぶ短いリスト。1要素＝1行 */
  | { t: 'cols'; cols: { label: Rich; lines: Rich[] }[] }
  /** シールを貼る枠 */
  | { t: 'boxes'; labels: Rich[]; note?: Rich }
  /** 引用文献。cols は書いた人の段分けの目安（描く側は 1 件ずつ順に流してよい） */
  | { t: 'refs'; cols: Rich[][] };

export interface TextBlock {
  kind: 'text';
  id: TextBlockId;
  /** 説明の順番の番号（"1" など）。なければ省く */
  no?: string;
  /** 小さいラベル（問い / 方法 …） */
  label: Rich;
  /** 見出し。1要素＝1行。なければ空配列 */
  heading: string[];
  /** 見出しの段階。2 = 大（64px）、3 = 中（56px）、4 = 小（48px） */
  headingLevel: 2 | 3 | 4;
  items: TextItem[];
  /** 任意の欄（入れるかどうかを design.flags で切りかえる） */
  optional?: boolean;
}

// ───────────── 図（KJ図解） ─────────────
// 座標はすべて「図の内側の座標系」（size の w × h、単位 px）。ブロックの幅に合わせて丸ごと拡大・縮小する。

export type PlaceId = 'self' | 'screen' | 'beyond';

/** 列の見出し（上のふち） */
export interface FigureHead {
  text: Rich;
  /** この幅の中で中央ぞろえ */
  rect: Rect;
}

/** 行の札（左のふち） */
export interface FigurePlace {
  id: PlaceId;
  name: string[];
  sub: string[];
  /** だれの行か（{Cさん} などの印を使う）。1要素＝1行 */
  who: Rich[];
  /** 札を置く場所（左上と幅。高さは行の高さ） */
  rect: Rect;
}

export type FigureCardId = string;

export interface FigureCard {
  id: FigureCardId;
  place: PlaceId;
  rect: Rect;
  /** カードの上の小さい札 */
  tag?: Rich;
  /** それぞれの協力者の枚数 */
  counts?: Partial<Record<ParticipantKey, number>>;
  /** 【カテゴリー名】。1要素＝1行。なければ空配列 */
  name: string[];
  /** 名前の代わりに置く小さい前置き（【…】の一部） */
  pre?: Rich;
  /** 具体的なもの。1要素＝1行 */
  things: Rich[];
  /** 協力者の語り。lines には「」を含める。by は語った人 */
  voice: { lines: string[]; by: ParticipantKey };
  /** strong = 太い枠（いちばん言いたいこと）、dashed = 点線（一部分） */
  emphasis: 'normal' | 'strong' | 'dashed';
}

export interface FigureRelation {
  id: string;
  from: FigureCardId;
  to: FigureCardId;
  /** 折れ線の通る点。最後の点が to 側（矢印の先） */
  points: Pt2[];
  /** 線に添えることば */
  label: Rich;
  /** ラベルのあとに続ける補足（1行に収める）。なければ省く */
  detail?: Rich;
  /** ラベルを置く場所 */
  labelRect: { x: number; y: number; w: number; align: 'left' | 'center' };
  line: 'solid' | 'dashed';
  arrow: boolean;
  /** 太い矢印（いちばん言いたいこと） */
  strong?: boolean;
  /** 読み上げ用の説明（1文）。なければ省く */
  alt?: string;
}

/** いくつかのカードを囲む枠と、その下の一行 */
export interface FigureGroup {
  id: string;
  rect: Rect;
  note?: { text: Rich; at: Pt2; w: number };
}

export interface FigureBlock {
  kind: 'figure';
  id: 'kekka';
  /** 今までの図は form を持たない（持つものは SceneFigureBlock） */
  form?: undefined;
  no?: string;
  label: Rich;
  heading: string[];
  /** 図の内側の座標系の大きさ */
  size: { w: number; h: number };
  heads: FigureHead[];
  places: FigurePlace[];
  cards: FigureCard[];
  relations: FigureRelation[];
  groups: FigureGroup[];
  legend: { title: Rich; lines: Rich[]; rect: Rect };
  caption: Rich;
}

// ───────────── 図（場面の図） ─────────────
// 「何がどこにあるか」だけを持つ。どんな形で見せるかは、スタイル（ThemeTokens.figure.skin）が決める（src/poster/scene）。
// 座標は上の図と同じ（図の内側の px）。1 要素 = 1 行。

/** 図の形。無ければ今までの図（KJ 法の図） */
export type FigureForm = 'scene';

export interface SceneVoice {
  lines: string[];
  by: ParticipantKey;
}

export interface ScenePlace {
  id: PlaceId;
  name: string[];
  sub: string[];
  /** 名前と説明を置く四角（左上そろえ） */
  rect: Rect;
  /** 絵の置き場（スロット place:<id>）。無ければ絵は置けない */
  art?: Rect;
}
export interface SceneCell {
  place: PlaceId;
  rect: Rect;
  head?: Rich[];
  headTone?: 'plain' | 'accent';
  lines?: Rich[];
  voice?: SceneVoice;
}
export interface SceneFlow {
  /** 帯の四角。右のはしが矢じりの先 */
  rect: Rect;
  dir: 'right';
  label?: Rich;
  cells: SceneCell[];
  /** 境目の札。at は札の左上 */
  steps: { at: Pt2; label: Rich }[];
}
export interface SceneZone {
  id: string;
  rect: Rect;
  label?: Rich;
  tone: 'accent' | 'soft';
}
export interface SceneLabel {
  id: string;
  at: Pt2;
  text: Rich;
}
export interface SceneKind {
  id: string;
  /** 番号（"1" など。描く側が丸や大きな数字にする） */
  no: string;
  place: PlaceId;
  rect: Rect;
  name: string[];
  voice: SceneVoice;
  things: Rich[];
  tone: 'plain' | 'accent';
}
export interface SceneSay {
  id: string;
  rect: Rect;
  lines: Rich[];
  voice?: SceneVoice;
  tone: 'plain' | 'accent';
  /** block = マス目の 1 つを使う、bracket = 上の項目をくくる線つき */
  form: 'block' | 'bracket';
}
export interface SceneNote {
  id: string;
  place?: PlaceId;
  rect: Rect;
  tag?: Rich;
  head?: Rich[];
  lines: Rich[];
  /** 0〜2 つ。それぞれに語った人 */
  voices: SceneVoice[];
}
export interface SceneFigureBlock {
  kind: 'figure';
  id: 'kekka';
  form: 'scene';
  no?: string;
  label: Rich;
  heading: string[];
  size: { w: number; h: number };
  places: ScenePlace[];
  flow?: SceneFlow;
  zones: SceneZone[];
  labels: SceneLabel[];
  kinds: SceneKind[];
  says: SceneSay[];
  notes: SceneNote[];
  /** 図の下の 1 行（size の内側の、いちばん下に出す） */
  caption: Rich;
}

/** 場面の図か（form を見る）。FigureBlock の欄（cards・relations など）は、これで見分けてから読む */
export function isSceneFigure(b: { kind: string } | null | undefined): b is SceneFigureBlock {
  return !!b && b.kind === 'figure' && (b as { form?: unknown }).form === 'scene';
}

// ───────────── 内容包 ─────────────

/**
 * 向きごとの差しかえ（ContentPack.byOrientation の 1 つぶん）。
 * その向きで描くときだけ、blocks の同じ id のものと入れかわる。null は「その向きでは描かない」（title は null にできない）。
 * layout があれば、その向きでは道具の持っているならべ方より先に使う（文字・図の大きさの始まりの値も持てる）。
 * 例: たて用に描き直した図（kekka）と、たて用のならべ方を入れておけば、向きを変えた瞬間に、図もならべ方も切りかわる。
 */
export interface OrientationOverride {
  blocks?: { [K in BlockId]?: NonNullable<ContentPack['blocks'][K]> | null };
  layout?: { layout: LayoutNode; type?: { scale: number }; figure?: { maxScale: number } };
}

export type BlockId = 'title' | 'kekka' | TextBlockId;
export type Block = TitleBlock | TextBlock | FigureBlock | SceneFigureBlock;

export interface ContentPack {
  v: 1;
  /** dummy = 公開してよいダミー、real = 本物（その端末だけ） */
  kind: 'dummy' | 'real';
  /** 表示用の名前（「ダミー」「本番 12/21」など） */
  name: string;
  /** 協力者の呼び名 */
  participants: Record<ParticipantKey, { letter: string; sushi: string }>;
  /** title は必ずある。ほかは無くてもよい（無いブロックは描かない） */
  blocks: {
    title: TitleBlock;
    toi?: TextBlock;
    houhou?: TextBlock;
    kekka?: FigureBlock | SceneFigureBlock;
    dokomade?: TextBlock;
    chuumoku?: TextBlock;
    kousatsu?: TextBlock;
    genkai?: TextBlock;
    anata?: TextBlock;
    refs?: TextBlock;
    shaji?: TextBlock;
  };
  /** 向きごとの差しかえ（無ければ、どちらの向きも blocks のまま。src/content/orientation.ts の packFor が当てる） */
  byOrientation?: Partial<Record<Orientation, OrientationOverride>>;
  /** イラストのタブで使う言葉（無くてもよい） */
  art?: {
    /** 言葉でリクエストの例（押すと欄に入る札）。1〜12 字・8 つまで。画面には 4 つまで出す */
    examples?: string[];
  };
}

export const BLOCK_IDS: BlockId[] = [
  'title',
  'toi',
  'houhou',
  'kekka',
  'dokomade',
  'chuumoku',
  'kousatsu',
  'genkai',
  'anata',
  'refs',
  'shaji',
];

/**
 * ツール側の呼び名（内容包がダミーでも、どのブロックか分かるように）。
 * 内容に固有のことばを入れない。
 */
export const BLOCK_NAMES: Record<BlockId, string> = {
  title: 'タイトル',
  toi: '問い',
  houhou: '方法',
  kekka: '結果の図',
  dokomade: '結果のまとめ1',
  chuumoku: '結果のまとめ2',
  kousatsu: '考察',
  genkai: '限界と課題',
  anata: 'シール欄',
  refs: '引用文献',
  shaji: '謝辞',
};
