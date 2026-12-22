/**
 * 最初の 1 回だけのヒント（案内の設計 4 章）。レモン色の小さな吹き出しが、押す場所のすぐ横に出る。
 * - 相手は target（data-guide の名前）か anchor（四角）。相手を隠さない側に置く（placement.ts）。
 * - 「×」と Esc で閉じる。何か操作したら消す、は画面の側が open を false にする。
 * - 相手が見えなくなったら（スクロールで外へ出た・消えた）、吹き出しも隠す。
 * - フォーカスを奪わない（読み上げには polite で伝える）。
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { Icon } from '../art/icons.tsx';
import { Portal, viewportBox } from '../primitives/overlay.tsx';
import { placePopover, type Box, type Placement, type Side } from '../primitives/placement.ts';
import { usePresence } from '../primitives/presence.ts';
import { cx } from '../util.ts';
import s from './guide.module.css';

export interface CoachTipProps {
  open: boolean;
  text: string;
  /** 指す相手の data-guide の名前（「apply-all」など）。anchor があれば、そちらが先 */
  target?: string;
  /** 指す相手の四角（画面の座標） */
  anchor?: Box | null;
  onClose: () => void;
  /** 置く側の好み（既定: 上・下・左・右） */
  prefer?: Side[];
  /** 幅（px）。既定 260 */
  width?: number;
  /** 矢印を出さない（決まった場所に出すとき。相手は光で結ぶ） */
  noArrow?: boolean;
  class?: string;
  'data-testid'?: string;
}

function targetBox(target: string | undefined): Box | null {
  if (!target || typeof document === 'undefined') return null;
  try {
    const list = document.querySelectorAll<HTMLElement>(`.ui-root [data-guide="${CSS.escape(target)}"]`);
    for (const el of Array.from(list)) {
      if (el.closest('.ui-poster-slot') && target !== 'poster') continue;
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < window.innerHeight) return { x: r.left, y: r.top, w: r.width, h: r.height };
    }
  } catch {
    /* 見つからないだけ */
  }
  return null;
}

const same = (a: Box | null, b: Box | null) => (!a || !b ? a === b : Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5 && Math.abs(a.w - b.w) < 0.5 && Math.abs(a.h - b.h) < 0.5);

export function CoachTip({ open, text, target, anchor, onClose, prefer = ['top', 'bottom', 'left', 'right'], width = 260, noArrow, class: cls, ...rest }: CoachTipProps) {
  const [box, setBox] = useState<Box | null>(() => anchor ?? null);
  // 相手の四角を、出ているあいだだけ追いかける（スクロール・大きさの変化）
  useEffect(() => {
    if (!open) return;
    if (anchor) {
      setBox(anchor);
      return;
    }
    let raf = 0;
    let last: Box | null = null;
    const tick = () => {
      const b = targetBox(target);
      if (!same(b, last)) {
        last = b;
        setBox(b);
      }
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, [open, target, anchor?.x, anchor?.y, anchor?.w, anchor?.h]);

  const show = open && !!box;
  const { mounted, state } = usePresence(show, 160);
  const panel = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<Placement | null>(null);
  const preferKey = prefer.join(',');
  const boxKey = box ? `${Math.round(box.x)},${Math.round(box.y)},${Math.round(box.w)},${Math.round(box.h)}` : '';

  useLayoutEffect(() => {
    const el = panel.current;
    if (!mounted || !el || !box) return;
    setPlace(placePopover(box, { w: el.offsetWidth, h: el.offsetHeight }, viewportBox(), { prefer, gap: 14, margin: 10 }));
  }, [mounted, boxKey, preferKey, text]);

  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close.current();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  if (!mounted) return null;
  const side = place?.side ?? 'top';
  return (
    <Portal>
      <div
        ref={panel}
        class={cx(s.tip, state === 'exit' && s.tipExit, !place && s.tipMeasuring, cls)}
        role="note"
        aria-live="polite"
        data-side={side}
        style={{ left: `${place?.x ?? -9999}px`, top: `${place?.y ?? 0}px`, width: `${Math.round(width)}px` }}
        data-testid={rest['data-testid'] ?? 'coach-tip'}
      >
        {place && place.arrow !== null && !noArrow && (
          <span class={s.tipArrow} aria-hidden="true" style={side === 'top' || side === 'bottom' ? { left: `${place.arrow}px` } : { top: `${place.arrow}px` }} />
        )}
        <p class={s.tipText}>{text}</p>
        <button type="button" class={s.tipClose} aria-label="ヒントを閉じる" onClick={() => close.current()}>
          <Icon name="close" size={16} stroke={2.6} />
        </button>
      </div>
    </Portal>
  );
}
