/**
 * 「ことばでたのむ」の約束ごと。
 *
 * 流れ:
 *   メンバーが requests/{id} に書く  →  ホスト（部屋を作った人のブラウザ）だけがそれを読む
 *   →  読みとり役（Claude）がたのみごとを読みとる
 *   →  テーマの案なら、そのまま案を作る。絵なら、描き役（astra）に描かせる
 *   →  options/{id} に案（カード）を書く  →  みんなの画面にカードが出る  →  選ぶ
 *
 * 守ること:
 * 1. 内容包（ポスターの文字）を外へ送らない。送るのは、デザインの状態とたのみごとだけ。
 * 2. 変えられるのは、テーマ（sanitizeTheme を通す）と、絵（素材）だけ。文字とならべ方は変えられない。
 * 3. 聞き返しは文字でしない。選べるカード（choice）か、描いた絵で返す。
 * 4. API の鍵はホストのブラウザの中だけ。データベースにもリポジトリにも書かない。
 * 5. メンバーが撮った絵を「しあげる」こともできる（もとの絵の形と持ち味を残して、きれいに描き直す）。
 * 6. たのみごとは 3 通り: ことばで書く / 部分を指さして書く / 出てきたものを引きもどして「ここを直して」と書く。
 *    何も書かずにたのむと（おまかせ）、いまのデザインをよくする案が理由つきで 3 つ出る。
 * 7. 画面の文言に「AI」「生成」「モデル名」を出さない。「こう書くと、こうなる」だけを書く。
 *    （鍵を入れるホストの設定画面だけは、どの鍵かが分かる最小限の表示をしてよい）
 */
import type { SlotId, ThemeTokens } from './design.ts';
import type { BlockId } from './content.ts';
import type { PosterPart } from './poster.ts';

/** 何についてのたのみごとか */
/** 'stamp' = スタンプを作る欄から（線だけの絵 3 つ。部屋の画風は使わない・変えない）。
 * 'auto' = 何のたのみかは読みとり役が決める（カウンターから送るものは基本ぜんぶこれ） */
export type AiTarget = 'auto' | 'theme' | 'sticker' | 'stamp' | SlotId;

// ───── 作ったスタンプの印（素材の reqId に入れる） ─────

export type MadeStampColor = 'accent' | 'ink' | 'white';

/** 作ったスタンプの印。n は 0 から（同じリクエストの何番目か）。色ちがいは、色だけ替えた印の素材を足す */
export function madeStampTag(reqId: string, n: number, color: MadeStampColor = 'accent'): string {
  return `stamp:made${reqId}-${n}:${color}:`;
}

/** 作ったスタンプの印を読む。key は色によらず同じ（同じ形の目印）。ちがう形なら null */
export function parseMadeStamp(tag: string | null | undefined): { key: string; reqId: string; n: number; color: MadeStampColor } | null {
  const m = /^stamp:(made([^:]+)-(\d{1,2})):(accent|ink|white):/.exec(tag ?? '');
  return m ? { key: m[1]!, reqId: m[2]!, n: Number(m[3]), color: m[4] as MadeStampColor } : null;
}

export type AiRequestStatus = 'queued' | 'working' | 'done' | 'error';

export interface AiRequest {
  id: string;
  /** たのんだ人の uid */
  by: string;
  at: number;
  /** たのみごと（80字以内）。カードを選んだ続きのときは、そのカードの followText */
  text: string;
  target: AiTarget;
  /** 前のたのみごとのカードを選んだ続きなら、その id と何番目か */
  follow?: { reqId: string; card: number };
  /**
   * 何について言っているか（指さした部分・引きもどした絵）。
   * part = ポスターの部分（その部分を中心に変える）。assetId = その絵をもとに直す。
   */
  about?: {
    part?: PosterPart;
    assetId?: string;
    /** 前に出た案のカード（その案をもとに続きをたのむ） */
    card?: { reqId: string; index: number };
    /** 選んだブロック（「このブロックについて」）。配置のたのみごとになる */
    block?: BlockId;
  };
  status: AiRequestStatus;
  /** いま何をしているか（画面に出す短いことば。「よみとっている」「かいている 2/3」など） */
  note?: string;
  /** status = 'error' のときの短い説明（日本語、やさしいことば） */
  error?: string;
}

export const REQUEST_TEXT_MAX = 80;

export type AiCard =
  /**
   * 見た目の案。選ぶと試せる。hint は、なぜそうしたかのひとこと（30字以内）。
   * typeScale / figureMaxScale があれば、文字や図の大きさもいっしょに変える案（無ければ今のまま）。
   * why は、アドバイスのときの「気になった点」（見たこと・数字。40字以内）。
   */
  | { kind: 'theme'; label: string; hint?: string; why?: string; tokens: ThemeTokens; typeScale?: number; figureMaxScale?: number }
  /**
   * 配置の案。ある欄だけを、その値にする（無い欄は今のまま）。値は、本物の文章で組んで、用紙におさまると確かめたもの。
   * layout は LayoutNode の JSON 文字列（normalizeLayout に通して使う。データベースで配列がこわれないように文字列）。
   * blockScale は、当てたあとの全部（今の値に足すのではなく、入れかえる）。
   */
  | { kind: 'arrange'; label: string; hint?: string; why?: string; layout?: string; blockScale?: Partial<Record<BlockId, number>>; typeScale?: number; figureMaxScale?: number }
  /** 絵の案。レーンに入っている（選ぶと置ける）。style は、その絵のふんいき（最初に使った絵のふんいきが、部屋のふんいきになる） */
  | { kind: 'image'; label: string; assetId: string; style?: { label: string; promptEn: string } }
  /** 読みとりの案（聞き返しの代わり）。選ぶと followText でたのみ直す */
  | { kind: 'choice'; label: string; hint?: string; why?: string; followText: string };

export interface AiOptions {
  reqId: string;
  /** カードの上に出すひとこと（24字以内、常体）。「3つ描いてみた」など */
  say: string;
  cards: AiCard[];
  at: number;
  /** 文字を変えるたのみごとなど、できないことだった場合 */
  refused?: boolean;
  /** アドバイス（気になった点）の返事。カードに why が付く */
  advice?: boolean;
}

// ───────── ホストの中だけで使う（データベースには書かない） ─────────

export interface HostSettings {
  anthropicKey: string;
  openaiKey: string;
  /** たのみごとを受けつけるか */
  enabled: boolean;
}

export interface SelfTestItem {
  ok: boolean;
  ms: number;
  /** うまくいかなかったときの短い説明（日本語） */
  detail?: string;
}

export interface SelfTestReport {
  /** 読みとり役につながるか */
  reader: SelfTestItem;
  /** 描き役につながるか */
  painter: SelfTestItem;
}

/** 処理役（進行役のブラウザの中で動く）の口。src/ai が実装する */
export interface HelperHost {
  /** off = 止めている、needs-keys = 鍵がない、ready = 待っている、busy = 処理中、error = つながらない */
  readonly state: import('@preact/signals').ReadonlySignal<'off' | 'needs-keys' | 'ready' | 'busy' | 'error'>;
  /** いまの設定（鍵はこの端末の中だけ） */
  readonly settings: import('@preact/signals').ReadonlySignal<HostSettings>;
  /** 設定を変えて、この端末に保存する */
  saveSettings(patch: Partial<HostSettings>): void;
  /** 鍵が正しいか、つながるかを確かめる */
  selfTest(): Promise<SelfTestReport>;
  /** たのみごとの受けつけを始める・止める（始めると、待っているたのみごとから順に処理する） */
  start(): void;
  stop(): void;
  destroy(): void;
}

/** 読みとり役に渡すデザインの要約。内容包の文字は入れない */
export interface DesignSummary {
  orientation: 'landscape' | 'portrait';
  theme: ThemeTokens;
  /** いま決まっている絵のふんいき（なければ null） */
  artStyle: { label: string; promptEn: string } | null;
  /** うまっている場所と、その絵の名前 */
  slots: Partial<Record<SlotId, string>>;
  /** レーンにある絵の名前 */
  assetLabels: string[];
  /** いまの文字と図の大きさ */
  typeScale: number;
  figureMaxScale: number;
  /** 紙におさまっているか（px。正ならはみ出し、負なら余り）と、いちばん小さい本文（mm）。測れていなければ null */
  metrics: { overflowY: number; minBodyMm: number; fitShrunk: number } | null;
}
