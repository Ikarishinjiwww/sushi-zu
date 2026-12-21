/**
 * 自動で収めた見え方を、はみ出しに合わせて保つ係（DOM を持たない。舞台の controller がつなぐ）。
 *
 * 決めたふるまい:
 * - 自分で動かしていない（userMoved が false）あいだは、いつも「紙ぜんたい + いまのはみ出し」が見える。
 *   収めるのに使う「はみ出しのぶん」（extra）が前に収めたときから変わったら（消えた・出た・40px より大きく変わった）、収めなおす。
 * - ドラッグの途中は動かさない。離してから。続けて変わるときにがたがたしないよう、0.25 秒落ち着いてから 1 回。
 * - 向きが変わったときは、新しい向きの測りものが来てから収める（古い向きのはみ出しを使わない）。来なければ 0.8 秒で収める。
 * - 自分で拡大・移動したあと（userMoved）は動かさない（向きが変わったときだけは、今までどおり収めなおす）。
 *
 * なぜ: 前は「最初に測れたとき・大きさ・向き・下の道具」でしか収めなおさなかった。たて（はみ出す）→ よこ、で
 * 古いはみ出しのまま小さく収まり、はみ出しが消えても、そのあとずっとポスターが 25% 小さいままだった。
 */

/** はみ出しがこれより大きく変わったら収めなおす（px、ポスター座標） */
export const AUTOFIT_TOLERANCE = 40;
/** 測りものが落ち着くまで待つ長さ */
export const AUTOFIT_SETTLE_MS = 250;
/** 向きが変わったあと、新しい測りものが来なかったときに収めるまでの長さ */
export const AUTOFIT_ORIENT_FALLBACK_MS = 800;

/** 収めるときに、紙の下に足して見せる「はみ出しのぶん」（px、ポスター座標） */
export function fitExtra(overflowY: number, sheetH: number): number {
  const over = Number.isFinite(overflowY) ? Math.max(0, overflowY) : 0;
  return over > 0 ? Math.min(over + 160, sheetH * 0.4) : 0;
}

/** 前に収めたときの extra（null = まだ収めていない）から、収めなおすべきか */
export function needsRefit(applied: number | null, want: number): boolean {
  if (applied === null) return true;
  if (applied > 0 !== want > 0) return true;
  return Math.abs(want - applied) > AUTOFIT_TOLERANCE;
}

export interface AutoFitDeps {
  /** 自動で動かしてよいか（userMoved でない、はなれて見るでない） */
  auto(): boolean;
  /** 向きの変わり目で収めてよいか（はなれて見るでない。userMoved は問わない） */
  canOrient(): boolean;
  /** ドラッグ・つまみの途中か */
  busy(): boolean;
  /** いまの測りものから求めた extra。測りものが無ければ null */
  want(): number | null;
  /** 収める（controller の fit。中で fitted を呼ぶ） */
  fit(): void;
  setTimer(fn: () => void, ms: number): unknown;
  clearTimer(t: unknown): void;
}

export interface AutoFit {
  /** fit() が収めたときに、使った extra を知らせる */
  fitted(extra: number): void;
  /** 向きが変わった（いまの測りものは古い） */
  orientationChanged(): void;
  /** 向きが変わってから、新しい向きの測りものがまだ来ていない */
  readonly stale: boolean;
  /** 測りものが来た。fresh = いまの向きで測ったもの */
  metrics(fresh: boolean): void;
  destroy(): void;
}

export function createAutoFit(deps: AutoFitDeps): AutoFit {
  let applied: number | null = null;
  let stale = false;
  let timer: unknown = null;
  /** 待っているのが向きの変わり目のものか */
  let orientRun = false;

  const clear = () => {
    if (timer !== null) deps.clearTimer(timer);
    timer = null;
  };
  const schedule = (ms: number) => {
    clear();
    timer = deps.setTimer(run, ms);
  };
  function run() {
    timer = null;
    if (orientRun) {
      if (!deps.canOrient()) {
        orientRun = false;
        stale = false;
        return;
      }
      if (deps.busy()) {
        schedule(AUTOFIT_SETTLE_MS);
        return;
      }
      orientRun = false;
      // 収めるのは stale のまま（新しい測りものが来ていなければ、古いはみ出しを使わない）。収めてから外す
      deps.fit();
      stale = false;
      return;
    }
    if (!deps.auto()) return;
    const want = deps.want();
    if (want === null || !needsRefit(applied, want)) return;
    if (deps.busy()) {
      // 離してから（落ち着くまで見なおす）
      schedule(AUTOFIT_SETTLE_MS);
      return;
    }
    deps.fit();
  }

  return {
    fitted(extra: number) {
      applied = extra;
    },
    orientationChanged() {
      stale = true;
      orientRun = true;
      schedule(AUTOFIT_ORIENT_FALLBACK_MS);
    },
    get stale() {
      return stale;
    },
    metrics(fresh: boolean) {
      if (!fresh) return;
      if (orientRun) {
        // 新しい向きの最初の測りもの: 待たずに収める（向きを変えた直後の見え方は、早く正しくしたい）
        stale = false;
        clear();
        run();
        return;
      }
      stale = false;
      if (!deps.auto()) {
        clear();
        return;
      }
      const want = deps.want();
      if (want === null) return;
      if (!needsRefit(applied, want)) {
        // 落ち着く前に元にもどった（出て、すぐ消えた）: 動かさない
        clear();
        return;
      }
      schedule(AUTOFIT_SETTLE_MS);
    },
    destroy() {
      clear();
    },
  };
}
