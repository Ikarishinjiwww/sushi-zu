/**
 * しあげのチェック（純粋な処理）と、のこすときの名前。
 */
import { READABLE_MM } from '../../../contracts/poster.ts';
import type { PosterMetrics } from '../../../contracts/poster.ts';
import type { MissionId } from '../../../contracts/room.ts';
import type { PackSource } from '../../../contracts/store.ts';

export type CheckId = 'fits' | 'oneLine' | 'bodySize' | 'realText' | 'title';

export interface CheckRow {
  id: CheckId;
  /** ok = できている、warn = 直すとよい、wait = まだ測っている */
  state: 'ok' | 'warn' | 'wait';
  /** できたときの文（いつも同じ文で、✓ か ! が付く） */
  main: string;
  /** 直し方（1 行）。できていれば、そのことを短く */
  sub: string;
  /** 直すときに開くパネル */
  panel: MissionId;
  /** 開くボタンのことば */
  go: string;
}

export interface CheckInput {
  metrics: PosterMetrics | null;
  source: PackSource;
  /** 題目が決まっていて、いまのポスターにその題目が出ている */
  titleDecided: boolean;
  /**
   * はみ出しているとき、「ならべる」の〔紙におさめる〕で直せるか（'fits'）、ほかの道をえらぶか（'options'）。
   * まだ分からなければ省く（〔紙におさめる〕の言い方にする）
   */
  fitPlan?: 'fits' | 'options' | null;
}

/** 本文の下限（mm）。小さい字の下限は READABLE_MM.small */
export const MIN_BODY_MM = READABLE_MM.body;
export const MIN_TEXT_MM = READABLE_MM.small;
/** 測った値は px から換算して丸めるので、9mm ちょうど（34px = 8.996mm）でも 9.0 と出る。その幅だけ許す */
export const MIN_BODY_TOLERANCE_MM = 0.05;
const CM_PER_PX = 0.02646;

export function overflowCm(px: number): number {
  return Math.round(Math.max(0, px) * CM_PER_PX * 10) / 10;
}

const READ_TITLE = '字が読める大きさ';

/** 字が読める大きさの行。本文は 9mm、小さい字（行のならび・図の中）もふくめて 8mm で見る */
function readRow(m: PosterMetrics): CheckRow {
  const body = Number.isFinite(m.minBodyMm) ? m.minBodyMm : 0;
  const text = Number.isFinite(m.minTextMm) ? m.minTextMm : 0;
  const bodyOk = body <= 0 || body >= MIN_BODY_MM - MIN_BODY_TOLERANCE_MM;
  const textOk = text <= 0 || text >= MIN_TEXT_MM - MIN_BODY_TOLERANCE_MM;
  const row = { id: 'bodySize' as const, main: READ_TITLE, panel: 'narabe' as const, go: 'ならべるを開く' };
  const blockSub = (what: string, mm: number) => `${what}が ${mm.toFixed(1)}mm。1 行におさめるために縮んだ行がある。『ならべる』で、その列を広げるか、すき間をつめる`;
  if (!bodyOk) return { ...row, state: 'warn', sub: blockSub('本文', body) };
  if (!textOk) {
    return {
      ...row,
      state: 'warn',
      sub: m.minTextAt === 'figure' ? `図の中の字が ${text.toFixed(1)}mm。『ならべる』で図の列を広げると大きくなる` : blockSub('小さい字', text),
    };
  }
  const parts = [body > 0 ? `本文 ${body.toFixed(1)}mm` : '', text > 0 ? `いちばん小さい字 ${text.toFixed(1)}mm` : ''].filter(Boolean);
  return { ...row, state: 'ok', sub: `${parts.length ? `${parts.join('・')}。` : ''}前に立てば読める` };
}

export function evaluateChecks({ metrics, source, titleDecided, fitPlan }: CheckInput): CheckRow[] {
  const m = metrics;
  const rows: CheckRow[] = [];
  if (!m) {
    rows.push({ id: 'fits', state: 'wait', main: '紙におさまっている', sub: '測っている', panel: 'narabe', go: 'ならべる' });
    rows.push({ id: 'oneLine', state: 'wait', main: '1行に収まらない行がない', sub: '測っている', panel: 'funiki', go: 'ふんいき' });
    rows.push({ id: 'bodySize', state: 'wait', main: READ_TITLE, sub: '測っている', panel: 'narabe', go: 'ならべる' });
  } else {
    const over = m.overflowY > 0;
    rows.push({
      id: 'fits',
      state: over ? 'warn' : 'ok',
      main: '紙におさまっている',
      sub: over
        ? `${overflowCm(m.overflowY)}cm はみ出している。${fitPlan === 'options' ? '『ならべる』で、ほかの道をえらぶ' : '『ならべる』の〔紙におさめる〕で直せる'}`
        : 'はみ出しはない',
      panel: 'narabe',
      go: 'ならべるを開く',
    });
    const broken = Math.max(0, Math.round(m.fit?.broken ?? 0));
    rows.push({
      id: 'oneLine',
      state: broken > 0 ? 'warn' : 'ok',
      main: '1行に収まらない行がない',
      sub: broken > 0 ? `${broken} 行が 2 行に分かれている。文字の形を変えるか、文字を小さくする` : '決めたところで、きちんと改行されている',
      panel: 'funiki',
      go: 'ふんいきを開く',
    });
    rows.push(readRow(m));
  }
  rows.push({
    id: 'realText',
    state: source === 'dummy' ? 'warn' : 'ok',
    main: '本当の文字で見ている',
    sub: source === 'dummy' ? 'いまは、ためし用のことば。本当の文字を読みこむと、おさまり方が正しく分かる' : 'このパソコンでは、本当の文字が出ている',
    panel: 'lobby',
    go: '本当の文字を読みこむ',
  });
  rows.push({
    id: 'title',
    state: titleDecided ? 'ok' : 'warn',
    main: '題目が決まっている',
    sub: titleDecided ? '決めた題目がポスターに出ている' : 'まだ決まっていない。進行役が 3 つから決める',
    panel: 'daimoku',
    go: '題目を開く',
  });
  return rows;
}

/** のこすときの名前のはじめの値（「14時05分の案」） */
export function defaultSnapshotName(d: Date): string {
  const h = d.getHours();
  const m = String(d.getMinutes()).padStart(2, '0');
  return `${h}時${m}分の案`;
}

/** 時刻の見せ方（「14:05」）。今日でなければ「12/21 14:05」 */
export function timeLabel(at: number, now: number): string {
  const d = new Date(at);
  const n = new Date(now);
  const hm = `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
  const same = d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth() && d.getDate() === n.getDate();
  return same ? hm : `${d.getMonth() + 1}/${d.getDate()} ${hm}`;
}
