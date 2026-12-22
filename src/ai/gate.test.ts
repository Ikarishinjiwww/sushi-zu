import { deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { GATE, classifyGate, cleanFilm, filmLevels, inspectPng, judgeRgba, measureGate } from './gate.ts';
import { Raster, decodePng, encodePng } from './png.ts';

const N = 200;
const BAND = Math.ceil(N * GATE.band);
const inBand = (x: number, y: number) => x < BAND || y < BAND || x >= N - BAND || y >= N - BAND;

/** 透明の上に、丸を 1 つ（cx, cy, 半径 r は画面の割合） */
function disc(cx = 0.5, cy = 0.5, r = 0.3): Raster {
  const ras = new Raster(N, N);
  ras.fill((x, y) => (x - cx * N) ** 2 + (y - cy * N) ** 2 <= (r * N) ** 2, [200, 60, 40]);
  return ras;
}

/** 決まった種で、くり返せる乱数 */
function rng(seed = 7) {
  return () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
}

/** 透明なところ（a=0）に、膜（a は base 前後、ところどころ peak）をのせる */
function withFilm(ras: Raster, base: number, peak: number): Raster {
  const r = rng();
  for (let i = 0; i < ras.data.length; i += 4) {
    if (ras.data[i + 3] !== 0) continue;
    const a = r() < 0.1 ? peak : Math.max(0, Math.round(base + (r() - 0.5) * 4));
    ras.data.set([30, 30, 40, a], i);
  }
  return ras;
}

describe('門番の判定（作った画素で）', () => {
  it('まんなかの絵: ok', () => {
    const r = judgeRgba(disc().data, N, N);
    expect(r.verdict).toBe('ok');
    expect(r.measure).toMatchObject({ opaqueBand: 0, hazeP50: 0, hazeShare8: 0, lowP99: 0, rim: 0 });
  });

  it('絵が 1 辺の帯に入っているだけ（端では切れていない）: ok', () => {
    // 右の帯（幅 8px）の内側 5px まで絵が来る。外側 2px には届かない
    const ras = disc(0.6, 0.5, 0.375);
    const m = measureGate(ras.data, N, N);
    expect(m.opaqueBand).toBeGreaterThan(0);
    expect(m.rim).toBe(0);
    expect(judgeRgba(ras.data, N, N).verdict).toBe('ok');
  });

  it('ふちがやわらかい絵（帯に半透明の点が少し）: ok', () => {
    const ras = disc();
    for (let y = 0; y < N; y += 1) for (let x = 90; x < 110; x += 1) if (inBand(x, y)) ras.data.set([0, 0, 0, 60], (y * N + x) * 4);
    const m = measureGate(ras.data, N, N);
    expect(m.hazeShare8).toBeLessThan(0.15);
    expect(classifyGate(m)).toBe('ok');
  });

  it('全体に a=5 前後の膜（一部 20）: 膜を取って cleaned。取ったあと帯はほぼ透明、絵の中と濃い影は 1 画素も変わらない', () => {
    const ras = withFilm(disc(), 5, 20);
    // やわらかい影（a=110、hi 以上）を絵の下に置く
    for (let y = 150; y < 160; y += 1) for (let x = 80; x < 120; x += 1) ras.data.set([0, 0, 0, 110], (y * N + x) * 4);
    const before = ras.data.slice();
    const r = judgeRgba(ras.data, N, N);
    expect(classifyGate(r.measure)).toBe('film');
    expect(r.verdict).toBe('cleaned');
    const { lo, hi } = filmLevels(r.measure.lowP99);
    expect([r.lo, r.hi]).toEqual([lo, hi]);
    expect(lo).toBeGreaterThanOrEqual(8);
    expect(hi).toBe(Math.max(96, 3 * lo));
    let bandLeft = 0;
    let bandAll = 0;
    let changedStrong = 0;
    for (let y = 0; y < N; y += 1)
      for (let x = 0; x < N; x += 1) {
        const i = (y * N + x) * 4;
        if (inBand(x, y)) {
          bandAll += 1;
          if (r.data![i + 3] > 0) bandLeft += 1;
        }
        if (before[i + 3] >= hi && (r.data![i] !== before[i] || r.data![i + 3] !== before[i + 3])) changedStrong += 1;
        // RGB は変えない
        if (r.data![i] !== before[i] || r.data![i + 1] !== before[i + 1] || r.data![i + 2] !== before[i + 2]) changedStrong += 1;
      }
    expect(bandLeft / bandAll).toBeLessThan(0.001);
    expect(changedStrong).toBe(0);
    expect(classifyGate(r.after!)).toBe('ok');
  });

  it('膜を取る写しかえ: lo 以下は 0、hi 以上はそのまま、あいだは切れ目なく', () => {
    const src = new Uint8Array([0, 0, 0, 10, 0, 0, 0, 27, 0, 0, 0, 28, 0, 0, 0, 60, 0, 0, 0, 95, 0, 0, 0, 96, 0, 0, 0, 255]);
    const out = cleanFilm(src, 27, 96);
    expect(Array.from(out).filter((_, i) => i % 4 === 3)).toEqual([0, 0, 1, 46, 95, 96, 255]);
    expect(filmLevels(23)).toEqual({ lo: 27, hi: 96 });
    expect(filmLevels(0)).toEqual({ lo: 8, hi: 96 });
    expect(filmLevels(60)).toEqual({ lo: 52, hi: 156 });
  });

  it('膜が厚い（lowP99 > 48）: broken（取らない）', () => {
    const ras = withFilm(disc(), 40, 60);
    const r = judgeRgba(ras.data, N, N);
    expect(r.measure.lowP99).toBeGreaterThan(48);
    expect(r.verdict).toBe('broken');
    expect(r.data).toBeUndefined();
  });

  it('全面が不透明（こわれた絵）: broken', () => {
    const ras = disc();
    for (let i = 0; i < ras.data.length; i += 4) if (ras.data[i + 3] === 0) ras.data.set([20, 20, 20, 255], i);
    const r = judgeRgba(ras.data, N, N);
    expect(r.measure.opaqueBand).toBe(1);
    expect(r.verdict).toBe('broken');
  });

  it('ほとんど何も描かれていない（cover < 3%）: broken', () => {
    const r = judgeRgba(disc(0.5, 0.5, 0.09).data, N, N);
    expect(r.measure.cover).toBeLessThan(0.03);
    expect(r.verdict).toBe('broken');
    expect(judgeRgba(new Raster(50, 50).data, 50, 50).verdict).toBe('broken');
  });

  it('外の 2px まで絵がある（端で切れている）: clipped', () => {
    const ras = disc(0.5, 0.5, 0.3);
    ras.fill((x, y) => y >= 60 && y < 140 && x >= 150, [200, 60, 40]);
    const m = measureGate(ras.data, N, N);
    expect(m.rim).toBeGreaterThanOrEqual(0.02);
    expect(judgeRgba(ras.data, N, N).verdict).toBe('clipped');
  });

  it('大きさ 0・データが足りない配列: broken（例外を出さない）', () => {
    expect(judgeRgba(new Uint8Array(0), 0, 0).verdict).toBe('broken');
    expect(judgeRgba(new Uint8Array(8), 10, 10).verdict).toBe('broken');
  });
});

describe('門番: PNG を読んで判定する', () => {
  it('encodePng の絵を読んで、もとと同じ画素になる', async () => {
    const ras = withFilm(disc(), 5, 20);
    const out = await decodePng(await encodePng(ras));
    expect(out).not.toBeNull();
    expect([out!.w, out!.h]).toEqual([N, N]);
    expect(Buffer.from(out!.data).equals(Buffer.from(ras.data))).toBe(true);
  });

  it('inspectPng: ok はもとのバイトのまま、cleaned は膜を取った PNG を返す', async () => {
    const okBytes = await encodePng(disc());
    const ok = await inspectPng(okBytes);
    expect(ok?.verdict).toBe('ok');
    expect(ok?.bytes).toBe(okBytes);
    const film = await inspectPng(await encodePng(withFilm(disc(), 5, 20)));
    expect(film?.verdict).toBe('cleaned');
    const again = await decodePng(film!.bytes);
    expect(classifyGate(measureGate(again!.data, again!.w, again!.h))).toBe('ok');
  });

  it('PNG でないもの・途中で切れた PNG は null（例外を出さない）', async () => {
    expect(await inspectPng(new Uint8Array([1, 2, 3]))).toBeNull();
    const png = await encodePng(disc());
    expect(await inspectPng(png.subarray(0, 60))).toBeNull();
    const broken = png.slice();
    broken[broken.length - 20] ^= 0xff;
    const r = await inspectPng(broken);
    expect(r === null || typeof r.verdict === 'string').toBe(true);
  });
});

// ───── いろいろな形の PNG を作る（フィルター 0〜4・色の型・ビットの深さ） ─────

const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc(b: Uint8Array) {
  let c = 0xffffffff;
  for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, body: Uint8Array) {
  const out = new Uint8Array(12 + body.length);
  const v = new DataView(out.buffer);
  v.setUint32(0, body.length);
  for (let i = 0; i < 4; i += 1) out[4 + i] = type.charCodeAt(i);
  out.set(body, 8);
  v.setUint32(8 + body.length, crc(out.subarray(4, 8 + body.length)));
  return out;
}
const paeth = (a: number, b: number, c: number) => {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
};
/** 行ごとにフィルターを 0→4 と回して PNG を作る */
function makePng(w: number, h: number, colorType: number, depth: number, rows: Uint8Array[], extra: Uint8Array[] = []): Uint8Array {
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[colorType]!;
  const bpp = Math.max(1, (channels * depth) >> 3);
  const stride = Math.ceil((w * channels * depth) / 8);
  const raw = new Uint8Array((stride + 1) * h);
  let prev: Uint8Array = new Uint8Array(stride);
  rows.forEach((row, y) => {
    const f = y % 5;
    raw[y * (stride + 1)] = f;
    for (let i = 0; i < stride; i += 1) {
      const a = i >= bpp ? row[i - bpp] : 0;
      const b = prev[i];
      const c = i >= bpp ? prev[i - bpp] : 0;
      const pred = f === 0 ? 0 : f === 1 ? a : f === 2 ? b : f === 3 ? (a + b) >> 1 : paeth(a, b, c);
      raw[y * (stride + 1) + 1 + i] = (row[i] - pred) & 255;
    }
    prev = row;
  });
  const ihdr = new Uint8Array(13);
  const v = new DataView(ihdr.buffer);
  v.setUint32(0, w);
  v.setUint32(4, h);
  ihdr[8] = depth;
  ihdr[9] = colorType;
  const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), ...extra, chunk('IDAT', new Uint8Array(deflateSync(raw))), chunk('IEND', new Uint8Array(0))];
  return new Uint8Array(Buffer.concat(parts));
}

describe('PNG を読む（描き役の絵はフィルターを混ぜて使う）', () => {
  it('RGBA 8bit、5 種のフィルターを全部使う', async () => {
    const w = 9;
    const h = 10;
    const rows = Array.from({ length: h }, (_, y) => Uint8Array.from({ length: w * 4 }, (_, i) => (i * 37 + y * 91) & 255));
    const out = await decodePng(makePng(w, h, 6, 8, rows));
    expect(out).not.toBeNull();
    expect(Array.from(out!.data)).toEqual(rows.flatMap((r) => Array.from(r)));
  });

  it('RGB 8bit は不透明になる', async () => {
    const rows = Array.from({ length: 6 }, (_, y) => Uint8Array.from({ length: 5 * 3 }, (_, i) => (i * 11 + y * 5) & 255));
    const out = (await decodePng(makePng(5, 6, 2, 8, rows)))!;
    for (let i = 3; i < out.data.length; i += 4) expect(out.data[i]).toBe(255);
    expect([out.data[0], out.data[1], out.data[2]]).toEqual([rows[0][0], rows[0][1], rows[0][2]]);
  });

  it('16bit RGBA は上位の 8bit を使う', async () => {
    const rows = Array.from({ length: 3 }, () => Uint8Array.from([0x12, 0x34, 0x56, 0x78, 0x9a, 0xbc, 0x80, 0x00, 0, 0, 0, 0, 0, 0, 0xff, 0xff]));
    const out = (await decodePng(makePng(2, 3, 6, 16, rows)))!;
    expect(Array.from(out.data.subarray(0, 8))).toEqual([0x12, 0x56, 0x9a, 0x80, 0, 0, 0, 0xff]);
  });

  it('パレット（4bit）と tRNS の透明', async () => {
    const plte = chunk('PLTE', Uint8Array.from([255, 0, 0, 0, 255, 0, 0, 0, 255]));
    const trns = chunk('tRNS', Uint8Array.from([0, 128]));
    // 3 画素: 0,1,2 → 2 バイト（0x01, 0x20）
    const rows = [Uint8Array.from([0x01, 0x20]), Uint8Array.from([0x22, 0x10])];
    const out = (await decodePng(makePng(3, 2, 3, 4, rows, [plte, trns])))!;
    expect(Array.from(out.data.subarray(0, 12))).toEqual([255, 0, 0, 0, 0, 255, 0, 128, 0, 0, 255, 255]);
  });

  it('グレー + 透明（8bit）', async () => {
    const rows = [Uint8Array.from([10, 0, 200, 255])];
    const out = (await decodePng(makePng(2, 1, 4, 8, rows)))!;
    expect(Array.from(out.data)).toEqual([10, 10, 10, 0, 200, 200, 200, 255]);
  });

  it('飛び越し（interlace）・大きすぎる・PNG でない → null', async () => {
    const rows = [Uint8Array.from([1, 2, 3, 4])];
    const png = makePng(1, 1, 6, 8, rows);
    const inter = png.slice();
    inter[8 + 8 + 12] = 1; // IHDR の interlace（crc はずれるが、読む側は crc を見ない）
    expect(await decodePng(inter)).toBeNull();
    const huge = png.slice();
    new DataView(huge.buffer).setUint32(16, 100_000);
    expect(await decodePng(huge)).toBeNull();
    expect(await decodePng(new Uint8Array([0, 1, 2]))).toBeNull();
  });
});
