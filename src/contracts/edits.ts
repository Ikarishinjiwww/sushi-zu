/**
 * 文の直し（AI-FIRST 11 章）。内容包（もとの文）は書きかえず、「直し」を上に重ねる。
 *
 * 部屋には、招待リンクの鍵で封（AES-GCM）をしたものだけを置く。直した文字そのものは、
 * データベース・履歴・お知らせ・console・エラーの文のどこにも出さない。
 *
 * 置き場は design/edits/{鍵}。rooms/{id}/edits にすると、いまのデータベースの決まり（枝ごとに許可）では書けず、
 * 決まりを貼り直さないと使えないため、もう許可のある design の下に置く。
 *
 * path は「どの文か」だけを言う名前（中身の文字は入らない）:
 *   title/{toi|ketsuron|katari}/{h1|sub|lead}・title/identity・title/jibun（自分たちの案。まるごと 1 件）
 *   {ブロック}/heading・{ブロック}/label
 *   {ブロック}/items/{n}/ text | lines | caption | rows/{i}/{key|text} | {a|b}/{label|text} | cols/{i}/{label|lines} | labels | note
 *   refs/items/{n}/cols/{i}
 *   kekka/ heads/{i}/text | places/{id}/{name|sub|who} | cards/{id}/{tag|pre|name|things} | relations/{id}/{label|detail}
 *          | groups/{id}/note/text | legend/{title|lines} | caption
 *   kekka（場面の図）/ places/{id}/{name|sub} | flow/label | flow/cells/{place}/{head|lines} | flow/steps/{i}/label | zones/{id}/label
 *          | labels/{id}/text | kinds/{id}/{name|things} | says/{id}/lines | notes/{id}/{tag|head|lines} | caption
 *   （kekka/…/voice/lines と notes/{id}/voices/{i}/lines は、見せるだけ。変えられない）
 * id に英数字・-・_ 以外が入っているときは、id の代わりに @番号。
 */
import type { ContentPack } from './content.ts';
import type { Orientation } from './design.ts';

export type EditOrientation = 'both' | Orientation;
/** 「1 要素 = 1 行」の欄は string[]（欄まるごと）。ほかは string */
export type TextValue = string | string[];
/** 自分たちの案（path = 'title/jibun'） */
export interface OwnTitle {
  h1: string[];
  sub: string;
  lead: string[];
}
export const OWN_TITLE_PATH = 'title/jibun';
export const OWN_TITLE_LABEL = '自分たちの案';

/** 開いた直し 1 件 */
export interface TextEdit {
  path: string;
  value: TextValue | OwnTitle;
  /** 直す前の、もとの文のハッシュ。いまのもとの文とちがえば当てない。自分たちの案には無い（''） */
  base: string;
  o: EditOrientation;
  by: string;
  at: number;
}
/** 鍵 = path（o が片方の向きだけのときは path + '@landscape' / '@portrait'。同じ文でも、向きごとに 1 件ずつ持てる） */
export type TextEdits = Readonly<Record<string, TextEdit>>;

/** 部屋に置く形（by と at だけは封の外） */
export interface SealedEdit {
  v: 1;
  iv: string;
  data: string;
  by: string;
  at: number;
}

/** 1 つの欄の上限（もとの文がこれより長い・多いときは、もとの長さ・行数まで） */
export const TEXT_MAX = 400;
export const TEXT_LINES_MAX = 8;
export const TEXT_EDITS_MAX = 200;

/** 重ねた結果 */
export interface MergedTexts {
  /** 直しを重ねた内容包（byOrientation を持ったまま）。当たる直しが無ければ、渡したものと同じ参照 */
  pack: ContentPack;
  /** 当たった件数 */
  applied: number;
  /** もとの文が変わっていて当てなかった直しの鍵 */
  stale: string[];
}

/** 直せる欄 1 つ（編集の画面のため。textFields が読む順に返す） */
export interface TextField {
  path: string;
  /** 種類と番号だけの名前（「見出し」「段落 1」「カード 2 の名前」）。中身は入らない */
  label: string;
  /** いまの文（直しを重ねたあと） */
  value: TextValue;
  /** もとの文 */
  original: TextValue;
  /** 直してある */
  edited: boolean;
  /** 最後に直した人・時刻（edited のときだけ） */
  by?: string;
  at?: number;
  /** 1 つの文字列の上限と、行の上限（string の欄は 1） */
  maxChars: number;
  maxLines: number;
  /** true = 協力者の言葉なので、この欄は変えられない */
  voice: boolean;
  /** 欄の中の、変えられない行（もとの文の行番号）。lines の中に語りの行がまじっているとき */
  voiceLines: number[];
}

export interface TextChange {
  path: string;
  /** null = もとの文に戻す（title/jibun のときは削除）。もとの文と同じ値も、もとに戻すのと同じ */
  value: TextValue | OwnTitle | null;
}

/** 文を変えられない理由。null = 変えられる */
export type TextBlocked = 'no-key' | 'locked' | 'offline' | 'not-joined' | null;
export type SetTextsResult =
  | { ok: true; /** 変えた件数（0 = もう同じだった） */ changed: number }
  | {
      ok: false;
      /**
       * too-long = 字数か行数、empty = 題目が空、voice = 協力者の言葉、limit = 200 件、unknown = その文が無い、
       * host-decision = ホストが決めた「自分たちの案」はホストだけが消せる、failed = 書けなかった
       */
      reason: Exclude<TextBlocked, null> | 'too-long' | 'empty' | 'voice' | 'limit' | 'unknown' | 'host-decision' | 'failed';
      path?: string;
    };
