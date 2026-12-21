/**
 * 射影変換での再標本化（双線形）。
 * 座標の約束: 画像は [0,w]×[0,h] を占め、画素 i の中心は i+0.5。
 */
import { clamp, type Raster } from './raster.ts';
import type { Mat3 } from './geometry.ts';

/**
 * 出力画素 (u,v) の中心を h で入力の座標に写し、双線形で読む。結果の透明度は 255。
 * 入力の外は、いちばん近い端の画素を使う。
 */
export function warpInto(src: Raster, h: Mat3, dst: Raster): void {
  const W = src.width;
  const H = src.height;
  const s = src.data;
  const d = dst.data;
  const ow = dst.width;
  const oh = dst.height;
  const [h0, h1, h2, h3, h4, h5, h6, h7, h8] = h;
  const maxX = W - 1;
  const maxY = H - 1;
  let q = 0;
  for (let v = 0; v < oh; v += 1) {
    const yc = v + 0.5;
    // 行の中では u に対して一次なので、足し算で進める
    let X = h0 * 0.5 + h1 * yc + h2;
    let Y = h3 * 0.5 + h4 * yc + h5;
    let Z = h6 * 0.5 + h7 * yc + h8;
    for (let u = 0; u < ow; u += 1) {
      const iz = 1 / Z;
      let fx = X * iz - 0.5;
      let fy = Y * iz - 0.5;
      fx = fx < 0 ? 0 : fx > maxX ? maxX : fx;
      fy = fy < 0 ? 0 : fy > maxY ? maxY : fy;
      const x0 = fx | 0;
      const y0 = fy | 0;
      const x1 = x0 < maxX ? x0 + 1 : x0;
      const y1 = y0 < maxY ? y0 + 1 : y0;
      const wx = fx - x0;
      const wy = fy - y0;
      const p00 = (y0 * W + x0) << 2;
      const p01 = (y0 * W + x1) << 2;
      const p10 = (y1 * W + x0) << 2;
      const p11 = (y1 * W + x1) << 2;
      const w00 = (1 - wx) * (1 - wy);
      const w01 = wx * (1 - wy);
      const w10 = (1 - wx) * wy;
      const w11 = wx * wy;
      d[q] = s[p00] * w00 + s[p01] * w01 + s[p10] * w10 + s[p11] * w11;
      d[q + 1] = s[p00 + 1] * w00 + s[p01 + 1] * w01 + s[p10 + 1] * w10 + s[p11 + 1] * w11;
      d[q + 2] = s[p00 + 2] * w00 + s[p01 + 2] * w01 + s[p10 + 2] * w10 + s[p11 + 2] * w11;
      d[q + 3] = 255;
      q += 4;
      X += h0;
      Y += h3;
      Z += h6;
    }
  }
}

/** 出力 1 画素あたり、入力の何画素ぶんを動くか（いちばん大きいところ）。縮小しすぎを防ぐ段の選択に使う */
export function sourceStep(h: Mat3, ow: number, oh: number): number {
  let m = 0;
  const pts = [
    [0.5, 0.5],
    [ow - 0.5, 0.5],
    [ow - 0.5, oh - 0.5],
    [0.5, oh - 0.5],
    [ow / 2, oh / 2],
  ];
  for (const [u, v] of pts) {
    const p = proj(h, u, v);
    const px = proj(h, u + 1, v);
    const py = proj(h, u, v + 1);
    m = Math.max(m, Math.hypot(px[0] - p[0], px[1] - p[1]), Math.hypot(py[0] - p[0], py[1] - p[1]));
  }
  return clamp(m, 1e-6, 1e6);
}

function proj(h: Mat3, x: number, y: number): [number, number] {
  const w = h[6] * x + h[7] * y + h[8];
  return [(h[0] * x + h[1] * y + h[2]) / w, (h[3] * x + h[4] * y + h[5]) / w];
}
