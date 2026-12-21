/**
 * 当たり判定の純粋な計算（落とす場所・境目）。座標はすべて舞台の中の画面 px。
 */
import type { Edge } from './tree.ts';

export interface Seg {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface SRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function distToSeg(px: number, py: number, s: Seg): number {
  const dx = s.x2 - s.x1;
  const dy = s.y2 - s.y1;
  const l2 = dx * dx + dy * dy;
  const t = l2 > 0 ? Math.max(0, Math.min(1, ((px - s.x1) * dx + (py - s.y1) * dy) / l2)) : 0;
  return Math.hypot(px - (s.x1 + t * dx), py - (s.y1 + t * dy));
}

export function inRect(px: number, py: number, r: SRect, pad = 0): boolean {
  return px >= r.x - pad && px <= r.x + r.w + pad && py >= r.y - pad && py <= r.y + r.h + pad;
}

/** 四角の辺。offset > 0 で外へ、< 0 で内へずらす */
export function edgeSeg(r: SRect, edge: Edge, offset = 0): Seg {
  switch (edge) {
    case 'left':
      return { x1: r.x - offset, y1: r.y, x2: r.x - offset, y2: r.y + r.h };
    case 'right':
      return { x1: r.x + r.w + offset, y1: r.y, x2: r.x + r.w + offset, y2: r.y + r.h };
    case 'top':
      return { x1: r.x, y1: r.y - offset, x2: r.x + r.w, y2: r.y - offset };
    default:
      return { x1: r.x, y1: r.y + r.h + offset, x2: r.x + r.w, y2: r.y + r.h + offset };
  }
}

export interface Zone {
  key: string;
  /** 当たりの線（ここからの近さで選ぶ） */
  hit: Seg;
  /** この四角の中にいれば、遠くても候補にする（ブロックの辺） */
  region?: SRect;
  /** 線からこの距離までなら候補にする */
  reach: number;
}

/**
 * いちばん近い場所を選ぶ。いま選んでいる場所（current）は、ほかが hysteresis px 以上近くならないかぎり保つ。
 * どこも候補にならなければ null（落としても何も起きない）。
 */
export function pickZone(zones: Zone[], px: number, py: number, current: string | null, hysteresis = 14): Zone | null {
  let best: Zone | null = null;
  let bestD = Infinity;
  let cur: Zone | null = null;
  let curD = Infinity;
  for (const z of zones) {
    const d = distToSeg(px, py, z.hit);
    const ok = d <= z.reach || (z.region !== undefined && inRect(px, py, z.region));
    if (!ok) continue;
    if (d < bestD) {
      bestD = d;
      best = z;
    }
    if (z.key === current) {
      cur = z;
      curD = d;
    }
  }
  if (cur && curD <= bestD + hysteresis) return cur;
  return best;
}

/**
 * 決まった四角（ブロック）の 4 辺のうち、点にいちばん近い辺（四角の中で、対角線で 4 つに分けた三角）。
 * 確かめ用・キーボード用。
 */
export function nearestEdge(px: number, py: number, r: SRect): Edge {
  const dl = px - r.x;
  const dr = r.x + r.w - px;
  const dt = py - r.y;
  const db = r.y + r.h - py;
  const m = Math.min(dl, dr, dt, db);
  if (m === dl) return 'left';
  if (m === dr) return 'right';
  if (m === dt) return 'top';
  return 'bottom';
}
