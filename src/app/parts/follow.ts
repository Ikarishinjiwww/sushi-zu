/**
 * 指さした部分の要素を、舞台の上でさがして追いかける（拡大・移動・ならべかえで動いても、ついていく）。
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import { POSTER_PARTS } from '../../contracts/poster.ts';
import type { PickedPart, PosterPart } from '../../contracts/poster.ts';

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const STAGE_SEL = '[data-testid=stage]';

export function stageEl(): HTMLElement | null {
  return typeof document === 'undefined' ? null : document.querySelector<HTMLElement>(STAGE_SEL);
}

function posterEl(): HTMLElement | null {
  return stageEl()?.querySelector<HTMLElement>('.poster') ?? null;
}

const isPart = (v: string | null): v is PosterPart => !!v && (POSTER_PARTS as readonly string[]).includes(v);

function rectOf(el: Element): Box {
  const r = el.getBoundingClientRect();
  return { x: r.left, y: r.top, w: r.width, h: r.height };
}

/** その部分の要素たち（絵の中のものは除く） */
function candidates(part: PosterPart): Element[] {
  const poster = posterEl();
  if (!poster) return [];
  if (part === 'paper') return [poster.matches('[data-part="paper"]') ? poster : (poster.querySelector('[data-part="paper"]') ?? poster)];
  return Array.from(poster.querySelectorAll(`[data-part="${part}"]`)).filter((e) => !e.closest('[data-sticker]'));
}

/** 指さしたものにいちばん近い要素 */
export function findPartElement(p: PickedPart | { part: PosterPart; block: string | null; clientRect: Box }): Element | null {
  const list = candidates(p.part);
  if (list.length === 0) return null;
  const inBlock = p.block ? list.filter((e) => e.closest('[data-block]')?.getAttribute('data-block') === p.block) : list;
  const pool = inBlock.length > 0 ? inBlock : list;
  const c = p.clientRect;
  const cx = c.x + c.w / 2;
  const cy = c.y + c.h / 2;
  let best: Element | null = null;
  let bd = Infinity;
  for (const e of pool) {
    const r = rectOf(e);
    if (r.w < 1 || r.h < 1) continue;
    const d = Math.hypot(r.x + r.w / 2 - cx, r.y + r.h / 2 - cy) + Math.abs(r.w - c.w) * 0.25 + Math.abs(r.h - c.h) * 0.25;
    if (d < bd) {
      bd = d;
      best = e;
    }
  }
  return best;
}

/** 要素から、指さした部分の形を作る（舞台がするのと同じ） */
export function pickedFromElement(el: Element, part: PosterPart): PickedPart {
  const poster = posterEl();
  const outer: PosterPart[] = [];
  let cur = el.parentElement?.closest('[data-part]') ?? null;
  while (cur && poster && (poster === cur || poster.contains(cur))) {
    const v = cur.getAttribute('data-part');
    if (isPart(v) && v !== part && !outer.includes(v)) outer.push(v);
    cur = cur.parentElement?.closest('[data-part]') ?? null;
  }
  if (part !== 'paper' && !outer.includes('paper')) outer.push('paper');
  const block = part === 'paper' ? null : (el.closest('[data-block]')?.getAttribute('data-block') ?? null);
  return { part, block: block as PickedPart['block'], clientRect: rectOf(el), outer };
}

/**
 * 名前で選ぶ: 舞台に見えているその部分（いちばん大きく見えているもの）を指さす。
 * 見つからなければ、舞台のまんなかを指す。
 */
export function pickByName(part: PosterPart): PickedPart {
  const stage = stageEl();
  const sb = stage ? rectOf(stage) : { x: 0, y: 0, w: 800, h: 500 };
  const visibleArea = (b: Box) => {
    const x = Math.max(b.x, sb.x);
    const y = Math.max(b.y, sb.y);
    const r = Math.min(b.x + b.w, sb.x + sb.w);
    const btm = Math.min(b.y + b.h, sb.y + sb.h);
    return r > x && btm > y ? (r - x) * (btm - y) : 0;
  };
  let best: Element | null = null;
  let ba = 0;
  for (const e of candidates(part)) {
    const a = visibleArea(rectOf(e));
    if (a > ba) {
      ba = a;
      best = e;
    }
  }
  if (best) return pickedFromElement(best, part);
  return { part, block: null, clientRect: { x: sb.x + sb.w / 2 - 1, y: sb.y + sb.h / 2 - 1, w: 2, h: 2 }, outer: part === 'paper' ? [] : ['paper'] };
}

/** 外側の部分へ移る */
export function pickOuter(from: Element | null, outer: PosterPart): PickedPart {
  if (from) {
    if (outer === 'paper') {
      const p = posterEl();
      if (p) return pickedFromElement(p, 'paper');
    }
    const el = from.parentElement?.closest(`[data-part="${outer}"]`);
    if (el) return pickedFromElement(el, outer);
  }
  return pickByName(outer);
}

const near = (a: Box | null, b: Box | null) => !!a && !!b && Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5 && Math.abs(a.w - b.w) < 0.5 && Math.abs(a.h - b.h) < 0.5;

/**
 * 指さした部分と舞台の四角を、毎フレーム見はる（変わったときだけ描き直す）。
 * 要素が描き直されて入れかわったら、さがし直す。
 */
export function useFollow(picked: PickedPart | null): { anchor: Box | null; bounds: Box | null; el: Element | null } {
  const [anchor, setAnchor] = useState<Box | null>(picked?.clientRect ?? null);
  const [bounds, setBounds] = useState<Box | null>(null);
  const elRef = useRef<Element | null>(null);
  const last = useRef<Box | null>(null);
  const lastB = useRef<Box | null>(null);

  useEffect(() => {
    if (!picked) {
      elRef.current = null;
      last.current = null;
      setAnchor(null);
      return;
    }
    elRef.current = findPartElement(picked);
    last.current = picked.clientRect;
    setAnchor(picked.clientRect);
    let raf = 0;
    let alive = true;
    const tick = () => {
      if (!alive) return;
      const stage = stageEl();
      const b = stage ? rectOf(stage) : null;
      if (b && !near(b, lastB.current)) {
        lastB.current = b;
        setBounds(b);
      }
      let el = elRef.current;
      if (!el || !el.isConnected) {
        el = elRef.current = findPartElement({ part: picked.part, block: picked.block, clientRect: last.current ?? picked.clientRect });
      }
      if (el) {
        const r = rectOf(el);
        if (r.w > 0 && r.h > 0 && !near(r, last.current)) {
          last.current = r;
          setAnchor(r);
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      alive = false;
      cancelAnimationFrame(raf);
    };
  }, [picked]);

  return { anchor: picked ? anchor : null, bounds, el: elRef.current };
}
