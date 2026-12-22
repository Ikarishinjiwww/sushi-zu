import { describe, expect, it } from 'vitest';
import { PNG_1PX } from '../store/testkit.ts';
import { REF_MAX_SIDE, flattenRef, flattenRgba } from './flatten.ts';
import { Raster, base64ToBytes, bytesToBase64, decodePng, encodePng } from './png.ts';

const px = (d: ArrayLike<number>, w: number, x: number, y: number) => {
  const i = (y * w + x) * 4;
  return [d[i], d[i + 1], d[i + 2], d[i + 3]];
};

describe('参照を白地にのせる（純粋な関数）', () => {
  it('透明は白、半分透明の赤はうすい赤、不透明はそのまま。どの点も不透明', () => {
    const src = new Uint8Array([
      0, 0, 0, 0, // 透明（色は黒でも、白になる）
      255, 0, 0, 128, // 半透明の赤
      10, 20, 30, 255, // 不透明
      0, 0, 0, 255,
    ]);
    const out = flattenRgba({ w: 2, h: 2, data: src });
    expect(out.w).toBe(2);
    expect(out.h).toBe(2);
    expect(px(out.data, 2, 0, 0)).toEqual([255, 255, 255, 255]);
    expect(px(out.data, 2, 1, 0)).toEqual([255, 127, 127, 255]);
    expect(px(out.data, 2, 0, 1)).toEqual([10, 20, 30, 255]);
    expect(px(out.data, 2, 1, 1)).toEqual([0, 0, 0, 255]);
  });

  it(`長辺 ${REF_MAX_SIDE}px までに縮める（縦横比はそのまま）。縮めても不透明で、透明だったふちは白`, () => {
    const w = 2048;
    const h = 1024;
    const r = new Raster(w, h);
    r.fill((x, y) => (x - 1024) ** 2 + (y - 512) ** 2 < 300 ** 2, [20, 40, 160]);
    const out = flattenRgba({ w, h, data: r.data });
    expect(out.w).toBe(1024);
    expect(out.h).toBe(512);
    let minA = 255;
    for (let i = 3; i < out.data.length; i += 4) minA = Math.min(minA, out.data[i]);
    expect(minA).toBe(255);
    expect(px(out.data, out.w, 0, 0)).toEqual([255, 255, 255, 255]);
    const mid = px(out.data, out.w, 512, 256);
    expect(mid).toEqual([20, 40, 160, 255]);
  });

  it('小さい絵は大きくしない', () => {
    const out = flattenRgba({ w: 3, h: 7, data: new Uint8Array(3 * 7 * 4) });
    expect([out.w, out.h]).toEqual([3, 7]);
  });
});

describe('参照を白地にのせる（data URL → data URL）', () => {
  it('透明つき PNG → 不透明な PNG（ふちは白）', async () => {
    const r = new Raster(64, 48);
    r.fill((x, y) => x > 16 && x < 48 && y > 12 && y < 36, [200, 30, 30]);
    const url = `data:image/png;base64,${bytesToBase64(await encodePng(r))}`;
    const out = await flattenRef(url);
    expect(out).toMatch(/^data:image\/(png|jpeg);base64,/);
    const dec = await decodePng(base64ToBytes(out!.split(',')[1]));
    expect(dec).not.toBeNull();
    expect([dec!.w, dec!.h]).toEqual([64, 48]);
    for (let i = 3; i < dec!.data.length; i += 4) expect(dec!.data[i]).toBe(255);
    expect(px(dec!.data, 64, 0, 0)).toEqual([255, 255, 255, 255]);
    expect(px(dec!.data, 64, 32, 24)).toEqual([200, 30, 30, 255]);
  });

  it('部屋の小さな見本（1×1、半透明の青 0,0,255,127）も、白地にのった不透明な 1 点になる', async () => {
    const out = await flattenRef(`data:image/png;base64,${PNG_1PX}`);
    const dec = await decodePng(base64ToBytes(out!.split(',')[1]));
    expect(Array.from(dec!.data)).toEqual([128, 128, 255, 255]);
  });

  it('JPEG はもともと不透明なので、そのまま（canvas の無い所で）', async () => {
    const jpeg = 'data:image/jpeg;base64,' + 'A'.repeat(200);
    expect(await flattenRef(jpeg)).toBe(jpeg);
  });

  it('読めないもの・data URL でないものは null（例外を出さない）', async () => {
    expect(await flattenRef('data:image/png;base64,AAAA')).toBeNull();
    expect(await flattenRef('https://example.com/x.png')).toBeNull();
    expect(await flattenRef('')).toBeNull();
    // canvas の無い所では webp は読めない（ブラウザでは canvas で読む）
    expect(await flattenRef('data:image/webp;base64,' + 'A'.repeat(200))).toBeNull();
  });
});
