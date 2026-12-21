/**
 * 高さ 640px 以下の画面（1280×600・1093×520 など。拡大率 125〜150% の Windows のノート PC）か。
 * パネルの主役のもの（ふんいきのカード・確かめの表）を、スクロールしなくても見えるようにつめるときに使う。
 */
import { useEffect, useState } from 'preact/hooks';

export const LOW_SCREEN = '(max-height: 640px)';

export function useLowScreen(): boolean {
  const q = typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(LOW_SCREEN) : null;
  const [low, setLow] = useState(() => !!q?.matches);
  useEffect(() => {
    if (!q) return;
    const on = () => setLow(q.matches);
    on();
    q.addEventListener?.('change', on);
    return () => q.removeEventListener?.('change', on);
  }, []);
  return low;
}
