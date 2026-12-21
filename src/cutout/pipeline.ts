/**
 * 切り抜きの流れ（純粋な処理）。
 *   まっすぐに直す → 切りとる → 光のむらをとる → 透明度（line / color / none）→ ごみ消し → 余白の切りつめ
 * ジェネレーターで、段ごとに yield する（Worker の中では一気に、なければ段の間で画面に手を返す）。
 */
import { ASSET_LIMITS, type CutoutMode, type CutoutOptions, type Pt } from '../contracts/assets.ts';
import { homography, isConvexQuad, mul3, orderCorners, polygonArea, quadSize, type Mat3, type Quad, scaleTranslate } from './geometry.ts';
import { darknessMap, normalizeIllumination, noiseStats } from './illum.ts';
import { colorMask, despeckleAlpha, lineMask, lineThresholds, opaqueMask, parseHex, visibleBox } from './mask.ts';
import { clamp, cloneRaster, createRaster, cropRaster, downscaleTo, fitSize, padTransparent, type Raster, resize, Scratch } from './raster.ts';
import { sourceStep, warpInto } from './warp.ts';

export interface CleanOptions {
  mode: CutoutMode;
  corners: Quad | null;
  crop: { x: number; y: number; w: number; h: number } | null;
  strength: number;
  ink: [number, number, number] | null;
  trim: boolean;
}

const finitePt = (p: unknown): p is Pt =>
  !!p && typeof p === 'object' && Number.isFinite((p as Pt).x) && Number.isFinite((p as Pt).y);

/** 外から来た options を信じない: 形と範囲を直す。おかしな値は無視する */
export function cleanOptions(o: Partial<CutoutOptions> | null | undefined, imgW: number, imgH: number): CleanOptions {
  const mode: CutoutMode = o && (o.mode === 'line' || o.mode === 'color' || o.mode === 'none') ? o.mode : 'line';
  let corners: Quad | null = null;
  if (o && Array.isArray(o.corners) && o.corners.length === 4 && o.corners.every(finitePt)) {
    // 順番がくずれていても並べなおす。ねじれた（凸でない）四角形は使わない
    const q = orderCorners(o.corners.map((p) => ({ x: clamp(p.x, -imgW, imgW * 2), y: clamp(p.y, -imgH, imgH * 2) })));
    if (isConvexQuad(q) && Math.abs(polygonArea(q)) >= imgW * imgH * 0.005) corners = q;
  }
  const strength = o && typeof o.strength === 'number' && Number.isFinite(o.strength) ? clamp(o.strength, 0, 1) : 0.5;
  let crop: CleanOptions['crop'] = null;
  if (o && o.crop && [o.crop.x, o.crop.y, o.crop.w, o.crop.h].every((v) => typeof v === 'number' && Number.isFinite(v))) {
    crop = { ...o.crop };
  }
  return {
    mode,
    corners,
    crop,
    strength,
    ink: mode === 'line' ? parseHex(o?.inkColor) : null,
    trim: o?.trim !== false,
  };
}

/** まっすぐに直したあとの大きさ（crop の座標の基準） */
export function rectifiedSize(imgW: number, imgH: number, corners: Quad | null): { w: number; h: number } {
  return corners ? quadSize(corners) : { w: imgW, h: imgH };
}

/** 縮小の段を持っておく（同じ画像で何度もたしかめるとき、縮めなおさない） */
export class Pyramid {
  readonly levels: Raster[];
  constructor(base: Raster) {
    this.levels = [base];
  }
  /** たしかめ用の段（1/2〜1/8）を前もって作る（読みこみ直後、Worker が空いているうちに） */
  warm(): void {
    this.pick(8);
  }
  /** 1 出力画素が入力の step 画素ぶんのとき、step/2^k ≥ 1 になる最も小さい段 */
  pick(step: number): Raster {
    let k = 0;
    while (step / 2 ** (k + 1) >= 1.0 && k < 6) k += 1;
    while (this.levels.length <= k) {
      const prev = this.levels[this.levels.length - 1];
      if (prev.width < 64 || prev.height < 64) break;
      this.levels.push(resize(prev, Math.ceil(prev.width / 2), Math.ceil(prev.height / 2)));
    }
    return this.levels[Math.min(k, this.levels.length - 1)];
  }
}

export interface PipelineStats {
  ms: Record<string, number>;
  /** 光のむら取りで「絵がある」と外したますの割合 */
  flagged: number;
  noise: number;
  /** 余白を切る前の大きさと、切った箱 */
  full: { w: number; h: number };
  /** 計算した範囲（まっすぐにしたあとの座標）。full はこれを縮めた大きさ */
  region: { x: number; y: number; w: number; h: number };
  box: { x: number; y: number; w: number; h: number } | null;
}

/** 1 回の計算の長辺の上限 */
export const MAX_WORK_SIDE = 4000;

export interface PipelineResult {
  image: Raster;
  /** 何も見えるものが残らなかった（すべて透明） */
  empty: boolean;
  stats: PipelineStats;
}

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/**
 * 切り抜きの本体。maxSide は出力の長辺（たしかめは 640、仕上げは 2400）。
 * yield のたびに、呼ぶ側は画面に手を返してよい。
 */
export function* runCutout(
  src: Raster,
  options: CleanOptions,
  maxSide: number,
  sc: Scratch = new Scratch(),
  pyramid: Pyramid = new Pyramid(src),
): Generator<string, PipelineResult, void> {
  const ms: Record<string, number> = {};
  let t = now();
  const lap = (name: string) => {
    const t2 = now();
    ms[name] = Math.round((t2 - t) * 10) / 10;
    t = t2;
  };
  // 1-2. まっすぐに直して切りとる（1 回の再標本化で）
  const rect = rectifiedSize(src.width, src.height, options.corners);
  let cx = 0;
  let cy = 0;
  let cw = rect.w;
  let ch = rect.h;
  if (options.crop) {
    const x0 = clamp(Math.round(options.crop.x), 0, rect.w - 1);
    const y0 = clamp(Math.round(options.crop.y), 0, rect.h - 1);
    const x1 = clamp(Math.round(options.crop.x + options.crop.w), x0 + 1, rect.w);
    const y1 = clamp(Math.round(options.crop.y + options.crop.h), y0 + 1, rect.h);
    if (x1 - x0 >= 4 && y1 - y0 >= 4) {
      cx = x0;
      cy = y0;
      cw = x1 - x0;
      ch = y1 - y0;
    }
  }
  // 計算の大きさの上限（読みこみの上限と同じ。仕上げは processFull が切りとってから呼ぶ）
  const side = Math.min(maxSide, MAX_WORK_SIDE);
  const { w: ow, h: oh } = fitSize(cw, ch, side);
  let rectToSrc: Mat3 = scaleTranslate(1, 1, 0, 0);
  if (options.corners) {
    const hm = homography(
      [
        { x: 0, y: 0 },
        { x: rect.w, y: 0 },
        { x: rect.w, y: rect.h },
        { x: 0, y: rect.h },
      ],
      options.corners,
    );
    if (hm) rectToSrc = hm;
  }
  const outToSrc = mul3(rectToSrc, scaleTranslate(cw / ow, ch / oh, cx, cy));
  const level = pyramid.pick(sourceStep(outToSrc, ow, oh));
  const f = level.width / src.width;
  const fy = level.height / src.height;
  const img = createRaster(ow, oh);
  warpInto(level, mul3(scaleTranslate(f, fy, 0, 0), outToSrc), img);
  lap('rectify');
  yield 'rectify';

  // 3. 光のむら
  const info = normalizeIllumination(img, sc);
  lap('illumination');
  yield 'illumination';

  // 4-6. 透明度
  const n = ow * oh;
  const d = sc.f32('pl.d', n);
  darknessMap(img, d);
  const noise = noiseStats(d, sc.i32('pl.hist', 512));
  const L = Math.max(ow, oh);
  const params = { strength: options.strength, noise, scaleSide: L };
  if (options.mode === 'line') {
    lineMask(img, d, params, options.ink, sc);
    lap('alpha');
    yield 'alpha';
    despeckleAlpha(img, sc, L, Math.min(0.5, lineThresholds(params).hi));
    lap('despeckle');
  } else if (options.mode === 'color') {
    colorMask(img, d, params, sc);
    lap('alpha');
  } else {
    opaqueMask(img);
    lap('alpha');
  }
  yield 'mask';

  // 7. 余白を切りつめる
  const box = visibleBox(img);
  let out = img;
  if (options.trim && box && (box.w < ow || box.h < oh)) out = cropRaster(img, box.x, box.y, box.w, box.h);
  lap('trim');
  return {
    image: out,
    empty: box === null,
    stats: { ms, flagged: info.flagged, noise: noise.sigma, full: { w: ow, h: oh }, region: { x: cx, y: cy, w: cw, h: ch }, box },
  };
}

/**
 * 仕上げ（印刷用）: 2 回に分けて、重い計算を絵のまわりだけにする。
 *   1. 長辺 1024 で全体を計算して、絵のある範囲（まっすぐにしたあとの座標）を知る
 *   2. その範囲 + まわりの紙（光のむらを見積もるため、紙の長辺の 6%）だけを、
 *      絵の部分が長辺 2400px（orig の上限）になる細かさで計算しなおす（写真の画素より細かくはしない）
 * 紙の中で絵が小さくても、写真の画素をむだにせず orig が大きくなる。
 */
export function* runCutoutFull(
  src: Raster,
  options: CleanOptions,
  sc: Scratch,
  pyramid: Pyramid,
): Generator<string, PipelineResult, void> {
  // 余白を切らないときは、紙（または crop）全体を 1 回で（orig の上限まで）
  if (!options.trim) return yield* runCutout(src, options, ASSET_LIMITS.orig.maxSide, sc, pyramid);
  const first = yield* runCutout(src, { ...options, trim: true }, 1024, sc, pyramid);
  const st = first.stats;
  if (first.empty || !st.box) return first;
  const kx = st.region.w / st.full.w;
  const ky = st.region.h / st.full.h;
  const bx = st.region.x + st.box.x * kx;
  const by = st.region.y + st.box.y * ky;
  const bw = st.box.w * kx;
  const bh = st.box.h * ky;
  const ctx = Math.max(st.region.w, st.region.h) * 0.06;
  const x0 = Math.max(st.region.x, Math.floor(bx - ctx));
  const y0 = Math.max(st.region.y, Math.floor(by - ctx));
  const x1 = Math.min(st.region.x + st.region.w, Math.ceil(bx + bw + ctx));
  const y1 = Math.min(st.region.y + st.region.h, Math.ceil(by + bh + ctx));
  // 絵の部分が 2400px になる倍率（1 より大きくはしない = 写真の画素より細かくしない）
  const s = Math.min(1, ASSET_LIMITS.orig.maxSide / Math.max(bw, bh, 1));
  const side = Math.min(MAX_WORK_SIDE, Math.max(64, Math.ceil(Math.max(x1 - x0, y1 - y0) * s)));
  yield 'locate';
  const second = yield* runCutout(src, { ...options, crop: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } }, side, sc, pyramid);
  second.stats.ms = { locate: Object.values(st.ms).reduce((a, b) => a + b, 0), ...second.stats.ms };
  return second;
}

/** ジェネレーターを一気に回す */
export function drain<T>(gen: Generator<string, T, void>): T {
  for (;;) {
    const r = gen.next();
    if (r.done) return r.value;
  }
}

/** 3つの大きさ（orig ≤ 2400、screen ≤ 1000、thumb ≤ 240）。透明度で重みをつけて縮める */
export function makeSizes(orig: Raster): { orig: Raster; screen: Raster; thumb: Raster } {
  const o = downscaleTo(orig, ASSET_LIMITS.orig.maxSide, true);
  const s = downscaleTo(o, ASSET_LIMITS.screen.maxSide, true);
  const t = downscaleTo(s, ASSET_LIMITS.thumb.maxSide, true);
  // 書き出す前に、透明なところの色を、ふちの色で埋める（WebP でふちに白がしみ出さない）
  const out = { orig: o === orig ? cloneRaster(o) : o, screen: s, thumb: t };
  const done = new Set<Raster>();
  for (const r of [out.orig, out.screen, out.thumb]) {
    if (done.has(r)) continue;
    done.add(r);
    padTransparent(r);
  }
  return out;
}

/** 透明つきの画像: 見えるところで切りつめる（なければ null） */
export function trimTransparent(img: Raster): Raster | null {
  const box = visibleBox(img, 10, 0.01);
  if (!box) return null;
  if (box.w === img.width && box.h === img.height) return img;
  return cropRaster(img, box.x, box.y, box.w, box.h);
}
