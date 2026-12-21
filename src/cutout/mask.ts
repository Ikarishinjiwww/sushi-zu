/**
 * 透明度を決める（線の絵 / 色つきの絵）、小さなごみを消す、余白を切りつめる。
 * 入力は normalizeIllumination のあとの画像（紙 = PAPER_LEVEL）と、darknessMap の d。
 */
import { clamp, lerp, type Raster, Scratch, smoothstep } from './raster.ts';
import { PAPER_LEVEL } from './illum.ts';

export interface MaskParams {
  /** 0..1。大きいほど、うすい線・うすい色を多く残す（線は濃くなる） */
  strength: number;
  /** 紙の雑音 */
  noise: { mode: number; sigma: number };
  /** 画像の長辺（px）。大きさに比例する量（半径・最小面積）の基準 */
  scaleSide: number;
}

export function parseHex(hex: string | undefined): [number, number, number] | null {
  if (typeof hex !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(hex)) return null;
  const v = parseInt(hex.slice(1), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

/** 画素の大きさに比例する半径（640px で 1、2400px で 3） */
export function scaleRadius(side: number, per = 750): number {
  return Math.max(1, Math.round(side / per));
}

/** 近傍 (2r+1)² で d がいちばん大きい画素の番号（分離して 2 回） */
function argmaxFilter(d: Float32Array, w: number, h: number, r: number, tmp: Int32Array, out: Int32Array): void {
  for (let y = 0; y < h; y += 1) {
    const row = y * w;
    for (let x = 0; x < w; x += 1) {
      let best = row + x;
      let bv = d[best];
      const x0 = x - r < 0 ? 0 : x - r;
      const x1 = x + r >= w ? w - 1 : x + r;
      for (let k = x0; k <= x1; k += 1) {
        const v = d[row + k];
        if (v > bv) {
          bv = v;
          best = row + k;
        }
      }
      tmp[row + x] = best;
    }
  }
  for (let y = 0; y < h; y += 1) {
    const y0 = y - r < 0 ? 0 : y - r;
    const y1 = y + r >= h ? h - 1 : y + r;
    for (let x = 0; x < w; x += 1) {
      let best = tmp[y * w + x];
      let bv = d[best];
      for (let k = y0; k <= y1; k += 1) {
        const j = tmp[k * w + x];
        const v = d[j];
        if (v > bv) {
          bv = v;
          best = j;
        }
      }
      out[y * w + x] = best;
    }
  }
}

/** これより色み（最大 − 最小、0..255）が小さいインクは灰色とみなす */
export const GREY_CHROMA = 20;

/** 線の絵のしきい値（テストと調整用に外へ出す） */
export function lineThresholds(p: MaskParams): { lo: number; hi: number; nlo: number; nhi: number; full: number } {
  const s = clamp(p.strength, 0, 1);
  const sg = p.noise.sigma;
  // 「線がある」とみなす芯の濃さ。雑音の 4σ より上
  const lo = Math.max(lerp(0.15, 0.04, s), 4 * sg + 0.015);
  const hi = lo + lerp(0.2, 0.08, s);
  // full: いちばん濃い線（の 98 パーセンタイル）を何倍した濃さで不透明（1）にするか。小さいほど濃く出る
  return { lo, hi, nlo: 1.5 * sg, nhi: 3.5 * sg + 0.01, full: lerp(1.35, 0.65, s) };
}

/**
 * 線の絵。透明フィルムに描いた線として色をとりだす:
 *   - 近くでいちばん濃い画素（芯）の色を、その線のインクの色とみなす
 *   - 透明度 = 芯に対する濃さの割合（ふち）× 芯の不透明度
 * 白い紙の上に重ねると写真と同じに見え、暗い背景でも、ふちが白っぽくならない。
 */
export function lineMask(img: Raster, d: Float32Array, p: MaskParams, ink: [number, number, number] | null, sc: Scratch): void {
  const w = img.width;
  const h = img.height;
  const n = w * h;
  const px = img.data;
  const { lo, hi, nlo, nhi, full } = lineThresholds(p);
  const m0 = p.noise.mode;
  // 線のふちから芯までとどく半径（640px で 1、2400px で 3）
  const r = scaleRadius(p.scaleSide);
  const tmp = sc.i32('mk.tmp', n);
  const arg = sc.i32('mk.arg', n);
  argmaxFilter(d, w, h, r, tmp, arg);
  // 透明度だけで濃淡が伝わるようにする（線の絵はポスターのインクの色で塗りなおされるので、色は使われない）:
  //   透明度 = 濃さ / D。D は、この絵でいちばん濃い線の濃さ（98 パーセンタイル）× full
  //   → 濃い線は ≈1、うすい鉛筆は濃さに比例して小さい。白い紙に重ねると写真と同じに見える
  const D = clamp(strongInkLevel(d, m0, hi, sc), 0.4, 0.95) * full;
  const k = 255 / PAPER_LEVEL;
  // 色は arg の画素から読むので、書きかえ前の値が要る。結果は別の配列に書いてから戻す
  const outRGB = sc.u8('mk.rgb', n * 3);
  const outA = sc.u8('mk.a', n);
  const invD = 1 / D;
  for (let i = 0; i < n; i += 1) {
    const j = arg[i];
    const dref = d[j] - m0;
    const dd = d[i] - m0;
    let a = 0;
    if (dref > lo * 0.5 && dd > 0) {
      const gate = smoothstep(lo, hi, dref);
      const hg = smoothstep(nlo, nhi, dd);
      a = Math.min(1, dd * invD) * gate * hg;
    }
    // 芯の透明度（色を決めるのに使う）
    const op = Math.min(1, Math.max(dref, 0) * invD);
    if (ink) {
      outRGB[i * 3] = ink[0];
      outRGB[i * 3 + 1] = ink[1];
      outRGB[i * 3 + 2] = ink[2];
    } else {
      // 芯の色 C（白い紙の上）を、不透明度 op のインク色 col に直す: op*col + (1-op)*255 = C
      const opi = 1 / Math.max(op, 0.05);
      const r0 = clamp(255 - (255 - Math.min(255, px[j * 4] * k)) * opi, 0, 255);
      const g0 = clamp(255 - (255 - Math.min(255, px[j * 4 + 1] * k)) * opi, 0, 255);
      const b0 = clamp(255 - (255 - Math.min(255, px[j * 4 + 2] * k)) * opi, 0, 255);
      // ほぼ灰色のインク（鉛筆・黒ペン）は、センサーと JPEG の色の雑音を消して灰色にそろえる（印刷で色のつぶが出ない）
      const chroma = Math.max(r0, g0, b0) - Math.min(r0, g0, b0);
      const t = smoothstep(GREY_CHROMA, GREY_CHROMA * 2, chroma);
      const gy = 0.2126 * r0 + 0.7152 * g0 + 0.0722 * b0;
      outRGB[i * 3] = gy + (r0 - gy) * t;
      outRGB[i * 3 + 1] = gy + (g0 - gy) * t;
      outRGB[i * 3 + 2] = gy + (b0 - gy) * t;
    }
    outA[i] = Math.round(clamp(a, 0, 1) * 255);
  }
  for (let i = 0, q = 0; i < n; i += 1, q += 4) {
    px[q] = outRGB[i * 3];
    px[q + 1] = outRGB[i * 3 + 1];
    px[q + 2] = outRGB[i * 3 + 2];
    px[q + 3] = outA[i];
  }
}

/** 濃い線（d − m0 > from）の濃さの 98 パーセンタイル。線がほとんどなければ 0.75 */
function strongInkLevel(d: Float32Array, m0: number, from: number, sc: Scratch): number {
  const bins = 200;
  const hist = sc.i32('mk.inkHist', bins);
  hist.fill(0);
  let cnt = 0;
  for (let i = 0; i < d.length; i += 1) {
    const v = d[i] - m0;
    if (v <= from) continue;
    hist[Math.min(bins - 1, (v * bins) | 0)] += 1;
    cnt += 1;
  }
  if (cnt < 30) return 0.75;
  let acc = 0;
  for (let b = 0; b < bins; b += 1) {
    acc += hist[b];
    if (acc >= cnt * 0.98) return (b + 0.5) / bins;
  }
  return 1;
}

/** 正方形の膨張（2値、半径 r） */
export function dilate(src: Uint8Array, dst: Uint8Array, w: number, h: number, r: number, tmp: Uint8Array): void {
  for (let y = 0; y < h; y += 1) {
    const row = y * w;
    let cnt = 0;
    for (let k = 0; k <= Math.min(r, w - 1); k += 1) cnt += src[row + k];
    for (let x = 0; x < w; x += 1) {
      tmp[row + x] = cnt > 0 ? 1 : 0;
      const add = x + r + 1;
      const rem = x - r;
      if (add < w) cnt += src[row + add];
      if (rem >= 0) cnt -= src[row + rem];
    }
  }
  for (let x = 0; x < w; x += 1) {
    let cnt = 0;
    for (let k = 0; k <= Math.min(r, h - 1); k += 1) cnt += tmp[k * w + x];
    for (let y = 0; y < h; y += 1) {
      dst[y * w + x] = cnt > 0 ? 1 : 0;
      const add = y + r + 1;
      const rem = y - r;
      if (add < h) cnt += tmp[add * w + x];
      if (rem >= 0) cnt -= tmp[rem * w + x];
    }
  }
}

export function colorThreshold(p: MaskParams): number {
  return Math.max(lerp(0.17, 0.05, clamp(p.strength, 0, 1)), 4 * p.noise.sigma + 0.015);
}

/**
 * 色つきの絵。ふちからつながる紙だけを透明にする（中の白は残る）。
 *   1. 紙らしい画素 = d（3×3 でならす）がしきい値より小さい
 *   2. 紙らしくない画素を少し太らせて（線のすき間をふさいで）、外側の帯から塗りつぶす
 *   3. 太らせたぶんを、紙らしい画素の上だけ取りもどす
 *   4. 境目の 1〜2px は、内側の色をひろげて色を直し（白いふちを出さない）、濃さの割合で透明度をつける
 */
export function colorMask(img: Raster, d: Float32Array, p: MaskParams, sc: Scratch): void {
  const w = img.width;
  const h = img.height;
  const n = w * h;
  const px = img.data;
  const m0 = p.noise.mode;
  const tau = colorThreshold(p);
  const rb = scaleRadius(p.scaleSide, 900);
  const band = Math.max(2, Math.round(Math.max(w, h) * 0.02));

  // 1. 紙らしさ（3×3 の平均で雑音を減らす）
  const dm = sc.f32('cm.dm', n);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      let s = 0;
      let c = 0;
      for (let dy = -1; dy <= 1; dy += 1) {
        const yy = y + dy;
        if (yy < 0 || yy >= h) continue;
        for (let dx = -1; dx <= 1; dx += 1) {
          const xx = x + dx;
          if (xx < 0 || xx >= w) continue;
          s += d[yy * w + xx];
          c += 1;
        }
      }
      dm[y * w + x] = s / c - m0;
    }
  }
  const ink = sc.u8('cm.ink', n);
  for (let i = 0; i < n; i += 1) ink[i] = dm[i] >= tau ? 1 : 0;
  const barrier = sc.u8('cm.bar', n);
  const tmpu = sc.u8('cm.tmp', n);
  dilate(ink, barrier, w, h, rb, tmpu);

  // 2. 外側の帯から塗りつぶす（4 近傍）
  const bgm = sc.u8('cm.bg', n);
  bgm.fill(0);
  const queue = sc.i32('cm.q', n);
  let qh = 0;
  let qt = 0;
  for (let y = 0; y < h; y += 1) {
    const inBandY = y < band || y >= h - band;
    for (let x = 0; x < w; x += 1) {
      if (!inBandY && x >= band && x < w - band) continue;
      const i = y * w + x;
      if (barrier[i] === 0 && bgm[i] === 0) {
        bgm[i] = 1;
        queue[qt++] = i;
      }
    }
  }
  while (qh < qt) {
    const i = queue[qh++];
    const x = i % w;
    const y = (i - x) / w;
    if (x > 0 && bgm[i - 1] === 0 && barrier[i - 1] === 0) {
      bgm[i - 1] = 1;
      queue[qt++] = i - 1;
    }
    if (x < w - 1 && bgm[i + 1] === 0 && barrier[i + 1] === 0) {
      bgm[i + 1] = 1;
      queue[qt++] = i + 1;
    }
    if (y > 0 && bgm[i - w] === 0 && barrier[i - w] === 0) {
      bgm[i - w] = 1;
      queue[qt++] = i - w;
    }
    if (y < h - 1 && bgm[i + w] === 0 && barrier[i + w] === 0) {
      bgm[i + w] = 1;
      queue[qt++] = i + w;
    }
  }
  // 3. 太らせたぶんを取りもどす（紙らしい画素だけ、rb+1 歩まで）
  let frontierStart = 0;
  let frontierEnd = qt;
  for (let step = 0; step <= rb; step += 1) {
    const ns = qt;
    for (let k = frontierStart; k < frontierEnd; k += 1) {
      const i = queue[k];
      const x = i % w;
      const y = (i - x) / w;
      for (let t = 0; t < 4; t += 1) {
        const j = t === 0 ? (x > 0 ? i - 1 : -1) : t === 1 ? (x < w - 1 ? i + 1 : -1) : t === 2 ? (y > 0 ? i - w : -1) : y < h - 1 ? i + w : -1;
        // ここは 3×3 でならす前の値で見る（ならすと絵が 1px 太って見えるため）
        if (j >= 0 && bgm[j] === 0 && d[j] - m0 < tau) {
          bgm[j] = 1;
          queue[qt++] = j;
        }
      }
    }
    frontierStart = ns;
    frontierEnd = qt;
    if (frontierStart === frontierEnd) break;
  }

  // 残すところ（1）と、そのまわりの帯
  const keep = sc.u8('cm.keep', n);
  for (let i = 0; i < n; i += 1) keep[i] = bgm[i] ? 0 : 1;
  peelBorder(keep, w, h, sc);
  removeSmallComponents(keep, dm, w, h, { minArea: minSpeckArea(p.scaleSide), faintArea: faintSpeckArea(p.scaleSide), faintLevel: tau * 2.2 }, sc);

  // 4. 境目の色と透明度
  //   写真のふちは、ぼけと縮小で数 px にわたって紙と混ざっている。残すところの外側 R px（帯）は、
  //   近くでいちばん濃い「残すところ」の画素の色をインクの色とし、その濃さに対する割合を透明度にする
  //   （線の絵と同じ考え方）。帯の外の 1px も同じ式でうすく残す（なめらかなふち）。
  const R = Math.max(2, Math.round(Math.max(w, h) / 500));
  // 外（透明にするところ）からの距離（チェビシェフ、R+1 まで）
  const dist = sc.u8('cm.dist', n);
  dist.fill(255);
  let qh2 = 0;
  let qt2 = 0;
  for (let i = 0; i < n; i += 1) {
    if (!keep[i]) {
      dist[i] = 0;
      queue[qt2++] = i;
    }
  }
  while (qh2 < qt2) {
    const i = queue[qh2++];
    const di = dist[i];
    if (di > R) continue;
    const x = i % w;
    const y = (i - x) / w;
    for (let dy = -1; dy <= 1; dy += 1) {
      const yy = y + dy;
      if (yy < 0 || yy >= h) continue;
      for (let dx = -1; dx <= 1; dx += 1) {
        const xx = x + dx;
        if (xx < 0 || xx >= w) continue;
        const j = yy * w + xx;
        if (dist[j] === 255) {
          dist[j] = di + 1;
          queue[qt2++] = j;
        }
      }
    }
  }
  // 外側の 1px（残すところのとなり）は距離 0 だが帯に入れる: そのしるしに、残すところからの距離 1 を別に持つ
  const outer = sc.u8('cm.outer', n);
  dilate(keep, outer, w, h, 1, tmpu);
  // 帯の画素ごとに、近くの残すところで「いちばん奥」の画素（同じ深さなら濃いほう）を、その場所のインクとする。
  // 濃さだけで選ぶと、赤い塗りのふちの近くに黒い線があるとき、ふちが黒くなるため
  const dk = sc.f32('cm.dk', n);
  for (let i = 0; i < n; i += 1) dk[i] = keep[i] ? Math.min(dist[i], R + 2) + clamp(d[i], 0, 1) * 0.5 : -1;
  const tmpI = sc.i32('cm.tmpI', n);
  const arg = sc.i32('cm.arg', n);
  argmaxFilter(dk, w, h, R, tmpI, arg);

  const out3 = sc.u8('cm.out3', n * 3);
  const outA = sc.u8('cm.outA', n);
  const bandMark = sc.u8('cm.band', n);
  bandMark.fill(0);
  const k = 255 / PAPER_LEVEL;
  const { nlo, nhi } = lineThresholds(p);
  // 囲まれた紙（すしのごはんの白など）は、紙の雑音とざらつきを消して真っ白にする
  const w0 = tau * 0.55;
  // 1 回目: 帯の色と透明度を、書きかえる前の画素から決める
  for (let i = 0; i < n; i += 1) {
    const inBand = keep[i] ? dist[i] <= R : outer[i] === 1;
    if (!inBand) continue;
    bandMark[i] = 1;
    const j = arg[i];
    const dref = d[j] - m0;
    const own = d[i] - m0;
    if (dref < tau) {
      // まわりの残すところが紙に近い色（白い部分のふち）: 残すところは白く不透明、外は透明
      out3[i * 3] = 255;
      out3[i * 3 + 1] = 255;
      out3[i * 3 + 2] = 255;
      outA[i] = keep[i] ? 255 : 0;
      continue;
    }
    const a = clamp(own / dref, 0, 1) * smoothstep(nlo, nhi, own);
    const qj = j * 4;
    out3[i * 3] = Math.min(255, px[qj] * k);
    out3[i * 3 + 1] = Math.min(255, px[qj + 1] * k);
    out3[i * 3 + 2] = Math.min(255, px[qj + 2] * k);
    outA[i] = Math.round(a * 255);
  }
  // 2 回目: 書く
  for (let i = 0; i < n; i += 1) {
    const q = i * 4;
    if (bandMark[i]) {
      px[q] = out3[i * 3];
      px[q + 1] = out3[i * 3 + 1];
      px[q + 2] = out3[i * 3 + 2];
      px[q + 3] = outA[i];
    } else if (keep[i]) {
      const own = d[i] - m0;
      const t = own <= w0 ? 0 : own >= tau ? 1 : smoothstep(w0, tau, own);
      px[q] = 255 + (px[q] * k - 255) * t;
      px[q + 1] = 255 + (px[q + 1] * k - 255) * t;
      px[q + 2] = 255 + (px[q + 2] * k - 255) * t;
      px[q + 3] = 255;
    } else {
      px[q + 3] = 0;
    }
  }
}

/** 透明にしない（光のむらはとる） */
export function opaqueMask(img: Raster): void {
  const px = img.data;
  const k = 255 / PAPER_LEVEL;
  for (let q = 0; q < px.length; q += 4) {
    px[q] = px[q] * k;
    px[q + 1] = px[q + 1] * k;
    px[q + 2] = px[q + 2] * k;
    px[q + 3] = 255;
  }
}

export const minSpeckArea = (side: number) => Math.max(3, Math.round(4 * (side / 1000) ** 2));
export const faintSpeckArea = (side: number) => Math.max(8, Math.round(40 * (side / 1000) ** 2));

export interface SpeckleRule {
  /** これより小さい島は消す */
  minArea: number;
  /** これより小さく、いちばん濃いところが faintLevel より薄い島は消す */
  faintArea: number;
  faintLevel: number;
}

/**
 * 2値の mask（1 = 見える）の 8 連結の島のうち、ごみを 0 にする:
 *   - とても小さい島、小さくて薄い島
 *   - ふちに触れていて、ほとんどがふちの帯（長辺の 2%）の中にある島（机・紙のふち・影の切れはし）
 * level は島の濃さ（いちばん大きい値を見る）。
 */
export function removeSmallComponents(mask: Uint8Array, level: Float32Array | Uint8Array, w: number, h: number, rule: SpeckleRule, sc: Scratch): number {
  const n = w * h;
  const lab = sc.i32('cc.lab', n);
  const parent: number[] = [0];
  const find = (a: number): number => {
    while (parent[a] !== a) {
      parent[a] = parent[parent[a]];
      a = parent[a];
    }
    return a;
  };
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const i = y * w + x;
      if (!mask[i]) {
        lab[i] = 0;
        continue;
      }
      let l = 0;
      for (let k = 0; k < 4; k += 1) {
        let j: number;
        if (k === 0) j = x > 0 ? i - 1 : -1;
        else if (k === 1) j = y > 0 && x > 0 ? i - w - 1 : -1;
        else if (k === 2) j = y > 0 ? i - w : -1;
        else j = y > 0 && x < w - 1 ? i - w + 1 : -1;
        if (j < 0) continue;
        const lj = lab[j];
        if (lj === 0) continue;
        if (l === 0) l = lj;
        else if (lj !== l) {
          const a = find(l);
          const b = find(lj);
          if (a !== b) parent[Math.max(a, b)] = Math.min(a, b);
        }
      }
      if (l === 0) {
        l = parent.length;
        parent.push(l);
      }
      lab[i] = l;
    }
  }
  const m = parent.length;
  const area = new Int32Array(m);
  const inBand = new Int32Array(m);
  const touch = new Uint8Array(m);
  const peak = new Float32Array(m);
  const band = Math.max(2, Math.round(Math.max(w, h) * 0.02));
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const i = y * w + x;
      if (!lab[i]) continue;
      const r = find(lab[i]);
      lab[i] = r;
      area[r] += 1;
      if (x < band || y < band || x >= w - band || y >= h - band) inBand[r] += 1;
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) touch[r] = 1;
      if (level[i] > peak[r]) peak[r] = level[i];
    }
  }
  const kill = new Uint8Array(m);
  let removed = 0;
  for (let r = 1; r < m; r += 1) {
    if (area[r] === 0) continue;
    if (
      area[r] < rule.minArea ||
      (area[r] < rule.faintArea && peak[r] < rule.faintLevel) ||
      (touch[r] && inBand[r] >= area[r] * 0.6)
    ) {
      kill[r] = 1;
      removed += 1;
    }
  }
  if (removed) for (let i = 0; i < n; i += 1) if (lab[i] && kill[lab[i]]) mask[i] = 0;
  return removed;
}

/**
 * ふちの帯（長辺の 1.2%）の中だけを通って画像のふちからたどれる見える画素を消す。
 * 机・紙のふちの影・紙のそりが、まわりを囲む細い線として残るのを防ぐ（絵につながっていても消える）。
 * 絵がふちにかかっているときは、帯の中の部分だけが欠ける。
 */
export function peelBorder(mask: Uint8Array, w: number, h: number, sc: Scratch): number {
  const band = Math.max(2, Math.round(Math.max(w, h) * 0.012));
  const n = w * h;
  const seen = sc.u8('pb.seen', n);
  seen.fill(0);
  const queue = sc.i32('pb.q', n);
  let qh = 0;
  let qt = 0;
  const inBand = (x: number, y: number) => x < band || y < band || x >= w - band || y >= h - band;
  const push = (i: number) => {
    if (!seen[i] && mask[i]) {
      seen[i] = 1;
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
    for (let dy = -1; dy <= 1; dy += 1) {
      const yy = y + dy;
      if (yy < 0 || yy >= h) continue;
      for (let dx = -1; dx <= 1; dx += 1) {
        const xx = x + dx;
        if (xx < 0 || xx >= w || !inBand(xx, yy)) continue;
        push(yy * w + xx);
      }
    }
  }
  for (let k = 0; k < qt; k += 1) mask[queue[k]] = 0;
  return qt;
}

/** 線の絵の透明度に対して、ごみを消す（消したところは透明に） */
export function despeckleAlpha(img: Raster, sc: Scratch, side: number, faintLevel: number): void {
  const n = img.width * img.height;
  const px = img.data;
  const mask = sc.u8('ds.mask', n);
  const lvl = sc.u8('ds.lvl', n);
  for (let i = 0; i < n; i += 1) {
    const a = px[i * 4 + 3];
    mask[i] = a >= 6 ? 1 : 0;
    lvl[i] = a;
  }
  peelBorder(mask, img.width, img.height, sc);
  removeSmallComponents(mask, lvl, img.width, img.height, { minArea: minSpeckArea(side), faintArea: faintSpeckArea(side), faintLevel: faintLevel * 255 }, sc);
  for (let i = 0; i < n; i += 1) if (!mask[i]) px[i * 4 + 3] = 0;
}

/** 見える画素（透明度 ≥ threshold）を囲む箱 + 余白。何もなければ null */
export function visibleBox(img: Raster, threshold = 10, marginFrac = 0.012): { x: number; y: number; w: number; h: number } | null {
  const { width: w, height: h, data } = img;
  let x0 = w;
  let y0 = h;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < h; y += 1) {
    let p = y * w * 4 + 3;
    for (let x = 0; x < w; x += 1, p += 4) {
      if (data[p] >= threshold) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        y1 = y;
      }
    }
  }
  if (x1 < 0) return null;
  const m = Math.max(2, Math.round(Math.max(w, h) * marginFrac));
  const bx = Math.max(0, x0 - m);
  const by = Math.max(0, y0 - m);
  return { x: bx, y: by, w: Math.min(w, x1 + m + 1) - bx, h: Math.min(h, y1 + m + 1) - by };
}
