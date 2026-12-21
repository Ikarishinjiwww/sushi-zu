/**
 * 紙の4すみを探す / 線の絵か色つきの絵かを見分ける（純粋な処理）。
 *
 * 紙さがし: 長辺 400px に縮め、「紙らしさ」= 2·ln(最小ch) − ln(最大ch)（明るくて色みのないほど高い。
 * 影は掛け算なので対数では足し算になり、紙と机の差が影の中でも保たれる）をぼかして大津の2値化。
 * いちばん大きい明るい島の穴を埋め、輪郭の凸包から面積最大の四角形を選び、各辺に直線をあてはめて
 * すみを出す。四角形らしくない・ふちに切れている・机との差が小さいときは null（まちがうより出さない）。
 */
import type { CutoutMode, Pt } from '../contracts/assets.ts';
import {
  convexHull,
  fitLine,
  homography,
  insetQuad,
  intersectLines,
  isConvexQuad,
  maxAreaQuad,
  orderCorners,
  polygonArea,
  quadAngles,
  quadSize,
  type Quad,
  scaleTranslate,
  mul3,
} from './geometry.ts';
import { boxBlur1, createRaster, downscaleTo, fitSize, type Raster, Scratch } from './raster.ts';
import { warpInto } from './warp.ts';
import { darknessMap, normalizeIllumination, noiseStats } from './illum.ts';
import { dilate } from './mask.ts';

/** 作業の長辺（読みこみのときに作る小さい版と同じなら、縮めなおさない） */
const WORK = 480;

function otsu(v: Uint8Array): { t: number; sep: number } {
  const hist = new Float64Array(256);
  for (let i = 0; i < v.length; i += 1) hist[v[i]] += 1;
  const total = v.length;
  let sum = 0;
  for (let i = 0; i < 256; i += 1) sum += i * hist[i];
  let sumB = 0;
  let wB = 0;
  let best = -1;
  let t = 128;
  let m0 = 0;
  let m1 = 0;
  for (let i = 0; i < 256; i += 1) {
    wB += hist[i];
    if (wB === 0) continue;
    const wF = total - wB;
    if (wF === 0) break;
    sumB += i * hist[i];
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) ** 2;
    if (between > best) {
      best = between;
      t = i;
      m0 = mB;
      m1 = mF;
    }
  }
  return { t, sep: m1 - m0 };
}

export interface PaperDetection {
  corners: Quad;
  /** 判断に使った値（デバッグ用） */
  why: Record<string, number>;
}

/** 紙の4すみ（img の px）。自信がなければ null */
export function detectPaperRaster(img: Raster): PaperDetection | null {
  if (img.width < 32 || img.height < 32) return null;
  const small = downscaleTo(img, WORK);
  const w = small.width;
  const h = small.height;
  const n = w * h;
  const sc = new Scratch();
  // 紙らしさ
  const raw = sc.f32('dp.raw', n);
  const px = small.data;
  for (let i = 0, p = 0; i < n; i += 1, p += 4) {
    const r = px[p] + 1;
    const g = px[p + 1] + 1;
    const b = px[p + 2] + 1;
    const mn = Math.min(r, g, b);
    const mx = Math.max(r, g, b);
    // 2ln(min) - ln(max) は ln(256) ≈ 5.5 から下がる。-1..5.5 を 0..255 に
    const s = 2 * Math.log(mn) - Math.log(mx);
    raw[i] = Math.max(0, Math.min(255, ((s + 1) / 6.5) * 255));
  }
  const blur = sc.f32('dp.blur', n);
  const tmp = sc.f32('dp.tmp', n);
  boxBlur1(raw, blur, w, h, 2, tmp);
  const score = new Uint8Array(n);
  for (let i = 0; i < n; i += 1) score[i] = blur[i];
  const { t, sep } = otsu(score);
  if (sep < 30) return null;
  const bin = new Uint8Array(n);
  for (let i = 0; i < n; i += 1) bin[i] = score[i] > t ? 1 : 0;
  // 細いつながりを切る（開く: 縮めて太らせる）
  const inv = new Uint8Array(n);
  for (let i = 0; i < n; i += 1) inv[i] = bin[i] ? 0 : 1;
  const u8tmp = new Uint8Array(n);
  const er = new Uint8Array(n);
  dilate(inv, er, w, h, 2, u8tmp);
  for (let i = 0; i < n; i += 1) er[i] = er[i] ? 0 : 1;
  const opened = new Uint8Array(n);
  dilate(er, opened, w, h, 2, u8tmp);
  for (let i = 0; i < n; i += 1) opened[i] = opened[i] & bin[i];

  // いちばん大きい島（4 連結）
  const lab = new Int32Array(n);
  let bestLab = 0;
  let bestArea = 0;
  let next = 1;
  const queue = new Int32Array(n);
  for (let s0 = 0; s0 < n; s0 += 1) {
    if (!opened[s0] || lab[s0]) continue;
    let qh = 0;
    let qt = 0;
    queue[qt++] = s0;
    lab[s0] = next;
    while (qh < qt) {
      const i = queue[qh++];
      const x = i % w;
      const y = (i - x) / w;
      if (x > 0 && opened[i - 1] && !lab[i - 1]) {
        lab[i - 1] = next;
        queue[qt++] = i - 1;
      }
      if (x < w - 1 && opened[i + 1] && !lab[i + 1]) {
        lab[i + 1] = next;
        queue[qt++] = i + 1;
      }
      if (y > 0 && opened[i - w] && !lab[i - w]) {
        lab[i - w] = next;
        queue[qt++] = i - w;
      }
      if (y < h - 1 && opened[i + w] && !lab[i + w]) {
        lab[i + w] = next;
        queue[qt++] = i + w;
      }
    }
    if (qt > bestArea) {
      bestArea = qt;
      bestLab = next;
    }
    next += 1;
  }
  if (bestLab === 0) return null;
  const areaFrac = bestArea / n;
  if (areaFrac < 0.06 || areaFrac > 0.97) return null;

  // 穴を埋める: 島の外を、画像のふちから塗る
  const outside = new Uint8Array(n);
  {
    let qh = 0;
    let qt = 0;
    const push = (i: number) => {
      if (!outside[i] && lab[i] !== bestLab) {
        outside[i] = 1;
        queue[qt++] = i;
      }
    };
    for (let x = 0; x < w; x += 1) {
      push(x);
      push((h - 1) * w + x);
    }
    for (let y = 0; y < h; y += 1) {
      push(y * w);
      push(y * w + w - 1);
    }
    while (qh < qt) {
      const i = queue[qh++];
      const x = i % w;
      const y = (i - x) / w;
      if (x > 0) push(i - 1);
      if (x < w - 1) push(i + 1);
      if (y > 0) push(i - w);
      if (y < h - 1) push(i + w);
    }
  }
  // 輪郭の画素（画素の外側のふちの中点を使う）
  const boundary: Pt[] = [];
  let onFrame = 0;
  let filledArea = 0;
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const i = y * w + x;
      if (outside[i]) continue;
      filledArea += 1;
      const edge = x === 0 || y === 0 || x === w - 1 || y === h - 1 || outside[i - 1] || outside[i + 1] || outside[i - w] || outside[i + w];
      if (!edge) continue;
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) onFrame += 1;
      boundary.push({ x: x + 0.5, y: y + 0.5 });
    }
  }
  if (boundary.length < 40) return null;
  const frameFrac = onFrame / boundary.length;
  if (frameFrac > 0.04) return null;
  const hull = convexHull(boundary);
  const q0 = maxAreaQuad(hull);
  if (!q0) return null;
  // 各辺に直線をあてはめる（辺の中ほど 15%〜85% の輪郭点で）
  const lines: { p: Pt; d: Pt; rms: number }[] = [];
  for (let s = 0; s < 4; s += 1) {
    const a = q0[s];
    const b = q0[(s + 1) % 4];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len < 10) return null;
    const ux = (b.x - a.x) / len;
    const uy = (b.y - a.y) / len;
    const pts: Pt[] = [];
    for (const p of boundary) {
      const t2 = (p.x - a.x) * ux + (p.y - a.y) * uy;
      const dn = -(p.x - a.x) * uy + (p.y - a.y) * ux;
      if (t2 > len * 0.15 && t2 < len * 0.85 && Math.abs(dn) < 3) pts.push(p);
    }
    const fl = pts.length >= 8 ? fitLine(pts) : null;
    if (!fl || pts.length < len * 0.35) return null;
    lines.push(fl);
  }
  const cs: Pt[] = [];
  for (let s = 0; s < 4; s += 1) {
    const c = intersectLines(lines[(s + 3) % 4], lines[s]);
    if (!c) return null;
    cs.push(c);
  }
  const quad = orderCorners(cs);
  if (!isConvexQuad(quad)) return null;
  const qArea = Math.abs(polygonArea(quad));
  const fill = filledArea / qArea;
  const angles = quadAngles(quad);
  const sides = [0, 1, 2, 3].map((k) => Math.hypot(quad[(k + 1) % 4].x - quad[k].x, quad[(k + 1) % 4].y - quad[k].y));
  const maxRms = Math.max(...lines.map((l) => l.rms));
  const why = { areaFrac, frameFrac, fill, minAngle: Math.min(...angles), maxAngle: Math.max(...angles), minSide: Math.min(...sides), maxRms, sep };
  if (fill < 0.93 || fill > 1.06) return null;
  if (why.minAngle < 50 || why.maxAngle > 130) return null;
  if (why.minSide < Math.max(w, h) * 0.15) return null;
  if (maxRms > 1.6) return null;
  for (const c of quad) if (c.x < -2 || c.y < -2 || c.x > w + 2 || c.y > h + 2) return null;
  // もとの大きさへ。紙のふちの影や机が入らないよう、少し内側へ
  const sx = img.width / w;
  const sy = img.height / h;
  const full = quad.map((p) => ({ x: p.x * sx, y: p.y * sy })) as Quad;
  return { corners: insetQuad(full, 0.008), why };
}

/** 4すみ（なければ全体）を、長辺 maxSide のまっすぐな画像にする */
export function rectifySmall(img: Raster, corners: Quad | null, maxSide: number): Raster {
  if (!corners) return downscaleTo(img, maxSide);
  const sz = quadSize(corners);
  const fit = fitSize(sz.w, sz.h, maxSide);
  const rect: Pt[] = [
    { x: 0, y: 0 },
    { x: sz.w, y: 0 },
    { x: sz.w, y: sz.h },
    { x: 0, y: sz.h },
  ];
  const hm = homography(rect, corners);
  if (!hm) return downscaleTo(img, maxSide);
  // 縮めすぎによるちらつきを防ぐため、先に入力を縮める
  const step = Math.max(sz.w / fit.w, sz.h / fit.h);
  let src = img;
  if (step > 2) src = downscaleTo(img, Math.max(img.width, img.height) / (step / 1.5));
  const f = src.width / img.width;
  const hh = mul3(scaleTranslate(f, f, 0, 0), mul3(hm, scaleTranslate(sz.w / fit.w, sz.h / fit.h, 0, 0)));
  const out = createRaster(fit.w, fit.h);
  warpInto(src, hh, out);
  return out;
}

/**
 * 線の絵（'line'）か、色つきの絵（'color'）か。
 * 紙が見つかればその中だけを見る。紙でない画素のうち、色みの強いもの、または太い（縮めても残る）
 * ものが多ければ 'color'。
 */
export function suggestModeRaster(img: Raster, corners?: Quad | null): CutoutMode {
  const c = corners === undefined ? (detectPaperRaster(img)?.corners ?? null) : corners;
  const r = rectifySmall(img, c, 480);
  const sc = new Scratch();
  normalizeIllumination(r, sc);
  const n = r.width * r.height;
  const d = new Float32Array(n);
  darknessMap(r, d);
  const ns = noiseStats(d, new Int32Array(512));
  const thr = Math.max(0.12, ns.mode + 5 * ns.sigma);
  const ink = new Uint8Array(n);
  let inkCount = 0;
  let colourful = 0;
  const px = r.data;
  // ふち 2% は机やふちの影が残りやすいので数えない
  const band = Math.round(Math.max(r.width, r.height) * 0.02);
  for (let y = band; y < r.height - band; y += 1) {
    for (let x = band; x < r.width - band; x += 1) {
      const i = y * r.width + x;
      if (d[i] < thr) continue;
      ink[i] = 1;
      inkCount += 1;
      const p = i * 4;
      const mx = Math.max(px[p], px[p + 1], px[p + 2]);
      const mn = Math.min(px[p], px[p + 1], px[p + 2]);
      if (mx > 0 && (mx - mn) / mx > 0.3 && mx - mn > 40) colourful += 1;
    }
  }
  if (inkCount < n * 0.002) return 'line';
  // 太さ: 半径 3 で縮めて残る割合
  const inv = new Uint8Array(n);
  for (let i = 0; i < n; i += 1) inv[i] = ink[i] ? 0 : 1;
  const grown = new Uint8Array(n);
  dilate(inv, grown, r.width, r.height, 3, new Uint8Array(n));
  let thick = 0;
  for (let i = 0; i < n; i += 1) if (ink[i] && !grown[i]) thick += 1;
  const fracColour = colourful / inkCount;
  const fracThick = thick / inkCount;
  return fracColour > 0.2 || fracThick > 0.2 ? 'color' : 'line';
}
