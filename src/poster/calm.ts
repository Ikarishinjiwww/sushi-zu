/**
 * 舞台を手で動かしているあいだは、画面の外の重い仕事（収まるかの測り・小さい絵づくり: probe.ts）を待たせる。
 * 同じ 1 本の処理の列で走るので、重なると 100〜260ms 止まって、拡大・移動が指からおくれる（12/22 にルームで測った）。
 */
/** つまむ・離すをくり返す合間（1 秒ほど）に始めて、次の動きに食いこまないように、長めに待つ */
const QUIET_MS = 1200;
/** これより長くは待たせない（手を動かしつづけていても、結果は出す） */
const MAX_WAIT_MS = 8000;

let busyUntil = 0;
const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/** いま手で動かしている（動いているコマごとに呼ぶ） */
export function markBusy(): void {
  busyUntil = now() + QUIET_MS;
}

/** 手が止まるまで待つ */
export async function whenCalm(): Promise<void> {
  const limit = now() + MAX_WAIT_MS;
  while (now() < busyUntil && now() < limit) await new Promise((r) => setTimeout(r, Math.max(16, busyUntil - now())));
}
