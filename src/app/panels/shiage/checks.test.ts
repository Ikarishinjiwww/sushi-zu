import { describe, expect, it } from 'vitest';
import type { PosterMetrics } from '../../../contracts/poster.ts';
import { checksFor, checksLeft, defaultSnapshotName, evaluateChecks, overflowCm, quoteName, timeLabel } from './checks.ts';

const m = (p: Partial<PosterMetrics> = {}): PosterMetrics => ({ blocks: {}, splits: {}, overflowY: -40, tooNarrow: [], figureScale: 1, fit: { shrunk: 0, broken: 0 }, minBodyMm: 10.6, minTextMm: 9, fontsReady: true, ...p });
const byId = (rows: ReturnType<typeof evaluateChecks>) => Object.fromEntries(rows.map((r) => [r.id, r]));

describe('しあげのチェック', () => {
  it('ぜんぶよい', () => {
    const r = evaluateChecks({ metrics: m(), source: 'file', titleDecided: true });
    expect(r.map((x) => x.state)).toEqual(['ok', 'ok', 'ok', 'ok', 'ok']);
  });
  it('はみ出し（cm で）・行が分かれた・本文が小さい・ためし用の文字・題目が未定', () => {
    const r = byId(evaluateChecks({ metrics: m({ overflowY: 120, fit: { shrunk: 2, broken: 3 }, minBodyMm: 8.2 }), source: 'dummy', titleDecided: false }));
    expect(r.fits!.state).toBe('warn');
    expect(r.fits!.sub).toContain('3.2cm');
    expect(r.fits!.panel).toBe('narabe');
    expect(r.oneLine!.state).toBe('warn');
    expect(r.oneLine!.sub).toContain('3行が2行に分かれています');
    expect(r.bodySize!.state).toBe('warn');
    expect(r.bodySize!.sub).toContain('本文が8.2mm');
    expect(r.realText!.state).toBe('warn');
    expect(r.realText!.panel).toBe('lobby');
    expect(r.title!.state).toBe('warn');
    expect(r.title!.panel).toBe('daimoku');
  });
  it('行の題は「字が読める大きさ」。ok は本文といちばん小さい字の両方を言う', () => {
    const r = byId(evaluateChecks({ metrics: m({ minBodyMm: 10.58, minTextMm: 8.53 }), source: 'file', titleDecided: true }));
    expect(r.bodySize!.main).toBe('文字が読みやすいサイズ');
    expect(r.bodySize!.state).toBe('ok');
    expect(r.bodySize!.sub).toBe('本文10.6mm・いちばん小さい文字8.5mm。ポスターの前に立てば読めるサイズです');
  });
  it('直しの波で見つかったこと: 図のカードの中の字が 8.5mm でも「!」にしない（本文は 9mm、小さい字は 8mm で見る）', () => {
    expect(byId(evaluateChecks({ metrics: m({ minBodyMm: 10.58, minTextMm: 8.44, minTextAt: 'figure' }), source: 'file', titleDecided: true })).bodySize!.state).toBe('ok');
    expect(byId(evaluateChecks({ metrics: m({ minBodyMm: 9.0, minTextMm: 8.1 }), source: 'file', titleDecided: true })).bodySize!.state).toBe('ok');
  });
  it('小さい字が 8mm を割ると、どこの字かで直し方を言い分ける', () => {
    const fig = byId(evaluateChecks({ metrics: m({ minBodyMm: 10.6, minTextMm: 6.9, minTextAt: 'figure' }), source: 'file', titleDecided: true })).bodySize!;
    expect(fig.state).toBe('warn');
    expect(fig.sub).toBe('図の中の文字が6.9mmです。「レイアウト」で図の列を広げると大きくなります');
    const blk = byId(evaluateChecks({ metrics: m({ minBodyMm: 10.6, minTextMm: 7.7, minTextAt: 'block' }), source: 'file', titleDecided: true })).bodySize!;
    expect(blk.state).toBe('warn');
    expect(blk.sub).toContain('7.7mm');
    expect(blk.sub).toContain('「レイアウト」');
  });
  it('はみ出しの直し方: 道があれば〔紙におさめる〕、無ければ、ほかの道をえらぶ', () => {
    const a = byId(evaluateChecks({ metrics: m({ overflowY: 120 }), source: 'file', titleDecided: true, fitPlan: 'fits' })).fits!;
    expect(a.sub).toBe('はみ出しは3.2cmです。ポスターの左下の「自動調整」で直せます');
    const b = byId(evaluateChecks({ metrics: m({ overflowY: 120 }), source: 'file', titleDecided: true, fitPlan: 'options' })).fits!;
    expect(b.sub).toBe('はみ出しは3.2cmです。大きくしたブロックを小さくするか、用紙の向きを変えてください');
  });
  it('ちょうど 0 ははみ出していない・ちょうど 9mm はよい', () => {
    const r = byId(evaluateChecks({ metrics: m({ overflowY: 0, minBodyMm: 9 }), source: 'shared', titleDecided: true }));
    expect(r.fits!.state).toBe('ok');
    expect(r.bodySize!.state).toBe('ok');
  });
  it('9.0mm と出る値（34px = 8.996mm）は、よいとする。8.9mm はだめ（結合で見つかったこと）', () => {
    expect(byId(evaluateChecks({ metrics: m({ minBodyMm: 8.996 }), source: 'shared', titleDecided: true })).bodySize!.state).toBe('ok');
    expect(byId(evaluateChecks({ metrics: m({ minBodyMm: 8.99 }), source: 'shared', titleDecided: true })).bodySize!.state).toBe('ok');
    expect(byId(evaluateChecks({ metrics: m({ minBodyMm: 8.9 }), source: 'shared', titleDecided: true })).bodySize!.state).toBe('warn');
  });
  it('できていない行の見出しは、できていないことを言う（R の通しで「できているように読める」と言われた）', () => {
    const r = byId(evaluateChecks({ metrics: m({ overflowY: 120, fit: { shrunk: 0, broken: 1 }, minBodyMm: 8.2 }), source: 'dummy', titleDecided: false }));
    expect(r.fits!.miss).toBe('用紙からはみ出しています');
    expect(r.oneLine!.miss).toBe('改行が崩れている行があります');
    expect(r.bodySize!.miss).toBe('文字が小さすぎる所があります');
    expect(r.realText!.miss).toBe('サンプルの文章のままです');
    expect(r.realText!.sub).toBe('PDFを作る前に、本番の文章を読み込んでください');
    expect(r.title!.miss).toBe('タイトルが決まっていません');
  });
  it('測れていないあいだは「測っている」', () => {
    const r = byId(evaluateChecks({ metrics: null, source: 'file', titleDecided: true }));
    expect(r.fits!.state).toBe('wait');
    expect(r.bodySize!.state).toBe('wait');
    expect(r.realText!.state).toBe('ok');
  });
  it('cm', () => {
    expect(overflowCm(-10)).toBe(0);
    expect(overflowCm(378)).toBe(10);
  });
});

describe('のこす名前と時刻', () => {
  it('かぎかっこは 1 重まで（名前の中にあれば、外に付けない）', () => {
    expect(quoteName('みんなの案')).toBe('「みんなの案」');
    expect(quoteName('「イラスト」の終わり')).toBe('「イラスト」の終わり');
    expect(quoteName('タイトル「結論」')).toBe('タイトル「結論」');
  });
  it('「14時05分の案」', () => {
    expect(defaultSnapshotName(new Date(2026, 11, 21, 14, 5))).toBe('14時05分の案');
    expect(defaultSnapshotName(new Date(2026, 11, 21, 9, 30))).toBe('9時30分の案');
    expect(Array.from(defaultSnapshotName(new Date(2026, 11, 21, 23, 59))).length).toBeLessThanOrEqual(12);
  });
  it('今日は時刻だけ、ほかの日は日付つき', () => {
    const now = new Date(2026, 11, 21, 15, 0).getTime();
    expect(timeLabel(new Date(2026, 11, 21, 14, 5).getTime(), now)).toBe('14:05');
    expect(timeLabel(new Date(2026, 11, 20, 14, 5).getTime(), now)).toBe('12/20 14:05');
  });
});

describe('チェックの残りの件数（パネルの見出しと「いまやること」が同じ関数で数える）', () => {
  it('ホストは「本番の文章」も数える。メンバーには、その「!」を出さず、数えない', () => {
    const rows = evaluateChecks({ metrics: m(), source: 'dummy', titleDecided: false });
    expect(checksLeft(rows, true)).toBe(2);
    expect(checksLeft(rows, false)).toBe(1);
    expect(checksFor(rows, false).some((r) => r.id === 'realText')).toBe(false);
    expect(checksFor(rows, true).filter((r) => r.state === 'warn').length).toBe(checksLeft(rows, true));
  });
  it('本番の文章が表示されていれば、メンバーにも ✓ の行として出る', () => {
    const rows = evaluateChecks({ metrics: m(), source: 'file', titleDecided: true });
    expect(checksLeft(rows, true)).toBe(0);
    expect(checksLeft(rows, false)).toBe(0);
    expect(checksFor(rows, false).find((r) => r.id === 'realText')!.main).toBe('本番の文章が表示されている');
  });
  it('「!」が無く、測っている行があれば null（分からない）', () => {
    const rows = evaluateChecks({ metrics: null, source: 'file', titleDecided: true });
    expect(checksLeft(rows, true)).toBeNull();
    const warn = evaluateChecks({ metrics: null, source: 'file', titleDecided: false });
    expect(checksLeft(warn, false)).toBe(1);
  });
});
