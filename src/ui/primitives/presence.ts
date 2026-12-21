import { useEffect, useRef, useState } from 'preact/hooks';
import { getLayer } from '../layer.ts';
import { motionReduced } from '../util.ts';

/**
 * 開く・閉じるの間、しばらく描いておく（閉じる動きを見せるため）。
 * state: 'enter' = 出ている / 'exit' = 消えていくところ
 */
export function usePresence(open: boolean, exitMs: number): { mounted: boolean; state: 'enter' | 'exit' } {
  const [mounted, setMounted] = useState(open);
  const [state, setState] = useState<'enter' | 'exit'>(open ? 'enter' : 'exit');
  useEffect(() => {
    if (open) {
      setMounted(true);
      setState('enter');
      return;
    }
    setState('exit');
    const ms = motionReduced(getLayer()) ? 0 : exitMs;
    const t = setTimeout(() => setMounted(false), ms);
    return () => clearTimeout(t);
  }, [open, exitMs]);
  return { mounted: mounted || open, state: open ? 'enter' : state };
}

const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

/** モーダルの中でフォーカスを回す。開いたときに中へ、閉じたら元へ戻す */
export function useFocusTrap(active: boolean, root: { current: HTMLElement | null }, onEscape?: () => void) {
  const back = useRef<HTMLElement | null>(null);
  const esc = useRef(onEscape);
  esc.current = onEscape;
  useEffect(() => {
    if (!active) return;
    back.current = (document.activeElement as HTMLElement) ?? null;
    const el = root.current;
    const first = el?.querySelector<HTMLElement>('[data-autofocus]') ?? el;
    // 描いた直後にフォーカス（アニメーション中でもよい）
    const t = setTimeout(() => first?.focus({ preventScroll: true }), 0);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        esc.current?.();
        return;
      }
      if (e.key !== 'Tab' || !el) return;
      const list = Array.from(el.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((n) => n.offsetParent !== null || n === document.activeElement);
      if (!list.length) {
        e.preventDefault();
        return;
      }
      const a = list[0]!;
      const z = list[list.length - 1]!;
      if (e.shiftKey && (document.activeElement === a || document.activeElement === el)) {
        e.preventDefault();
        z.focus();
      } else if (!e.shiftKey && document.activeElement === z) {
        e.preventDefault();
        a.focus();
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => {
      clearTimeout(t);
      document.removeEventListener('keydown', onKey, true);
      const b = back.current;
      if (b && b.isConnected && typeof b.focus === 'function') b.focus({ preventScroll: true });
    };
  }, [active]);
}
