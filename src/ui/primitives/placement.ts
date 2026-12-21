/**
 * 浮かぶものの置き場所を決める（純粋な計算。DOM にさわらない）。
 * 「さわって変える」で、指さした部分のすぐ横に選択肢を出すために使う。
 *
 * 決まり:
 *  1. prefer の順に、相手（anchor）にかぶらず、はみ出さない側をさがす。
 *  2. どの側にも入らなければ、いちばん広い側に置いて、画面の内側へ押しこむ（相手にかぶってもよい）。
 *  3. 矢印は、相手の見えている部分を指す。指せないときは null（矢印を出さない）。
 */
export type Side = 'right' | 'left' | 'bottom' | 'top';

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PlaceOptions {
  /** 相手とのすき間（矢印の長さをふくむ） */
  gap?: number;
  /** 画面のふちからの余白 */
  margin?: number;
  prefer?: Side[];
  /** 矢印を角から離す距離 */
  arrowPad?: number;
}

export interface Placement {
  x: number;
  y: number;
  side: Side;
  /** 矢印の位置（ポップオーバーの辺に沿った、始まりからの距離）。出さないときは null */
  arrow: number | null;
  /** 相手にかぶっている（無理に押しこんだ） */
  overlaps: boolean;
}

const clampN = (v: number, lo: number, hi: number) => (hi < lo ? lo : Math.min(hi, Math.max(lo, v)));

function intersect(a: Box, b: Box): Box | null {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  const r = Math.min(a.x + a.w, b.x + b.w);
  const btm = Math.min(a.y + a.h, b.y + b.h);
  if (r <= x || btm <= y) return null;
  return { x, y, w: r - x, h: btm - y };
}

export function placePopover(anchor: Box, size: { w: number; h: number }, bounds: Box, opts: PlaceOptions = {}): Placement {
  const gap = opts.gap ?? 12;
  const m = opts.margin ?? 12;
  const prefer = opts.prefer ?? ['right', 'left', 'bottom', 'top'];
  const pad = opts.arrowPad ?? 18;
  const w = Math.max(0, size.w);
  const h = Math.max(0, size.h);

  // 見えている部分だけを相手とみなす（半分画面の外にある部分も指せるように）
  let a = intersect(anchor, bounds);
  if (!a) {
    const cx = clampN(anchor.x + anchor.w / 2, bounds.x, bounds.x + bounds.w);
    const cy = clampN(anchor.y + anchor.h / 2, bounds.y, bounds.y + bounds.h);
    a = { x: cx, y: cy, w: 0, h: 0 };
  }

  const minX = bounds.x + m;
  const maxX = bounds.x + bounds.w - m - w;
  const minY = bounds.y + m;
  const maxY = bounds.y + bounds.h - m - h;
  const acx = a.x + a.w / 2;
  const acy = a.y + a.h / 2;

  const space: Record<Side, number> = {
    right: bounds.x + bounds.w - m - (a.x + a.w + gap),
    left: a.x - gap - (bounds.x + m),
    bottom: bounds.y + bounds.h - m - (a.y + a.h + gap),
    top: a.y - gap - (bounds.y + m),
  };
  const need: Record<Side, number> = { right: w, left: w, bottom: h, top: h };

  const at = (side: Side): { x: number; y: number } => {
    switch (side) {
      case 'right':
        return { x: a!.x + a!.w + gap, y: clampN(acy - h / 2, minY, maxY) };
      case 'left':
        return { x: a!.x - gap - w, y: clampN(acy - h / 2, minY, maxY) };
      case 'bottom':
        return { x: clampN(acx - w / 2, minX, maxX), y: a!.y + a!.h + gap };
      case 'top':
        return { x: clampN(acx - w / 2, minX, maxX), y: a!.y - gap - h };
    }
  };

  let side: Side | undefined = prefer.find((sd) => space[sd] >= need[sd]);
  let overlaps = false;
  let pos: { x: number; y: number };
  if (side) {
    pos = at(side);
  } else {
    // どこにも入らない: 余りがいちばん大きい側（割合で）に置いて、押しこむ
    const order = [...prefer, ...(['right', 'left', 'bottom', 'top'] as Side[]).filter((x) => !prefer.includes(x))];
    side = order.reduce((best, sd) => (space[sd] / Math.max(1, need[sd]) > space[best] / Math.max(1, need[best]) ? sd : best), order[0]!);
    const p = at(side);
    pos = { x: clampN(p.x, minX, maxX), y: clampN(p.y, minY, maxY) };
    overlaps = true;
  }
  // 画面より大きいときは、始まりをそろえる
  if (maxX < minX) pos.x = minX;
  if (maxY < minY) pos.y = minY;

  // 矢印
  let arrow: number | null = null;
  if (!overlaps) {
    if (side === 'right' || side === 'left') {
      const target = clampN(acy, pos.y + pad, pos.y + h - pad);
      if (target >= a.y - 1 && target <= a.y + a.h + 1) arrow = target - pos.y;
    } else {
      const target = clampN(acx, pos.x + pad, pos.x + w - pad);
      if (target >= a.x - 1 && target <= a.x + a.w + 1) arrow = target - pos.x;
    }
  }
  return { x: Math.round(pos.x), y: Math.round(pos.y), side, arrow: arrow === null ? null : Math.round(arrow), overlaps };
}
