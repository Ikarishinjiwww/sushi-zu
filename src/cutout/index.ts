/**
 * 写真から絵を切り抜く（CutoutApi の実装）。
 *
 *   import { cutout } from '../cutout/index.ts'
 *   const img = await cutout.load(file)
 *   const corners = cutout.detectPaper(img) ?? undefined
 *   const mode = cutout.suggestMode(img)
 *   const live = await cutout.preview(img, { mode, corners })     // ImageData（長辺 640）
 *   const result = await cutout.process(img, { mode, corners })   // 3 つの大きさの data URL
 *
 * 重い計算は Web Worker で行う（使えなければ、画面のスレッドで段ごとに手を返しながら）。
 *
 * たしかめ（preview）の追い越し: 新しい preview を呼ぶと、まだ終わっていない古い preview の Promise は
 * 「いちばん新しい preview の結果」で解決する（古い条件の絵が後から届いて上書きすることはない）。
 * 古いものを待っていた側は、何もしなくても最新の絵を受けとる。最新が失敗したときは、同じ例外で失敗する。
 *
 * strength（0..1、標準 0.5）は、どの方法でも「大きいほど、うすい線・うすい色を多く残す」向き。
 */
import type { CutoutApi, CutoutMode, CutoutOptions, CutoutResult, LoadedImage, Pt } from '../contracts/assets.ts';
import { ASSET_LIMITS } from '../contracts/assets.ts';
import { checkFile, type EncodedSizes, encodeSizes, friendlyLoadError, isUserFacing, loadImageFile, SMALL_SIDE, smallVersions } from './codec.ts';
import { detectPaperRaster, suggestModeRaster } from './detect.ts';
import { Engine, type RunReply, SUPERSEDED } from './engine.ts';
import type { Quad } from './geometry.ts';
import { cleanOptions, type PipelineStats, rectifiedSize } from './pipeline.ts';
import { createRaster, type Raster } from './raster.ts';

export type { PipelineStats } from './pipeline.ts';

const engine = new Engine();

const EMPTY_MESSAGE = '線や色が残りませんでした。「イラストの種類」を変えるか、「線の濃さ」を上げてください';

/** LoadedImage が本当にその形か（外から来た値を信じない） */
function rasterOf(img: LoadedImage): Raster {
  const d = img?.data;
  if (
    !d ||
    !(d.data instanceof Uint8ClampedArray) ||
    !(d.width > 0 && d.height > 0) ||
    d.data.length !== d.width * d.height * 4
  ) {
    throw new Error('写真がまだ読み込まれていません。もう一度選んでください');
  }
  return d;
}

/** 検出・見分けのための小さい版（長辺 ≤ 480）。画像ごとに 1 回だけ作る */
function smallOf(r: Raster): Raster {
  let s: Raster | undefined = smallVersions.get(r.data);
  if (!s) {
    s = boxShrink(r, SMALL_SIDE);
    smallVersions.set(r.data, s);
  }
  return s;
}

/** 紙さがしの結果（小さい版の座標）と方法の見当。画像ごとに 1 回だけ（Worker で読んだときは、そこで出したもの） */
const detectCache = new WeakMap<object, { corners: Quad } | null>();
const modeCache = new WeakMap<object, CutoutMode>();
function detectSmall(r: Raster): { small: Raster; corners: Quad | null } {
  const small = smallOf(r);
  let det = detectCache.get(r.data);
  if (det === undefined) {
    det = detectPaperRaster(small);
    detectCache.set(r.data, det ? { corners: det.corners } : null);
  }
  return { small, corners: det ? det.corners : null };
}

/** 整数倍の箱で縮める（速い。検出用） */
function boxShrink(r: Raster, maxSide: number): Raster {
  const k = Math.max(1, Math.ceil(Math.max(r.width, r.height) / maxSide));
  if (k === 1) return r;
  const w = Math.floor(r.width / k);
  const h = Math.floor(r.height / k);
  const out = createRaster(w, h);
  const acc = new Float32Array(w * 3);
  const src = r.data;
  const inv = 1 / (k * k);
  for (let y = 0; y < h; y += 1) {
    acc.fill(0);
    for (let j = 0; j < k; j += 1) {
      let p = ((y * k + j) * r.width) * 4;
      for (let x = 0; x < w; x += 1) {
        for (let i = 0; i < k; i += 1) {
          acc[x * 3] += src[p];
          acc[x * 3 + 1] += src[p + 1];
          acc[x * 3 + 2] += src[p + 2];
          p += 4;
        }
      }
    }
    for (let x = 0; x < w; x += 1) {
      const q = (y * w + x) * 4;
      out.data[q] = acc[x * 3] * inv;
      out.data[q + 1] = acc[x * 3 + 1] * inv;
      out.data[q + 2] = acc[x * 3 + 2] * inv;
      out.data[q + 3] = 255;
    }
  }
  return out;
}

function scaleQuad(q: Quad, sx: number, sy: number): Quad {
  return q.map((p) => ({ x: p.x * sx, y: p.y * sy })) as Quad;
}

/**
 * 読みこみ。Worker の中で読み（画面を止めない）、読めなければ画面のスレッドの <img> でもう一度ためす
 * （Worker では読めない形式があるため）。
 */
async function load(file: Blob): Promise<LoadedImage> {
  checkFile(file);
  let got: Awaited<ReturnType<Engine['load']>> = null;
  try {
    got = await engine.load(file);
  } catch (e) {
    // 使う人が直すこと（小さすぎる など）はそのまま。それ以外は画面のスレッドでもう一度
    const retry = (e && typeof e === 'object' && (e as { decodeFailure?: boolean }).decodeFailure) || !isUserFacing(e);
    if (!retry) throw e;
    got = null;
  }
  if (!got) {
    try {
      return await loadImageFile(file);
    } catch (e) {
      throw new Error(friendlyLoadError(e, file));
    }
  }
  smallVersions.set(got.image.data, got.small);
  detectCache.set(got.image.data, got.corners ? { corners: got.corners } : null);
  modeCache.set(got.image.data, got.mode);
  return { w: got.image.width, h: got.image.height, data: got.image };
}

function detectPaper(img: LoadedImage): [Pt, Pt, Pt, Pt] | null {
  const r = rasterOf(img);
  const { small, corners } = detectSmall(r);
  if (!corners) return null;
  return scaleQuad(corners, r.width / small.width, r.height / small.height);
}

function suggestMode(img: LoadedImage): CutoutMode {
  const r = rasterOf(img);
  const cached = modeCache.get(r.data);
  if (cached) return cached;
  try {
    const { small, corners } = detectSmall(r);
    const m = suggestModeRaster(small, corners);
    modeCache.set(r.data, m);
    return m;
  } catch {
    return 'line';
  }
}

export interface PreviewDetail {
  image: ImageData;
  /** 透明でない画素が 1 つもない */
  empty: boolean;
  stats: PipelineStats | null;
  /** 頼んでから受けとるまで（ms） */
  ms: number;
  /** 計算そのもの（ms） */
  workMs: number;
}

let previewSeq = 0;
let latestPreview: Promise<PreviewDetail> | null = null;

/** preview と同じ。統計と時間つき（確認ページ・session 用） */
function previewDetailed(img: LoadedImage, options: CutoutOptions, maxSide = 640): Promise<PreviewDetail> {
  const seq = ++previewSeq;
  const t0 = performance.now();
  let out: Promise<PreviewDetail>;
  try {
    const r = rasterOf(img);
    const side = Number.isFinite(maxSide) ? Math.max(32, Math.min(ASSET_LIMITS.orig.maxSide, Math.round(maxSide))) : 640;
    const opts = cleanOptions(options, r.width, r.height);
    out = engine.preview({ kind: 'run', img: r, opts, maxSide: side, sizes: false }).then((rep) => {
      if (rep === SUPERSEDED || seq !== previewSeq) return latestPreview as Promise<PreviewDetail>;
      return detailOf(rep, t0);
    });
  } catch (e) {
    out = Promise.reject(e);
  }
  latestPreview = out;
  return out;
}

function detailOf(rep: RunReply, t0: number): PreviewDetail {
  const im = rep.image;
  return {
    image: new ImageData(new Uint8ClampedArray(im.data.buffer as ArrayBuffer, im.data.byteOffset, im.width * im.height * 4), im.width, im.height),
    empty: rep.empty,
    stats: rep.stats,
    ms: Math.round(performance.now() - t0),
    workMs: Math.round(rep.workMs),
  };
}

export interface ProcessDetail extends CutoutResult {
  bytes: { thumb: number; screen: number; orig: number };
  ms: { work: number; encode: number; total: number };
}

async function finish(rep: RunReply, t0: number): Promise<ProcessDetail> {
  let enc: EncodedSizes;
  let encodeMs = rep.encodeMs;
  if (rep.encoded) enc = rep.encoded;
  else if (rep.sizes) {
    // Worker の中で書き出せなかった: 画面のスレッドで
    const t1 = performance.now();
    try {
      enc = await encodeSizes(rep.sizes);
    } catch (e) {
      throw new Error(isUserFacing(e) ? (e as Error).message : 'イラストを書き出せませんでした。ほかのアプリを閉じてから、もう一度お試しください');
    }
    encodeMs = performance.now() - t1;
  } else throw new Error(EMPTY_MESSAGE);
  const { thumb, screen, orig } = enc;
  return {
    thumb: thumb.data,
    screen: { mime: screen.mime, data: screen.data, w: screen.w, h: screen.h },
    orig: { mime: orig.mime, data: orig.data, w: orig.w, h: orig.h },
    bytes: { thumb: thumb.bytes, screen: screen.bytes, orig: orig.bytes },
    ms: { work: Math.round(rep.workMs), encode: Math.round(encodeMs), total: Math.round(performance.now() - t0) },
  };
}

/** process と同じ。バイト数と時間つき */
async function processDetailed(img: LoadedImage, options: CutoutOptions): Promise<ProcessDetail> {
  const t0 = performance.now();
  const r = rasterOf(img);
  const opts = cleanOptions(options, r.width, r.height);
  const rep = await engine.run({ kind: 'run', img: r, opts, maxSide: ASSET_LIMITS.orig.maxSide, sizes: true });
  if (rep.empty) throw new Error(EMPTY_MESSAGE);
  return finish(rep, t0);
}

async function fromImageDetailed(file: Blob): Promise<ProcessDetail> {
  const t0 = performance.now();
  const img = await load(file);
  const rep = await engine.run({ kind: 'sizes', img: img.data });
  if (rep.empty) throw new Error('画像がすべて透明で、何も見えませんでした。別の画像を選んでください');
  return finish(rep, t0);
}

const strip = (d: ProcessDetail): CutoutResult => ({ thumb: d.thumb, screen: d.screen, orig: d.orig });

export const cutout: CutoutApi = {
  load,
  detectPaper,
  suggestMode,
  preview: (img, options, maxSide) => previewDetailed(img, options, maxSide).then((d) => d.image),
  process: (img, options) => processDetailed(img, options).then(strip),
  fromImage: (file) => fromImageDetailed(file).then(strip),
};

/** 確認ページ・session 用の、くわしい版 */
export const cutoutDetail = {
  preview: previewDetailed,
  process: processDetailed,
  fromImage: fromImageDetailed,
  /** crop の座標の基準になる、まっすぐにしたあとの大きさ */
  rectifiedSize: (img: LoadedImage, corners?: [Pt, Pt, Pt, Pt] | null) => {
    const r = rasterOf(img);
    const o = cleanOptions({ mode: 'none', corners: corners ?? undefined }, r.width, r.height);
    return rectifiedSize(r.width, r.height, o.corners);
  },
  get usingWorker() {
    return engine.usingWorker;
  },
};
