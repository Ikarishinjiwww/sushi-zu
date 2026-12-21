import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AUTOFIT_ORIENT_FALLBACK_MS, AUTOFIT_SETTLE_MS, createAutoFit, fitExtra, needsRefit } from './autofit.ts';

/** にせの舞台: 測りもの（はみ出し）・userMoved・はなれて見る・ドラッグ中 を外から変え、fit の回数と使った extra を記録する */
function stage() {
  const st = {
    over: 0 as number | null,
    userMoved: false,
    distance: false,
    busy: false,
    sheetH: 3179,
    fits: [] as number[],
  };
  const af = createAutoFit({
    auto: () => !st.userMoved && !st.distance,
    canOrient: () => !st.distance,
    busy: () => st.busy,
    want: () => (st.over === null ? null : fitExtra(st.over, st.sheetH)),
    fit: () => {
      // controller の fit と同じ: 向きの変わり目では古いはみ出しを使わない。userMoved をもどす
      const extra = af.stale || st.over === null ? 0 : fitExtra(st.over, st.sheetH);
      st.userMoved = false;
      af.fitted(extra);
      st.fits.push(extra);
    },
    setTimer: (fn, ms) => setTimeout(fn, ms),
    clearTimer: (t) => clearTimeout(t as ReturnType<typeof setTimeout>),
  });
  /** 測りものが来た */
  const measure = (over: number, fresh = true) => {
    st.over = over;
    af.metrics(fresh);
  };
  return { st, af, measure };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('fitExtra / needsRefit', () => {
  it('extra is over + 160, at most 40% of the sheet; none when it fits', () => {
    expect(fitExtra(0, 3179)).toBe(0);
    expect(fitExtra(-300, 3179)).toBe(0);
    expect(fitExtra(100, 3179)).toBe(260);
    expect(fitExtra(5000, 3179)).toBeCloseTo(3179 * 0.4);
    expect(fitExtra(Number.NaN, 3179)).toBe(0);
  });
  it('refit when it appears, disappears, or moves more than 40px', () => {
    expect(needsRefit(null, 0)).toBe(true);
    expect(needsRefit(0, 0)).toBe(false);
    expect(needsRefit(0, 200)).toBe(true);
    expect(needsRefit(260, 0)).toBe(true);
    expect(needsRefit(260, 290)).toBe(false);
    expect(needsRefit(260, 301)).toBe(true);
  });
});

describe('auto-fit follows the overflow while the person has not moved the view', () => {
  it('1. overflow disappears → one refit with no extra, after things settle', () => {
    const { st, af, measure } = stage();
    measure(600);
    st.fits.length = 0;
    af.fitted(fitExtra(600, st.sheetH)); // 最初の fit（controller がすぐする）
    measure(0);
    expect(st.fits).toEqual([]); // すぐには動かさない
    vi.advanceTimersByTime(AUTOFIT_SETTLE_MS);
    expect(st.fits).toEqual([0]);
    // 同じ測りものがまた来ても、もう動かさない
    measure(-20);
    vi.advanceTimersByTime(AUTOFIT_SETTLE_MS * 4);
    expect(st.fits).toEqual([0]);
  });

  it('2. overflow appears or changes by more than 40px → refit; small changes and quick blips do not move it', () => {
    const { st, af, measure } = stage();
    af.fitted(0);
    measure(20);
    vi.advanceTimersByTime(AUTOFIT_SETTLE_MS);
    expect(st.fits).toEqual([180]);
    measure(50); // 180 → 210: 40px 以内
    vi.advanceTimersByTime(AUTOFIT_SETTLE_MS);
    expect(st.fits).toEqual([180]);
    measure(400);
    vi.advanceTimersByTime(AUTOFIT_SETTLE_MS);
    expect(st.fits).toEqual([180, 560]);
    // 出て、落ち着く前に元にもどった: 動かさない
    measure(1200);
    vi.advanceTimersByTime(AUTOFIT_SETTLE_MS / 2);
    measure(400);
    vi.advanceTimersByTime(AUTOFIT_SETTLE_MS * 2);
    expect(st.fits).toEqual([180, 560]);
  });

  it('3. a burst of changes settles into one refit (no shaking)', () => {
    const { st, af, measure } = stage();
    af.fitted(0);
    for (let i = 1; i <= 10; i += 1) {
      measure(i * 100);
      vi.advanceTimersByTime(AUTOFIT_SETTLE_MS / 3);
    }
    expect(st.fits).toEqual([]);
    vi.advanceTimersByTime(AUTOFIT_SETTLE_MS);
    expect(st.fits).toEqual([1160]);
  });

  it('4. not during a drag; once released', () => {
    const { st, af, measure } = stage();
    af.fitted(0);
    st.busy = true;
    measure(500);
    vi.advanceTimersByTime(AUTOFIT_SETTLE_MS * 6);
    expect(st.fits).toEqual([]);
    st.busy = false;
    vi.advanceTimersByTime(AUTOFIT_SETTLE_MS);
    expect(st.fits).toEqual([660]);
  });

  it('5. orientation change: waits for the new orientation\'s metrics, never uses the old overflow', () => {
    const { st, af, measure } = stage();
    // たて: はみ出していて、それに合わせて収まっている
    measure(900);
    af.fitted(fitExtra(900, st.sheetH));
    // よこへ: 向きの変わり目。古い測りもの（たてのはみ出し 900）がまだ手元にある
    af.orientationChanged();
    expect(af.stale).toBe(true);
    measure(900, false); // 古い向きで測ったものが遅れて届く → 使わない
    expect(st.fits).toEqual([]);
    measure(-150, true); // 新しい向き（よこ）の測りもの: すぐ収める、はみ出しなし
    expect(st.fits).toEqual([0]);
    expect(af.stale).toBe(false);
    vi.advanceTimersByTime(AUTOFIT_ORIENT_FALLBACK_MS * 2);
    expect(st.fits).toEqual([0]);
  });

  it('5b. orientation change with no new metrics → fits after the fallback, without the old overflow', () => {
    const { st, af, measure } = stage();
    measure(900);
    af.fitted(fitExtra(900, st.sheetH));
    af.orientationChanged();
    vi.advanceTimersByTime(AUTOFIT_ORIENT_FALLBACK_MS);
    expect(st.fits).toEqual([0]);
    expect(af.stale).toBe(false);
  });

  it('6. after the person zooms or pans, nothing moves on its own; 〔見え方を合わせる〕 (fit) makes it automatic again', () => {
    const { st, af, measure } = stage();
    af.fitted(0);
    st.userMoved = true;
    measure(800);
    vi.advanceTimersByTime(AUTOFIT_SETTLE_MS * 4);
    expect(st.fits).toEqual([]);
    // ボタン → controller の fit（userMoved をもどす）
    st.userMoved = false;
    af.fitted(fitExtra(800, st.sheetH));
    measure(0);
    vi.advanceTimersByTime(AUTOFIT_SETTLE_MS);
    expect(st.fits).toEqual([0]);
  });

  it('7. viewing from a distance (3m) stays as it is', () => {
    const { st, af, measure } = stage();
    af.fitted(0);
    st.distance = true;
    measure(800);
    vi.advanceTimersByTime(AUTOFIT_SETTLE_MS * 4);
    af.orientationChanged();
    vi.advanceTimersByTime(AUTOFIT_ORIENT_FALLBACK_MS * 2);
    expect(st.fits).toEqual([]);
  });

  it('destroy stops a pending refit', () => {
    const { st, af, measure } = stage();
    af.fitted(0);
    measure(800);
    af.destroy();
    vi.advanceTimersByTime(AUTOFIT_SETTLE_MS * 4);
    expect(st.fits).toEqual([]);
  });
});
