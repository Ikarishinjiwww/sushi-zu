/**
 * DOM にさわるところ: 画像ファイルを読む（向きを直し、長辺 4000px まで）と、
 * PNG / WebP（透明つき）の data URL にする（バイト数の上限に収まるまで、質と大きさを下げる）。
 */
import { ASSET_LIMITS, type AssetData, type LoadedImage } from '../contracts/assets.ts';
import { type Raster, resize } from './raster.ts';

const MAX_FILE_BYTES = 60 * 1024 * 1024;
const MAX_PIXELS = 120_000_000;
const MAX_DIM = 20_000;
const MIN_DIM = 16;
/** 読みこみの長辺の上限（契約: LoadedImage は 4000px まで。紙の中の絵が小さくても印刷でぼけないように） */
export const LOAD_MAX_SIDE = 4000;
/** 検出用の小さい版の長辺 */
export const SMALL_SIDE = 480;
/** 読みこんだ画像（の画素の配列）→ 小さい版 */
export const smallVersions = new WeakMap<object, Raster>();

type AnyCanvas = HTMLCanvasElement | OffscreenCanvas;
type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

function makeCanvas(w: number, h: number): AnyCanvas {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  // Worker の中で OffscreenCanvas が無い（Safari 16.3 まで）: document にさわらず、画面のスレッドに回す
  if (typeof document === 'undefined') throw new CanvasUnavailable();
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function ctx2d(c: AnyCanvas, readback = false): Ctx2D {
  const ctx = (c as HTMLCanvasElement).getContext('2d', { willReadFrequently: readback }) as Ctx2D | null;
  if (!ctx) throw new CanvasUnavailable();
  return ctx;
}

/** 使い終わった大きな canvas のメモリを、GC を待たずに返す（iOS は canvas のメモリの上限がきびしい） */
function release(c: unknown): void {
  if (!c || typeof c !== 'object' || !('width' in c) || typeof (c as { getContext?: unknown }).getContext !== 'function') return;
  try {
    (c as AnyCanvas).width = 0;
    (c as AnyCanvas).height = 0;
  } catch {
    /* 返せなくても動く */
  }
}

function isHeic(file: Blob): boolean {
  const t = (file.type || '').toLowerCase();
  const name = (file as File).name?.toLowerCase?.() ?? '';
  return t.includes('heic') || t.includes('heif') || name.endsWith('.heic') || name.endsWith('.heif');
}

interface Decoded {
  source: CanvasImageSource;
  w: number;
  h: number;
  close(): void;
}

async function decode(file: Blob): Promise<Decoded> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
      return { source: bmp, w: bmp.width, h: bmp.height, close: () => bmp.close() };
    } catch {
      /* <img> でもう一度ためす */
    }
  }
  if (typeof document === 'undefined' || typeof Image === 'undefined') throw new Error('decode');
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    return { source: img, w: img.naturalWidth, h: img.naturalHeight, close: () => URL.revokeObjectURL(url) };
  } catch (e) {
    URL.revokeObjectURL(url);
    throw e;
  }
}

/** 読む前の検査（形式・大きさ）。だめなら日本語の例外 */
export function checkFile(file: Blob): void {
  if (!file || typeof (file as Blob).size !== 'number' || typeof (file as Blob).arrayBuffer !== 'function') {
    throw new Error('ファイルを読み込めませんでした。もう一度選んでください');
  }
  if (file.size === 0) throw new Error('ファイルが空でした。別の写真を選んでください');
  if (file.size > MAX_FILE_BYTES) throw new Error('ファイルが大きすぎます（60MBまで）。写真のサイズを小さくしてから追加してください');
  const type = (file.type || '').toLowerCase();
  if (type && !type.startsWith('image/')) throw new Error('画像ファイルではありません。写真か画像を選んでください');
}

/** 絵として読めなかった（Worker の中なら、画面のスレッドの <img> でもう一度ためす） */
export class DecodeFailure extends Error {
  readonly decodeFailure = true;
}

/**
 * ここでは canvas が使えない（Worker に OffscreenCanvas が無い・2D が作れない）。
 * Worker の中なら画面のスレッドでやりなおし、画面のスレッドならこの一文をそのまま出す。
 */
export class CanvasUnavailable extends Error {
  readonly canvasUnavailable = true;
  constructor() {
    super('写真を処理する準備ができませんでした。ページを再読み込みして、もう一度お試しください');
  }
}

/** 使う人に見せてよい、こちらで書いた日本語の一文か（それ以外は、そのまま見せない） */
export function isUserFacing(e: unknown): boolean {
  const m = e instanceof Error ? e.message : '';
  return !!m && /[ぁ-んァ-ン一-龯]/.test(m) && m.length <= 80;
}

/** 写真の読みこみが（画面のスレッドでも）だめだったときに出す一文 */
export function friendlyLoadError(e: unknown, file: Blob): string {
  if (e && typeof e === 'object' && (e as { decodeFailure?: boolean }).decodeFailure) return decodeFailureMessage(file);
  if (isUserFacing(e)) return (e as Error).message;
  return '写真を読み込めませんでした。ほかのアプリを閉じるか、ページを再読み込みしてから、もう一度撮影してください';
}

export function decodeFailureMessage(file: Blob): string {
  return isHeic(file)
    ? 'この写真の形式（HEIC）は、このブラウザでは読み込めません。スクリーンショットを撮って、その画像を追加してください'
    : '画像を読み込めませんでした。壊れているか、対応していない形式の可能性があります。別の写真でお試しください';
}

/**
 * 読んで、向き（EXIF）を直し、長辺 4000px（LOAD_MAX_SIDE）まで段階的に縮める。検出用の小さい版（長辺 480）も作る。
 * Worker の中でも動く（OffscreenCanvas）。
 */
export async function decodeFile(file: Blob): Promise<{ image: ImageData; small: ImageData }> {
  let dec: Decoded;
  try {
    dec = await decode(file);
  } catch {
    throw new DecodeFailure(decodeFailureMessage(file));
  }
  try {
    const { w, h } = dec;
    if (!(w > 0 && h > 0)) throw new DecodeFailure(decodeFailureMessage(file));
    if (w * h > MAX_PIXELS || Math.max(w, h) > MAX_DIM) throw new Error('画像が大きすぎます。写真のサイズを小さくしてから追加してください');
    if (Math.min(w, h) < MIN_DIM) throw new Error('画像が小さすぎます。もっと大きく撮影してください');
    const target = LOAD_MAX_SIDE;
    const s = Math.min(1, target / Math.max(w, h));
    const tw = Math.max(1, Math.round(w * s));
    const th = Math.max(1, Math.round(h * s));
    // 半分ずつ縮めてから、最後に目標の大きさへ（一気に縮めると細い線がちらつく）
    let src: CanvasImageSource = dec.source;
    let cw = w;
    let ch = h;
    while (cw / 2 >= tw * 1.05 && ch / 2 >= th * 1.05) {
      const nw = Math.round(cw / 2);
      const nh = Math.round(ch / 2);
      const c = makeCanvas(nw, nh);
      const x = ctx2d(c);
      x.imageSmoothingEnabled = true;
      x.imageSmoothingQuality = 'high';
      x.drawImage(src, 0, 0, nw, nh);
      if (src !== dec.source) release(src);
      src = c;
      cw = nw;
      ch = nh;
    }
    const out = makeCanvas(tw, th);
    const ox = ctx2d(out, true);
    ox.imageSmoothingEnabled = true;
    ox.imageSmoothingQuality = 'high';
    ox.drawImage(src, 0, 0, tw, th);
    if (src !== dec.source) release(src);
    const image = ox.getImageData(0, 0, tw, th);
    const ss = Math.min(1, SMALL_SIDE / Math.max(tw, th));
    const sw = Math.max(1, Math.round(tw * ss));
    const sh = Math.max(1, Math.round(th * ss));
    const sc = makeCanvas(sw, sh);
    const sx = ctx2d(sc, true);
    sx.imageSmoothingEnabled = true;
    sx.imageSmoothingQuality = 'high';
    sx.drawImage(out, 0, 0, sw, sh);
    release(out);
    const small = sx.getImageData(0, 0, sw, sh);
    release(sc);
    return { image, small };
  } finally {
    dec.close();
  }
}

/** 画面のスレッドで読む（Worker が使えないとき・Worker で読めなかったとき） */
export async function loadImageFile(file: Blob): Promise<LoadedImage> {
  checkFile(file);
  const { image, small } = await decodeFile(file);
  smallVersions.set(image.data, small);
  return { w: image.width, h: image.height, data: image };
}

function blobOf(c: AnyCanvas, type: string, quality?: number): Promise<Blob | null> {
  if ('convertToBlob' in c) return c.convertToBlob({ type, quality }).catch(() => null);
  return new Promise((res) => {
    try {
      (c as HTMLCanvasElement).toBlob((b) => res(b), type, quality);
    } catch {
      res(null);
    }
  });
}

function dataUrlOf(b: Blob): Promise<string> {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result));
    r.onerror = () => rej(new Error('画像を書き出せませんでした'));
    r.readAsDataURL(b);
  });
}

function canvasOf(r: Raster): AnyCanvas {
  const c = makeCanvas(r.width, r.height);
  const x = ctx2d(c);
  const id = new ImageData(new Uint8ClampedArray(r.data.buffer as ArrayBuffer, r.data.byteOffset, r.width * r.height * 4), r.width, r.height);
  x.putImageData(id, 0, 0);
  return c;
}

let webpAlpha: Promise<boolean> | null = null;
/** WebP を透明つきで書き出せるか（書いて、読みもどして確かめる） */
export function supportsWebpAlpha(): Promise<boolean> {
  if (!webpAlpha) {
    webpAlpha = (async () => {
      try {
        const r: Raster = { data: new Uint8ClampedArray(8 * 8 * 4), width: 8, height: 8 };
        for (let i = 0; i < 64; i += 1) r.data.set([200, 30, 30, i < 32 ? 0 : 255], i * 4);
        const b = await blobOf(canvasOf(r), 'image/webp', 0.9);
        if (!b || b.type !== 'image/webp') return false;
        const bmp = await createImageBitmap(b);
        const c = makeCanvas(8, 8);
        const x = ctx2d(c, true);
        x.drawImage(bmp, 0, 0);
        bmp.close();
        const d = x.getImageData(0, 0, 8, 8).data;
        return d[3] < 30 && d[63 * 4 + 3] > 225;
      } catch {
        return false;
      }
    })();
  }
  return webpAlpha;
}

export interface Encoded extends AssetData {
  /** data URL の長さ（= 保存されるバイト数） */
  bytes: number;
}

/**
 * 上限（data URL の長さ）に収まるいちばん小さいものを選ぶ。
 * PNG と WebP(0.95) をくらべ、どちらも入らなければ WebP の質を下げ、それでも入らなければ縮める。
 */
export async function encodeUnder(r: Raster, maxBytes: number): Promise<Encoded> {
  const webp = await supportsWebpAlpha();
  let cur = r;
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const c = canvasOf(cur);
    const tries: { type: 'image/png' | 'image/webp'; q?: number }[] = [{ type: 'image/png' }];
    if (webp) tries.push({ type: 'image/webp', q: 0.95 });
    let best: { blob: Blob; type: 'image/png' | 'image/webp' } | null = null;
    for (const t of tries) {
      const b = await blobOf(c, t.type, t.q);
      if (!b || b.type !== t.type) continue;
      if (!best || b.size < best.blob.size) best = { blob: b, type: t.type };
    }
    if (webp && best && dataUrlLength(best.blob.size, best.type) > maxBytes) {
      for (const q of [0.88, 0.8, 0.7, 0.6]) {
        const b = await blobOf(c, 'image/webp', q);
        if (b && b.type === 'image/webp' && b.size < best.blob.size) best = { blob: b, type: 'image/webp' };
        if (dataUrlLength(best.blob.size, best.type) <= maxBytes) break;
      }
    }
    // 書き出しは済んだ（blob が持っている）: この大きさの canvas はもう使わない
    release(c);
    if (best && dataUrlLength(best.blob.size, best.type) <= maxBytes) {
      const data = await dataUrlOf(best.blob);
      if (data.length <= maxBytes) return { mime: best.type, data, w: cur.width, h: cur.height, bytes: data.length };
    }
    if (!best && attempt > 0) break;
    // 入らない: 縮める（面積で 0.64 倍）
    const nw = Math.max(1, Math.round(cur.width * 0.8));
    const nh = Math.max(1, Math.round(cur.height * 0.8));
    if (nw < 16 || nh < 16) break;
    cur = resize(cur, nw, nh, true);
  }
  throw new Error('画像を圧縮できませんでした。もう一度お試しください');
}

function dataUrlLength(bytes: number, type: string): number {
  return `data:${type};base64,`.length + Math.ceil(bytes / 3) * 4;
}

export interface EncodedSizes {
  thumb: Encoded;
  screen: Encoded;
  orig: Encoded;
}

/** 3 つの大きさを、それぞれの上限に収めて書き出す */
export async function encodeSizes(sizes: { thumb: Raster; screen: Raster; orig: Raster }): Promise<EncodedSizes> {
  const [thumb, screen, orig] = await Promise.all([
    encodeUnder(sizes.thumb, ASSET_LIMITS.thumb.maxBytes),
    encodeUnder(sizes.screen, ASSET_LIMITS.screen.maxBytes),
    encodeUnder(sizes.orig, ASSET_LIMITS.orig.maxBytes),
  ]);
  return { thumb, screen, orig };
}

/** ここ（Worker の中など）で書き出せるか */
export function canEncodeHere(): boolean {
  return typeof OffscreenCanvas !== 'undefined' && typeof FileReader !== 'undefined' && typeof ImageData !== 'undefined';
}
