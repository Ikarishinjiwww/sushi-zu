/**
 * テスト用の合成画像（純粋な処理。テストからだけ使う）。
 */
import { createRaster, type Raster } from './raster.ts';

export function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function gauss(r: () => number): number {
  const u = Math.max(1e-9, r());
  const v = r();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

export function fill(w: number, h: number, c: [number, number, number]): Raster {
  const r = createRaster(w, h);
  for (let i = 0; i < w * h; i += 1) {
    r.data[i * 4] = c[0];
    r.data[i * 4 + 1] = c[1];
    r.data[i * 4 + 2] = c[2];
    r.data[i * 4 + 3] = 255;
  }
  return r;
}

/** 太さ width の線分を、色 c・被覆率 op で上に描く（なめらかなふち）。truth があれば被覆率 ≥ 0.5 を 1 にする */
export function line(img: Raster, x0: number, y0: number, x1: number, y1: number, width: number, c: [number, number, number], op = 1, truth?: Uint8Array): void {
  const minX = Math.max(0, Math.floor(Math.min(x0, x1) - width - 2));
  const maxX = Math.min(img.width - 1, Math.ceil(Math.max(x0, x1) + width + 2));
  const minY = Math.max(0, Math.floor(Math.min(y0, y1) - width - 2));
  const maxY = Math.min(img.height - 1, Math.ceil(Math.max(y0, y1) + width + 2));
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len2 = dx * dx + dy * dy || 1;
  for (let y = minY; y <= maxY; y += 1) {
    for (let x = minX; x <= maxX; x += 1) {
      const px = x + 0.5;
      const py = y + 0.5;
      const t = Math.max(0, Math.min(1, ((px - x0) * dx + (py - y0) * dy) / len2));
      const dist = Math.hypot(px - (x0 + t * dx), py - (y0 + t * dy));
      const cov = Math.max(0, Math.min(1, width / 2 + 0.5 - dist));
      if (cov <= 0) continue;
      const a = cov * op;
      const p = (y * img.width + x) * 4;
      for (let k = 0; k < 3; k += 1) img.data[p + k] = img.data[p + k] * (1 - a) + c[k] * a;
      if (truth && cov >= 0.5) truth[y * img.width + x] = 1;
    }
  }
}

/** 塗りつぶした円（なめらかなふち） */
export function disc(img: Raster, cx: number, cy: number, rad: number, c: [number, number, number], truth?: Uint8Array): void {
  for (let y = Math.max(0, Math.floor(cy - rad - 2)); y <= Math.min(img.height - 1, cy + rad + 2); y += 1) {
    for (let x = Math.max(0, Math.floor(cx - rad - 2)); x <= Math.min(img.width - 1, cx + rad + 2); x += 1) {
      const dist = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
      const a = Math.max(0, Math.min(1, rad + 0.5 - dist));
      if (a <= 0) continue;
      const p = (y * img.width + x) * 4;
      for (let k = 0; k < 3; k += 1) img.data[p + k] = img.data[p + k] * (1 - a) + c[k] * a;
      if (truth && a >= 0.5) truth[y * img.width + x] = 1;
    }
  }
}

/** 画素ごとに掛け算（影） */
export function shade(img: Raster, f: (x: number, y: number) => number): void {
  for (let y = 0; y < img.height; y += 1) {
    for (let x = 0; x < img.width; x += 1) {
      const k = f(x, y);
      const p = (y * img.width + x) * 4;
      for (let c = 0; c < 3; c += 1) img.data[p + c] = img.data[p + c] * k;
    }
  }
}

export function addNoise(img: Raster, sigma: number, seed = 1): void {
  const r = rng(seed);
  for (let i = 0; i < img.width * img.height; i += 1) {
    const g = gauss(r) * sigma;
    for (let c = 0; c < 3; c += 1) img.data[i * 4 + c] = img.data[i * 4 + c] + g + gauss(r) * sigma * 0.3;
  }
}

export function alphaAt(img: Raster, x: number, y: number): number {
  return img.data[(y * img.width + x) * 4 + 3];
}

export function rgbaAt(img: Raster, x: number, y: number): [number, number, number, number] {
  const p = (y * img.width + x) * 4;
  return [img.data[p], img.data[p + 1], img.data[p + 2], img.data[p + 3]];
}
