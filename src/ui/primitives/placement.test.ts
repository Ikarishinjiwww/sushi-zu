import { describe, expect, it } from 'vitest';
import { placePopover, type Box } from './placement.ts';

const vp: Box = { x: 0, y: 0, w: 1280, h: 600 };
const size = { w: 300, h: 220 };
const inside = (p: { x: number; y: number }) => p.x >= 12 && p.y >= 12 && p.x + size.w <= vp.w - 12 && p.y + size.h <= vp.h - 12;

describe('placePopover', () => {
  it('右に入るなら右', () => {
    const p = placePopover({ x: 200, y: 200, w: 100, h: 60 }, size, vp);
    expect(p.side).toBe('right');
    expect(p.x).toBe(312);
    expect(p.arrow).not.toBeNull();
    expect(inside(p)).toBe(true);
  });
  it('右のはしでは左へ', () => {
    const p = placePopover({ x: 1150, y: 300, w: 100, h: 40 }, size, vp);
    expect(p.side).toBe('left');
    expect(inside(p)).toBe(true);
  });
  it('上と下のはしでも画面に収まり、矢印は相手を指す', () => {
    for (const y of [0, 4, 560, 590]) {
      const a = { x: 600, y, w: 80, h: 10 };
      const p = placePopover(a, size, vp);
      expect(inside(p)).toBe(true);
      if (p.arrow !== null && (p.side === 'left' || p.side === 'right')) {
        const ay = p.y + p.arrow;
        expect(ay).toBeGreaterThanOrEqual(a.y - 1);
        expect(ay).toBeLessThanOrEqual(a.y + a.h + 1);
      }
    }
  });
  it('四すみでも収まる', () => {
    for (const [x, y] of [
      [0, 0],
      [1270, 0],
      [0, 590],
      [1270, 590],
    ]) {
      const p = placePopover({ x: x!, y: y!, w: 10, h: 10 }, size, vp);
      expect(inside(p)).toBe(true);
    }
  });
  it('大きい相手（紙ぜんぶ）でも収まり、かぶったら矢印を出さない', () => {
    const p = placePopover({ x: 40, y: 40, w: 1200, h: 520 }, size, vp);
    expect(inside(p)).toBe(true);
    expect(p.overlaps).toBe(true);
    expect(p.arrow).toBeNull();
  });
  it('画面の外にはみ出した相手は、見えている部分を指す', () => {
    const p = placePopover({ x: -200, y: 100, w: 260, h: 80 }, size, vp);
    expect(p.side).toBe('right');
    expect(p.x).toBe(72);
  });
  it('画面より大きいときは左上にそろえる', () => {
    const p = placePopover({ x: 10, y: 10, w: 10, h: 10 }, { w: 2000, h: 900 }, vp);
    expect(p.x).toBe(12);
    expect(p.y).toBe(12);
  });
  it('prefer の順を守る', () => {
    const p = placePopover({ x: 600, y: 300, w: 40, h: 40 }, size, vp, { prefer: ['top', 'bottom'] });
    expect(p.side).toBe('top');
  });
});
