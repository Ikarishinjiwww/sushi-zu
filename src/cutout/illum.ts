/**
 * 光のむらをとる（紙の色を画素ごとに見積もって、割る）。
 *
 * 1. 画像を ~36×36 のます目に分け、ますごと・チャンネルごとに 80 パーセンタイルをとる（細い線は消える）。
 * 2. ますの明るさを、小さい範囲と大きい範囲の重みつき平均とくらべ、目立って暗います・色のちがうますを
 *    「紙ではない（絵がある）」として外す（くり返して、外側からはがす）。
 * 3. 外したますは、まわりの紙のますから重みつき平均で埋める（大きな塗りの下も、紙の色を推し量る）。
 * 4. ます目を少しぼかし、画素ごとに双線形で補って、画素の色をその値で割る。紙は 255 になる。
 * 割り算は sRGB のまま行う（影は掛け算なので、べき乗の符号化のもとでも掛け算のまま）。
 */
import { clamp, type Raster, Scratch } from './raster.ts';

export interface IllumInfo {
  /** 推し量った紙の色（0..255、ますの中央値） */
  paper: [number, number, number];
  /** 絵があるとして外したますの割合 */
  flagged: number;
  grid: { gw: number; gh: number; cell: number };
}

/** ます目の上の、重みつきガウスぼかし（正規化畳みこみ）。den が小さいところは信用できない */
function normConv(
  val: Float32Array,
  wt: Float32Array,
  gw: number,
  gh: number,
  sigma: number,
  outNum: Float32Array,
  outDen: Float32Array,
  tmpN: Float32Array,
  tmpD: Float32Array,
): void {
  const r = Math.max(1, Math.ceil(sigma * 2.5));
  const k = new Float32Array(2 * r + 1);
  for (let i = -r; i <= r; i += 1) k[i + r] = Math.exp(-(i * i) / (2 * sigma * sigma));
  for (let y = 0; y < gh; y += 1) {
    for (let x = 0; x < gw; x += 1) {
      let n = 0;
      let d = 0;
      for (let i = -r; i <= r; i += 1) {
        const xx = x + i;
        if (xx < 0 || xx >= gw) continue;
        const j = y * gw + xx;
        const w = wt[j] * k[i + r];
        n += val[j] * w;
        d += w;
      }
      tmpN[y * gw + x] = n;
      tmpD[y * gw + x] = d;
    }
  }
  for (let y = 0; y < gh; y += 1) {
    for (let x = 0; x < gw; x += 1) {
      let n = 0;
      let d = 0;
      for (let i = -r; i <= r; i += 1) {
        const yy = y + i;
        if (yy < 0 || yy >= gh) continue;
        const j = yy * gw + x;
        n += tmpN[j] * k[i + r];
        d += tmpD[j] * k[i + r];
      }
      outNum[y * gw + x] = n;
      outDen[y * gw + x] = d;
    }
  }
}

function median(a: number[]): number {
  if (a.length === 0) return NaN;
  const s = [...a].sort((x, y) => x - y);
  return s[Math.floor(s.length / 2)];
}

/**
 * 光のむらをとったあとの紙の明るさ。255 にしないのは、紙の雑音が上下どちらにも見えるようにするため
 * （255 に張りつくと雑音の大きさが測れない）。仕上げで 255/PAPER_LEVEL 倍して白にもどす。
 */
export const PAPER_LEVEL = 236;

/** img を、光のむらをとった画像に書きかえる（その場で。紙は PAPER_LEVEL になる）。透明度は 255 にする */
export function normalizeIllumination(img: Raster, sc: Scratch = new Scratch()): IllumInfo {
  const W = img.width;
  const H = img.height;
  const px = img.data;
  const L = Math.max(W, H);
  const cs = Math.max(4, Math.round(L / 36));
  const gw = Math.ceil(W / cs);
  const gh = Math.ceil(H / cs);
  const G = gw * gh;

  // 1. ますごとの 80 / 50 パーセンタイル
  const p80 = sc.f32('il.p80', G * 3);
  const tex = sc.f32('il.tex', G);
  const p50 = sc.f32('il.p50', G * 3);
  const hist = sc.i32('il.hist', 768);
  for (let gy = 0; gy < gh; gy += 1) {
    const y0 = gy * cs;
    const y1 = Math.min(H, y0 + cs);
    for (let gx = 0; gx < gw; gx += 1) {
      const x0 = gx * cs;
      const x1 = Math.min(W, x0 + cs);
      hist.fill(0);
      let tsum = 0;
      for (let y = y0; y < y1; y += 1) {
        let p = (y * W + x0) * 4;
        const down = y < H - 1 ? W * 4 : 0;
        for (let x = x0; x < x1; x += 1) {
          const g = px[p + 1];
          hist[px[p]] += 1;
          hist[256 + g] += 1;
          hist[512 + px[p + 2]] += 1;
          // きめ: となりとの差（緑）。影はなめらか、鉛筆の塗りや線はざらざら
          const right = x < W - 1 ? px[p + 5] : g;
          const dx = right - g;
          const dy = px[p + 1 + down] - g;
          tsum += (dx < 0 ? -dx : dx) + (dy < 0 ? -dy : dy);
          p += 4;
        }
      }
      const n = (y1 - y0) * (x1 - x0);
      tex[gy * gw + gx] = tsum / n;
      const t80 = Math.ceil(n * 0.8);
      const t50 = Math.ceil(n * 0.5);
      const g = gy * gw + gx;
      for (let c = 0; c < 3; c += 1) {
        let acc = 0;
        let v50 = -1;
        let v80 = 255;
        for (let v = 0; v < 256; v += 1) {
          acc += hist[c * 256 + v];
          if (v50 < 0 && acc >= t50) v50 = v;
          if (acc >= t80) {
            v80 = v;
            break;
          }
        }
        p80[g * 3 + c] = Math.max(1, v80);
        p50[g * 3 + c] = Math.max(1, v50 < 0 ? v80 : v50);
      }
    }
  }

  // 2. 紙でないますを外す
  const lum = sc.f32('il.lum', G);
  const rc = sc.f32('il.rc', G);
  const bc = sc.f32('il.bc', G);
  let maxL = 0;
  for (let g = 0; g < G; g += 1) {
    const r = p80[g * 3];
    const gg = p80[g * 3 + 1];
    const b = p80[g * 3 + 2];
    lum[g] = 0.2126 * r + 0.7152 * gg + 0.0722 * b;
    const s = r + gg + b;
    rc[g] = r / s;
    bc[g] = b / s;
    if (lum[g] > maxL) maxL = lum[g];
  }
  // 紙の色み: 明るいますの中央値
  const brightR: number[] = [];
  const brightB: number[] = [];
  for (let g = 0; g < G; g += 1) {
    if (lum[g] >= maxL * 0.6) {
      brightR.push(rc[g]);
      brightB.push(bc[g]);
    }
  }
  const pr = median(brightR);
  const pb = median(brightB);
  const wt = sc.f32('il.wt', G);
  const chromaBad = sc.u8('il.cb', G);
  for (let g = 0; g < G; g += 1) {
    chromaBad[g] = Math.max(Math.abs(rc[g] - pr), Math.abs(bc[g] - pb)) > 0.03 ? 1 : 0;
    wt[g] = chromaBad[g] ? 0 : 1;
  }
  const num = sc.f32('il.num', G);
  const den = sc.f32('il.den', G);
  const numB = sc.f32('il.numB', G);
  const denB = sc.f32('il.denB', G);
  const tN = sc.f32('il.tN', G);
  const tD = sc.f32('il.tD', G);
  // きめの基準（ふつうのます = 紙の雑音）。これの 2 倍をこえるますは「描いてある」
  const texList: number[] = [];
  for (let g = 0; g < G; g += 1) texList.push(tex[g]);
  const texBase = median(texList);
  const textured = sc.u8('il.textured', G);
  for (let g = 0; g < G; g += 1) textured[g] = tex[g] > Math.max(texBase * 2, texBase + 3) ? 1 : 0;
  for (let it = 0; it < 8; it += 1) {
    normConv(lum, wt, gw, gh, 1.5, num, den, tN, tD);
    normConv(lum, wt, gw, gh, Math.max(3, Math.min(gw, gh) / 6), numB, denB, tN, tD);
    let changed = 0;
    for (let g = 0; g < G; g += 1) {
      const ss = den[g] > 1e-3 ? num[g] / den[g] : lum[g];
      const sb = denB[g] > 1e-3 ? numB[g] / denB[g] : lum[g];
      // 紙でない（絵がある）ます:
      //   色みがちがう / まわりの紙の半分より暗い（黒い塗り）/ ざらざらしていて、まわりより暗い（鉛筆の塗り）
      // なめらかで少し暗いだけのますは影として紙に入れる（影のふちで、紙を絵とまちがえないため）
      const bad =
        chromaBad[g] === 1 || lum[g] < sb * 0.5 || (textured[g] === 1 && (lum[g] < ss * 0.94 || lum[g] < sb * 0.85));
      const nw = bad ? 0 : 1;
      if (nw !== wt[g]) changed += 1;
      wt[g] = nw;
    }
    if (changed === 0) break;
  }
  let paperCells = 0;
  for (let g = 0; g < G; g += 1) paperCells += wt[g];
  if (paperCells === 0) {
    // 紙が見つからない（全面が絵か、紙以外）。いちばん明るいますを紙とみなす
    let best = 0;
    for (let g = 1; g < G; g += 1) if (lum[g] > lum[best]) best = g;
    wt[best] = 1;
    paperCells = 1;
  }

  // 3. 外したますを、まわりの紙で埋める（チャンネルごと）
  const bg = sc.f32('il.bg', G * 3);
  const chan = sc.f32('il.ch', G);
  const filled = sc.u8('il.filled', G);
  filled.fill(0);
  for (let g = 0; g < G; g += 1) {
    if (wt[g] > 0) {
      bg[g * 3] = p80[g * 3];
      bg[g * 3 + 1] = p80[g * 3 + 1];
      bg[g * 3 + 2] = p80[g * 3 + 2];
      filled[g] = 1;
    }
  }
  if (paperCells < G) {
    const glob = [0, 0, 0];
    for (let g = 0; g < G; g += 1) if (wt[g] > 0) for (let c = 0; c < 3; c += 1) glob[c] += p80[g * 3 + c] / paperCells;
    for (const sigma of [1.5, 4, 10]) {
      for (let c = 0; c < 3; c += 1) {
        for (let g = 0; g < G; g += 1) chan[g] = p80[g * 3 + c];
        normConv(chan, wt, gw, gh, sigma, num, den, tN, tD);
        for (let g = 0; g < G; g += 1) {
          if (filled[g] === 0 && den[g] > 0.08) bg[g * 3 + c] = num[g] / den[g];
        }
      }
      for (let g = 0; g < G; g += 1) if (filled[g] === 0 && den[g] > 0.08) filled[g] = 1;
    }
    for (let g = 0; g < G; g += 1) {
      if (filled[g] === 0) for (let c = 0; c < 3; c += 1) bg[g * 3 + c] = glob[c];
    }
  }

  // 80 パーセンタイルは雑音のぶん紙より少し明るい。紙のますの (50/80) の中央値で戻す
  const gain = [1, 1, 1];
  for (let c = 0; c < 3; c += 1) {
    const ratios: number[] = [];
    for (let g = 0; g < G; g += 1) if (wt[g] > 0) ratios.push(p50[g * 3 + c] / p80[g * 3 + c]);
    gain[c] = clamp(median(ratios), 0.85, 1);
  }

  // 4. ます目を少しぼかす（1-2-1）
  const sm = sc.f32('il.sm', G * 3);
  for (let gy = 0; gy < gh; gy += 1) {
    for (let gx = 0; gx < gw; gx += 1) {
      for (let c = 0; c < 3; c += 1) {
        let s = 0;
        let ws = 0;
        for (let dy = -1; dy <= 1; dy += 1) {
          const yy = gy + dy;
          if (yy < 0 || yy >= gh) continue;
          for (let dx = -1; dx <= 1; dx += 1) {
            const xx = gx + dx;
            if (xx < 0 || xx >= gw) continue;
            const w = (dx === 0 ? 2 : 1) * (dy === 0 ? 2 : 1);
            s += bg[(yy * gw + xx) * 3 + c] * w;
            ws += w;
          }
        }
        sm[(gy * gw + gx) * 3 + c] = (s / ws) * gain[c];
      }
    }
  }

  // 画素ごとに補って割る
  const xi = sc.i32('il.xi', W);
  const xw = sc.f32('il.xw', W);
  for (let x = 0; x < W; x += 1) {
    const f = clamp((x + 0.5) / cs - 0.5, 0, gw - 1);
    const i = Math.min(gw - 2, Math.floor(f));
    xi[x] = Math.max(0, i);
    xw[x] = gw === 1 ? 0 : f - Math.max(0, i);
  }
  const row = sc.f32('il.row', gw * 3);
  for (let y = 0; y < H; y += 1) {
    const f = clamp((y + 0.5) / cs - 0.5, 0, gh - 1);
    const j0 = Math.max(0, Math.min(gh - 2, Math.floor(f)));
    const j1 = Math.min(gh - 1, j0 + 1);
    const wy = gh === 1 ? 0 : f - j0;
    for (let k = 0; k < gw * 3; k += 1) row[k] = sm[j0 * gw * 3 + k] * (1 - wy) + sm[j1 * gw * 3 + k] * wy;
    let p = y * W * 4;
    for (let x = 0; x < W; x += 1) {
      const i0 = xi[x] * 3;
      const i1 = gw === 1 ? i0 : i0 + 3;
      const wx = xw[x];
      const br = row[i0] + (row[i1] - row[i0]) * wx;
      const bgc = row[i0 + 1] + (row[i1 + 1] - row[i0 + 1]) * wx;
      const bb = row[i0 + 2] + (row[i1 + 2] - row[i0 + 2]) * wx;
      px[p] = (px[p] * PAPER_LEVEL) / br;
      px[p + 1] = (px[p + 1] * PAPER_LEVEL) / bgc;
      px[p + 2] = (px[p + 2] * PAPER_LEVEL) / bb;
      px[p + 3] = 255;
      p += 4;
    }
  }

  const paperList: [number[], number[], number[]] = [[], [], []];
  for (let g = 0; g < G; g += 1) if (wt[g] > 0) for (let c = 0; c < 3; c += 1) paperList[c].push(p50[g * 3 + c]);
  return {
    paper: [median(paperList[0]), median(paperList[1]), median(paperList[2])],
    flagged: 1 - paperCells / G,
    grid: { gw, gh, cell: cs },
  };
}

/**
 * 「紙からのへだたり」（紙 ≈ 0、黒 ≈ 1、紙より明るいと負）。最小チャンネルと明るさを混ぜる:
 * 黒・灰の線は明るさで、色ペン（赤・青・黄）は最小チャンネルで拾える。
 */
export function darknessMap(img: Raster, out: Float32Array): void {
  const px = img.data;
  const n = img.width * img.height;
  const k = 1 / PAPER_LEVEL;
  for (let i = 0, p = 0; i < n; i += 1, p += 4) {
    const r = px[p];
    const g = px[p + 1];
    const b = px[p + 2];
    const mn = r < g ? (r < b ? r : b) : g < b ? g : b;
    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    out[i] = 1 - (0.6 * mn + 0.4 * lum) * k;
  }
}

const NB = 500;
const D0 = -0.25;
const DB = 1.25 / NB;

/**
 * 紙の雑音: d の分布のいちばん高い山（紙）の位置と、その下側の広がりからの標準偏差。
 * 絵は上側（暗い側）にしか出ないので、下側だけを見る。
 */
export function noiseStats(d: Float32Array, hist: Int32Array): { mode: number; sigma: number } {
  hist.fill(0, 0, NB);
  const n = d.length;
  for (let i = 0; i < n; i += 1) {
    let b = ((d[i] - D0) / DB) | 0;
    if (b < 0) b = 0;
    else if (b >= NB) b = NB - 1;
    hist[b] += 1;
  }
  // 紙の山は d = -0.15..0.2 のあいだ（5 ビンでならして探す）
  const b0 = Math.floor((-0.15 - D0) / DB);
  const b1 = Math.floor((0.2 - D0) / DB);
  const sm = (b: number) => {
    let s = 0;
    for (let k = -2; k <= 2; k += 1) s += hist[clamp(b + k, 0, NB - 1)];
    return s / 5;
  };
  let mb = b0;
  let mv = -1;
  for (let b = b0; b <= b1; b += 1) {
    const v = sm(b);
    if (v > mv) {
      mv = v;
      mb = b;
    }
  }
  let lb = mb;
  while (lb > 0 && sm(lb) > mv * 0.6065) lb -= 1;
  const mode = D0 + (mb + 0.5) * DB;
  const sigma = clamp((mb - lb) * DB, 0.004, 0.08);
  return { mode, sigma };
}
