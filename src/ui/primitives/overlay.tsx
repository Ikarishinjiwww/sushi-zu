import type { ComponentChildren } from 'preact';
import { createPortal } from 'preact/compat';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { SushiAvatar } from '../../contracts/room.ts';
import { Icon, type IconName } from '../art/icons.tsx';
import { getLayer } from '../layer.ts';
import { cx, nextId } from '../util.ts';
import { Avatar } from './avatar.tsx';
import { placePopover, type Box, type Placement, type Side } from './placement.ts';
import { pushLayer, useFocusTrap, usePresence } from './presence.ts';
import s from './overlay.module.css';

export function Portal({ children }: { children: ComponentChildren }) {
  const host = getLayer();
  if (!host) return null;
  return createPortal(children as preact.VNode, host);
}

export function viewportBox(): Box {
  const vv = typeof window !== 'undefined' ? window.visualViewport : null;
  if (vv) return { x: 0, y: 0, w: vv.width, h: vv.height };
  return { x: 0, y: 0, w: typeof window !== 'undefined' ? window.innerWidth : 1280, h: typeof window !== 'undefined' ? window.innerHeight : 720 };
}

// ───────── Popover ─────────

export interface PopoverProps {
  open: boolean;
  /** 指している相手の四角（画面の座標。getBoundingClientRect の値） */
  anchor: Box | null;
  onClose?: () => void;
  /** 読み上げる名前 */
  label: string;
  children: ComponentChildren;
  prefer?: Side[];
  /** 収める範囲（既定は画面全体） */
  bounds?: Box;
  /** 幅（px）。無ければ中身に合わせる */
  width?: number;
  /** 外を押したら閉じる（既定 true） */
  closeOnOutside?: boolean;
  /** 外を押しても閉じない相手（ポスターの部分をタップし直すときなど） */
  keepOpenOn?: (target: Element) => boolean;
  /** 開いたら中にフォーカスを移す（キーボードで開いたとき） */
  autoFocus?: boolean;
  class?: string;
  'data-testid'?: string;
}

/**
 * 相手のすぐ横に出る小さな窓。画面のふちでは反対側へ回り、矢印は相手を指しつづける。
 * 開いたまま相手が変わると、すべるように移る。
 */
export function Popover({ open, anchor, onClose, label, children, prefer, bounds, width, closeOnOutside = true, keepOpenOn, autoFocus, class: cls, ...rest }: PopoverProps) {
  const { mounted, state } = usePresence(open && !!anchor, 180);
  const panel = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<Placement | null>(null);
  const [glide, setGlide] = useState(false);
  const lastAnchor = useRef<Box | null>(anchor);
  if (anchor) lastAnchor.current = anchor;
  const preferKey = prefer?.join(',');
  const boundsKey = bounds ? `${bounds.x},${bounds.y},${bounds.w},${bounds.h}` : '';
  const anchorKey = anchor ? `${anchor.x},${anchor.y},${anchor.w},${anchor.h}` : '';

  useLayoutEffect(() => {
    if (!mounted) {
      setPlace(null);
      setGlide(false);
      return;
    }
    const el = panel.current;
    const a = lastAnchor.current;
    if (!el || !a) return;
    const compute = () => {
      const size = { w: el.offsetWidth, h: el.offsetHeight };
      setPlace(placePopover(a, size, bounds ?? viewportBox(), { prefer }));
    };
    compute();
    // 最初の 1 回のあとは、すべって移る
    const t = requestAnimationFrame(() => setGlide(true));
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(compute) : null;
    ro?.observe(el);
    window.addEventListener('resize', compute);
    return () => {
      cancelAnimationFrame(t);
      ro?.disconnect();
      window.removeEventListener('resize', compute);
    };
  }, [mounted, anchorKey, boundsKey, preferKey]);

  // Esc と、外を押したとき
  const close = useRef(onClose);
  close.current = onClose;
  const keep = useRef(keepOpenOn);
  keep.current = keepOpenOn;
  useEffect(() => {
    if (!open) return;
    const layer = close.current ? pushLayer(false) : null;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.isComposing) close.current?.();
    };
    const onDown = (e: PointerEvent) => {
      if (!closeOnOutside) return;
      const t = e.target as Element | null;
      if (!t || panel.current?.contains(t)) return;
      if (keep.current?.(t)) return;
      close.current?.();
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onDown, true);
    return () => {
      layer?.off();
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onDown, true);
    };
  }, [open, closeOnOutside]);

  // 開いたらフォーカス、閉じたら元へ
  const back = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (!open || !autoFocus) return;
    back.current = document.activeElement as HTMLElement | null;
    const t = setTimeout(() => (panel.current?.querySelector<HTMLElement>('[data-autofocus]') ?? panel.current)?.focus({ preventScroll: true }), 0);
    return () => {
      clearTimeout(t);
      const b = back.current;
      if (b && b.isConnected && panel.current?.contains(document.activeElement)) b.focus({ preventScroll: true });
    };
  }, [open, autoFocus]);

  if (!mounted) return null;
  const side = place?.side ?? 'right';
  const origin =
    place && place.arrow !== null
      ? side === 'right'
        ? `0 ${place.arrow}px`
        : side === 'left'
          ? `100% ${place.arrow}px`
          : side === 'bottom'
            ? `${place.arrow}px 0`
            : `${place.arrow}px 100%`
      : '50% 50%';
  return (
    <Portal>
      <div
        class={cx(s.popWrap, glide && s.popWrapGlide)}
        style={{ transform: place ? `translate3d(${place.x}px, ${place.y}px, 0)` : 'translate3d(-9999px, 0, 0)' }}
        data-ui-popover=""
        data-side={side}
      >
        <div
          ref={panel}
          role="dialog"
          aria-label={label}
          tabIndex={-1}
          class={cx(s.pop, !place && s.popHidden, state === 'exit' && s.popExit, cls)}
          style={{ width: width ? `${width}px` : undefined, '--origin': origin }}
          {...rest}
        >
          {place && place.arrow !== null && (
            <span
              class={s.arrow}
              data-side={side}
              style={side === 'left' || side === 'right' ? { top: `${place.arrow}px` } : { left: `${place.arrow}px` }}
              aria-hidden="true"
            />
          )}
          <div class={s.popBody}>{children}</div>
        </div>
      </div>
    </Portal>
  );
}

// ───────── Tooltip ─────────

export interface TooltipProps {
  text: string;
  children: ComponentChildren;
  prefer?: Side[];
  /** 出るまでの時間（ms） */
  delay?: number;
}

/** ことばのヒント。ポインターを置くか、キーボードでフォーカスすると出る */
export function Tooltip({ text, children, prefer = ['bottom', 'top', 'right', 'left'], delay = 450 }: TooltipProps) {
  const host = useRef<HTMLSpanElement>(null);
  const tip = useRef<HTMLDivElement>(null);
  const [show, setShow] = useState(false);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const id = useMemo(() => nextId('tip'), []);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const target = host.current?.querySelector<HTMLElement>('button,a,input,[tabindex]');
    if (target) target.setAttribute('aria-describedby', id);
    return () => target?.removeAttribute('aria-describedby');
  }, [id]);

  useLayoutEffect(() => {
    if (!show || !host.current || !tip.current) return;
    const r = host.current.getBoundingClientRect();
    const p = placePopover({ x: r.left, y: r.top, w: r.width, h: r.height }, { w: tip.current.offsetWidth, h: tip.current.offsetHeight }, viewportBox(), {
      prefer,
      gap: 8,
      margin: 8,
    });
    setPos({ x: p.x, y: p.y });
  }, [show, text]);

  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);

  const open = (now: boolean) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setShow(true), now ? 0 : delay);
  };
  const hide = () => {
    if (timer.current) clearTimeout(timer.current);
    setShow(false);
    setPos(null);
  };

  return (
    <span
      ref={host}
      class={s.tipHost}
      onPointerEnter={(e) => e.pointerType === 'mouse' && open(false)}
      onPointerLeave={hide}
      onPointerDown={hide}
      onFocusIn={(e) => {
        const t = e.target as HTMLElement;
        if (t.matches?.(':focus-visible')) open(true);
      }}
      onFocusOut={hide}
      onKeyDown={(e) => e.key === 'Escape' && hide()}
    >
      {children}
      {show && (
        <Portal>
          <div ref={tip} id={id} role="tooltip" class={s.tip} style={{ transform: pos ? `translate(${pos.x}px, ${pos.y}px)` : 'translate(-9999px,0)' }}>
            {text}
          </div>
        </Portal>
      )}
    </span>
  );
}

// ───────── Dialog ─────────

export interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  text?: ComponentChildren;
  children?: ComponentChildren;
  /** 下のボタン（右寄せ） */
  actions?: ComponentChildren;
  /** 外を押しても閉じない（大事な確かめのとき） */
  modal?: boolean;
  class?: string;
}

export function Dialog({ open, onClose, title, text, children, actions, modal, class: cls }: DialogProps) {
  const { mounted, state } = usePresence(open, 200);
  const box = useRef<HTMLDivElement>(null);
  const id = useMemo(() => nextId('dlg'), []);
  useFocusTrap(open, box, onClose);
  if (!mounted) return null;
  return (
    <Portal>
      <div class={cx(s.scrim, state === 'exit' && s.scrimExit)} onClick={() => !modal && onClose()} />
      <div class={s.dialogPlace}>
        <div ref={box} role="dialog" aria-modal="true" aria-labelledby={id} tabIndex={-1} class={cx(s.dialog, state === 'exit' && s.dialogExit, cls)}>
          <h2 id={id} class={s.dialogTitle}>
            {title}
          </h2>
          {text && <p class={s.dialogText}>{text}</p>}
          {children && <div class={s.dialogBody}>{children}</div>}
          {actions && <div class={s.dialogActions}>{actions}</div>}
        </div>
      </div>
    </Portal>
  );
}

// ───────── Sheet（右の引き出し） ─────────

export interface SheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  /** 見出しの左に置くもの（記号など） */
  lead?: ComponentChildren;
  children: ComponentChildren;
  /** 下に固定するもの */
  foot?: ComponentChildren;
  /** 幅（px）。既定 400。画面より広くはしない */
  width?: number;
  class?: string;
  'data-testid'?: string;
}

export function Sheet({ open, onClose, title, lead, children, foot, width, class: cls, ...rest }: SheetProps) {
  const { mounted, state } = usePresence(open, 220);
  const box = useRef<HTMLDivElement>(null);
  const id = useMemo(() => nextId('sheet'), []);
  useFocusTrap(open, box, onClose);
  if (!mounted) return null;
  return (
    <Portal>
      <div class={cx(s.scrim, state === 'exit' && s.scrimExit)} onClick={onClose} />
      <div ref={box} role="dialog" aria-modal="true" aria-labelledby={id} tabIndex={-1} class={cx(s.sheet, state === 'exit' && s.sheetExit, cls)} style={width && width > 0 ? { width: `min(${Math.round(width)}px, 100vw)` } : undefined} {...rest}>
        <div class={s.sheetHead}>
          {lead}
          <h2 id={id} class={s.sheetTitle}>
            {title}
          </h2>
          <button type="button" class={s.toastClose} aria-label="閉じる" onClick={onClose}>
            <Icon name="close" size={20} />
          </button>
        </div>
        <div class={s.sheetBody}>{children}</div>
        {foot && <div class={s.sheetFoot}>{foot}</div>}
      </div>
    </Portal>
  );
}

// ───────── Toast ─────────

export interface ToastItem {
  id: string;
  text: string;
  /** だれがしたか（すしが出る） */
  who?: { kind: SushiAvatar; name?: string };
  action?: { label: string; onClick: () => void; icon?: IconName };
  tone?: 'plain' | 'ok' | 'warn';
  /** 消えるまでの時間（ms）。0 なら消えない。既定 6000（action があれば 9000） */
  duration?: number;
}

function ToastView({ t, onDismiss, dock }: { t: ToastItem; onDismiss: (id: string) => void; dock?: boolean }) {
  const [leaving, setLeaving] = useState(false);
  const paused = useRef(false);
  const idRef = useRef(t.id);
  idRef.current = t.id;
  // 席の中で入れかわったか（入れかわりは、位置を動かさず、文だけやわらかく切りかえる）
  const firstId = useRef(t.id);
  const swapped = t.id !== firstId.current;
  const dismiss = () => {
    if (leaving) return;
    setLeaving(true);
    const id = idRef.current;
    setTimeout(() => onDismiss(id), 180);
  };
  useEffect(() => {
    setLeaving(false);
    const ms = t.duration ?? (t.action ? 9000 : 6000);
    if (!ms) return;
    let left = ms;
    let last = Date.now();
    const iv = setInterval(() => {
      const now = Date.now();
      if (!paused.current) left -= now - last;
      last = now;
      if (left <= 0) {
        clearInterval(iv);
        dismiss();
      }
    }, 200);
    return () => clearInterval(iv);
    // 同じ知らせの文が入れかわったら（同じ人が続けて変えた）、時間を数えなおす
  }, [t.id, t.text, t.duration]);
  return (
    <div
      class={cx(s.toast, dock && s.toastDock, !t.who && s.toastNoWho, t.tone === 'ok' && s.toastOk, t.tone === 'warn' && s.toastWarn, leaving && s.toastExit)}
      role="status"
      data-toast-tone={t.tone ?? 'plain'}
      onPointerEnter={() => (paused.current = true)}
      onPointerLeave={() => (paused.current = false)}
      onFocusIn={() => (paused.current = true)}
      onFocusOut={() => (paused.current = false)}
    >
      <span class={cx(s.toastBody, swapped && s.toastSwap)} key={t.id}>
        {t.who && (
          <span class={s.toastWho}>
            <Avatar kind={t.who.kind} name={t.who.name} size={dock ? 32 : 36} />
          </span>
        )}
        <span class={s.toastText}>{t.text}</span>
        {t.action && (
          <button
            type="button"
            class={s.toastAction}
            onClick={() => {
              t.action!.onClick();
              dismiss();
            }}
          >
            {t.action.icon && <Icon name={t.action.icon} size={18} />}
            {t.action.label}
          </button>
        )}
      </span>
      <button type="button" class={s.toastClose} aria-label="閉じる" onClick={dismiss}>
        <Icon name="close" size={18} />
      </button>
    </div>
  );
}

export interface ToastStackProps {
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
  /**
   * stage = 親（舞台）の下のまんなか / screen = 画面の下のまんなか /
   * top = 親の流れの中（Stage の top に入れる。新しいものが上） /
   * dock = 舞台の左下（Stage の notices に入れる）。席は 2 つ: ふつうの知らせ（下）と、気をつける知らせ（その上）。
   *   同じ席に新しいものが来たら入れかわる（積まない。位置は動かさない）
   */
  placement?: 'stage' | 'screen' | 'top' | 'dock';
  /** 見せる数の上限（既定 TOAST_SHOW）。新しいものから */
  max?: number;
  class?: string;
}

/** 一度に見せるお知らせの数 */
export const TOAST_SHOW = 2;

/** お知らせ（「まぐろ が のれん を当てた」）。新しいものが紙に近い側（下に出すときは下、上に出すときは上） */
export function ToastStack({ toasts, onDismiss, placement = 'stage', max = TOAST_SHOW, class: cls }: ToastStackProps) {
  const n = Math.max(0, Math.min(TOAST_SHOW, Math.floor(max)));
  if (placement === 'dock') {
    // 席ごとに 1 つ。気をつける知らせが上、ふつうの知らせが下（道具の列の高さ）。数が足りなければ新しいほうから
    const shown = toasts.slice(-n);
    const warn = shown.filter((t) => t.tone === 'warn').slice(-1);
    const plain = shown.filter((t) => t.tone !== 'warn').slice(-1);
    return (
      <div class={cx(s.toasts, s.toastsDock, cls)} aria-live="polite" data-testid="toasts" data-placement="dock">
        {warn.map((t) => (
          <ToastView key="warn" t={t} onDismiss={onDismiss} dock />
        ))}
        {plain.map((t) => (
          <ToastView key="info" t={t} onDismiss={onDismiss} dock />
        ))}
      </div>
    );
  }
  const shown = toasts.slice(-n);
  return (
    <div class={cx(s.toasts, placement === 'screen' && s.toastsFixed, placement === 'top' && s.toastsTop, cls)} aria-live="polite" data-testid="toasts">
      {shown.map((t) => (
        <ToastView key={t.id} t={t} onDismiss={onDismiss} />
      ))}
    </div>
  );
}
