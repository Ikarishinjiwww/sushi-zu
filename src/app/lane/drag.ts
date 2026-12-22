/**
 * 絵を指・マウス・ペンで引っぱる（HTML5 の drag は指で動かないので、ポインターで作る）。
 *
 *   <button onPointerDown={(e) => beginAssetDrag(e, { ctx, assetId, thumb, label, el: e.currentTarget })} />
 *
 * 落とす先:
 *   舞台（data-drop-stage か data-testid="stage"） → ctx.editor.dropAsset
 *   場所のタイル（data-drop-slot="participant:A" など） → store.setSlot
 *   ことばでたのむ欄（data-ask-drop） → ctx.askAbout に「この絵 について」
 *   それ以外 → もとの場所へもどる
 *
 * 引っぱっているあいだ ctx.dragAsset にポインターの位置を入れる（舞台が置く場所を見せる）。
 * 一度に 1 つしか引っぱらない（ページに 1 つの状態）。
 */
import { signal } from '@preact/signals';
import type { AppContext } from '../../contracts/app.ts';
import { DROP_ATTR, GESTURE, decide, pointerKind, resolveDrop, type DropTarget, type PointerKind } from './gesture.ts';
import { askAboutAsset, assignSlot, placeDropped } from './actions.ts';
import s from './lane.module.css';

export interface DragSource {
  ctx: AppContext;
  assetId: string;
  thumb: string | null;
  label: string;
  /** 押した要素（もどるときの行き先） */
  el: HTMLElement;
  /** その場所がスクロールする向き（標準 'x' = レーン）。これと直角に引き出すと、すぐ持ち上がる */
  scrollAxis?: 'x' | 'y';
}

/** いま引っぱっているもの（見た目のため。ことばの欄が光る など） */
export const assetDrag = signal<{ assetId: string; over: 'slot' | 'ask' | 'stage' | null } | null>(null);

interface Live {
  src: DragSource;
  pointerId: number;
  kind: PointerKind;
  x0: number;
  y0: number;
  t0: number;
  x: number;
  y: number;
  lifted: boolean;
  hold: ReturnType<typeof setTimeout> | null;
  ghost: HTMLElement | null;
  overEl: Element | null;
  target: DropTarget<Element>;
  /** ふちに来たら動かす、縦にスクロールする箱（パネルの中身） */
  scroller: HTMLElement | null;
  raf: number;
  /** ふちに入った時刻（少しとどまってから動かす） */
  edgeSince: number;
}

let live: Live | null = null;
/** 引っぱり終えた直後のクリック（ボタンの onClick）を 1 回だけ止める */
let swallowClickUntil = 0;

const FAR = -100000;

export function isAssetDragging(): boolean {
  return !!live?.lifted;
}

/** 押したときに呼ぶ。持ち上がるかどうかは、そのあとの動きで決まる */
export function beginAssetDrag(e: PointerEvent, src: DragSource): void {
  // 新しく押した。前の引っぱりのあとのクリック止めは、もう要らない
  swallowClickUntil = 0;
  if (live) return;
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  if (!e.isPrimary) return;
  const kind = pointerKind(e.pointerType);
  live = {
    src,
    pointerId: e.pointerId,
    kind,
    x0: e.clientX,
    y0: e.clientY,
    t0: performance.now(),
    x: e.clientX,
    y: e.clientY,
    lifted: false,
    hold: null,
    ghost: null,
    overEl: null,
    target: null,
    scroller: null,
    raf: 0,
    edgeSince: 0,
  };
  if (kind !== 'mouse') {
    live.hold = setTimeout(() => {
      if (live && !live.lifted) {
        const d = decide(live.kind, live.x - live.x0, live.y - live.y0, performance.now() - live.t0, live.src.scrollAxis);
        if (d === 'drag') lift();
      }
    }, GESTURE.holdMs + 15);
  }
  window.addEventListener('pointermove', onMove, true);
  window.addEventListener('pointerup', onUp, true);
  window.addEventListener('pointercancel', onCancel, true);
  window.addEventListener('touchmove', onTouchMove, { capture: true, passive: false });
  window.addEventListener('contextmenu', onContext, true);
  window.addEventListener('keydown', onKey, true);
  window.addEventListener('blur', onBlur);
}

function onMove(e: PointerEvent) {
  const l = live;
  if (!l || e.pointerId !== l.pointerId) return;
  l.x = e.clientX;
  l.y = e.clientY;
  if (!l.lifted) {
    const d = decide(l.kind, l.x - l.x0, l.y - l.y0, performance.now() - l.t0, l.src.scrollAxis);
    if (d === 'scroll') {
      end();
      return;
    }
    if (d !== 'drag') return;
    lift();
  }
  e.preventDefault();
  follow();
}

function onUp(e: PointerEvent) {
  const l = live;
  if (!l || e.pointerId !== l.pointerId) return;
  if (!l.lifted) {
    end();
    return;
  }
  l.x = e.clientX;
  l.y = e.clientY;
  e.preventDefault();
  drop();
}

function onCancel(e: PointerEvent) {
  const l = live;
  if (!l || e.pointerId !== l.pointerId) return;
  if (l.lifted) snapBack();
  else end();
}

function onTouchMove(e: TouchEvent) {
  // 持ち上げたあとは、指でページやレーンが動かないように
  if (live?.lifted && e.cancelable) e.preventDefault();
}

function onContext(e: Event) {
  if (live && live.kind !== 'mouse') e.preventDefault();
}

function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape' && live?.lifted) {
    e.preventDefault();
    e.stopPropagation();
    snapBack();
  }
}

function onBlur() {
  if (live?.lifted) snapBack();
  else end();
}

function uiRoot(): Element {
  return document.querySelector('[data-ui-layer]') ?? document.querySelector('.ui-root') ?? document.body;
}

function lift() {
  const l = live;
  if (!l || l.lifted) return;
  l.lifted = true;
  if (l.hold) clearTimeout(l.hold);
  l.hold = null;
  try {
    (navigator as Navigator & { vibrate?: (n: number) => boolean }).vibrate?.(8);
  } catch {
    /* 震えなくてもよい */
  }
  // 選んでいた文字を外す（指で長押ししたとき）
  try {
    window.getSelection()?.removeAllRanges();
  } catch {
    /* なくてもよい */
  }
  const g = document.createElement('div');
  g.className = s.ghost!;
  g.setAttribute('aria-hidden', 'true');
  g.setAttribute('data-testid', 'drag-ghost');
  if (l.src.thumb) {
    const img = document.createElement('img');
    img.src = l.src.thumb;
    img.alt = '';
    img.draggable = false;
    g.appendChild(img);
  }
  const cap = document.createElement('span');
  cap.className = s.ghostLabel!;
  cap.textContent = l.src.label;
  g.appendChild(cap);
  uiRoot().appendChild(g);
  l.ghost = g;
  l.src.el.setAttribute('data-dragging', '');
  document.documentElement.setAttribute('data-asset-dragging', '');
  assetDrag.value = { assetId: l.src.assetId, over: null };
  l.scroller = scrollParent(l.src.el);
  follow();
  autoScroll();
}

/** 縦にスクロールする、いちばん近い箱 */
function scrollParent(el: HTMLElement): HTMLElement | null {
  let e: HTMLElement | null = el.parentElement;
  while (e && e !== document.body) {
    const oy = getComputedStyle(e).overflowY;
    if ((oy === 'auto' || oy === 'scroll') && e.scrollHeight > e.clientHeight + 2) return e;
    e = e.parentElement;
  }
  return null;
}

/** パネルの上・下のふちに近づけると、その向きにスクロールする（下の場所のタイルまで届くように） */
function autoScroll() {
  const l = live;
  if (!l || !l.lifted) return;
  const sc = l.scroller;
  if (sc) {
    const r = sc.getBoundingClientRect();
    const edge = 44;
    const inX = l.x >= r.left && l.x <= r.right;
    let v = 0;
    // ことばの欄の上では動かさない。場所のタイルの上では、長めにとどまったときだけ動かす（そのタイルをねらっているかもしれない）
    if (l.target?.kind === 'ask') v = 0;
    else if (inX && l.y < r.top + edge && l.y > r.top - 30) v = -Math.ceil(((r.top + edge - l.y) / edge) * 10);
    else if (inX && l.y > r.bottom - edge && l.y < r.bottom + 30) v = Math.ceil(((l.y - (r.bottom - edge)) / edge) * 10);
    // ふちを通りすぎただけでは動かさない（少しとどまったら動く）
    const now = performance.now();
    if (v === 0) l.edgeSince = 0;
    else if (!l.edgeSince) l.edgeSince = now;
    const dwell = l.target?.kind === 'slot' ? 800 : 260;
    if (v !== 0 && now - l.edgeSince > dwell) {
      const before = sc.scrollTop;
      sc.scrollTop += v;
      if (sc.scrollTop !== before) follow();
    }
  }
  hideOverStage(l);
  l.raf = requestAnimationFrame(autoScroll);
}

/**
 * ポスターの上では、舞台が、置いたときの形で絵を描く（data-ed-dropghost）。同じ絵が 2 つ重なって見えないよう、そのあいだ、こちらの絵は消す。
 * 「上にあるか」ではなく「舞台がいま描いているか」で決める: 舞台が描かないとき（ロック中など）は、こちらの絵が残る
 */
function hideOverStage(l: Live) {
  l.ghost?.toggleAttribute('data-hidden', !!document.querySelector('[data-ed-dropghost]'));
}

function follow() {
  const l = live;
  if (!l || !l.ghost) return;
  l.ghost.style.transform = `translate3d(${Math.round(l.x)}px, ${Math.round(l.y)}px, 0)`;
  const hit = document.elementFromPoint(l.x, l.y);
  const t = resolveDrop(hit);
  const el = t?.el ?? null;
  if (el !== l.overEl) {
    l.overEl?.removeAttribute(DROP_ATTR.over);
    if (el && t?.kind !== 'stage') el.setAttribute(DROP_ATTR.over, '');
    l.overEl = el;
  }
  l.target = t;
  l.ghost.setAttribute('data-over', t?.kind ?? 'none');
  const over = t?.kind ?? null;
  if (assetDrag.peek()?.over !== over) assetDrag.value = { assetId: l.src.assetId, over };
  l.src.ctx.dragAsset.value = { assetId: l.src.assetId, clientX: l.x, clientY: l.y };
}

/**
 * dragAsset を空にする。舞台の「代わり」（src/app/stage/Fallback.tsx）は、空になる直前の位置が紙の上なら自分で置くので、
 * 二重に置かないよう、いったん画面の外の位置を入れてから空にする。
 */
function clearDragAsset(ctx: AppContext) {
  const cur = ctx.dragAsset.peek();
  if (cur) ctx.dragAsset.value = { ...cur, clientX: FAR, clientY: FAR };
  ctx.dragAsset.value = null;
}

function drop() {
  const l = live;
  if (!l) return;
  follow();
  const { ctx, assetId, label } = l.src;
  const t = l.target;
  const x = l.x;
  const y = l.y;
  clearDragAsset(ctx);
  let ok = false;
  try {
    if (t?.kind === 'stage') ok = placeDropped(ctx, assetId, x, y);
    else if (t?.kind === 'slot') ok = assignSlot(ctx, t.slot, assetId);
    else if (t?.kind === 'ask') {
      askAboutAsset(ctx, assetId, label);
      ok = true;
    }
  } catch (err) {
    console.warn('[lane] 置けなかった', err);
    ok = false;
  }
  if (ok) {
    const g = l.ghost;
    l.ghost = null;
    if (g) {
      g.classList.add(s.ghostDrop!);
      setTimeout(() => g.remove(), 220);
    }
    end();
  } else snapBack();
}

function snapBack() {
  const l = live;
  if (!l) return;
  clearDragAsset(l.src.ctx);
  const g = l.ghost;
  l.ghost = null;
  if (g) {
    const r = l.src.el.isConnected ? l.src.el.getBoundingClientRect() : null;
    g.removeAttribute('data-hidden');
    g.classList.add(s.ghostBack!);
    if (r && r.width > 0) g.style.transform = `translate3d(${Math.round(r.left + r.width / 2)}px, ${Math.round(r.top + r.height / 2)}px, 0)`;
    setTimeout(() => g.remove(), 260);
  }
  end();
}

function end() {
  const l = live;
  if (!l) return;
  if (l.hold) clearTimeout(l.hold);
  if (l.raf) cancelAnimationFrame(l.raf);
  if (l.lifted) swallowClickUntil = performance.now() + 350;
  l.ghost?.remove();
  l.overEl?.removeAttribute(DROP_ATTR.over);
  l.src.el.removeAttribute('data-dragging');
  document.documentElement.removeAttribute('data-asset-dragging');
  if (l.lifted && l.src.ctx.dragAsset.peek()) clearDragAsset(l.src.ctx);
  live = null;
  if (assetDrag.peek()) assetDrag.value = null;
  window.removeEventListener('pointermove', onMove, true);
  window.removeEventListener('pointerup', onUp, true);
  window.removeEventListener('pointercancel', onCancel, true);
  window.removeEventListener('touchmove', onTouchMove, { capture: true } as EventListenerOptions);
  window.removeEventListener('contextmenu', onContext, true);
  window.removeEventListener('keydown', onKey, true);
  window.removeEventListener('blur', onBlur);
}

/** 引っぱり終えた直後のクリックか（そのクリックではメニューを開かない） */
export function shouldSwallowClick(): boolean {
  if (performance.now() >= swallowClickUntil) return false;
  swallowClickUntil = 0;
  return true;
}

/** 部品の外し忘れ（ページを閉じるときなど） */
export function cancelAssetDrag(): void {
  if (live?.lifted) snapBack();
  else end();
}
