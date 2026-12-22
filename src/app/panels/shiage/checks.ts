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
  /** できたときの文（✓ の一覧に出す。できていないときも、この行の名前として使う） */
  main: string;
  /**
   * できていないときの見出し（「!」の行に出す）。できていないことを言う文にする
   * （「本番の文章が表示されている」に「!」を付けても、できているように読めてしまうため）
   */
  miss: string;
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

const READ_TITLE = '文字が読みやすいサイズ';

/** できていないときの見出し */
export const MISS: Record<CheckId, string> = {
  fits: '用紙からはみ出しています',
  oneLine: '改行が崩れている行があります',
  bodySize: '文字が小さすぎる所があります',
  realText: 'サンプルの文章のままです',
  title: 'タイトルが決まっていません',
};

/** 字が読める大きさの行。本文は 9mm、小さい字（行のならび・図の中）もふくめて 8mm で見る */
function readRow(m: PosterMetrics): CheckRow {
  const body = Number.isFinite(m.minBodyMm) ? m.minBodyMm : 0;
  const text = Number.isFinite(m.minTextMm) ? m.minTextMm : 0;
  const bodyOk = body <= 0 || body >= MIN_BODY_MM - MIN_BODY_TOLERANCE_MM;
  const textOk = text <= 0 || text >= MIN_TEXT_MM - MIN_BODY_TOLERANCE_MM;
  const row = { id: 'bodySize' as const, main: READ_TITLE, miss: MISS.bodySize, panel: 'narabe' as const, go: 'レイアウトを開く' };
  const blockSub = (what: string, mm: number) => `${what}が${mm.toFixed(1)}mmまで縮んでいる行があります（1行に収めるため）。「レイアウト」で列を広げるか、余白を小さくしてください`;
  if (!bodyOk) return { ...row, state: 'warn', sub: blockSub('本文', body) };
  if (!textOk) {
    return {
      ...row,
      state: 'warn',
      sub: m.minTextAt === 'figure' ? `図の中の文字が${text.toFixed(1)}mmです。「レイアウト」で図の列を広げると大きくなります` : blockSub('小さい文字', text),
    };
  }
  const parts = [body > 0 ? `本文${body.toFixed(1)}mm` : '', text > 0 ? `いちばん小さい文字${text.toFixed(1)}mm` : ''].filter(Boolean);
  return { ...row, state: 'ok', sub: `${parts.length ? `${parts.join('・')}。` : ''}ポスターの前に立てば読めるサイズです` };
}

export function evaluateChecks({ metrics, source, titleDecided, fitPlan }: CheckInput): CheckRow[] {
  const m = metrics;
  const rows: CheckRow[] = [];
  if (!m) {
    rows.push({ id: 'fits', state: 'wait', main: '用紙に収まっている', miss: MISS.fits, sub: '確認中…', panel: 'narabe', go: 'レイアウトを開く' });
    rows.push({ id: 'oneLine', state: 'wait', main: '改行が崩れていない', miss: MISS.oneLine, sub: '確認中…', panel: 'funiki', go: 'スタイルを開く' });
    rows.push({ id: 'bodySize', state: 'wait', main: READ_TITLE, miss: MISS.bodySize, sub: '確認中…', panel: 'narabe', go: 'レイアウトを開く' });
  } else {
    const over = m.overflowY > 0;
    rows.push({
      id: 'fits',
      state: over ? 'warn' : 'ok',
      main: '用紙に収まっている',
      miss: MISS.fits,
      sub: over
        ? `はみ出しは${overflowCm(m.overflowY)}cmです。${fitPlan === 'options' ? '「レイアウト」でほかの方法を選んでください' : '「レイアウト」の「はみ出しを自動調整」で直せます'}`
        : 'はみ出しはありません',
      panel: 'narabe',
      go: 'レイアウトを開く',
    });
    const broken = Math.max(0, Math.round(m.fit?.broken ?? 0));
    rows.push({
      id: 'oneLine',
      state: broken > 0 ? 'warn' : 'ok',
      main: '改行が崩れていない',
      miss: MISS.oneLine,
      sub: broken > 0 ? `${broken}行が2行に分かれています。フォントを変えるか、文字サイズを小さくしてください` : 'すべての行が決めた位置で改行されています',
      panel: 'funiki',
      go: 'スタイルを開く',
    });
    rows.push(readRow(m));
  }
  rows.push({
    id: 'realText',
    state: source === 'dummy' ? 'warn' : 'ok',
    main: '本番の文章が表示されている',
    miss: MISS.realText,
    // 集合のパネル・PDFの前の確認と同じ言い方（サンプルのままでもデザインは決められる。PDFの前までに読み込む）
    sub: source === 'dummy' ? 'PDFを作る前に、本番の文章を読み込んでください' : 'このパソコンでは本番の文章が表示されています',
    panel: 'lobby',
    go: '本番の文章を読み込む',
  });
  rows.push({
    id: 'title',
    state: titleDecided ? 'ok' : 'warn',
    main: 'タイトルが決まっている',
    miss: MISS.title,
    sub: titleDecided ? '決めたタイトルがポスターに表示されています' : 'ホストが「タイトル」のステップで、3つの案から決めます',
    panel: 'daimoku',
    go: 'タイトルを開く',
  });
  return rows;
}

/**
 * その人の画面の「チェック」に出す行。本番の文章を読み込めるのはホストだけなので、
 * メンバーには、直せない「本番の文章」の「!」を出さない（できているときの ✓ は出す）。
 */
export function checksFor(rows: readonly CheckRow[], isHost: boolean): CheckRow[] {
  return isHost ? [...rows] : rows.filter((r) => !(r.id === 'realText' && r.state === 'warn'));
}

/**
 * 「チェック」の残りの件数。パネルの見出し「あとN件」と「いまやること」の「あとN件」は、この 1 つの関数で数える
 * （2 か所で数え方がちがうと、見る人には不具合に見える）。
 * = その人の画面に「!」で出ている件数。「!」が 0 件で、まだ測っている行があれば null（分からない）。全部通れば 0。
 * ホストは「本番の文章」も数える（サンプルの文章のまま PDF を作るのを防ぐ）。
 */
export function checksLeft(rows: readonly CheckRow[], isHost: boolean): number | null {
  const mine = checksFor(rows, isHost);
  const warn = mine.filter((r) => r.state === 'warn').length;
  if (warn > 0) return warn;
  return mine.some((r) => r.state === 'wait') ? null : 0;
}

/**
 * 名前を文の中で引くときのかぎかっこ。名前の中にもうかぎかっこがあれば（「タイトル「結論」」「「イラスト」の終わり」）、
 * 外側には付けない（かぎかっこの入れ子は読みにくい。1 重まで）
 */
export function quoteName(name: string): string {
  return /[「」]/.test(name) ? name : `「${name}」`;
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
