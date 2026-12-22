/**
 * ポスターを描く部品（src/poster）と、その上で手を動かす部品（src/editor）の約束。
 *
 * ポスターは DOM と CSS で描く（canvas に描かない）。
 *   理由: 同じ DOM をそのまま A0 の PDF に刷れる。文字が文字のまま残る。テーマは CSS 変数で一瞬で変わる。
 * 単位はすべてポスター座標の px（rem / vw / % に頼らない）。親が transform: scale() で画面に合わせる。
 */
import type { AssetMeta } from './assets.ts';
import type { BlockId, ContentPack, Rect } from './content.ts';
import type { SlotId } from './design.ts';
import type { DesignState } from './design.ts';
import type { RoomStore } from './store.ts';
import type { ReadonlySignal } from '@preact/signals';

// ───────────── 文字の大きさ（type.scale = 1 のとき。px / 行の高さ px） ─────────────
// 1px = 0.2646mm。本文 40px = 10.6mm。1〜2m から読む下限の目安は 9mm（34px）。

/**
 * 読める大きさの目安（mm、紙の上の実寸）。しあげの確かめと「紙におさめる」が使う。
 *   body  … 本文（40px の組: 段落・表の行・対の b）。type.scale の下限 0.85 で、ちょうど 9.0mm
 *   small … 読む文字ぜんぶ（本文 + 行のならび 36px + 図のカードの中 34〜36px）。目もりを端まで下げても、ふつうは 8mm を割らない
 * これを割るのは、1 行におさめるために縮んだ行があるとき・図が細い列で小さくなったとき。そのときだけ知らせる。
 */
export const READABLE_MM = { body: 9, small: 8 } as const;

export const TYPE = {
  title: {
    h1: [160, 186],
    sub: [56, 78],
    lead: [56, 82],
    identity: [34, 50],
  },
  block: {
    label: [26, 36],
    h2: [64, 80],
    h3: [56, 72],
    h4: [48, 62],
    body: [40, 60],
    small: [28, 40],
    rowsCaption: [28, 40],
    rows: [40, 56],
    pairA: [32, 46],
    lines: [36, 52],
    boxes: [30, 42],
    boxesNote: [26, 36],
    refsHead: [28, 38],
    refs: [23, 33],
    shaji: [28, 42],
    caption: [28, 42],
  },
  /** 図の内側の座標系での大きさ（図ごと拡大・縮小される。type.scale は掛けない） */
  figure: {
    base: [26, 38],
    head: [38, 52],
    placeName: [38, 48],
    placeSub: [26, 36],
    cardTag: [26, 38],
    cardName: [42, 54],
    cardThings: [34, 48],
    cardVoice: [36, 52],
    relation: [30, 40],
    detail: [28, 40],
    legend: [26, 38],
  },
  /** 場面の図（form: 'scene'）。図の内側の座標系での大きさ（図ごと拡大・縮小される。type.scale は掛けない） */
  scene: {
    placeName: [64, 74],
    placeSub: [30, 40],
    /** 段の名前・帯の名前・注の札・区画の札 */
    tag: [26, 40],
    cellHead: [40, 54],
    cellLines: [35, 47],
    cellVoice: [38, 52],
    step: [28, 40],
    /** 項目の番号: 数字の大きさ / 丸の直径 */
    no: [34, 58],
    kindName: [40, 50],
    kindVoice: [46, 62],
    kindThings: [35, 47],
    sayBlock: [60, 78],
    sayBracket: [54, 70],
    sayVoice: [35, 47],
    noteHead: [38, 50],
    noteLines: [35, 47],
    noteVoice: [36, 50],
    caption: [26, 38],
  },
} as const;

/** 素案（白地・黒字）での寸法。テーマが変えてよいのは見た目で、読みやすさの下限は変えない */
export const BASELINE = {
  /** 題目のブロックの高さの目安（よこ向き、幅 4274 のとき） */
  titleH: 490,
  /** 題目の下・引用文献の上の横線の太さ */
  rule: 4,
  /** 図の中のカード: 枠 3px（strong は 9px）、角 14px、内側の余白 18×22（strong は 14×18） */
  card: { border: 3, strong: 9, radius: 14, padY: 18, padX: 22 },
  /** カードを囲む枠: 線 5px、角 44px */
  group: { border: 5, radius: 44 },
  /** 関係の線: 4px（strong は 9px）、破線は 16-14 */
  relation: { w: 4, strong: 9, dash: [16, 14] },
} as const;

// ───────────── 1行に収める（fit） ─────────────

/**
 * 内容包で「1要素＝1行」と書いた行は、1行に収める。
 * 書体やすし名で幅が足りなくなったら、その行だけ文字を縮める（下限 FIT_MIN）。
 * それでも収まらなければ折り返しを許し、metrics.fit.broken に数える。
 */
export const FIT_MIN = 0.86;

// ───────────── ポスター（src/poster） ─────────────

export type PosterMode =
  /** 画面で見る・さわる。紙からはみ出した分も見せる */
  | 'screen'
  /** 刷る。紙の外は切る。印刷用の画像を使う */
  | 'print'
  /** 小さい見本（カードの中）。軽く描く */
  | 'thumb';

export interface PosterAssets {
  /** 画像（data URL）。まだ読めていなければ null（そのあいだは場所だけ空ける） */
  src(assetId: string): string | null;
  meta(assetId: string): AssetMeta | null;
}

export interface PosterMetrics {
  /** 描かれているブロックの四角（ポスター座標） */
  blocks: Partial<Record<BlockId, Rect>>;
  /** 枝の四角と向き（ポスター座標）。children は子の四角（順番どおり） */
  splits: Record<string, { rect: Rect; dir: 'row' | 'col'; children: Rect[] }>;
  /** 中身の高さ − 紙の内側の高さ（px）。正なら、はみ出している。負なら、それだけ余っている */
  overflowY: number;
  /** 幅が BLOCK_MIN_W を割っているブロック */
  tooNarrow: BlockId[];
  /** 図の倍率（図が無ければ 0） */
  figureScale: number;
  /**
   * 1 行に収める処理の結果（ポスター全体の行の数）。
   * titleBroken = 題の行が 1 行に入りきらず、途中で折れている（broken には図のカードなども混ざるので、題だけを見るときはこちら）
   */
  fit: { shrunk: number; broken: number; titleBroken?: boolean };
  /** いちばん小さい本文（40px の組: 段落・表の行・対の b）の大きさ（mm、実寸）。無ければ 0 */
  minBodyMm: number;
  /**
   * いちばん小さい「読む文字」（本文 + 行のならび + 図のカードの中の文字）の大きさ（mm、実寸）。無ければ 0。
   * 引用文献・謝辞・対の a（わざと小さい脇の声）・図の注は数えない。
   */
  minTextMm: number;
  /** minTextMm の文字がどこにあったか（図の中か、ブロックの中か）。しあげの確かめの文を出し分けるため */
  minTextAt?: 'figure' | 'block';
  /** 書体の読みこみが終わったか */
  fontsReady: boolean;
}

export interface PosterProps {
  pack: ContentPack;
  design: DesignState;
  assets: PosterAssets;
  mode: PosterMode;
  /** 大きさが決まるたび・変わるたびに呼ぶ（同じ値では呼ばない） */
  onMetrics?: (m: PosterMetrics) => void;
}

/**
 * DOM の約束（src/editor と、テストが頼る）:
 *
 *   <div class="poster" data-orientation="landscape" data-mode="screen" style="width:4494px;height:3179px">
 *     <div class="poster-back">   … layer = 'back' のステッカー
 *     <div class="poster-flow">   … タイルの木
 *        <div data-split="s1" data-dir="row"> …
 *           <section data-block="toi"> …
 *     <div class="poster-front">  … layer = 'front' のステッカー
 *   </div>
 *
 * - ブロックの根に data-block="<BlockId>"、枝の根に data-split="<id>" data-dir。
 * - ステッカーの根に data-sticker="<id>"。場所（slot）の絵の根に data-slot="<SlotId>"。
 * - 指させる部分の根に data-part="<PosterPart>"（下の POSTER_PARTS）。
 * - 1行に収める行に data-fit。縮めた行に data-fit="shrunk"、収まらなかった行に data-fit="broken"。
 * - .poster の外の CSS に影響を与えない・受けない（クラス名は p- で始めるか、.poster の中に閉じる）。
 * - ポインターの操作は持たない（pointer-events は親が決める）。操作は src/editor が上に重ねた層で受ける。
 * - transform: scale() された親の中でも正しく測る（getBoundingClientRect ではなく offset 系か、倍率で割る）。
 */
export const POSTER_DOM = {
  root: 'poster',
  flow: 'poster-flow',
  back: 'poster-back',
  front: 'poster-front',
} as const;

// ───────────── 画面の外で描いて測る（src/poster） ─────────────

/**
 * あるデザインを、画面の外で描いて、測りものと絵（PNG）を返す。使い道は 3 つ:
 *   1. おさまるか確かめる・おさまる文字の大きさを探す（手元の内容包で。どこにも送らない）
 *   2. ふんいきのカードに出す小さな絵を作る（手元の内容包で）
 *   3. 「ことばでたのむ」が、案の出来ばえを目で確かめる（必ずダミーの内容包で。外へ送る絵に本物の文字を入れない）
 * どの呼び出しも例外を投げない。できなければ metrics: null / png: null を返す。
 */
export interface PosterProbe {
  /**
   * pack を省くと、ダミーの内容包（./packs/dummy.json）で描く。
   * png: true のとき、幅 width px（標準 1400）の PNG も作る（作れない環境では null）。
   */
  render(
    design: DesignState,
    opts?: { pack?: ContentPack; assets?: PosterAssets; width?: number; png?: boolean },
  ): Promise<{ metrics: PosterMetrics | null; png: Blob | null }>;
  /**
   * 紙におさまる、いちばん大きい文字の倍率を探す（いまの倍率から 0.05 ずつ下げる。下限 TYPE_SCALE.min）。
   * fits = false は、下限まで下げてもおさまらなかった。
   */
  fitTypeScale(design: DesignState, pack: ContentPack): Promise<{ typeScale: number; fits: boolean; overflowY: number }>;
  destroy(): void;
}

// ───────────── ポスターの「部分」（さわって変える） ─────────────

/**
 * ポスターの上で指させる部分。メンバーは、変えたいところをタップする。するとその部分だけの選択肢が横に出る。
 * 描く側は、それぞれの要素の根に data-part="<PosterPart>" を付ける（入れ子になってよい。内側が先に選ばれる）。
 */
export const POSTER_PARTS = ['title', 'heading', 'label', 'body', 'voice', 'panel', 'card', 'relation', 'place', 'paper'] as const;
export type PosterPart = (typeof POSTER_PARTS)[number];

/** 画面に出す呼び名 */
export const PART_NAMES: Record<PosterPart, string> = {
  title: 'タイトル',
  heading: '見出し',
  label: '番号ラベル',
  body: '本文',
  voice: '協力者の言葉',
  panel: 'ブロックの枠',
  card: '図のカード',
  relation: '図の線と矢印',
  place: '図の場所',
  paper: '紙の色と配色',
};

/** 場面の図（form: 'scene'）のときだけ、ちがう呼び名。カードも線も無く、見えているのは番号つきの項目と、場所から場所への流れ（帯・矢印・ひとこと。構図でちがう）と、小さい札 */
const SCENE_PART_NAMES: Partial<Record<PosterPart, string>> = {
  label: 'ラベル',
  card: '図の項目',
  relation: '図の流れ',
};

/** 画面に出す呼び名（scene = いま出ている図が場面の図か）。もとの図では PART_NAMES のまま */
export function partNameOf(part: PosterPart, scene: boolean): string {
  return (scene && SCENE_PART_NAMES[part]) || PART_NAMES[part];
}

/**
 * どの部分が、テーマのどの値で決まるか（選択肢を出す側と、ことばでたのむ側が使う）。
 * palette は、どの部分からでも変えられる色を挙げる。
 */
export const PART_TOKENS: Record<PosterPart, { tokens: string[]; palette: string[] }> = {
  title: { tokens: ['fonts.title', 'titleWeight', 'titleBand', 'titleStyle', 'titleAlign'], palette: ['ink', 'accent', 'mark'] },
  heading: { tokens: ['fonts.heading', 'heading'], palette: ['accent', 'mark'] },
  label: { tokens: ['label'], palette: ['accent'] },
  body: { tokens: ['fonts.body'], palette: ['ink'] },
  voice: { tokens: ['fonts.voice', 'voice'], palette: ['mark'] },
  panel: { tokens: ['panel', 'panelShadow', 'shape.radius', 'density'], palette: ['soft', 'line', 'ground'] },
  card: { tokens: ['card.fill', 'card.shadow', 'shape.radius', 'shape.line', 'shape.strong'], palette: ['soft', 'line', 'accent'] },
  relation: { tokens: ['shape.line', 'shape.strong', 'shape.stroke'], palette: ['line', 'accent'] },
  place: { tokens: [], palette: ['soft', 'accent'] },
  paper: { tokens: ['background.kind', 'background.strength'], palette: ['paper', 'ink', 'accent', 'mark', 'soft', 'line', 'ground', 'ground2'] },
};

// ───────────── 編集の舞台（src/editor） ─────────────

/** どの操作を受けるか（ミッションで変わる） */
export type EditorTool =
  /** 見るだけ（動かせない）。離れて見る・ロック中・閲覧のみ・参加前 */
  | 'view'
  /**
   * ブロックの操作（動かす・幅・大きさ）と、イラストの操作（選ぶ・動かす・大きさ・回す）を同時に受ける。
   * タイトル・レイアウト・イラスト・仕上げ（全体表示）のタブがこれ。
   */
  | 'free'
  /** ブロックをならべかえる・境目を動かす */
  | 'layout'
  /** 絵を置く・動かす・大きさと向きを変える */
  | 'stickers'
  /** free + 文字の部分をクリックで選ぶ（引いたらブロックの操作）。タップで onPickPart */
  | 'style';

/** 指さした部分 */
export interface PickedPart {
  part: PosterPart;
  /** その要素が入っているブロック（紙そのものなら null） */
  block: BlockId | null;
  /** その要素の四角（画面の座標。選択肢を横に出すため） */
  clientRect: { x: number; y: number; w: number; h: number };
  /** その要素を包んでいる外側の部分（内側から順に） */
  outer: PosterPart[];
}

/** 見る距離。実寸 = 画面の 1px をポスターの 1px にする */
export type ViewDistance = 'fit' | '3m' | '1.5m' | 'actual';

/** 入力中の文（自分の画面のポスターにだけ映す）。path は直しの path（AI-FIRST 11-2） */
export interface TextPreview {
  path: string;
  /** 自分たちの案（title/jibun）だけは、題・サブタイトル・横の文をまるごと */
  value: string | string[] | { h1: string[]; sub: string; lead: string[] };
}

export interface PosterEditorProps {
  store: RoomStore;
  pack: ReadonlySignal<ContentPack>;
  tool: EditorTool;
  /** 'fit' 以外のときは、その距離から見た大きさで表示する（操作はできるが、主に見るため） */
  distance?: ViewDistance;
  /** テーマなどをためしに当てて見せる（手元だけ。同期しない）。無ければ store.design のまま */
  preview?: ReadonlySignal<(Partial<Pick<DesignState, 'theme' | 'titleVariant' | 'layout' | 'orientation' | 'type' | 'figure' | 'blockScale'>> & { texts?: readonly TextPreview[] }) | null>;
  /** 素材だなからドラッグしてきた素材（ドロップでステッカーになる） */
  dragAsset?: ReadonlySignal<{ assetId: string; clientX: number; clientY: number } | null>;
  onMetrics?: (m: PosterMetrics) => void;
  /** 選んでいるステッカーが変わった */
  onSelect?: (stickerId: string | null) => void;
  /** tool = 'style' のとき、部分がタップされた（何もないところなら null） */
  onPickPart?: (picked: PickedPart | null) => void;
  /** いま選んでいる部分（同じ種類の部分をうすく光らせる）。無ければ光らせない */
  pickedPart?: PosterPart | null;
  /**
   * 外で選んでいるステッカー（画面の選択と舞台の選択をそろえる）。舞台は、ここが変わったらその絵を選んだ状態にする
   * （onSelect は呼ばない）。undefined なら舞台が自分で決める。
   */
  selected?: string | null;
  /** 「できること」の札を重ねる */
  affordances?: boolean;
  /** 空いている「絵を置ける場所」に点線の枠と「＋」を出す */
  slotHints?: boolean;
  /** 点線の枠（絵を置ける場所）が押された。イラストが入っている場所の〔入れ替え〕も、同じ窓を開く */
  onSlotPick?: (slot: SlotId) => void;
  /** 決まった場所に入っているイラストの〔外す〕が押された */
  onSlotRemove?: (slot: SlotId) => void;
  /** ブロックの道具の帯の〔スタイル〕が押された */
  onBlockStyle?: (block: BlockId) => void;
  /**
   * 選んだブロック・イラストの道具の帯の〔言葉で変える〕が押された。
   * ブロックなら { block, label: '「方法」について' }、イラストなら { assetId, label: 'このイラストについて' }
   */
  onAsk?: (about: { block?: BlockId; assetId?: string; label: string }) => void;
  /** 選んだブロックの道具の帯の〔文を直す〕が押された（タイトルのブロックなら 'title'） */
  onEditText?: (block: BlockId) => void;
}

/** src/editor が外へ出す操作（親が ref 経由で呼ぶ） */
export interface PosterEditorHandle {
  /** 画面に収める */
  fit(): void;
  zoomBy(factor: number): void;
  /** クライアント座標 → ポスター座標 */
  toPoster(clientX: number, clientY: number): { x: number; y: number };
  /** ドラッグしてきた素材をその場所に置く。置けたらステッカーの id */
  dropAsset(assetId: string, clientX: number, clientY: number): string | null;
  /** 見本の動き（データは変えない。自分の画面だけ） */
  demo(kind: 'move' | 'width' | 'size'): void;
  /**
   * その点（クライアント座標）にある、空いている「絵を置ける場所」。絵を引いて落とすとき、
   * ここが SlotId を返したら、ステッカーにせずに、その場所に入れる（store.setSlot）。無ければ null
   */
  slotAt?(clientX: number, clientY: number): SlotId | null;
  /** 選んでいるブロック・イラストを、選んでいない状態に戻す（タブを替えたとき。道具の帯がポスターを隠しつづけないように） */
  clearSelection?(): void;
}
