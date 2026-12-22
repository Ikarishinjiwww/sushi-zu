/**
 * スタイル・色・フォントを替えたときの履歴の説明を、作る側と読む側で 1 か所にまとめる。
 *
 * なぜ: 店（room.ts の applyTheme・applyLook）が「色を「◯◯」に変更」と書き、
 * 画面の「いまやること」（app/guide/facts.ts）が同じ文の形を読んで「色やフォントを変えた」を見分けている。
 * 片方だけ文を変えると、何のエラーも出ずに見分けがずれる。ここに並べて置き、行って戻る単体テストで縛る。
 */
import { cleanText } from './sanitize.ts';

export type LookWhat = 'style' | 'color' | 'font';

const NOUN: Record<LookWhat, string> = { style: 'スタイル', color: '色', font: 'フォント' };

/** 名前は 16 字まで（履歴の一覧で 1 行に収める）。空なら fallback */
export function lookHistoryLabel(what: LookWhat | undefined, name: unknown, fallback = ''): string {
  const w: LookWhat = what === 'color' || what === 'font' ? what : 'style';
  return `${NOUN[w]}を「${cleanText(name, 16) || cleanText(fallback, 16) || '別のスタイル'}」に変更`;
}

// 古いルームの「ふんいきを…」も、スタイルをまるごと替えたものとして読む
const KIND_RE = /^(スタイル|ふんいき|色|フォント)を「.*」に/;

/**
 * 履歴の説明から、何を替えたかを読む。どれにも当たらない（部分ごとの調整「タイトルの色を変更」など）は null。
 * 「スタイルをまるごと替えた」は 'style'。
 */
export function lookHistoryKind(label: unknown): LookWhat | null {
  if (typeof label !== 'string') return null;
  const m = KIND_RE.exec(label);
  if (!m) return null;
  return m[1] === '色' ? 'color' : m[1] === 'フォント' ? 'font' : 'style';
}
