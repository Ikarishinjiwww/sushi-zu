/**
 * 門番: 描き役から返ってきた絵を、イラスト一覧に入れる前に確かめる（透明度だけを見る。色は見ない）。
 *
 * なぜ: 描き役は「背景を透明に」とたのんでも、透明がこわれた絵（紙の外が黒いざらざら）や、
 * 全体にうすい膜（紺の地で四すみに雲が見える）のかかった絵を返すことがある。
 * 前の決まり「ふちの透明度の平均」は、絵が帯に入っただけの絵と膜のある絵を見分けられなかった
 * （実物で、まともな絵を落とした）。統括が 100 枚あまりで測り直して決めた次の値で見る。
 *
 * 測るもの（帯 = 各辺 4% の幅）:
 *   opaqueBand … 帯のうち a≥128 の割合
 *   hazeP50    … 帯のうち a<128 の点（haze）の a の中央値
 *   hazeShare8 … haze のうち a>8 の割合
 *   lowP99     … 帯のうち a<64 の点の a の 99 パーセンタイル
 *   rim        … 4 辺それぞれ「いちばん外の 2px で a≥128 の割合」の最大
 *   cover      … 全体で a≥128 の割合
 * 判定:
 *   broken  … opaqueBand ≥ 0.5 か cover < 0.03。膜が厚すぎる（lowP99 > 48）・取っても膜のまま、も同じ
 *   film    … hazeShare8 ≥ 0.15 か hazeP50 ≥ 3。lowP99 ≤ 48 なら膜を取って（cleanFilm）測り直す → cleaned
 *   clipped … rim ≥ 0.02（絵が画面の端で切れている）
 *   ok      … それ以外（絵が帯に入っているだけは ok）
 * 膜を取った画素は自前の PNG 道具で書き出すので、node でもブラウザでも同じ結果になる。
 */
import { decodePng, encodePng, Raster } from './png.ts';

export const GATE = {
  /** 帯の幅（各辺の長さに対する割合） */
  band: 0.04,
  /** 「不透明」とみなす透明度 */
  solid: 128,
  brokenBand: 0.5,
  minCover: 0.03,
  filmShare8: 0.15,
  filmP50: 3,
  /** 膜を取れる上限（lowP99 がこれより大きい膜は、取らずにこわれた扱い） */
  maxLowP99: 48,
  rimPx: 2,
  clippedRim: 0.02,
} as const;

export interface GateMeasure {
  opaqueBand: number;
  hazeP50: number;
  hazeShare8: number;
  lowP99: number;
  rim: number;
  cover: number;
}

/** 測った値だけで決まる判定（膜を取る前） */
export type GateClass = 'ok' | 'broken' | 'film' | 'clipped';
/** 1 枚の絵の最後の判定 */
export type GateVerdict = 'ok' | 'cleaned' | 'broken' | 'clipped';

const BROKEN: GateMeasure = { opaqueBand: 1, hazeP50: 0, hazeShare8: 0, lowP99: 0, rim: 1, cover: 0 };

/** ヒストグラム（256 の箱）の、下から p の位置の値（nearest-rank）。点が無ければ 0 */
function percentile(hist: Uint32Array, n: number, p: number): number {
  if (n <= 0) return 0;
  const rank = Math.max(1, Math.ceil(p * n));
  let acc = 0;
  for (let v = 0; v < 256; v += 1) {
    acc += hist[v];
    if (acc >= rank) return v;
  }
  return 255;
}

/** RGBA の配列を測る。大きさが合わない・空のときは「こわれた」値を返す（例外を出さない） */
export function measureGate(data: ArrayLike<number>, w: number, h: number): GateMeasure {
  if (!(w > 0 && h > 0) || data.length < w * h * 4) return { ...BROKEN };
  const bx = Math.max(1, Math.ceil(w * GATE.band));
  const by = Math.max(1, Math.ceil(h * GATE.band));
  const rx = Math.min(GATE.rimPx, w);
  const ry = Math.min(GATE.rimPx, h);
  let band = 0;
  let bandSolid = 0;
  let solid = 0;
  const haze = new Uint32Array(256);
  let hazeN = 0;
  const low = new Uint32Array(256);
  let lowN = 0;
  // 4 辺の外側 2px（top, bottom, left, right）
  const rimSolid = [0, 0, 0, 0];
  for (let y = 0; y < h; y += 1) {
    const inY = y >= by && y < h - by;
    for (let x = 0; x < w; x += 1) {
      const a = data[(y * w + x) * 4 + 3];
      const s = a >= GATE.solid;
      if (s) solid += 1;
      if (y < ry && s) rimSolid[0] += 1;
      if (y >= h - ry && s) rimSolid[1] += 1;
      if (x < rx && s) rimSolid[2] += 1;
      if (x >= w - rx && s) rimSolid[3] += 1;
      if (inY && x >= bx && x < w - bx) continue;
      band += 1;
      if (s) bandSolid += 1;
      else {
        haze[a] += 1;
        hazeN += 1;
      }
      if (a < 64) {
        low[a] += 1;
        lowN += 1;
      }
    }
  }
  let over8 = 0;
  for (let v = 9; v < 128; v += 1) over8 += haze[v];
  return {
    opaqueBand: band > 0 ? bandSolid / band : 1,
    hazeP50: percentile(haze, hazeN, 0.5),
    hazeShare8: hazeN > 0 ? over8 / hazeN : 0,
    lowP99: percentile(low, lowN, 0.99),
    rim: Math.max(rimSolid[0] / (w * ry), rimSolid[1] / (w * ry), rimSolid[2] / (h * rx), rimSolid[3] / (h * rx)),
    cover: solid / (w * h),
  };
}

/** 測った値の判定（膜を取る前） */
export function classifyGate(m: GateMeasure): GateClass {
  if (!(m.opaqueBand < GATE.brokenBand) || !(m.cover >= GATE.minCover)) return 'broken';
  if (m.hazeShare8 >= GATE.filmShare8 || m.hazeP50 >= GATE.filmP50) return 'film';
  if (m.rim >= GATE.clippedRim) return 'clipped';
  return 'ok';
}

/** 膜を取るしきい値（lowP99 から） */
export function filmLevels(lowP99: number): { lo: number; hi: number } {
  const lo = Math.min(52, Math.max(8, lowP99 + 4));
  return { lo, hi: Math.max(96, 3 * lo) };
}

/**
 * 膜を取る: a ≤ lo → 0、lo < a < hi → round((a − lo) × hi / (hi − lo))、a ≥ hi → そのまま。RGB は変えない。
 * 切れ目のない写しかえなので、やわらかい影は残る。新しい配列を返す。
 */
export function cleanFilm(data: ArrayLike<number>, lo: number, hi: number): Uint8Array {
  const out = Uint8Array.from(data as ArrayLike<number>);
  const k = hi / (hi - lo);
  for (let i = 3; i < out.length; i += 4) {
    const a = out[i];
    if (a <= lo) out[i] = 0;
    else if (a < hi) out[i] = Math.min(255, Math.round((a - lo) * k));
  }
  return out;
}

export interface GateResult {
  verdict: GateVerdict;
  /** 最初に測った値 */
  measure: GateMeasure;
  /** 膜を取ったときの、取ったあとの値としきい値 */
  after?: GateMeasure;
  lo?: number;
  hi?: number;
  /** 膜を取ったときの画素（一覧に入れるのはこちら） */
  data?: Uint8Array;
}

/** RGBA を判定する（膜を取れるものは取る）。純粋な関数 */
export function judgeRgba(data: ArrayLike<number>, w: number, h: number): GateResult {
  const measure = measureGate(data, w, h);
  const c = classifyGate(measure);
  if (c === 'ok' || c === 'broken' || c === 'clipped') return { verdict: c, measure };
  if (measure.lowP99 > GATE.maxLowP99) return { verdict: 'broken', measure };
  const { lo, hi } = filmLevels(measure.lowP99);
  const cleaned = cleanFilm(data, lo, hi);
  const after = measureGate(cleaned, w, h);
  const c2 = classifyGate(after);
  if (c2 === 'film' || c2 === 'broken') return { verdict: 'broken', measure, after, lo, hi };
  return { verdict: c2 === 'clipped' ? 'clipped' : 'cleaned', measure, after, lo, hi, data: cleaned };
}

/** canvas で読む（ブラウザだけ。PNG を自前で読めなかったときの控え） */
async function decodeByCanvas(bytes: Uint8Array): Promise<{ w: number; h: number; data: Uint8Array } | null> {
  try {
    if (typeof createImageBitmap !== 'function') return null;
    const bmp = await createImageBitmap(new Blob([bytes as BlobPart], { type: 'image/png' }), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
    try {
      const { width: w, height: h } = bmp;
      const c: OffscreenCanvas | HTMLCanvasElement =
        typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h });
      const g = c.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
      if (!g) return null;
      g.drawImage(bmp, 0, 0);
      return { w, h, data: new Uint8Array(g.getImageData(0, 0, w, h).data.buffer) };
    } finally {
      bmp.close();
    }
  } catch {
    return null;
  }
}

/**
 * PNG のバイト列を判定する。読めなければ null（例外は出さない）。
 * 膜を取ったとき（cleaned、または取ったあと clipped）は、取ったあとの PNG を bytes に入れて返す。
 */
export async function inspectPng(bytes: Uint8Array): Promise<(GateResult & { bytes: Uint8Array }) | null> {
  const img = (await decodePng(bytes)) ?? (await decodeByCanvas(bytes));
  if (!img) return null;
  const r = judgeRgba(img.data, img.w, img.h);
  if (!r.data) return { ...r, bytes };
  const ras = new Raster(img.w, img.h);
  ras.data.set(r.data);
  return { ...r, bytes: await encodePng(ras) };
}
