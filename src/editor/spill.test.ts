import { describe, expect, it } from 'vitest';
import { placeSpillTag } from './spill.ts';
import type { Box } from './spill.ts';

const stage: Box = { left: 0, top: 0, width: 900, height: 540 };
const hits = (a: Box, b: Box) => a.left < b.left + b.width && b.left < a.left + a.width && a.top < b.top + b.height && b.top < a.top + a.height;
const moved = (t: Box, p: { dx: number; dy: number }): Box => ({ ...t, left: t.left + p.dx, top: t.top + p.dy });

describe('placeSpillTag', () => {
  const tag: Box = { left: 330, top: 500, width: 240, height: 28 };

  it('stays where it is when nothing floats over it', () => {
    expect(placeSpillTag(tag, [{ left: 640, top: 480, width: 240, height: 48 }], stage)).toEqual({ dx: 0, dy: 0 });
  });

  it('moves up above the try bar it would sit behind', () => {
    const tryBar: Box = { left: 16, top: 476, width: 490, height: 48 };
    const p = placeSpillTag(tag, [tryBar], stage);
    expect(p.dx).toBe(0);
    expect(hits(moved(tag, p), tryBar)).toBe(false);
    expect(moved(tag, p).top + tag.height).toBeLessThanOrEqual(tryBar.top - 8);
  });

  it('try bar + two notices stacked above it + view tools: clears all of them', () => {
    const obs: Box[] = [
      { left: 16, top: 476, width: 490, height: 48 }, // ためしの帯
      { left: 16, top: 420, width: 300, height: 48 }, // お知らせ（ふつう）
      { left: 16, top: 364, width: 300, height: 48 }, // お知らせ（気をつける）
      { left: 580, top: 476, width: 304, height: 48 }, // 見え方の道具
    ];
    const tagWide: Box = { left: 200, top: 500, width: 260, height: 28 };
    const p = placeSpillTag(tagWide, obs, stage);
    for (const o of obs) expect(hits(moved(tagWide, p), o)).toBe(false);
  });

  it('a notice that only reaches the tag after it moved up is cleared too', () => {
    const obs: Box[] = [
      { left: 16, top: 476, width: 490, height: 48 },
      { left: 300, top: 430, width: 200, height: 40 },
    ];
    const p = placeSpillTag(tag, obs, stage);
    for (const o of obs) expect(hits(moved(tag, p), o)).toBe(false);
  });

  it('never leaves the stage sideways or above', () => {
    const p = placeSpillTag({ left: -60, top: 500, width: 240, height: 28 }, [], stage);
    expect(p.dx).toBe(68);
    const q = placeSpillTag({ left: 800, top: 500, width: 240, height: 28 }, [], stage);
    expect(800 + q.dx + 240).toBeLessThanOrEqual(892);
    const r = placeSpillTag({ left: 330, top: 30, width: 240, height: 28 }, [{ left: 0, top: 0, width: 900, height: 80 }], stage);
    expect(30 + r.dy).toBeGreaterThanOrEqual(8);
  });

  it('ignores empty boxes (a notice slot with nothing in it)', () => {
    expect(placeSpillTag(tag, [{ left: 330, top: 500, width: 0, height: 0 }], stage)).toEqual({ dx: 0, dy: 0 });
  });
});
