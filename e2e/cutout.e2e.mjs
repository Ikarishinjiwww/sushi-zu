/**
 * 切り抜きを、本物のブラウザで端から端まで確かめる。
 *   node e2e/cutout.e2e.mjs
 * ページの中で「机の上の紙を斜めから撮った写真」を合成し（木の机・遠近のかたむき・やわらかい斜めの影・
 * 暖色の光・周辺減光・ぼけ・センサーの雑音・JPEG）、本物の cutout API を通して結果を数で確かめる。
 * 入力と結果（白・紙色・紺の上に重ねたもの）を shots/cutout/ に保存する。
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { check, done, launch, withServer } from './lib.mjs';

const PORT = 5183;
const OUT = new URL('../shots/cutout/', import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });

const savePng = (name, dataUrl) => writeFileSync(OUT + name, Buffer.from(dataUrl.split(',')[1], 'base64'));

/** ページの中で動く: 合成写真を作る（window.__synth に置く） */
const SYNTH = String.raw`
(() => {
  function rng(seed) {
    let s = seed >>> 0;
    return () => {
      s = (s + 0x6d2b79f5) >>> 0;
      let t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function gauss(r) {
    const u = Math.max(1e-9, r());
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * r());
  }
  // なめらかな雑音（格子の値を双線形に）
  function valueNoise(w, h, cell, seed) {
    const r = rng(seed);
    const gw = Math.ceil(w / cell) + 2, gh = Math.ceil(h / cell) + 2;
    const g = new Float32Array(gw * gh);
    for (let i = 0; i < g.length; i++) g[i] = r();
    const out = new Float32Array(w * h);
    for (let y = 0; y < h; y++) {
      const fy = y / cell, y0 = Math.floor(fy), wy = fy - y0;
      for (let x = 0; x < w; x++) {
        const fx = x / cell, x0 = Math.floor(fx), wx = fx - x0;
        const a = g[y0 * gw + x0], b = g[y0 * gw + x0 + 1], c = g[(y0 + 1) * gw + x0], d = g[(y0 + 1) * gw + x0 + 1];
        out[y * w + x] = (a * (1 - wx) + b * wx) * (1 - wy) + (c * (1 - wx) + d * wx) * wy;
      }
    }
    return out;
  }
  function homography(from, to) {
    const A = [];
    for (let i = 0; i < 4; i++) {
      const { x, y } = from[i], { x: u, y: v } = to[i];
      A.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u]);
      A.push([0, 0, 0, x, y, 1, -v * x, -v * y, v]);
    }
    for (let c = 0; c < 8; c++) {
      let p = c;
      for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
      [A[c], A[p]] = [A[p], A[c]];
      for (let r = 0; r < 8; r++) {
        if (r === c) continue;
        const f = A[r][c] / A[c][c];
        for (let k = c; k <= 8; k++) A[r][k] -= f * A[c][k];
      }
    }
    const h = [];
    for (let i = 0; i < 8; i++) h.push(A[i][8] / A[i][i]);
    h.push(1);
    return h;
  }
  const FW = 1400, FH = 1980;
  function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }

  // すしの形（にぎり）。cx, cy を中心に
  function sushiPaths(ctx, cx, cy) {
    const rice = new Path2D();
    rice.ellipse(cx, cy + 90, 330, 150, 0, 0, Math.PI * 2);
    const fish = new Path2D();
    fish.moveTo(cx - 420, cy + 10);
    fish.bezierCurveTo(cx - 300, cy - 190, cx + 250, cy - 230, cx + 430, cy - 60);
    fish.bezierCurveTo(cx + 470, cy - 10, cx + 420, cy + 50, cx + 330, cy + 40);
    fish.bezierCurveTo(cx + 120, cy + 10, cx - 200, cy + 60, cx - 420, cy + 10);
    fish.closePath();
    return { rice, fish };
  }

  /** 鉛筆の線の絵。{ paper: ImageData(FW×FH), truth: Uint8Array } */
  function pencilDrawing() {
    const layer = canvas(FW, FH);
    const c = layer.getContext('2d');
    c.lineCap = 'round';
    c.lineJoin = 'round';
    const { rice, fish } = sushiPaths(c, 700, 900);
    c.strokeStyle = '#000';
    c.lineWidth = 6;
    c.stroke(rice);
    c.stroke(fish);
    // さかなのすじ
    c.lineWidth = 4;
    for (let k = -3; k <= 3; k++) {
      c.beginPath();
      c.moveTo(700 + k * 90 - 40, 900 - 150 + Math.abs(k) * 15);
      c.quadraticCurveTo(700 + k * 90 + 10, 900 - 60, 700 + k * 90 - 20, 900 + 20);
      c.stroke();
    }
    // ごはんつぶ
    c.lineWidth = 3.5;
    const r = rng(42);
    for (let i = 0; i < 26; i++) {
      const a = r() * Math.PI * 2, rr = Math.sqrt(r()) * 0.8;
      const x = 700 + Math.cos(a) * 300 * rr, y = 1010 + Math.sin(a) * 110 * rr;
      c.beginPath();
      c.ellipse(x, y, 16, 8, r() * 3, 0.3, Math.PI * 1.7);
      c.stroke();
    }
    // 下の影の斜線（うすい）
    c.lineWidth = 3;
    for (let i = 0; i < 14; i++) {
      c.beginPath();
      c.moveTo(450 + i * 36, 1270);
      c.lineTo(490 + i * 36, 1215);
      c.stroke();
    }
    // はし
    c.lineWidth = 7;
    c.beginPath(); c.moveTo(250, 1450); c.lineTo(1200, 1380); c.stroke();
    c.beginPath(); c.moveTo(250, 1500); c.lineTo(1210, 1440); c.stroke();
    const L = c.getImageData(0, 0, FW, FH).data;
    // 太い線ほど濃い（筆圧）: 斜線はうすく
    const grain = valueNoise(FW, FH, 2.2, 7);
    const grain2 = valueNoise(FW, FH, 9, 8);
    const paper = new ImageData(FW, FH);
    const truth = new Uint8Array(FW * FH);
    const fib = valueNoise(FW, FH, 3, 9);
    for (let i = 0; i < FW * FH; i++) {
      const a = L[i * 4 + 3] / 255;
      if (a >= 0.5) truth[i] = 1;
      const y = Math.floor(i / FW);
      const faint = y > 1200 && y < 1290 ? 0.55 : 1;
      const ink = a * faint * (0.5 + 0.5 * grain[i]) * (0.8 + 0.2 * grain2[i]) * 0.78;
      const tex = 1 - 0.025 * fib[i];
      const g = (1 - ink) * tex;
      paper.data[i * 4] = 250 * g - ink * 8;
      paper.data[i * 4 + 1] = 249 * g - ink * 8;
      paper.data[i * 4 + 2] = 246 * g;
      paper.data[i * 4 + 3] = 255;
    }
    return { paper, truth, rice: null };
  }

  /** 色つきの絵（マーカーの輪郭、色えんぴつの塗り、中の白いごはん、輪郭のない うすい桃色のしょうが） */
  function colourDrawing() {
    const base = canvas(FW, FH);
    const c = base.getContext('2d');
    c.fillStyle = 'rgb(250,249,246)';
    c.fillRect(0, 0, FW, FH);
    const { rice, fish } = sushiPaths(c, 700, 900);
    // 塗り（色えんぴつのざらつきは、あとで紙の白を混ぜて出す）
    const fill = canvas(FW, FH);
    const f = fill.getContext('2d');
    f.fillStyle = 'rgb(240,128,80)';
    f.fill(fish);
    // のり
    f.save();
    f.clip(rice);
    f.fillStyle = 'rgb(40,70,52)';
    f.fillRect(640, 700, 120, 600);
    f.restore();
    f.fillStyle = 'rgb(40,70,52)';
    f.save(); f.clip(fish); f.fillRect(640, 600, 120, 400); f.restore();
    // しょうが（輪郭なし、うすい桃色）
    f.fillStyle = 'rgb(244,170,178)';
    f.beginPath(); f.ellipse(1080, 1350, 120, 70, -0.3, 0, Math.PI * 2); f.fill();
    const F = f.getImageData(0, 0, FW, FH).data;
    // 輪郭（黒いマーカー）
    const outl = canvas(FW, FH);
    const o = outl.getContext('2d');
    o.lineCap = 'round'; o.lineJoin = 'round';
    o.strokeStyle = 'rgb(28,28,32)';
    o.lineWidth = 11;
    o.stroke(rice); o.stroke(fish);
    o.lineWidth = 5;
    const r = rng(5);
    const grains = [];
    for (let i = 0; i < 18; i++) {
      const a = r() * Math.PI * 2, rr = Math.sqrt(r()) * 0.75;
      const x = 700 + Math.cos(a) * 300 * rr, y = 1030 + Math.sin(a) * 100 * rr;
      const rot = r() * 3;
      if (Math.abs(x - 700) < 80) continue;
      grains.push([x, y, rot]);
      o.beginPath(); o.ellipse(x, y, 16, 8, rot, 0.3, Math.PI * 1.7); o.stroke();
    }
    const O = o.getImageData(0, 0, FW, FH).data;
    // 正解: 外形（すしの輪郭の外側までを塗ったもの + しょうが）
    const sil = canvas(FW, FH);
    const s = sil.getContext('2d');
    s.fillStyle = '#000'; s.strokeStyle = '#000'; s.lineWidth = 11; s.lineJoin = 'round';
    s.fill(rice); s.fill(fish); s.stroke(rice); s.stroke(fish);
    s.beginPath(); s.ellipse(1080, 1350, 120, 70, -0.3, 0, Math.PI * 2); s.fill();
    const S = s.getImageData(0, 0, FW, FH).data;
    // ごはんの中の白（さかな・のり・つぶ・輪郭から離れたところ）
    const riceOnly = canvas(FW, FH);
    const ro = riceOnly.getContext('2d');
    ro.fillStyle = '#000'; ro.fill(rice);
    ro.globalCompositeOperation = 'destination-out';
    ro.lineWidth = 60; ro.stroke(rice); ro.fill(fish); ro.stroke(fish);
    ro.fillRect(600, 600, 200, 800);
    // つぶのまわり（ぼけと縮小で、灰色がにじむところ）は数えない
    ro.lineWidth = 30;
    for (const [gx, gy, rot] of grains) { ro.beginPath(); ro.ellipse(gx, gy, 16, 8, rot, 0, Math.PI * 2); ro.stroke(); ro.fill(); }
    const RO = ro.getImageData(0, 0, FW, FH).data;
    const grain = valueNoise(FW, FH, 2.0, 3);
    const fib = valueNoise(FW, FH, 3, 4);
    const paper = new ImageData(FW, FH);
    const truth = new Uint8Array(FW * FH);
    const riceMask = new Uint8Array(FW * FH);
    for (let i = 0; i < FW * FH; i++) {
      if (S[i * 4 + 3] >= 128) truth[i] = 1;
      const tex = 1 - 0.025 * fib[i];
      let R = 250 * tex, G = 249 * tex, B = 246 * tex;
      const fa = (F[i * 4 + 3] / 255) * (0.72 + 0.28 * grain[i]);
      R = R * (1 - fa) + F[i * 4] * fa;
      G = G * (1 - fa) + F[i * 4 + 1] * fa;
      B = B * (1 - fa) + F[i * 4 + 2] * fa;
      const oa = O[i * 4 + 3] / 255;
      R = R * (1 - oa) + 28 * oa; G = G * (1 - oa) + 28 * oa; B = B * (1 - oa) + 32 * oa;
      if (RO[i * 4 + 3] >= 128 && oa === 0) riceMask[i] = 1;
      paper.data[i * 4] = R; paper.data[i * 4 + 1] = G; paper.data[i * 4 + 2] = B; paper.data[i * 4 + 3] = 255;
    }
    return { paper, truth, rice: riceMask };
  }

  /** 机の上に紙を置いて撮った写真（JPEG の Blob） */
  async function photo(drawing, quad0, opts) {
    // 12MP（4000×3000）。quad0 は 3000×2250 の座標で書いてあるので広げる
    const W = 4000, H = 3000;
    const quad = quad0.map((p) => ({ x: (p.x * 4) / 3, y: (p.y * 4) / 3 }));
    const flat = drawing.paper.data;
    const h = homography(quad, [{ x: 0, y: 0 }, { x: FW, y: 0 }, { x: FW, y: FH }, { x: 0, y: FH }]);
    const img = new ImageData(W, H);
    const d = img.data;
    const wood = valueNoise(W, H, 140, 11);
    const r = rng(opts.seed);
    const inside = (x, y) => {
      for (let i = 0; i < 4; i++) {
        const a = quad[i], b = quad[(i + 1) % 4];
        if ((b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x) < 0) return false;
      }
      return true;
    };
    const edgeDist = (x, y) => {
      let m = 1e9;
      for (let i = 0; i < 4; i++) {
        const a = quad[i], b = quad[(i + 1) % 4];
        const L = Math.hypot(b.x - a.x, b.y - a.y);
        m = Math.min(m, Math.abs((b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x)) / L);
      }
      return m;
    };
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const p = (y * W + x) * 4;
        const px = x + 0.5, py = y + 0.5;
        let R, G, B;
        if (inside(px, py)) {
          const w = h[6] * px + h[7] * py + h[8];
          let u = (h[0] * px + h[1] * py + h[2]) / w - 0.5;
          let v = (h[3] * px + h[4] * py + h[5]) / w - 0.5;
          u = Math.max(0, Math.min(FW - 1.001, u)); v = Math.max(0, Math.min(FH - 1.001, v));
          const x0 = Math.floor(u), y0 = Math.floor(v), wx = u - x0, wy = v - y0;
          const q00 = (y0 * FW + x0) * 4, q01 = q00 + 4, q10 = q00 + FW * 4, q11 = q10 + 4;
          const s = (k) => (flat[q00 + k] * (1 - wx) + flat[q01 + k] * wx) * (1 - wy) + (flat[q10 + k] * (1 - wx) + flat[q11 + k] * wx) * wy;
          R = s(0); G = s(1); B = s(2);
          // 紙のふちは少し明るさが落ちる（そり）
          const ed = edgeDist(px, py);
          if (ed < 12) { const k = 0.9 + 0.1 * ed / 12; R *= k; G *= k; B *= k; }
        } else {
          const grain = Math.sin((y + 60 * Math.sin(x / 310) + 18 * Math.sin(x / 47)) / 6.5);
          const k = 0.82 + 0.1 * grain + 0.16 * wood[y * W + x];
          const base = opts.desk === 'grey' ? [92, 94, 98] : opts.desk === 'white' ? [226, 226, 222] : [168, 112, 70];
          const kk = opts.desk === 'wood' || !opts.desk ? k : 0.95 + 0.08 * wood[y * W + x];
          R = base[0] * kk; G = base[1] * kk; B = base[2] * kk;
          // 紙の落とす影
          const ed = edgeDist(px, py);
          if (ed < 40) { const s2 = 0.7 + 0.3 * ed / 40; R *= s2; G *= s2; B *= s2; }
        }
        // やわらかい斜めの影
        const sd = (opts.shadow.a * px + opts.shadow.b * py + opts.shadow.c) / opts.shadow.soft;
        let sh = 1 - opts.shadow.depth / (1 + Math.exp(-sd));
        // 手やスマホの、ふちのくっきりした影
        if (opts.hard) {
          const hd = (opts.hard.a * px + opts.hard.b * py + opts.hard.c) / (opts.hard.soft || 3);
          sh *= 1 - opts.hard.depth / (1 + Math.exp(-hd));
        }
        // 周辺減光
        const rr = ((px - W / 2) ** 2 + (py - H / 2) ** 2) / ((W / 2) ** 2 + (H / 2) ** 2);
        const vig = 1 - 0.22 * rr;
        const k = sh * vig * opts.exposure;
        d[p] = R * k * opts.cast[0];
        d[p + 1] = G * k * opts.cast[1];
        d[p + 2] = B * k * opts.cast[2];
        d[p + 3] = 255;
      }
    }
    // レンズのぼけ
    const c1 = canvas(W, H);
    c1.getContext('2d').putImageData(img, 0, 0);
    const c2 = canvas(W, H);
    const x2 = c2.getContext('2d', { willReadFrequently: true });
    x2.filter = 'blur(1.05px)';
    x2.drawImage(c1, 0, 0);
    // センサーの雑音（暗いところほど目立つ）
    const id = x2.getImageData(0, 0, W, H);
    const e = id.data;
    for (let i = 0; i < W * H; i++) {
      const l = gauss(r) * opts.noise;
      for (let k = 0; k < 3; k++) e[i * 4 + k] = e[i * 4 + k] + l + gauss(r) * opts.noise * 0.5;
    }
    x2.putImageData(id, 0, 0);
    const blob = await new Promise((res) => c2.toBlob(res, 'image/jpeg', 0.82));
    return blob;
  }

  window.__synth = { pencilDrawing, colourDrawing, photo, FW, FH, homography };
})();
`;

/** ページの中で動く: 結果を正解とくらべる */
const MEASURE = String.raw`
window.__measure = async function (sample, result, rectW, rectH) {
  const { FW, FH } = window.__synth;
  const bmp = await createImageBitmap(await (await fetch(result.orig.data)).blob());
  const W = bmp.width, H = bmp.height;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(bmp, 0, 0);
  const out = x.getImageData(0, 0, W, H).data;
  // 正解を出力の大きさへ（2×2 の点で多数決）
  const truth = new Uint8Array(W * H), rice = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let xx = 0; xx < W; xx++) {
    let s = 0, sr = 0;
    for (const [dx, dy] of [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]]) {
      const u = Math.min(FW - 1, Math.floor(((xx + dx) / W) * FW)), v = Math.min(FH - 1, Math.floor(((y + dy) / H) * FH));
      s += sample.truth[v * FW + u];
      if (sample.rice) sr += sample.rice[v * FW + u];
    }
    truth[y * W + xx] = s >= 2 ? 1 : 0;
    rice[y * W + xx] = sr === 4 ? 1 : 0;
  }
  // 紙 = 正解から margin 以上はなれたところ
  const margin = Math.round(Math.max(W, H) * 0.012);
  const near = new Uint8Array(W * H);
  const tmp = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) { let last = -1e9; for (let xx = 0; xx < W; xx++) { if (truth[y * W + xx]) last = xx; tmp[y * W + xx] = xx - last <= margin ? 1 : 0; } last = 1e9; for (let xx = W - 1; xx >= 0; xx--) { if (truth[y * W + xx]) last = xx; if (last - xx <= margin) tmp[y * W + xx] = 1; } }
  for (let xx = 0; xx < W; xx++) { let last = -1e9; for (let y = 0; y < H; y++) { if (tmp[y * W + xx]) last = y; near[y * W + xx] = y - last <= margin ? 1 : 0; } last = 1e9; for (let y = H - 1; y >= 0; y--) { if (tmp[y * W + xx]) last = y; if (last - y <= margin) near[y * W + xx] = 1; } }
  let paper = 0, paperClear = 0, inter = 0, uni = 0, riceN = 0, riceOk = 0, alphaPartial = 0, alphaFull = 0;
  // 2値にする: 色つきは不透明度 ≥ 0.5。線は「半値幅」= 近く（半径 3px）の最大の半分以上（正解の「被覆率 ≥ 0.5」に合わせる）
  const pred = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let xx = 0; xx < W; xx++) {
    const a = out[(y * W + xx) * 4 + 3];
    if (sample.kind !== 'line') { pred[y * W + xx] = a >= 128 ? 1 : 0; continue; }
    let m = 0;
    for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
      const yy = y + dy, x2 = xx + dx;
      if (yy < 0 || yy >= H || x2 < 0 || x2 >= W) continue;
      const v = out[(yy * W + x2) * 4 + 3];
      if (v > m) m = v;
    }
    pred[y * W + xx] = a >= Math.max(24, m * 0.5) ? 1 : 0;
  }
  for (let i = 0; i < W * H; i++) {
    const a = out[i * 4 + 3];
    if (a > 0 && a < 255) alphaPartial++;
    if (a === 255) alphaFull++;
    if (!near[i]) { paper++; if (a === 0) paperClear++; }
    const p = pred[i];
    if (p && truth[i]) inter++;
    if (p || truth[i]) uni++;
    if (rice[i]) { riceN++; if (a === 255 && Math.min(out[i * 4], out[i * 4 + 1], out[i * 4 + 2]) >= 225) riceOk++; }
  }
  let predN = 0, truthN = 0;
  for (let i = 0; i < W * H; i++) { if (pred[i]) predN++; if (truth[i]) truthN++; }
  return { W, H, paperClear: paperClear / paper, iou: inter / uni, precision: inter / predN, recall: inter / truthN, rice: riceN ? riceOk / riceN : null, alphaPartial, alphaFull };
};


/** 光の輪（ハロー）: 紺の上に重ねたとき、ふちの半透明の画素が、紺よりも近くの濃い画素よりも明るく見える割合 */
window.__halo = async function (dataUrl) {
  const bmp = await createImageBitmap(await (await fetch(dataUrl)).blob());
  const W = bmp.width, H = bmp.height;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(bmp, 0, 0);
  const out = x.getImageData(0, 0, W, H).data;
  const NAVY = [20, 33, 61];
  const lumOf = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const navyL = lumOf(...NAVY);
  const comp = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) {
    const k = out[i * 4 + 3] / 255;
    comp[i] = lumOf(out[i * 4] * k + NAVY[0] * (1 - k), out[i * 4 + 1] * k + NAVY[1] * (1 - k), out[i * 4 + 2] * k + NAVY[2] * (1 - k));
  }
  // 透明（< 8）からの距離（チェビシェフ、9 まで）
  const dist = new Uint8Array(W * H).fill(255);
  let q = [];
  for (let i = 0; i < W * H; i++) if (out[i * 4 + 3] < 8) { dist[i] = 0; q.push(i); }
  for (let step = 1; step <= 9 && q.length; step++) {
    const nq = [];
    for (const i of q) {
      const px = i % W, py = (i - px) / W;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const xx = px + dx, yy = py + dy;
        if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
        const j = yy * W + xx;
        if (dist[j] === 255) { dist[j] = step; nq.push(j); }
      }
    }
    q = nq;
  }
  // ふちの帯（距離 1..3）の画素が、6px 以内の奥（距離 5..8）の画素より、紺より、明るく見えたら光の輪
  let edge = 0, halo = 0;
  for (let y = 0; y < H; y++) for (let xx = 0; xx < W; xx++) {
    const i = y * W + xx;
    if (dist[i] < 1 || dist[i] > 3) continue;
    let ref = -1;
    for (let dy = -6; dy <= 6; dy++) for (let dx = -6; dx <= 6; dx++) {
      const yy = y + dy, x2 = xx + dx;
      if (yy < 0 || x2 < 0 || yy >= H || x2 >= W) continue;
      const j = yy * W + x2;
      if (dist[j] >= 5 && dist[j] <= 8 && comp[j] > ref) ref = comp[j];
    }
    if (ref < 0) continue; // 細い線（奥がない）は数えない
    edge++;
    // 鉛筆の粒・色えんぴつのざらつき（±30 ほど）は光の輪ではない。白いふちは +60〜+100 になる
    if (comp[i] > Math.max(ref, navyL) + 32) halo++;
  }
  return { halo: edge ? halo / edge : 0, edge };
};

/** 結果を、白・紙色・紺の上に重ねた1枚の絵（と、紺の上の等倍の切り出し） */
window.__composite = async function (photoBlob, result, zoom) {
  const load = async (src) => createImageBitmap(src instanceof Blob ? src : await (await fetch(src)).blob());
  const photo = await load(photoBlob);
  const scr = await load(result.screen.data);
  const orig = await load(result.orig.data);
  const P = 420;
  const W = P * 4 + 50, H = P * 2 + 30;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d');
  x.fillStyle = '#888'; x.fillRect(0, 0, W, H);
  const fit = (bm, bx, by, bw, bh, bg) => {
    if (bg) { x.fillStyle = bg; x.fillRect(bx, by, bw, bh); }
    const s = Math.min(bw / bm.width, bh / bm.height);
    x.drawImage(bm, bx + (bw - bm.width * s) / 2, by + (bh - bm.height * s) / 2, bm.width * s, bm.height * s);
  };
  fit(photo, 10, 10, P, P, '#222');
  fit(scr, 20 + P, 10, P, P, '#ffffff');
  fit(scr, 30 + 2 * P, 10, P, P, '#f1e3c6');
  fit(scr, 40 + 3 * P, 10, P, P, '#14213d');
  // 等倍（orig）の切り出し: 紺と白。zoom（0..1 の位置）に近い、不透明な画素を中心に
  const oc = document.createElement('canvas'); oc.width = orig.width; oc.height = orig.height;
  const ox = oc.getContext('2d', { willReadFrequently: true }); ox.drawImage(orig, 0, 0);
  const od = ox.getImageData(0, 0, orig.width, orig.height).data;
  const tx = zoom.fx * orig.width, ty = zoom.fy * orig.height;
  let best = null, bd = 1e18;
  for (let y = 0; y < orig.height; y += 2) for (let xx = 0; xx < orig.width; xx += 2) {
    if (od[(y * orig.width + xx) * 4 + 3] < 200) continue;
    const dd = (xx - tx) ** 2 + (y - ty) ** 2;
    if (dd < bd) { bd = dd; best = { x: xx, y }; }
  }
  best = best || { x: orig.width / 2, y: orig.height / 2 };
  const z = { x: best.x - P / 2, y: best.y - P / 2 };
  for (const [i, bg] of [[0, '#14213d'], [1, '#ffffff'], [2, '#e2552d']]) {
    const bx = 10 + i * (P + 10), by = 20 + P;
    x.fillStyle = bg; x.fillRect(bx, by, P, P);
    x.drawImage(orig, z.x, z.y, P, P, bx, by, P, P);
  }
  // 4 倍に拡大（紺）
  x.fillStyle = '#14213d'; x.fillRect(10 + 3 * (P + 10), 20 + P, P, P);
  x.imageSmoothingEnabled = false;
  x.drawImage(orig, z.x + P / 2 - P / 8, z.y + P / 2 - P / 8, P / 4, P / 4, 10 + 3 * (P + 10), 20 + P, P, P);
  return c.toDataURL('image/png');
};
`;

const QUAD_A = [
  { x: 820, y: 170 },
  { x: 2280, y: 260 },
  { x: 2390, y: 2120 },
  { x: 640, y: 2010 },
];
const QUAD_B = [
  { x: 700, y: 300 },
  { x: 2150, y: 120 },
  { x: 2420, y: 1990 },
  { x: 880, y: 2170 },
];
const LIGHT_A = { seed: 3, noise: 4.5, exposure: 1.0, cast: [1.0, 0.93, 0.8], shadow: { a: 1, b: -0.55, c: -1500, soft: 220, depth: 0.45 } };
const LIGHT_B = { seed: 9, noise: 5.5, exposure: 0.92, cast: [1.0, 0.95, 0.84], shadow: { a: -0.6, b: -1, c: 1500, soft: 300, depth: 0.5 } };

await withServer(PORT, async (base) => {
  const { browser, newPage, errors } = await launch();
  try {
    const page = await newPage();
    await page.goto(`${base}/demo/cutout.html`);
    await page.waitForFunction(() => !!window.__cutoutDemo);
    await page.addScriptTag({ content: SYNTH });
    await page.addScriptTag({ content: MEASURE });
    await page.evaluate(() => {
      window.__longTasks = [];
      try {
        new PerformanceObserver((l) => {
          for (const e of l.getEntries()) window.__longTasks.push({ d: Math.round(e.duration), t: Math.round(e.startTime) });
        }).observe({ entryTypes: ['longtask'] });
      } catch {
        /* longtask が使えない */
      }
    });

    for (const sample of [
      { name: 'line', kind: 'line', quad: QUAD_A, light: LIGHT_A, zoom: { fx: 0.3, fy: 0.25 }, before: 929 },
      { name: 'color', kind: 'color', quad: QUAD_B, light: LIGHT_B, zoom: { fx: 0.05, fy: 0.3 }, before: 832 },
    ]) {
      console.log(`\n# ${sample.name}`);
      const r = await page.evaluate(
        async ({ kind, quad, light }) => {
          const { cutout, cutoutDetail } = window.__cutoutDemo;
          const s = window.__synth;
          const drawing = kind === 'line' ? s.pencilDrawing() : s.colourDrawing();
          const blob = await s.photo(drawing, quad, light);
          window.__lastBlob = blob;
          window.__lastDrawing = { ...drawing, kind };
          // API を呼んでいる間の区間（長い仕事がどれのせいかを見分ける）
          const win = [];
          const span = (name, a) => win.push([name, a, performance.now()]);
          // テストの重い計算と区間が重ならないよう、間をあける
          const settle = () => new Promise((r) => setTimeout(r, 60));
          await settle();
          const t0 = performance.now();
          const img = await cutout.load(new File([blob], 'photo.jpg', { type: 'image/jpeg' }));
          const tLoad = performance.now() - t0;
          span('load', t0);
          const t1 = performance.now();
          const corners = cutout.detectPaper(img);
          const tDetect = performance.now() - t1;
          span('detectPaper', t1);
          const t2 = performance.now();
          const mode = cutout.suggestMode(img);
          const tSuggest = performance.now() - t2;
          span('suggestMode', t2);
          const k = img.w / 3000;
          const truthQ = quad.map((p) => ({ x: p.x * k, y: p.y * k }));
          const cornerErr = corners ? Math.max(...corners.map((c, i) => Math.hypot(c.x - truthQ[i].x, c.y - truthQ[i].y))) / Math.max(img.w, img.h) : null;
          // ライブのたしかめ（スライダーを動かしたつもり）
          const times = [];
          await settle();
          const tp = performance.now();
          for (let i = 0; i < 8; i++) {
            const a = performance.now();
            await cutout.preview(img, { mode: kind, corners: corners ?? undefined, strength: 0.3 + i * 0.05 });
            times.push(performance.now() - a);
          }
          span('preview×8', tp);
          times.sort((a, b) => a - b);
          // 追い越し: 5 つ続けて頼むと、どれも最新の結果で終わる
          const ps = [0.1, 0.3, 0.5, 0.7, 0.9].map((st) => cutoutDetail.preview(img, { mode: kind, corners: corners ?? undefined, strength: st }));
          const all = await Promise.all(ps);
          const superOk = all.every((d) => d === all[4]);
          // 品質: 正しい4すみ、切りつめなし
          const pr = await cutoutDetail.process(img, { mode: kind, corners: truthQ, trim: false });
          const rect = cutoutDetail.rectifiedSize(img, truthQ);
          const m = await window.__measure(window.__lastDrawing, pr, rect.w, rect.h);
          // 見つけた4すみ + 切りつめ（ふつうの使い方）
          await settle();
          const t3 = performance.now();
          const res = await cutoutDetail.process(img, { mode, corners: corners ?? undefined });
          const tProcess = performance.now() - t3;
          span('process', t3);
          window.__lastResult = res;
          // 3 つの大きさを読みもどす
          const dec = {};
          for (const key of ['thumb', 'screen', 'orig']) {
            const url = key === 'thumb' ? res.thumb : res[key].data;
            const bm = await createImageBitmap(await (await fetch(url)).blob());
            const c = document.createElement('canvas');
            c.width = bm.width;
            c.height = bm.height;
            const x = c.getContext('2d', { willReadFrequently: true });
            x.drawImage(bm, 0, 0);
            const d = x.getImageData(0, 0, bm.width, bm.height).data;
            let transparent = 0;
            for (let i = 3; i < d.length; i += 4) if (d[i] < 255) transparent++;
            dec[key] = { w: bm.width, h: bm.height, mime: url.slice(5, url.indexOf(';')), len: url.length, transparentFrac: transparent / (d.length / 4) };
          }
          const haloOrig = await window.__halo(res.orig.data);
          const haloScreen = await window.__halo(res.screen.data);
          const haloRect = await window.__halo(pr.orig.data);
          window.__lastRect = pr.orig.data;
          const halo = { worst: Math.max(haloOrig.halo, haloScreen.halo, haloRect.halo), edge: haloOrig.edge };
          return {
            halo,
            img: { w: img.w, h: img.h },
            tLoad, tDetect, tSuggest, tProcess,
            cornerErr, mode, superOk,
            previewMedian: times[4], previewMax: times[7],
            m, dec,
            bytes: res.bytes, ms: res.ms,
            longTasks: await (async () => {
              await new Promise((r) => setTimeout(r, 200));
              return window.__longTasks
                .map((lt) => ({ d: lt.d, in: win.filter(([, a, b]) => lt.t < b && lt.t + lt.d > a).map((w) => w[0]) }))
                .filter((lt) => lt.in.length > 0);
            })(),
            worker: cutoutDetail.usingWorker,
          };
        },
        { kind: sample.kind, quad: sample.quad, light: sample.light },
      );
      console.log(
        `  load ${r.tLoad.toFixed(0)} ms, detect ${r.tDetect.toFixed(0)} ms, suggest ${r.tSuggest.toFixed(0)} ms, preview median ${r.previewMedian.toFixed(0)} ms (max ${r.previewMax.toFixed(0)}), process ${r.tProcess.toFixed(0)} ms (work ${r.ms.work}, encode ${r.ms.encode}), worker=${r.worker}`,
      );
      console.log(
        `  halo ${(r.halo.worst * 100).toFixed(2)}% (edge px ${r.halo.edge}), corners err ${(r.cornerErr * 100).toFixed(2)}%, paper clear ${(r.m.paperClear * 100).toFixed(3)}%, IoU ${r.m.iou.toFixed(3)} (P ${r.m.precision.toFixed(3)} R ${r.m.recall.toFixed(3)}, ${r.m.W}×${r.m.H}), rice ${r.m.rice === null ? '-' : (r.m.rice * 100).toFixed(2) + '%'}, longtasks ${JSON.stringify(r.longTasks)}`,
      );
      console.log(`  outputs ${JSON.stringify(r.dec)}`);
      console.log(`  orig ${r.dec.orig.w}×${r.dec.orig.h} (この写真で 2400px 上限だったときは ${sample.before}px 幅), loaded ${r.img.w}×${r.img.h}, process ${r.tProcess.toFixed(0)} ms`);
      check(`${sample.name}: 4000px で読みこむ`, r.img.w === 4000);
      check(`${sample.name}: orig が前（${sample.before}px）より大きく、2400px 以内`, r.dec.orig.w > sample.before * 1.4 && Math.max(r.dec.orig.w, r.dec.orig.h) <= 2400, String(r.dec.orig.w));
      check(`${sample.name}: 紙の4すみが正解から 3% 以内`, r.cornerErr !== null && r.cornerErr < 0.03, `err=${r.cornerErr}`);
      check(`${sample.name}: 方法の見当が ${sample.kind}`, r.mode === sample.kind, r.mode);
      check(`${sample.name}: 紙の 99.5% 以上が完全に透明`, r.m.paperClear >= 0.995, String(r.m.paperClear));
      check(`${sample.name}: 線・形の重なり IoU ≥ ${sample.kind === 'line' ? 0.85 : 0.92}`, r.m.iou >= (sample.kind === 'line' ? 0.85 : 0.92), String(r.m.iou));
      // 線の絵は、線の交わり（奥がある）とひと筋の線のふちをくらべてしまう画素が 1% ほど出る（目で見て輪はない）
      const haloMax = sample.kind === 'line' ? 0.015 : 0.01;
      check(`${sample.name}: 紺の上で、ふちが光らない（ハローの画素 < ${haloMax * 100}%）`, r.halo.worst < haloMax, String(r.halo.worst));
      if (sample.kind === 'color') check('color: 中の白（ごはん）が白いまま残る（99% 以上）', r.m.rice >= 0.99, String(r.m.rice));
      for (const key of ['thumb', 'screen', 'orig']) {
        const d = r.dec[key];
        const lim = { thumb: [240, 40000], screen: [1000, 350000], orig: [2400, 3000000] }[key];
        check(
          `${sample.name}: ${key} が読めて、透明があり、${lim[0]}px・${lim[1]}B 以内（${d.w}×${d.h} ${d.mime} ${d.len}B）`,
          d.w > 0 && Math.max(d.w, d.h) <= lim[0] && d.len <= lim[1] && d.transparentFrac > 0.05 && (d.mime === 'image/png' || d.mime === 'image/webp'),
        );
      }
      check(`${sample.name}: たしかめ（640px）の中央値が 250ms 未満`, r.previewMedian < 250, `${r.previewMedian.toFixed(0)} ms`);
      check(`${sample.name}: 追い越されたたしかめは、最新の結果で終わる`, r.superOk);
      check(`${sample.name}: API を呼んでいる間、画面が 50ms 以上止まらない（longtask 0 件）`, r.longTasks.length === 0, JSON.stringify(r.longTasks));
      const shot = await page.evaluate(async (zoom) => window.__composite(window.__lastBlob, window.__lastResult, zoom), sample.zoom);
      savePng(`${sample.name}-result.png`, shot);
      const rectUrl = await page.evaluate(() => window.__lastRect);
      writeFileSync(OUT + `${sample.name}-rect.${rectUrl.startsWith('data:image/webp') ? 'webp' : 'png'}`, Buffer.from(rectUrl.split(',')[1], 'base64'));
      const origUrl = await page.evaluate(() => window.__lastResult.orig.data);
      writeFileSync(OUT + `${sample.name}-orig.${origUrl.startsWith('data:image/webp') ? 'webp' : 'png'}`, Buffer.from(origUrl.split(',')[1], 'base64'));
      const input = await page.evaluate(async () => {
        const b = window.__lastBlob;
        return await new Promise((res) => {
          const fr = new FileReader();
          fr.onload = () => res(fr.result);
          fr.readAsDataURL(b);
        });
      });
      writeFileSync(OUT + `${sample.name}-input.jpg`, Buffer.from(input.split(',')[1], 'base64'));
    }

    // むずかしい写真: 紙の見つけ方は「正しい か null」のどちらか（まちがった4すみを出さない）。結果の絵も保存する
    console.log('\n# むずかしい写真');
    const hard = [
      // スマホの影（教室の天井の明かり: 半影 1〜2cm ≈ 写真で 40px）
      { name: 'phone-shadow', kind: 'color', quad: QUAD_A, light: { ...LIGHT_A, desk: 'grey', hard: { a: 0.3, b: 1, c: -1500, depth: 0.4, soft: 40 } } },
      { name: 'phone-shadow-line', kind: 'line', quad: QUAD_B, light: { ...LIGHT_B, hard: { a: 1, b: 0.4, c: -2300, depth: 0.35, soft: 40 } } },
      // 日なたの、くっきりした影（半影 3px）: 数だけ見る（帯が残るのは分かっている）
      { name: 'knife-edge-shadow', kind: 'color', quad: QUAD_A, light: { ...LIGHT_A, desk: 'grey', hard: { a: 0.3, b: 1, c: -1500, depth: 0.4, soft: 3 } }, info: true },
      { name: 'white-desk', kind: 'line', quad: QUAD_B, light: { ...LIGHT_B, desk: 'white' } },
      { name: 'fills-frame', kind: 'line', quad: [{ x: -200, y: -300 }, { x: 3250, y: -250 }, { x: 3300, y: 2600 }, { x: -250, y: 2550 }], light: LIGHT_A, expectNull: true },
      { name: 'rotated', kind: 'color', quad: [{ x: 1100, y: 80 }, { x: 2500, y: 560 }, { x: 1950, y: 2180 }, { x: 520, y: 1700 }], light: LIGHT_B },
    ];
    for (const h of hard) {
      const r = await page.evaluate(
        async ({ kind, quad, light }) => {
          const { cutout, cutoutDetail } = window.__cutoutDemo;
          const s = window.__synth;
          const drawing = kind === 'line' ? s.pencilDrawing() : s.colourDrawing();
          const blob = await s.photo(drawing, quad, light);
          const img = await cutout.load(new File([blob], 'photo.jpg', { type: 'image/jpeg' }));
          const corners = cutout.detectPaper(img);
          const mode = cutout.suggestMode(img);
          const k = img.w / 3000;
          const truthQ = quad.map((p) => ({ x: p.x * k, y: p.y * k }));
          const err = corners ? Math.max(...corners.map((c, i) => Math.hypot(c.x - truthQ[i].x, c.y - truthQ[i].y))) / Math.max(img.w, img.h) : null;
          // 見つからなければ写真全体のまま（使う人が4すみを動かす前の状態）
          const res = await cutoutDetail.process(img, { mode, corners: corners ?? undefined });
          let m = null;
          if (truthQ.every((p) => p.x >= 0 && p.y >= 0 && p.x <= img.w && p.y <= img.h)) {
            const pr = await cutoutDetail.process(img, { mode: kind, corners: truthQ, trim: false });
            m = await window.__measure({ ...drawing, kind }, pr);
            window.__lastTrue = pr;
          } else window.__lastTrue = null;
          window.__lastBlob = blob;
          window.__lastResult = res;
          return { err, mode, m, w: res.orig.w, h: res.orig.h };
        },
        h,
      );
      console.log(`  ${h.name}: corners ${r.err === null ? 'null' : (r.err * 100).toFixed(2) + '%'}, mode ${r.mode}, out ${r.w}×${r.h}${r.m ? `, with true corners: paper clear ${(r.m.paperClear * 100).toFixed(2)}%, IoU ${r.m.iou.toFixed(3)}${r.m.rice !== null ? `, rice ${(r.m.rice * 100).toFixed(1)}%` : ''}` : ''}`);
      if (h.expectNull) check(`${h.name}: 紙が画面いっぱいなら、4すみは null`, r.err === null);
      else check(`${h.name}: 4すみは正しいか null（まちがえない）`, r.err === null || r.err < 0.03, String(r.err));
      if (r.m && !h.info) check(`${h.name}: 正しい4すみなら、紙の 99% 以上が透明`, r.m.paperClear >= 0.99, String(r.m.paperClear));
      const shot = await page.evaluate(async () => window.__composite(window.__lastBlob, window.__lastResult, { fx: 0.1, fy: 0.3 }));
      savePng(`hard-${h.name}.png`, shot);
      if (h.name === 'white-desk') {
        const b64 = await page.evaluate(async () => {
          const buf = new Uint8Array(await window.__lastBlob.arrayBuffer());
          let s2 = '';
          for (let i = 0; i < buf.length; i += 0x8000) s2 += String.fromCharCode(...buf.subarray(i, i + 0x8000));
          return btoa(s2);
        });
        writeFileSync(OUT + 'white-desk-input.jpg', Buffer.from(b64, 'base64'));
      }
      const shotTrue = await page.evaluate(async () => (window.__lastTrue ? window.__composite(window.__lastBlob, window.__lastTrue, { fx: 0.5, fy: 0.5 }) : null));
      if (shotTrue) savePng(`hard-${h.name}-true-corners.png`, shotTrue);
    }

    // こわれた入力
    console.log('\n# 例外');
    const ex = await page.evaluate(async () => {
      const { cutout } = window.__cutoutDemo;
      const msg = async (f) => {
        try {
          await f();
          return null;
        } catch (e) {
          return e.message;
        }
      };
      const notImage = await msg(() => cutout.load(new Blob(['hello'], { type: 'text/plain' })));
      const broken = await msg(() => cutout.load(new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0, 1, 2, 3])], { type: 'image/jpeg' })));
      const c = document.createElement('canvas');
      c.width = 600;
      c.height = 450;
      const x = c.getContext('2d');
      x.fillStyle = '#f4f1ea';
      x.fillRect(0, 0, 600, 450);
      const blank = await new Promise((r) => c.toBlob(r, 'image/png'));
      const img = await cutout.load(blank);
      const empty = await msg(() => cutout.process(img, { mode: 'line' }));
      const badImg = await msg(() => cutout.preview({ w: 1, h: 1, data: null }, { mode: 'line' }));
      // 透明つきの画像
      x.clearRect(0, 0, 600, 450);
      x.fillStyle = '#d33';
      x.beginPath();
      x.arc(300, 225, 100, 0, Math.PI * 2);
      x.fill();
      const png = await new Promise((r) => c.toBlob(r, 'image/png'));
      const fi = await cutout.fromImage(png);
      const bm = await createImageBitmap(await (await fetch(fi.screen.data)).blob());
      const allClear = await msg(async () => {
        x.clearRect(0, 0, 600, 450);
        const p2 = await new Promise((r) => c.toBlob(r, 'image/png'));
        return cutout.fromImage(p2);
      });
      return { notImage, broken, empty, badImg, fromImage: { w: bm.width, h: bm.height, mime: fi.screen.mime }, allClear };
    });
    console.log('  ', JSON.stringify(ex));
    const jp = (s) => typeof s === 'string' && /[ぁ-ん]/.test(s);
    check('画像でないファイルは、やさしい日本語で断る', jp(ex.notImage));
    check('こわれた画像は、やさしい日本語で断る', jp(ex.broken));
    check('何も描いていない紙は、やさしい日本語で断る', jp(ex.empty));
    check('おかしな画像を渡しても、日本語の例外', jp(ex.badImg));
    check('fromImage: 透明つきの画像を切りつめる（円の大きさ + 余白）', ex.fromImage.w >= 200 && ex.fromImage.w <= 215 && ex.fromImage.h <= 215, JSON.stringify(ex.fromImage));
    check('fromImage: 全部透明なら断る', jp(ex.allClear));

    // 確認ページを人のように使う
    console.log('\n# 確認ページ');
    const ui = await newPage();
    await ui.goto(`${base}/demo/cutout.html`);
    await ui.setInputFiles('input[type=file]', OUT + 'line-input.jpg');
    await ui.waitForSelector('[data-test=preview-info]', { timeout: 20000 });
    const handle = ui.locator('circle[data-corner="0"]');
    const hb = await handle.boundingBox();
    await ui.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
    await ui.mouse.down();
    await ui.mouse.move(hb.x + hb.width / 2 + 30, hb.y + hb.height / 2 + 20, { steps: 5 });
    await ui.mouse.up();
    const moved = await ui.evaluate(() => window.__cutoutDemo.session.corners.value?.[0]);
    check('すみの印をドラッグで動かせる', !!moved);
    await ui.click('[data-mode=color]');
    await ui.locator('[data-test=strength]').fill('0.8');
    await ui.click('[data-mode=line]');
    await ui.click('[data-test=apply]');
    await ui.waitForSelector('[data-test=result]', { timeout: 30000 });
    const table = await ui.locator('[data-test=result] table').innerText();
    console.log('  ' + table.replace(/\n/g, ' | '));
    check('確認ページで 3 つの大きさができる', /orig/.test(table));
    await ui.screenshot({ path: OUT + 'demo-page.png', fullPage: true });
    const flags = await ui.evaluate(() => {
      const s = window.__cutoutDemo.session;
      return { needs: s.needsCorners.value, line: s.isLineArt.value, mode: s.mode.value };
    });
    check('紙が見つかった写真では needsCorners は false、線の絵なら isLineArt', flags.needs === false && flags.line === (flags.mode === 'line'), JSON.stringify(flags));
    // 二度押し: 同じ Promise が返り、1 回だけ動く
    const twice = await ui.evaluate(async () => {
      const s = window.__cutoutDemo.session;
      const a = s.apply();
      const b = s.apply();
      const r = await a;
      return { same: a === b, ok: !!r && !!r.orig, busyAfter: s.busy.value };
    });
    check('apply の二度押しは 1 回だけ動き、終わると busy がもどる', twice.same && twice.ok && !twice.busyAfter, JSON.stringify(twice));
    // 写真を消す → もとにもどる
    const cleared = await ui.evaluate(() => {
      const s = window.__cutoutDemo.session;
      s.clear();
      return { img: s.image.value, prev: s.preview.value, err: s.error.value };
    });
    check('clear で写真とたしかめが消える', cleared.img === null && cleared.prev === null && cleared.err === null);
    // 紙が見つからない写真（白い机）: needsCorners が true になり、すみを動かすか「このままでいい」で false
    await ui.setInputFiles('input[type=file]', OUT + 'white-desk-input.jpg');
    await ui.waitForSelector('[data-test=confirm-corners]', { timeout: 20000 });
    const nc1 = await ui.evaluate(() => window.__cutoutDemo.session.needsCorners.value);
    const status = await ui.locator('[data-test=corner-status]').innerText();
    const hb2 = await ui.locator('circle[data-corner="2"]').boundingBox();
    await ui.mouse.move(hb2.x + hb2.width / 2, hb2.y + hb2.height / 2);
    await ui.mouse.down();
    await ui.mouse.move(hb2.x - 40, hb2.y - 30, { steps: 4 });
    await ui.mouse.up();
    const nc2 = await ui.evaluate(() => window.__cutoutDemo.session.needsCorners.value);
    check('紙が見つからないと needsCorners が true、すみを動かすと false', nc1 === true && nc2 === false, `${nc1} ${nc2} ${status}`);
    // 読めないファイル → やさしいことばが出る
    await ui.setInputFiles('input[type=file]', { name: 'note.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') });
    const errText = await ui.locator('[data-test=error]').innerText({ timeout: 5000 });
    check('確認ページ: 画像でないファイルは、やさしいことばで断る', /画像/.test(errText), errText);

    // Worker が使えないブラウザ: 画面のスレッドで、段の間に手を返しながら同じ結果を出す
    console.log('\n# Worker なし');
    const nw = await newPage();
    await nw.addInitScript(() => {
      delete window.Worker;
    });
    await nw.goto(`${base}/demo/cutout.html`);
    await nw.waitForFunction(() => !!window.__cutoutDemo);
    const fb = await nw.evaluate(async (b64) => {
      const { cutout, cutoutDetail } = window.__cutoutDemo;
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const img = await cutout.load(new File([bytes], 'p.jpg', { type: 'image/jpeg' }));
      const corners = cutout.detectPaper(img);
      const mode = cutout.suggestMode(img);
      const a = performance.now();
      const pv = await cutout.preview(img, { mode, corners: corners ?? undefined });
      const pvMs = performance.now() - a;
      const none = await cutout.preview(img, { mode: 'none', corners: corners ?? undefined });
      let noneOpaque = true;
      for (let i = 3; i < none.data.length; i += 4 * 97) if (none.data[i] !== 255) noneOpaque = false;
      const res = await cutoutDetail.process(img, { mode, corners: corners ?? undefined });
      return { worker: cutoutDetail.usingWorker, found: !!corners, mode, pv: [pv.width, pv.height], pvMs, noneOpaque, orig: [res.orig.w, res.orig.h, res.orig.mime], bytes: res.bytes };
    }, readFileSync(OUT + 'color-input.jpg').toString('base64'));
    console.log('  ', JSON.stringify(fb));
    check('Worker なし: 読みこみ・紙さがし・たしかめ・仕上げが動く', !fb.worker && fb.found && fb.mode === 'color' && fb.pv[0] > 0 && fb.orig[0] > 0);
    check('Worker なし: そのまま（none）は透明にしない', fb.noneOpaque);

    check('ページのエラーが 0 件', errors.length === 0, errors.join('\n'));
  } finally {
    await browser.close();
  }
});
done();
