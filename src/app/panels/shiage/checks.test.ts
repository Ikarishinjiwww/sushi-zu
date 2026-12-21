import { describe, expect, it } from 'vitest';
import type { PosterMetrics } from '../../../contracts/poster.ts';
import { defaultSnapshotName, evaluateChecks, overflowCm, timeLabel } from './checks.ts';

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
    expect(r.oneLine!.sub).toContain('3 行');
    expect(r.bodySize!.state).toBe('warn');
    expect(r.bodySize!.sub).toContain('本文が 8.2mm');
    expect(r.realText!.state).toBe('warn');
    expect(r.realText!.panel).toBe('lobby');
    expect(r.title!.state).toBe('warn');
    expect(r.title!.panel).toBe('daimoku');
  });
  it('行の題は「字が読める大きさ」。ok は本文といちばん小さい字の両方を言う', () => {
    const r = byId(evaluateChecks({ metrics: m({ minBodyMm: 10.58, minTextMm: 8.53 }), source: 'file', titleDecided: true }));
    expect(r.bodySize!.main).toBe('字が読める大きさ');
    expect(r.bodySize!.state).toBe('ok');
    expect(r.bodySize!.sub).toBe('本文 10.6mm・いちばん小さい字 8.5mm。前に立てば読める');
  });
  it('直しの波で見つかったこと: 図のカードの中の字が 8.5mm でも「!」にしない（本文は 9mm、小さい字は 8mm で見る）', () => {
    expect(byId(evaluateChecks({ metrics: m({ minBodyMm: 10.58, minTextMm: 8.44, minTextAt: 'figure' }), source: 'file', titleDecided: true })).bodySize!.state).toBe('ok');
    expect(byId(evaluateChecks({ metrics: m({ minBodyMm: 9.0, minTextMm: 8.1 }), source: 'file', titleDecided: true })).bodySize!.state).toBe('ok');
  });
  it('小さい字が 8mm を割ると、どこの字かで直し方を言い分ける', () => {
    const fig = byId(evaluateChecks({ metrics: m({ minBodyMm: 10.6, minTextMm: 6.9, minTextAt: 'figure' }), source: 'file', titleDecided: true })).bodySize!;
    expect(fig.state).toBe('warn');
    expect(fig.sub).toBe('図の中の字が 6.9mm。『ならべる』で図の列を広げると大きくなる');
    const blk = byId(evaluateChecks({ metrics: m({ minBodyMm: 10.6, minTextMm: 7.7, minTextAt: 'block' }), source: 'file', titleDecided: true })).bodySize!;
    expect(blk.state).toBe('warn');
    expect(blk.sub).toContain('7.7mm');
    expect(blk.sub).toContain('『ならべる』');
  });
  it('はみ出しの直し方: 道があれば〔紙におさめる〕、無ければ、ほかの道をえらぶ', () => {
    const a = byId(evaluateChecks({ metrics: m({ overflowY: 120 }), source: 'file', titleDecided: true, fitPlan: 'fits' })).fits!;
    expect(a.sub).toBe('3.2cm はみ出している。『ならべる』の〔紙におさめる〕で直せる');
    const b = byId(evaluateChecks({ metrics: m({ overflowY: 120 }), source: 'file', titleDecided: true, fitPlan: 'options' })).fits!;
    expect(b.sub).toBe('3.2cm はみ出している。『ならべる』で、ほかの道をえらぶ');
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
