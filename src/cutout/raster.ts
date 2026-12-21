/**
 * 画素の入れ物と、基本の処理（縮小・拡大・ちいさな道具）。
 * ここから下の処理（src/cutout の *.ts のうち DOM を使わないもの）は、
 * すべて { data, width, height } の上の純粋な関数で、Node でもそのまま動く。
 */

/** RGBA 8bit の画素。ImageData もこの形を満たす */
export interface Raster {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

export function createRaster(width: number, height: number): Raster {
  return { data: new Uint8ClampedArray(Math.max(0, width * height * 4)), width, height };
}

export function cloneRaster(r: Raster): Raster {
  return { data: new Uint8ClampedArray(r.data), width: r.width, height: r.height };
}

export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export function smoothstep(e0: number, e1: number, x: number): number {
  if (e1 <= e0) return x >= e1 ? 1 : 0;
  const t = x <= e0 ? 0 : x >= e1 ? 1 : (x - e0) / (e1 - e0);
  return t * t * (3 - 2 * t);
}

/**
 * 作業用の配列を使いまわす（ライブのたしかめで毎回 数MB を作りなおさないため）。
 * 同じ名前で前より小さい長さを頼むと、前の配列の先頭を返す。中身は消さない（呼ぶ側で埋める）。
 */
export class Scratch {
  private f32s = new Map<string, Float32Array>();
  private u8s = new Map<string, Uint8Array>();
  private i32s = new Map<string, Int32Array>();
  f32(name: string, n: number): Float32Array {
    let a = this.f32s.get(name);
    if (!a || a.length < n) {
      a = new Float32Array(n);
      this.f32s.set(name, a);
    }
    return a.length === n ? a : a.subarray(0, n);
  }
  u8(name: string, n: number): Uint8Array {
    let a = this.u8s.get(name);
    if (!a || a.length < n) {
      a = new Uint8Array(n);
      this.u8s.set(name, a);
    }
    return a.length === n ? a : a.subarray(0, n);
  }
  i32(name: string, n: number): Int32Array {
    let a = this.i32s.get(name);
    if (!a || a.length < n) {
      a = new Int32Array(n);
      this.i32s.set(name, a);
    }
    return a.length === n ? a : a.subarray(0, n);
  }
}

/** 長辺を maxSide 以下にしたときの大きさ（大きくはしない） */
export function fitSize(w: number, h: number, maxSide: number): { w: number; h: number } {
  const s = Math.min(1, maxSide / Math.max(w, h, 1));
  return { w: Math.max(1, Math.round(w * s)), h: Math.max(1, Math.round(h * s)) };
}

interface AreaTable {
  start: Int32Array; // 各出力画素の最初の入力画素
  count: Int32Array;
  weight: Float32Array; // 出力画素ごとに count 個（offset[i] から）
  offset: Int32Array;
}

function areaTable(sn: number, dn: number): AreaTable {
  const ratio = sn / dn;
  const start = new Int32Array(dn);
  const count = new Int32Array(dn);
  const offset = new Int32Array(dn);
  const weights: number[] = [];
  for (let d = 0; d < dn; d += 1) {
    const s0 = d * ratio;
    const s1 = Math.min(sn, (d + 1) * ratio);
    const i0 = Math.floor(s0);
    const i1 = Math.min(sn, Math.ceil(s1));
    start[d] = i0;
    offset[d] = weights.length;
    let n = 0;
    for (let i = i0; i < i1; i += 1) {
      const w = Math.min(i + 1, s1) - Math.max(i, s0);
      weights.push(w / (s1 - s0));
      n += 1;
    }
    count[d] = n;
  }
  return { start, count, weight: Float32Array.from(weights), offset };
}

/**
 * 面積平均での縮小（拡大のときは双線形）。premultiply = true なら透明度で重みをつける
 * （透明な画素の色がふちに混ざらない）。
 */
export function resize(src: Raster, dw: number, dh: number, premultiply = false): Raster {
  dw = Math.max(1, Math.round(dw));
  dh = Math.max(1, Math.round(dh));
  if (dw === src.width && dh === src.height) return { data: new Uint8ClampedArray(src.data), width: dw, height: dh };
  if (dw > src.width || dh > src.height) return resizeBilinear(src, dw, dh);
  const sw = src.width;
  const sh = src.height;
  const s = src.data;
  const tx = areaTable(sw, dw);
  const ty = areaTable(sh, dh);
  const tmp = new Float32Array(dw * sh * 4);
  for (let y = 0; y < sh; y += 1) {
    const row = y * sw * 4;
    for (let d = 0; d < dw; d += 1) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      const o = tx.offset[d];
      const st = tx.start[d];
      const n = tx.count[d];
      for (let k = 0; k < n; k += 1) {
        const w = tx.weight[o + k];
        const p = row + (st + k) * 4;
        const al = s[p + 3];
        const wa = premultiply ? w * al : w;
        r += s[p] * wa;
        g += s[p + 1] * wa;
        b += s[p + 2] * wa;
        a += al * w;
      }
      const q = (y * dw + d) * 4;
      tmp[q] = r;
      tmp[q + 1] = g;
      tmp[q + 2] = b;
      tmp[q + 3] = a;
    }
  }
  const out = createRaster(dw, dh);
  const od = out.data;
  for (let d = 0; d < dh; d += 1) {
    const o = ty.offset[d];
    const st = ty.start[d];
    const n = ty.count[d];
    for (let x = 0; x < dw; x += 1) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let k = 0; k < n; k += 1) {
        const w = ty.weight[o + k];
        const p = ((st + k) * dw + x) * 4;
        r += tmp[p] * w;
        g += tmp[p + 1] * w;
        b += tmp[p + 2] * w;
        a += tmp[p + 3] * w;
      }
      const q = (d * dw + x) * 4;
      if (premultiply) {
        const inv = a > 1e-6 ? 1 / a : 0;
        od[q] = r * inv;
        od[q + 1] = g * inv;
        od[q + 2] = b * inv;
      } else {
        od[q] = r;
        od[q + 1] = g;
        od[q + 2] = b;
      }
      od[q + 3] = a;
    }
  }
  return out;
}

function resizeBilinear(src: Raster, dw: number, dh: number): Raster {
  const out = createRaster(dw, dh);
  const sx = src.width / dw;
  const sy = src.height / dh;
  const s = src.data;
  const od = out.data;
  const W = src.width;
  const H = src.height;
  for (let y = 0; y < dh; y += 1) {
    let fy = (y + 0.5) * sy - 0.5;
    fy = clamp(fy, 0, H - 1);
    const y0 = Math.floor(fy);
    const y1 = Math.min(H - 1, y0 + 1);
    const wy = fy - y0;
    for (let x = 0; x < dw; x += 1) {
      let fx = (x + 0.5) * sx - 0.5;
      fx = clamp(fx, 0, W - 1);
      const x0 = Math.floor(fx);
      const x1 = Math.min(W - 1, x0 + 1);
      const wx = fx - x0;
      const p00 = (y0 * W + x0) * 4;
      const p01 = (y0 * W + x1) * 4;
      const p10 = (y1 * W + x0) * 4;
      const p11 = (y1 * W + x1) * 4;
      const a00 = (1 - wx) * (1 - wy);
      const a01 = wx * (1 - wy);
      const a10 = (1 - wx) * wy;
      const a11 = wx * wy;
      // 透明度で重みをつけて混ぜる
      const al = s[p00 + 3] * a00 + s[p01 + 3] * a01 + s[p10 + 3] * a10 + s[p11 + 3] * a11;
      const q = (y * dw + x) * 4;
      if (al > 1e-3) {
        for (let c = 0; c < 3; c += 1) {
          od[q + c] =
            (s[p00 + c] * s[p00 + 3] * a00 + s[p01 + c] * s[p01 + 3] * a01 + s[p10 + c] * s[p10 + 3] * a10 + s[p11 + c] * s[p11 + 3] * a11) / al;
        }
      } else {
        od[q] = s[p00];
        od[q + 1] = s[p00 + 1];
        od[q + 2] = s[p00 + 2];
      }
      od[q + 3] = al;
    }
  }
  return out;
}

/** 長辺を maxSide 以下に縮める（同じ大きさならそのまま返す） */
export function downscaleTo(src: Raster, maxSide: number, premultiply = false): Raster {
  const { w, h } = fitSize(src.width, src.height, maxSide);
  if (w === src.width && h === src.height) return src;
  return resize(src, w, h, premultiply);
}

/** 透明度つきで一部を切り出す */
export function cropRaster(src: Raster, x: number, y: number, w: number, h: number): Raster {
  const out = createRaster(w, h);
  for (let j = 0; j < h; j += 1) {
    const from = ((y + j) * src.width + x) * 4;
    out.data.set(src.data.subarray(from, from + w * 4), j * w * 4);
  }
  return out;
}

/** 箱型のぼかし（1チャンネル、半径 r、端はのばす）。in と out は別の配列 */
export function boxBlur1(src: Float32Array | Uint8Array, out: Float32Array, w: number, h: number, r: number, tmp: Float32Array): void {
  if (r <= 0) {
    for (let i = 0; i < w * h; i += 1) out[i] = src[i];
    return;
  }
  const n = 2 * r + 1;
  for (let y = 0; y < h; y += 1) {
    const row = y * w;
    let acc = 0;
    for (let k = -r; k <= r; k += 1) acc += src[row + clamp(k, 0, w - 1)];
    for (let x = 0; x < w; x += 1) {
      tmp[row + x] = acc / n;
      acc += src[row + Math.min(w - 1, x + r + 1)] - src[row + Math.max(0, x - r)];
    }
  }
  for (let x = 0; x < w; x += 1) {
    let acc = 0;
    for (let k = -r; k <= r; k += 1) acc += tmp[clamp(k, 0, h - 1) * w + x];
    for (let y = 0; y < h; y += 1) {
      out[y * w + x] = acc / n;
      acc += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x];
    }
  }
}

/**
 * 透明な画素（透明度 0）の色を、近くの見える画素の色で埋める（引いて押す: 縮めて平均し、もどして埋める）。
 * 見た目は変わらないが、WebP（非可逆）や縮小で、透明なところの色（紙の白）がふちにしみ出すのを防ぐ。
 */
export function padTransparent(r: Raster): void {
  const levels: { w: number; h: number; c: Float32Array; a: Float32Array }[] = [];
  let w = r.width;
  let h = r.height;
  if (w === 0 || h === 0) return;
  const c0 = new Float32Array(w * h * 3);
  const a0 = new Float32Array(w * h);
  const d = r.data;
  let any = false;
  for (let i = 0; i < w * h; i += 1) {
    const a = d[i * 4 + 3];
    a0[i] = a;
    if (a > 0) {
      any = true;
      c0[i * 3] = d[i * 4] * a;
      c0[i * 3 + 1] = d[i * 4 + 1] * a;
      c0[i * 3 + 2] = d[i * 4 + 2] * a;
    }
  }
  if (!any) return;
  levels.push({ w, h, c: c0, a: a0 });
  while (w > 1 || h > 1) {
    const nw = Math.max(1, Math.ceil(w / 2));
    const nh = Math.max(1, Math.ceil(h / 2));
    const prev = levels[levels.length - 1];
    const c = new Float32Array(nw * nh * 3);
    const a = new Float32Array(nw * nh);
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        const i = y * w + x;
        const j = (y >> 1) * nw + (x >> 1);
        a[j] += prev.a[i];
        c[j * 3] += prev.c[i * 3];
        c[j * 3 + 1] += prev.c[i * 3 + 1];
        c[j * 3 + 2] += prev.c[i * 3 + 2];
      }
    }
    levels.push({ w: nw, h: nh, c, a });
    w = nw;
    h = nh;
  }
  // 上の段から、重みのないところを 1 つ上の段の色で埋める（色は重みで割った値で持つ）
  for (let k = levels.length - 1; k >= 0; k -= 1) {
    const L = levels[k];
    const up = levels[k + 1];
    for (let y = 0; y < L.h; y += 1) {
      for (let x = 0; x < L.w; x += 1) {
        const i = y * L.w + x;
        if (L.a[i] > 0) {
          const inv = 1 / L.a[i];
          L.c[i * 3] *= inv;
          L.c[i * 3 + 1] *= inv;
          L.c[i * 3 + 2] *= inv;
          L.a[i] = -1; // 割ったしるし
        } else if (up) {
          const j = (y >> 1) * up.w + (x >> 1);
          L.c[i * 3] = up.c[j * 3];
          L.c[i * 3 + 1] = up.c[j * 3 + 1];
          L.c[i * 3 + 2] = up.c[j * 3 + 2];
        }
      }
    }
  }
  for (let i = 0; i < r.width * r.height; i += 1) {
    if (d[i * 4 + 3] === 0) {
      d[i * 4] = c0[i * 3];
      d[i * 4 + 1] = c0[i * 3 + 1];
      d[i * 4 + 2] = c0[i * 3 + 2];
    }
  }
}
