import { describe, expect, it } from 'vitest';
import { applyH, homography, orderCorners, type Quad } from './geometry.ts';
import { normalizeIllumination, PAPER_LEVEL } from './illum.ts';
import { peelBorder, removeSmallComponents, visibleBox } from './mask.ts';
import { cleanOptions, drain, makeSizes, runCutout, trimTransparent } from './pipeline.ts';
import { createRaster, padTransparent, type Raster, resize, Scratch } from './raster.ts';
import { detectPaperRaster, suggestModeRaster } from './detect.ts';
import { warpInto } from './warp.ts';
import { addNoise, alphaAt, disc, fill, line, rgbaAt, shade } from './synth.test-util.ts';

const WARM: [number, number, number] = [246, 236, 214];

function run(img: Raster, opts: Parameters<typeof cleanOptions>[0], maxSide = 2400) {
  return drain(runCutout(img, cleanOptions(opts, img.width, img.height), maxSide));
}

function luminanceStats(img: Raster, mask: (x: number, y: number) => boolean) {
  let s = 0;
  let s2 = 0;
  let n = 0;
  for (let y = 0; y < img.height; y += 1)
    for (let x = 0; x < img.width; x += 1) {
      if (!mask(x, y)) continue;
      const p = (y * img.width + x) * 4;
      const l = 0.2126 * img.data[p] + 0.7152 * img.data[p + 1] + 0.0722 * img.data[p + 2];
      s += l;
      s2 += l * l;
      n += 1;
    }
  const mean = s / n;
  return { mean, sd: Math.sqrt(Math.max(0, s2 / n - mean * mean)) };
}

describe('geometry', () => {
  it('homography maps the given corners to the rectangle corners', () => {
    const q: Quad = [
      { x: 103, y: 87 },
      { x: 912, y: 140 },
      { x: 870, y: 1010 },
      { x: 60, y: 930 },
    ];
    const rect = [
      { x: 0, y: 0 },
      { x: 800, y: 0 },
      { x: 800, y: 1100 },
      { x: 0, y: 1100 },
    ];
    const h = homography(rect, q)!;
    expect(h).not.toBeNull();
    rect.forEach((r, i) => {
      const p = applyH(h, r.x, r.y);
      expect(p.x).toBeCloseTo(q[i].x, 6);
      expect(p.y).toBeCloseTo(q[i].y, 6);
    });
  });
  it('orderCorners returns TL, TR, BR, BL from any order', () => {
    const o = orderCorners([
      { x: 90, y: 95 },
      { x: 5, y: 10 },
      { x: 8, y: 90 },
      { x: 100, y: 3 },
    ]);
    expect(o.map((p) => [p.x, p.y])).toEqual([
      [5, 10],
      [100, 3],
      [90, 95],
      [8, 90],
    ]);
  });
  it('cleanOptions drops twisted corners and garbage', () => {
    const c = cleanOptions({ mode: 'x' as never, strength: NaN, corners: [{ x: 0, y: 0 }, { x: 10, y: 10 }, { x: 10, y: 0 }, { x: NaN, y: 1 }] as never }, 100, 100);
    expect(c.mode).toBe('line');
    expect(c.strength).toBe(0.5);
    expect(c.corners).toBeNull();
    expect(c.trim).toBe(true);
  });
});

describe('illumination', () => {
  it('removes a strong linear shadow gradient and a warm cast', () => {
    const img = fill(600, 800, WARM);
    line(img, 100, 100, 500, 700, 4, [30, 30, 30]);
    // 左上 100% → 右下 45% の影
    shade(img, (x, y) => 1 - 0.55 * ((x / 600 + y / 800) / 2));
    addNoise(img, 3, 7);
    const before = luminanceStats(img, () => true);
    normalizeIllumination(img);
    // 線から離れた紙だけを見る
    const far = (x: number, y: number) => {
      const t = ((x - 100) * 400 + (y - 100) * 600) / (400 * 400 + 600 * 600);
      const dx = x - (100 + 400 * t);
      const dy = y - (100 + 600 * t);
      return Math.hypot(dx, dy) > 20;
    };
    const after = luminanceStats(img, far);
    expect(before.sd).toBeGreaterThan(25);
    expect(Math.abs(after.mean - PAPER_LEVEL)).toBeLessThan(4);
    expect(after.sd).toBeLessThan(4.5);
    // 暖色がとれて、紙は灰色（チャンネルがそろう）
    const [r, g, b] = rgbaAt(img, 20, 780);
    expect(Math.max(r, g, b) - Math.min(r, g, b)).toBeLessThan(14);
  });
  it('keeps a large filled region (does not treat it as paper)', () => {
    const img = fill(600, 600, WARM);
    disc(img, 300, 300, 150, [200, 60, 50]);
    shade(img, (x) => 1 - 0.3 * (x / 600));
    normalizeIllumination(img);
    const [r, g] = rgbaAt(img, 300, 300);
    // 塗りは赤いまま（紙と見なして白く飛ばさない）
    expect(r - g).toBeGreaterThan(100);
  });
});

describe('line mode', () => {
  it('keeps a 2px mid-grey stroke and removes paper noise', () => {
    const img = fill(500, 400, [240, 238, 232]);
    const truth = new Uint8Array(500 * 400);
    line(img, 50, 200, 450, 210, 2, [120, 120, 120], 1, truth);
    addNoise(img, 4, 3);
    const out = run(img, { mode: 'line', trim: false }).image;
    let paperOpaque = 0;
    let paper = 0;
    for (let y = 0; y < 400; y += 1)
      for (let x = 0; x < 500; x += 1) {
        if (Math.abs(y - (200 + (x - 50) / 40)) < 6) continue;
        paper += 1;
        if (alphaAt(out, x, y) > 0) paperOpaque += 1;
      }
    expect(paperOpaque / paper).toBeLessThan(0.001);
    // 線のまん中は見える
    let kept = 0;
    let total = 0;
    for (let x = 60; x < 440; x += 1) {
      const y = Math.round(200 + (x - 50) / 40 + 0.5) - 1;
      total += 1;
      if (Math.max(alphaAt(out, x, y), alphaAt(out, x, y + 1), alphaAt(out, x, y - 1)) > 100) kept += 1;
    }
    expect(kept / total).toBeGreaterThan(0.98);
  });
  it('recovers the stroke colour (un-premultiplied) within tolerance', () => {
    const img = fill(300, 300, [250, 250, 250]);
    const blue: [number, number, number] = [30, 60, 170];
    line(img, 40, 40, 260, 260, 6, blue);
    line(img, 40, 260, 260, 40, 1.4, blue);
    const out = run(img, { mode: 'line', trim: false, strength: 0.5 }).image;
    // 太い線の芯とふち、細い線: どれも、色は青のまま（ふちが白っぽくならない）
    const samples: [number, number][] = [
      [150, 150],
      [100, 100],
      [102, 99],
      [97, 103],
      [70, 230],
      [230, 70],
    ];
    for (const [x, y] of samples) {
      for (let dy = -4; dy <= 4; dy += 1)
        for (let dx = -4; dx <= 4; dx += 1) {
          const [r, g, b, a] = rgbaAt(out, x + dx, y + dy);
          if (a < 20) continue;
          expect(Math.abs(r - blue[0]), `r at ${x + dx},${y + dy} a=${a}`).toBeLessThan(30);
          expect(Math.abs(g - blue[1]), `g at ${x + dx},${y + dy}`).toBeLessThan(30);
          expect(Math.abs(b - blue[2]), `b at ${x + dx},${y + dy}`).toBeLessThan(30);
        }
    }
    // 芯はしっかり不透明
    expect(alphaAt(out, 150, 150)).toBeGreaterThan(240);
  });
  it('pencil (near-grey) ink comes out neutral grey without colour noise', () => {
    const img = fill(300, 200, [240, 236, 228]);
    line(img, 20, 100, 280, 100, 5, [95, 92, 98]);
    const r = { v: 7 };
    // 色の雑音
    for (let i = 0; i < 300 * 200; i += 1) {
      r.v = (r.v * 1103515245 + 12345) >>> 0;
      img.data[i * 4] += ((r.v >>> 16) % 13) - 6;
      img.data[i * 4 + 2] -= ((r.v >>> 20) % 13) - 6;
    }
    const out = run(img, { mode: 'line', trim: false }).image;
    for (let x = 30; x < 270; x += 7) {
      const [cr, cg, cb, ca] = rgbaAt(out, x, 100);
      expect(ca).toBeGreaterThan(150);
      expect(Math.max(cr, cg, cb) - Math.min(cr, cg, cb)).toBeLessThan(3);
    }
  });
  it('keeps a large pencil-shaded (hatched) area instead of treating it as shadow', () => {
    const img = fill(600, 600, [245, 244, 240]);
    // 鉛筆でこすった塗り: 紙のすき間がなく、ざらざらした灰色（150 ± 粒）
    let seed = 3;
    for (let y = 150; y < 450; y += 1)
      for (let x = 150; x < 450; x += 1) {
        seed = (seed * 1103515245 + 12345) >>> 0;
        const v = 150 + ((seed >>> 16) % 61) - 30;
        img.data.set([v, v, v + 2], (y * 600 + x) * 4);
      }
    shade(img, (x) => 1 - 0.25 * (x / 600));
    addNoise(img, 3, 2);
    const out = run(img, { mode: 'line', trim: false }).image;
    let sum = 0;
    let tot = 0;
    for (let y = 200; y < 400; y += 2)
      for (let x = 200; x < 400; x += 2) {
        tot += 1;
        sum += alphaAt(out, x, y);
      }
    // 中のほうも、濃さを保って残る（影とまちがえると、粒だけ残ってうすくなる: 平均 ≈ 86）
    expect(sum / tot).toBeGreaterThan(160);
  });
  it('a smooth shadow with a 20px penumbra is not mistaken for a drawing (colour mode)', () => {
    const img = fill(800, 800, [246, 238, 220]);
    disc(img, 250, 250, 80, [220, 80, 60]);
    shade(img, (x, y) => 1 - 0.4 / (1 + Math.exp(-(x + 0.5 * y - 700) / 20)));
    addNoise(img, 3, 4);
    const out = run(img, { mode: 'color', trim: false }).image;
    let opaque = 0;
    let tot = 0;
    for (let y = 0; y < 800; y += 2)
      for (let x = 0; x < 800; x += 2) {
        if (Math.hypot(x - 250, y - 250) < 95) continue;
        tot += 1;
        if (alphaAt(out, x, y) > 0) opaque += 1;
      }
    expect(opaque / tot).toBeLessThan(0.002);
    expect(alphaAt(out, 250, 250)).toBe(255);
  });
  it('peels thin strips along the image border even when they touch the drawing', () => {
    const w = 100;
    const h = 100;
    const m = new Uint8Array(w * h);
    for (let y = 0; y < h; y += 1) m[y * w] = 1; // 左のふちの線
    for (let y = 40; y < 60; y += 1) for (let x = 0; x < 50; x += 1) m[y * w + x] = 1; // ふちから入る絵
    peelBorder(m, w, h, new Scratch());
    expect(m[10 * w]).toBe(0);
    expect(m[50 * w + 0]).toBe(0);
    expect(m[50 * w + 30]).toBe(1);
  });
  it('alpha alone carries the tonal range (for line art tinted with the poster ink)', () => {
    const img = fill(400, 400, [246, 244, 238]);
    // 濃さ 0.85 / 0.6 / 0.4 / 0.22 の 4 本（紙に対する暗さ）。影は描いたあとにかける
    const levels = [0.85, 0.6, 0.4, 0.22];
    levels.forEach((dk, i) => {
      const g = Math.round(246 * (1 - dk));
      line(img, 40, 60 + i * 90, 360, 60 + i * 90, 6, [g, g, g]);
    });
    shade(img, (x) => 1 - 0.3 * (x / 400));
    addNoise(img, 3, 9);
    const out = run(img, { mode: 'line', trim: false }).image;
    const core = levels.map((_, i) => {
      void 0;
      let s2 = 0;
      for (let x = 80; x < 320; x += 1) s2 += alphaAt(out, x, 60 + i * 90);
      return s2 / 240 / 255;
    });
    console.log('tone', core.map((c) => c.toFixed(3)).join(' '), 'expected ratio', levels.map((l) => (l / levels[0]).toFixed(3)).join(' '));
    expect(core[0]).toBeGreaterThan(0.9);
    for (let i = 1; i < 4; i += 1) {
      expect(core[i]).toBeLessThan(core[i - 1] - 0.08);
      // 濃さにほぼ比例（いちばん濃い線との比 ±0.12）
      expect(Math.abs(core[i] / core[0] - levels[i] / levels[0])).toBeLessThan(0.12);
    }
  });
  it('inkColor replaces the stroke colour', () => {
    const img = fill(200, 200, [250, 250, 250]);
    line(img, 20, 100, 180, 100, 5, [90, 90, 90]);
    const out = run(img, { mode: 'line', trim: false, inkColor: '#ff0000' }).image;
    const [r, g, b, a] = rgbaAt(out, 100, 100);
    expect([r, g, b]).toEqual([255, 0, 0]);
    expect(a).toBeGreaterThan(150);
  });
  it('strength makes faint pencil darker', () => {
    const img = fill(300, 200, [245, 245, 245]);
    line(img, 20, 100, 280, 100, 3, [175, 175, 178]);
    addNoise(img, 2, 5);
    const lo = run(img, { mode: 'line', trim: false, strength: 0.1 }).image;
    const hi = run(img, { mode: 'line', trim: false, strength: 0.9 }).image;
    expect(alphaAt(hi, 150, 100)).toBeGreaterThan(alphaAt(lo, 150, 100) + 30);
  });
});

describe('colour mode', () => {
  it('keeps an enclosed white region and removes border-connected paper', () => {
    const img = fill(400, 400, [244, 240, 230]);
    disc(img, 200, 200, 120, [40, 40, 40]);
    disc(img, 200, 200, 110, [250, 250, 250]); // 中の白（すしのごはん）
    disc(img, 200, 200, 40, [220, 70, 60]);
    shade(img, (_x, y) => 1 - 0.35 * (y / 400));
    addNoise(img, 3, 11);
    const out = run(img, { mode: 'color', trim: false }).image;
    expect(alphaAt(out, 200, 130)).toBe(255); // 中の白
    const [r, g, b] = rgbaAt(out, 200, 130);
    expect(Math.min(r, g, b)).toBeGreaterThan(235);
    expect(alphaAt(out, 200, 200)).toBe(255);
    // 外の紙は全部透明
    let opaque = 0;
    let total = 0;
    for (let y = 0; y < 400; y += 2)
      for (let x = 0; x < 400; x += 2) {
        if (Math.hypot(x - 200, y - 200) < 126) continue;
        total += 1;
        if (alphaAt(out, x, y) > 0) opaque += 1;
      }
    expect(opaque / total).toBeLessThan(0.002);
    // ふちの色は暗いまま（白いふちが出ない）
    for (let a = 0; a < Math.PI * 2; a += 0.3) {
      for (const rr of [119, 120, 121, 122]) {
        const x = Math.round(200 + Math.cos(a) * rr);
        const y = Math.round(200 + Math.sin(a) * rr);
        const [cr, cg, cb, ca] = rgbaAt(out, x, y);
        if (ca > 10) expect(Math.max(cr, cg, cb), `edge at ${x},${y}`).toBeLessThan(110);
      }
    }
  });
  it('a small gap in the outline does not flood the inside', () => {
    const img = fill(300, 300, [245, 245, 245]);
    disc(img, 150, 150, 100, [50, 50, 50]);
    disc(img, 150, 150, 94, [245, 245, 245]);
    // 1px のすき間
    for (let y = 148; y <= 149; y += 1) for (let x = 240; x < 260; x += 1) img.data.set([245, 245, 245], (y * 300 + x) * 4);
    const out = run(img, { mode: 'color', trim: false }, 640).image;
    expect(alphaAt(out, 150, 150)).toBe(255);
  });
});

describe('cleanup', () => {
  it('padTransparent fills transparent colours from the nearest visible pixels', () => {
    const img = createRaster(64, 64);
    for (let i = 0; i < 64 * 64; i += 1) img.data.set([255, 255, 255, 0], i * 4);
    for (let y = 20; y < 40; y += 1) for (let x = 20; x < 40; x += 1) img.data.set([10, 120, 30, 255], (y * 64 + x) * 4);
    padTransparent(img);
    expect(rgbaAt(img, 19, 30)).toEqual([10, 120, 30, 0]);
    expect(rgbaAt(img, 0, 0)).toEqual([10, 120, 30, 0]);
    expect(rgbaAt(img, 30, 30)).toEqual([10, 120, 30, 255]);
  });
  it('removes speckles but keeps a real dot', () => {
    const w = 200;
    const h = 200;
    const mask = new Uint8Array(w * h);
    const lvl = new Float32Array(w * h);
    const set = (x: number, y: number, v: number) => {
      mask[y * w + x] = 1;
      lvl[y * w + x] = v;
    };
    set(10, 10, 0.9); // 1 画素のごみ
    set(50, 50, 0.1);
    set(51, 50, 0.1); // うすい小さなごみ
    for (let y = 100; y < 104; y += 1) for (let x = 100; x < 104; x += 1) set(x, y, 0.9); // ほんとうの点
    for (let x = 0; x < 200; x += 1) set(x, 199, 0.9); // ふちの帯（机のふち）
    removeSmallComponents(mask, lvl, w, h, { minArea: 3, faintArea: 10, faintLevel: 0.3 }, new Scratch());
    expect(mask[10 * w + 10]).toBe(0);
    expect(mask[50 * w + 50]).toBe(0);
    expect(mask[101 * w + 101]).toBe(1);
    expect(mask[199 * w + 100]).toBe(0);
  });
  it('trims to the visible box with a margin', () => {
    const img = createRaster(300, 200);
    for (let y = 50; y < 60; y += 1) for (let x = 100; x < 140; x += 1) img.data[(y * 300 + x) * 4 + 3] = 255;
    const b = visibleBox(img)!;
    expect(b.x).toBeLessThan(100);
    expect(b.x).toBeGreaterThanOrEqual(90);
    expect(b.x + b.w).toBeGreaterThan(140);
    expect(b.y + b.h).toBeLessThanOrEqual(70);
    const t = trimTransparent(img)!;
    expect(t.width).toBeLessThan(60);
    expect(t.height).toBeLessThan(30);
    expect(visibleBox(createRaster(10, 10))).toBeNull();
  });
  it('reports empty when nothing is drawn', () => {
    const img = fill(200, 200, [240, 240, 240]);
    addNoise(img, 3);
    const r = run(img, { mode: 'line' });
    expect(r.empty).toBe(true);
    const c = run(img, { mode: 'color' });
    expect(c.empty).toBe(true);
  });
  it('makeSizes respects the side limits and does not bleed transparent colour', () => {
    const img = createRaster(2400, 1200);
    for (let i = 0; i < 2400 * 1200; i += 1) img.data.set([255, 255, 255, 0], i * 4);
    for (let y = 400; y < 800; y += 1) for (let x = 0; x < 1200; x += 1) img.data.set([200, 0, 0, 255], (y * 2400 + x) * 4);
    const s = makeSizes(img);
    expect(Math.max(s.screen.width, s.screen.height)).toBe(1000);
    expect(Math.max(s.thumb.width, s.thumb.height)).toBe(240);
    // ふちの画素の色は赤のまま（透明の白が混ざらない）
    const [r, g] = rgbaAt(s.thumb, 119, 60);
    expect(r).toBeGreaterThan(190);
    expect(g).toBeLessThan(10);
  });
});

/** 机の上の紙を斜めから撮った写真（合成） */
function deskPhoto(draw: (paper: Raster) => void, corners: Quad, W = 1200, H = 900): Raster {
  const paper = fill(700, 990, WARM);
  draw(paper);
  const photo = createRaster(W, H);
  // 机（木の色、すじ）
  for (let y = 0; y < H; y += 1)
    for (let x = 0; x < W; x += 1) {
      const s = 0.85 + 0.15 * Math.sin(y / 7 + Math.sin(x / 90) * 2);
      photo.data.set([150 * s, 100 * s, 60 * s, 255], (y * W + x) * 4);
    }
  const h = homography(corners, [
    { x: 0, y: 0 },
    { x: 700, y: 0 },
    { x: 700, y: 990 },
    { x: 0, y: 990 },
  ])!;
  const tmp = createRaster(W, H);
  warpInto(paper, h, tmp);
  // 四角形の中だけ紙を置く
  const inside = (x: number, y: number) => {
    for (let i = 0; i < 4; i += 1) {
      const a = corners[i];
      const b = corners[(i + 1) % 4];
      if ((b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x) < 0) return false;
    }
    return true;
  };
  for (let y = 0; y < H; y += 1)
    for (let x = 0; x < W; x += 1) if (inside(x + 0.5, y + 0.5)) photo.data.set(tmp.data.subarray((y * W + x) * 4, (y * W + x) * 4 + 4), (y * W + x) * 4);
  shade(photo, (x, y) => 1 - 0.35 * Math.max(0, Math.min(1, (x + y - 900) / 900)));
  addNoise(photo, 3, 5);
  return photo;
}

const TRUE_Q: Quad = [
  { x: 330, y: 70 },
  { x: 880, y: 110 },
  { x: 930, y: 830 },
  { x: 250, y: 800 },
];

describe('detectPaper / suggestMode', () => {
  it('finds the corners of a tilted sheet on a desk', () => {
    const photo = deskPhoto((p) => line(p, 100, 100, 600, 800, 5, [40, 40, 40]), TRUE_Q);
    const det = detectPaperRaster(photo);
    expect(det).not.toBeNull();
    det!.corners.forEach((c, i) => {
      expect(Math.hypot(c.x - TRUE_Q[i].x, c.y - TRUE_Q[i].y)).toBeLessThan(1200 * 0.02);
    });
  });
  it('returns null when the paper fills the frame', () => {
    const img = fill(800, 600, WARM);
    line(img, 100, 100, 600, 500, 5, [40, 40, 40]);
    shade(img, (x) => 1 - 0.3 * (x / 800));
    addNoise(img, 3);
    expect(detectPaperRaster(img)).toBeNull();
  });
  it('suggests line for pencil lines and colour for filled drawings', () => {
    const lineImg = deskPhoto((p) => {
      for (let k = 0; k < 8; k += 1) line(p, 100 + k * 60, 150, 140 + k * 55, 850, 3, [90, 90, 95]);
    }, TRUE_Q);
    expect(suggestModeRaster(lineImg)).toBe('line');
    const colourImg = deskPhoto((p) => {
      disc(p, 350, 500, 220, [40, 40, 40]);
      disc(p, 350, 500, 212, [250, 250, 250]);
      disc(p, 350, 400, 120, [230, 90, 60]);
    }, TRUE_Q);
    expect(suggestModeRaster(colourImg)).toBe('color');
  });
  it('end to end: rectified line drawing on a desk has transparent paper', () => {
    const photo = deskPhoto((p) => line(p, 100, 100, 600, 800, 5, [40, 40, 40]), TRUE_Q);
    const det = detectPaperRaster(photo)!;
    const r = run(photo, { mode: 'line', corners: det.corners, trim: false }, 800);
    const out = r.image;
    let vis = 0;
    for (let i = 0; i < out.width * out.height; i += 1) if (out.data[i * 4 + 3] > 0) vis += 1;
    // 線だけが見える（紙・机のふちは残らない）
    expect(vis / (out.width * out.height)).toBeLessThan(0.03);
    expect(vis / (out.width * out.height)).toBeGreaterThan(0.003);
  });
});

describe('performance (node)', () => {
  it('preview at 640 is fast after warm-up', () => {
    const big = resize(deskPhoto((p) => line(p, 100, 100, 600, 800, 5, [40, 40, 40]), TRUE_Q), 2400, 1800);
    const sc = new Scratch();
    const opts = cleanOptions({ mode: 'line', corners: TRUE_Q.map((p) => ({ x: p.x * 2, y: p.y * 2 })) as Quad }, 2400, 1800);
    drain(runCutout(big, opts, 640, sc));
    const t0 = performance.now();
    for (let i = 0; i < 3; i += 1) drain(runCutout(big, opts, 640, sc));
    const ms = (performance.now() - t0) / 3;
    console.log(`preview 640 (node, cold pyramid each time): ${ms.toFixed(1)} ms`);
    expect(ms).toBeLessThan(600);
  });
});
