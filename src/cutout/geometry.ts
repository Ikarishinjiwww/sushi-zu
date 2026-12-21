/**
 * 幾何: ホモグラフィー（4点の対応から 3×3 の射影）、四角形の扱い、凸包。
 */
import type { Pt } from '../contracts/assets.ts';

export type Quad = [Pt, Pt, Pt, Pt];
/** 3×3 行列（行優先、9 要素） */
export type Mat3 = Float64Array;

/** from[i] → to[i] に写すホモグラフィー。退化していれば null */
export function homography(from: readonly Pt[], to: readonly Pt[]): Mat3 | null {
  // h8 = 1 として 8 元の連立方程式を解く
  const A: number[][] = [];
  for (let i = 0; i < 4; i += 1) {
    const { x, y } = from[i];
    const { x: u, y: v } = to[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u]);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y, v]);
  }
  const n = 8;
  for (let c = 0; c < n; c += 1) {
    let piv = c;
    for (let r = c + 1; r < n; r += 1) if (Math.abs(A[r][c]) > Math.abs(A[piv][c])) piv = r;
    if (Math.abs(A[piv][c]) < 1e-12) return null;
    [A[c], A[piv]] = [A[piv], A[c]];
    for (let r = 0; r < n; r += 1) {
      if (r === c) continue;
      const f = A[r][c] / A[c][c];
      if (f === 0) continue;
      for (let k = c; k <= n; k += 1) A[r][k] -= f * A[c][k];
    }
  }
  const h = new Float64Array(9);
  for (let i = 0; i < 8; i += 1) h[i] = A[i][8] / A[i][i];
  h[8] = 1;
  if (!h.every(Number.isFinite)) return null;
  return h;
}

export function applyH(h: Mat3, x: number, y: number): Pt {
  const w = h[6] * x + h[7] * y + h[8];
  return { x: (h[0] * x + h[1] * y + h[2]) / w, y: (h[3] * x + h[4] * y + h[5]) / w };
}

export function mul3(a: Mat3, b: Mat3): Mat3 {
  const o = new Float64Array(9);
  for (let r = 0; r < 3; r += 1)
    for (let c = 0; c < 3; c += 1) o[r * 3 + c] = a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c];
  return o;
}

export function scaleTranslate(sx: number, sy: number, tx: number, ty: number): Mat3 {
  return Float64Array.from([sx, 0, tx, 0, sy, ty, 0, 0, 1]);
}

const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);

/** 四角形をまっすぐにしたときの大きさ（向かい合う辺の長さの平均） */
export function quadSize(q: Quad): { w: number; h: number } {
  return {
    w: Math.max(1, Math.round((dist(q[0], q[1]) + dist(q[3], q[2])) / 2)),
    h: Math.max(1, Math.round((dist(q[0], q[3]) + dist(q[1], q[2])) / 2)),
  };
}

export function polygonArea(p: readonly Pt[]): number {
  let a = 0;
  for (let i = 0; i < p.length; i += 1) {
    const j = (i + 1) % p.length;
    a += p[i].x * p[j].y - p[j].x * p[i].y;
  }
  return a / 2;
}

/** 4点を 左上・右上・右下・左下 の順（画面の座標で時計回り）に並べる */
export function orderCorners(pts: readonly Pt[]): Quad {
  const cx = pts.reduce((s, p) => s + p.x, 0) / 4;
  const cy = pts.reduce((s, p) => s + p.y, 0) / 4;
  const sorted = [...pts].sort((a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx));
  // atan2 の昇順は画面座標で時計回り。x+y が最小の点を左上にする
  let first = 0;
  for (let i = 1; i < 4; i += 1) if (sorted[i].x + sorted[i].y < sorted[first].x + sorted[first].y) first = i;
  return [0, 1, 2, 3].map((k) => sorted[(first + k) % 4]) as Quad;
}

/** 凸で、自己交差しない四角形か */
export function isConvexQuad(q: readonly Pt[]): boolean {
  let sign = 0;
  for (let i = 0; i < 4; i += 1) {
    const a = q[i];
    const b = q[(i + 1) % 4];
    const c = q[(i + 2) % 4];
    const cr = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (Math.abs(cr) < 1e-9) return false;
    const s = Math.sign(cr);
    if (sign === 0) sign = s;
    else if (s !== sign) return false;
  }
  return true;
}

/** 角の内角（度） */
export function quadAngles(q: readonly Pt[]): number[] {
  return q.map((p, i) => {
    const a = q[(i + 3) % 4];
    const b = q[(i + 1) % 4];
    const v1 = { x: a.x - p.x, y: a.y - p.y };
    const v2 = { x: b.x - p.x, y: b.y - p.y };
    const c = (v1.x * v2.x + v1.y * v2.y) / (Math.hypot(v1.x, v1.y) * Math.hypot(v2.x, v2.y) || 1);
    return (Math.acos(Math.max(-1, Math.min(1, c))) * 180) / Math.PI;
  });
}

/** 各すみを、中心までの距離の frac だけ中心へ寄せる */
export function insetQuad(q: Quad, frac: number): Quad {
  const cx = (q[0].x + q[1].x + q[2].x + q[3].x) / 4;
  const cy = (q[0].y + q[1].y + q[2].y + q[3].y) / 4;
  return q.map((p) => ({ x: p.x + (cx - p.x) * frac, y: p.y + (cy - p.y) * frac })) as Quad;
}

/** 凸包（単調連鎖法）。画面座標で時計回り */
export function convexHull(points: Pt[]): Pt[] {
  const p = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  if (p.length < 3) return p;
  const cross = (o: Pt, a: Pt, b: Pt) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower: Pt[] = [];
  for (const q of p) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop();
    lower.push(q);
  }
  const upper: Pt[] = [];
  for (let i = p.length - 1; i >= 0; i -= 1) {
    const q = p[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop();
    upper.push(q);
  }
  upper.pop();
  lower.pop();
  return lower.concat(upper);
}

/** 凸多角形の頂点から、面積が最大になる 4 点を選ぶ（O(n^3)、n は 200 程度まで） */
export function maxAreaQuad(hull: Pt[]): Quad | null {
  const n = hull.length;
  if (n < 4) return null;
  const tri = (a: Pt, b: Pt, c: Pt) => Math.abs((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)) / 2;
  let best = -1;
  let res: Quad | null = null;
  for (let i = 0; i < n; i += 1) {
    for (let k = i + 2; k < n; k += 1) {
      if (i === 0 && k === n - 1) continue;
      let bj = -1;
      let bja = -1;
      for (let j = i + 1; j < k; j += 1) {
        const a = tri(hull[i], hull[j], hull[k]);
        if (a > bja) {
          bja = a;
          bj = j;
        }
      }
      let bl = -1;
      let bla = -1;
      for (let l = k + 1; l < n + i; l += 1) {
        const ll = l % n;
        const a = tri(hull[k], hull[ll], hull[i]);
        if (a > bla) {
          bla = a;
          bl = ll;
        }
      }
      if (bj < 0 || bl < 0) continue;
      if (bja + bla > best) {
        best = bja + bla;
        res = [hull[i], hull[bj], hull[k], hull[bl]];
      }
    }
  }
  return res;
}

/** 点の集まりに直線をあてはめる（全最小二乗）。{ 点, 向き, 残差の二乗平均平方根 } */
export function fitLine(pts: Pt[]): { p: Pt; d: Pt; rms: number } | null {
  if (pts.length < 2) return null;
  let mx = 0;
  let my = 0;
  for (const p of pts) {
    mx += p.x;
    my += p.y;
  }
  mx /= pts.length;
  my /= pts.length;
  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (const p of pts) {
    const dx = p.x - mx;
    const dy = p.y - my;
    sxx += dx * dx;
    syy += dy * dy;
    sxy += dx * dy;
  }
  const theta = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  const d = { x: Math.cos(theta), y: Math.sin(theta) };
  let e = 0;
  for (const p of pts) {
    const r = -(p.x - mx) * d.y + (p.y - my) * d.x;
    e += r * r;
  }
  return { p: { x: mx, y: my }, d, rms: Math.sqrt(e / pts.length) };
}

export function intersectLines(a: { p: Pt; d: Pt }, b: { p: Pt; d: Pt }): Pt | null {
  const den = a.d.x * b.d.y - a.d.y * b.d.x;
  if (Math.abs(den) < 1e-6) return null;
  const t = ((b.p.x - a.p.x) * b.d.y - (b.p.y - a.p.y) * b.d.x) / den;
  return { x: a.p.x + a.d.x * t, y: a.p.y + a.d.y * t };
}
