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

const ORDER: LookWhat[] = ['style', 'color', 'font'];
// 重ねてプレビューして 1 回で反映したときの文（「スタイル・色・フォントを変更（ゆうやけ／ミント色／スタンダード）」）
/** 部分だけ変えた言い方（「見出しの色を変更」「本文のフォントと文字サイズを変更」）。lookHistoryKind では null（＝部分の調整） */
export const PART_CHANGE_RE = /^[^「」]{1,12}の(?:色|フォント|文字サイズ|形|かたち)(?:と(?:色|フォント|文字サイズ|形|かたち))*を変更$/;
/** 〔シャッフル〕で 3 つとも替えたとき（「シャッフル（ゆうやけ／ミント色／モダン）」） */
const SHUFFLE_RE = /^シャッフル（[^（）]{1,60}）$/;
const COMBO_RE = /^((?:スタイル|色|フォント)(?:・(?:スタイル|色|フォント))+)を変更（.*）$/;

/**
 * スタイル・色・フォントのうち 2 つ以上を、重ねてプレビューして 1 回で反映したときの説明。
 * 1 つだけなら lookHistoryLabel と同じ文。名前は 1 つ 12 字まで。
 */
export function lookComboLabel(parts: readonly { what: LookWhat; name: unknown }[], fallback = ''): string {
  const by = new Map<LookWhat, string>();
  for (const p of parts ?? []) {
    if (!p || !ORDER.includes(p.what)) continue;
    by.set(p.what, cleanText(p.name, 12) || (p.what === 'style' ? cleanText(fallback, 12) : '') || '別の案');
  }
  const ws = ORDER.filter((w) => by.has(w));
  if (ws.length === 0) return lookHistoryLabel('style', '', fallback);
  if (ws.length === 1) return lookHistoryLabel(ws[0], by.get(ws[0]), fallback);
  return `${ws.map((w) => NOUN[w]).join('・')}を変更（${ws.map((w) => by.get(w)).join('／')}）`;
}

/** 名前は 16 字まで（履歴の一覧で 1 行に収める）。空なら fallback。lookComboLabel で作った文を名前に渡すと、その文のまま */
export function lookHistoryLabel(what: LookWhat | undefined, name: unknown, fallback = ''): string {
  if (typeof name === 'string' && (COMBO_RE.test(name) || SHUFFLE_RE.test(name))) return cleanText(name, 80);
  // スタイルの「ここだけ変える」: 変えた部分と中身で言う（「見出しの色を変更」）。「スタイルを「プレーン＋」に変更」にしない
  if (typeof name === 'string' && PART_CHANGE_RE.test(name.trim())) return cleanText(name, 40);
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
  const ks = lookHistoryKinds(label);
  if (ks.length > 1) return ks.includes('style') ? 'style' : ks[0];
  return singleKind(label);
}

function singleKind(label: string): LookWhat | null {
  const m = KIND_RE.exec(label);
  if (!m) return null;
  return m[1] === '色' ? 'color' : m[1] === 'フォント' ? 'font' : 'style';
}

/** 履歴の説明から、替えたものを全部読む（重ねて反映したものは 2 つ以上）。どれにも当たらなければ空 */
export function lookHistoryKinds(label: unknown): LookWhat[] {
  if (typeof label !== 'string') return [];
  // 履歴は 40 字で切れるので、頭だけで見る
  if (label.startsWith('シャッフル（')) return [...ORDER];
  const c = COMBO_RE.exec(label);
  if (c) {
    const names = c[1].split('・');
    return ORDER.filter((w) => names.includes(NOUN[w]));
  }
  const k = singleKind(label);
  return k ? [k] : [];
}
