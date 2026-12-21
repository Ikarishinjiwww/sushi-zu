/**
 * 手がき風の線（純粋な処理）。
 * 同じ id からは、いつも同じ線ができる（描き直してもゆらがない）。SVG の path の d を返す。
 * ゆらぎは低い周波数の波を 2 つ重ねたもの（ガタガタではなく、手でゆっくり引いた線に見える）。
 */
export type P = [number, number];

/** 文字列 → 32bit の種（FNV-1a） */
export function seedOf(id: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i += 1) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** mulberry32 */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const f1 = (n: number) => (Math.round(n * 10) / 10).toString();

/** 点列を、なめらかな曲線（Catmull-Rom → 3 次ベジエ）でつなぐ */
export function smoothPath(pts: P[], closed = false): string {
  if (pts.length === 0) return '';
  if (pts.length === 1) return `M${f1(pts[0][0])} ${f1(pts[0][1])}`;
  const at = (i: number): P => {
    if (closed) return pts[(i + pts.length) % pts.length];
    return pts[Math.max(0, Math.min(pts.length - 1, i))];
  };
  let d = `M${f1(pts[0][0])} ${f1(pts[0][1])}`;
  const n = closed ? pts.length : pts.length - 1;
  for (let i = 0; i < n; i += 1) {
    const p0 = at(i - 1);
    const p1 = at(i);
    const p2 = at(i + 1);
    const p3 = at(i + 2);
    const c1: P = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2: P = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += `C${f1(c1[0])} ${f1(c1[1])} ${f1(c2[0])} ${f1(c2[1])} ${f1(p2[0])} ${f1(p2[1])}`;
  }
  return closed ? `${d}Z` : d;
}

/** なめらかなゆらぎ関数（長さ t に対して -1..1） */
function wobble(r: () => number): (t: number) => number {
  const k1 = 1 / (260 + r() * 220);
  const k2 = 1 / (70 + r() * 60);
  const ph1 = r() * Math.PI * 2;
  const ph2 = r() * Math.PI * 2;
  return (t) => 0.72 * Math.sin(t * k1 * Math.PI * 2 + ph1) + 0.28 * Math.sin(t * k2 * Math.PI * 2 + ph2);
}

/** 振れ幅。線が長いほど少し大きく、太い線ほど少し大きく */
export function roughAmp(len: number, strokeW: number): number {
  return Math.min(5, Math.max(1.2, 0.9 + len * 0.0012 + strokeW * 0.18));
}

/** 折れ線（関係の線など）。角は保ったまま、各辺を少しゆらす */
export function roughPolyline(points: P[], id: string, strokeW = 3): string {
  if (points.length < 2) return '';
  const r = rng(seedOf(id));
  const out: P[] = [];
  for (let s = 0; s < points.length - 1; s += 1) {
    const [x0, y0] = points[s];
    const [x1, y1] = points[s + 1];
    const len = Math.hypot(x1 - x0, y1 - y0);
    if (len < 0.01) continue;
    const nx = -(y1 - y0) / len;
    const ny = (x1 - x0) / len;
    const amp = roughAmp(len, strokeW);
    const w = wobble(r);
    const steps = Math.max(2, Math.ceil(len / 36));
    for (let i = s === 0 ? 0 : 1; i <= steps; i += 1) {
      const t = i / steps;
      // 端はゆらさない（矢印の先・カードとの接点がずれないように）
      const taper = Math.sin(Math.PI * t);
      const o = w(t * len) * amp * taper;
      out.push([x0 + (x1 - x0) * t + nx * o, y0 + (y1 - y0) * t + ny * o]);
    }
  }
  return smoothPath(out, false);
}

/** 角の丸い四角の周を、等間隔の点で返す（左上の辺のまんなかから時計回り） */
function roundRectPoints(x: number, y: number, w: number, h: number, rad: number, step: number): { pts: P[]; normals: P[] } {
  const r = Math.max(0, Math.min(rad, w / 2, h / 2));
  const pts: P[] = [];
  const normals: P[] = [];
  const line = (ax: number, ay: number, bx: number, by: number, nx: number, ny: number) => {
    const len = Math.hypot(bx - ax, by - ay);
    const n = Math.max(1, Math.round(len / step));
    for (let i = 0; i < n; i += 1) {
      pts.push([ax + ((bx - ax) * i) / n, ay + ((by - ay) * i) / n]);
      normals.push([nx, ny]);
    }
  };
  const arc = (cx: number, cy: number, a0: number) => {
    if (r <= 0) return;
    const n = Math.max(2, Math.round((r * Math.PI) / 2 / step));
    for (let i = 0; i < n; i += 1) {
      const a = a0 + ((Math.PI / 2) * i) / n;
      pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
      normals.push([Math.cos(a), Math.sin(a)]);
    }
  };
  line(x + r, y, x + w - r, y, 0, -1);
  arc(x + w - r, y + r, -Math.PI / 2);
  line(x + w, y + r, x + w, y + h - r, 1, 0);
  arc(x + w - r, y + h - r, 0);
  line(x + w - r, y + h, x + r, y + h, 0, 1);
  arc(x + r, y + h - r, Math.PI / 2);
  line(x, y + h - r, x, y + r, -1, 0);
  arc(x + r, y + r, Math.PI);
  return { pts, normals };
}

/**
 * 角の丸い四角の周を、ゆらした点で返す。ゆらぎは周に沿って 1 周でつながる（始点と終点で同じずれ）ので、
 * 閉じた線にしても、つなぎ目に段や二重の線ができない。
 */
function roughRectPoints(x: number, y: number, w: number, h: number, radius: number, id: string, strokeW: number): P[] {
  const r = rng(seedOf(id));
  const { pts, normals } = roundRectPoints(x, y, w, h, radius, 28);
  const per = 2 * (w + h);
  const amp = roughAmp(Math.max(w, h), strokeW);
  const wv = wobble(r);
  return pts.map((p, i) => {
    const t = i / pts.length;
    // 0 と 1 で同じ値になるよう、前の周と次の周のゆらぎを混ぜる
    const o = ((1 - t) * wv(t * per) + t * wv((t - 1) * per)) * amp;
    return [p[0] + normals[i][0] * o, p[1] + normals[i][1] * o];
  });
}

/**
 * 手がき風の四角（枠）。閉じた線（Z）で返す。
 * 以前は始点の数点を重ねて「ペンを置き直した」感じにしていたが、太い線ではつなぎ目が二重に見えたのでやめた。
 */
export function roughRect(x: number, y: number, w: number, h: number, radius: number, id: string, strokeW = 3): string {
  if (!(w > 0) || !(h > 0)) return '';
  return smoothPath(roughRectPoints(x, y, w, h, radius, id, strokeW), true);
}

/** roughRect と同じゆらぎの、閉じた面（塗り用）。同じ id なら枠とぴったり重なる */
export function roughRectFill(x: number, y: number, w: number, h: number, radius: number, id: string, strokeW = 3): string {
  return roughRect(x, y, w, h, radius, id, strokeW);
}

/** ふつうの角丸の四角（solid のとき。SVG で枠を描く場所で使う） */
export function rectPath(x: number, y: number, w: number, h: number, radius: number): string {
  const r = Math.max(0, Math.min(radius, w / 2, h / 2));
  if (r === 0) return `M${f1(x)} ${f1(y)}H${f1(x + w)}V${f1(y + h)}H${f1(x)}Z`;
  return (
    `M${f1(x + r)} ${f1(y)}H${f1(x + w - r)}A${f1(r)} ${f1(r)} 0 0 1 ${f1(x + w)} ${f1(y + r)}` +
    `V${f1(y + h - r)}A${f1(r)} ${f1(r)} 0 0 1 ${f1(x + w - r)} ${f1(y + h)}` +
    `H${f1(x + r)}A${f1(r)} ${f1(r)} 0 0 1 ${f1(x)} ${f1(y + h - r)}` +
    `V${f1(y + r)}A${f1(r)} ${f1(r)} 0 0 1 ${f1(x + r)} ${f1(y)}Z`
  );
}

export function polylinePath(points: P[]): string {
  return points.map((p, i) => `${i === 0 ? 'M' : 'L'}${f1(p[0])} ${f1(p[1])}`).join('');
}
