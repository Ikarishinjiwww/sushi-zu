/**
 * 図の線の幾何（純粋な処理）。
 */
import type { P } from './rough.ts';

export interface ArrowGeom {
  /** 線（矢じりの中まで。先端には届かない） */
  line: P[];
  /** 矢じり（塗る三角形）。arrow でなければ null */
  head: P[] | null;
}

/** 素案の矢じり: 長さ = 線の太さ × 4、幅 = 線の太さ × 4。先端が最後の点にくる */
export function arrowGeom(points: P[], strokeW: number, arrow: boolean): ArrowGeom {
  const pts = points.filter((p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1])) as P[];
  if (pts.length < 2 || !arrow) return { line: pts, head: null };
  const tip = pts[pts.length - 1];
  // 最後の点と重なる点を飛ばして向きを決める
  let k = pts.length - 2;
  while (k > 0 && Math.hypot(tip[0] - pts[k][0], tip[1] - pts[k][1]) < 0.5) k -= 1;
  const prev = pts[k];
  const len = Math.hypot(tip[0] - prev[0], tip[1] - prev[1]);
  if (len < 0.5) return { line: pts, head: null };
  const ux = (tip[0] - prev[0]) / len;
  const uy = (tip[1] - prev[1]) / len;
  const L = Math.min(Math.max(strokeW * 4, 14), len * 0.9);
  const half = Math.max(strokeW * 2, 7);
  const bx = tip[0] - ux * L;
  const by = tip[1] - uy * L;
  const head: P[] = [
    [tip[0], tip[1]],
    [bx - uy * half, by + ux * half],
    [bx + uy * half, by - ux * half],
  ];
  // 線は矢じりの根元より少し先まで（すき間ができないように）
  const cut = L * 0.55;
  const line = pts.slice(0, k + 1);
  line.push([tip[0] - ux * cut, tip[1] - uy * cut]);
  return { line, head };
}

/** 点列の外接矩形（線の太さぶん広げる） */
export function bounds(points: P[], pad = 0): { x: number; y: number; w: number; h: number } {
  if (points.length === 0) return { x: 0, y: 0, w: 0, h: 0 };
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const [x, y] of points) {
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x);
    y1 = Math.max(y1, y);
  }
  return { x: x0 - pad, y: y0 - pad, w: x1 - x0 + pad * 2, h: y1 - y0 + pad * 2 };
}
