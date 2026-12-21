/** 部品の中だけで使う小さな道具。副作用なし */

/** クラス名をつなぐ（偽のものは落とす） */
export function cx(...parts: (string | false | null | undefined | 0)[]): string {
  let out = '';
  for (const p of parts) if (p) out = out ? `${out} ${p}` : p;
  return out;
}

let idSeq = 0;
/** 部品ごとの id（aria の結びつけ用）。描くたびに変わらないよう、呼ぶ側で useMemo / useState に入れる */
export function nextId(prefix = 'ui'): string {
  idSeq += 1;
  return `${prefix}-${idSeq.toString(36)}`;
}

/** その要素のまわりで、動きを減らす設定になっているか（CSS の --ui-motion を読む。無ければ OS の設定） */
export function motionReduced(el?: Element | null): boolean {
  try {
    if (el && typeof getComputedStyle === 'function') {
      const v = getComputedStyle(el).getPropertyValue('--ui-motion').trim();
      if (v === '0') return true;
      if (v === '1') return false;
    }
    return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

export function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

/** 秒 → 「3:05」 */
export function formatClock(totalSec: number): string {
  const s = Math.max(0, Math.round(Math.abs(totalSec)));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${r.toString().padStart(2, '0')}`;
}
