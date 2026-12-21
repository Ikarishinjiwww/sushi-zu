import { describe, expect, it } from 'vitest';
import type { BlockId, Rect } from '../contracts/content.ts';
import { STICKER_LIMITS } from '../contracts/design.ts';
import type { Sticker } from '../contracts/design.ts';
import { distToSeg, edgeSeg, inRect, nearestEdge, pickZone } from './hit.ts';
import type { Zone } from './hit.ts';
import {
  anchorFor,
  boxToSticker,
  cornerPoint,
  defaultStickerW,
  hitBox,
  keepOnSheet,
  normAngle,
  resizeBox,
  rotateBox,
  stickerToBox,
  toLocal,
  toWorld,
} from './sticker.ts';
import type { Box } from './sticker.ts';
import {
  MAX_SCALE,
  centeredView,
  clampPan,
  distanceScale,
  fitView,
  scaleLimits,
  snapView,
  toPosterPt,
  toScreenPt,
  viewAtScale,
  wheelPx,
  wheelZoomFactor,
  zoomAt,
} from './view.ts';

const SHEET = { w: 4494, h: 3179 };

describe('view math', () => {
  it('fit centres the sheet with a margin on both axes', () => {
    const vp = { w: 1280, h: 600 };
    const v = fitView(vp, SHEET);
    const tl = toScreenPt(v, 0, 0);
    const br = toScreenPt(v, SHEET.w, SHEET.h);
    expect(tl.y).toBeGreaterThanOrEqual(16);
    expect(vp.h - br.y).toBeCloseTo(tl.y, 6);
    expect(vp.w - br.x).toBeCloseTo(tl.x, 6);
    // 余白をふくめて、はみ出しも見せる
    const v2 = fitView(vp, SHEET, 500);
    expect(v2.s).toBeLessThan(v.s);
  });

  it('fit leaves room for what floats over the bottom edge (結合で見つかったこと: 紙の下が道具の下にかくれた)', () => {
    const vp = { w: 940, h: 544 };
    const reserve = 72;
    const v = fitView(vp, SHEET, 0, { bottom: reserve });
    const tl = toScreenPt(v, 0, 0);
    const br = toScreenPt(v, SHEET.w, SHEET.h);
    expect(br.y).toBeLessThanOrEqual(vp.h - reserve + 1e-6);
    expect(tl.y).toBeGreaterThanOrEqual(16);
    expect(vp.w - br.x).toBeCloseTo(tl.x, 6);
    // 変な値は無視する
    expect(fitView(vp, SHEET, 0, { bottom: Number.NaN })).toEqual(fitView(vp, SHEET));
  });

  it('zooming about a point keeps that point fixed', () => {
    const lim = { min: 0.01, max: 10 };
    let v = { s: 0.2, tx: 31, ty: -17 };
    for (const [f, x, y] of [
      [1.5, 400, 300],
      [0.7, 10, 590],
      [3, 1279, 0],
      [1.1, 640, 300],
    ]) {
      const before = toPosterPt(v, x, y);
      v = zoomAt(v, f, x, y, lim);
      const after = toPosterPt(v, x, y);
      expect(after.x).toBeCloseTo(before.x, 9);
      expect(after.y).toBeCloseTo(before.y, 9);
    }
  });

  it('zoom stops at the limits and still keeps the point', () => {
    const vp = { w: 1280, h: 600 };
    const lim = scaleLimits(vp, SHEET);
    expect(lim.max).toBe(MAX_SCALE);
    expect(lim.min).toBeCloseTo(0.6 * Math.min(1280 / 4494, 600 / 3179), 9);
    const v = zoomAt({ s: 1.4, tx: 0, ty: 0 }, 5, 100, 100, lim);
    expect(v.s).toBe(1.5);
    expect(toPosterPt(v, 100, 100).x).toBeCloseTo(100 / 1.4, 9);
    expect(zoomAt({ s: 0.2, tx: 0, ty: 0 }, 0.0001, 0, 0, lim).s).toBe(lim.min);
    expect(zoomAt({ s: 0.2, tx: 0, ty: 0 }, Number.NaN, 0, 0, lim).s).toBe(0.2);
  });

  it('pan is clamped so the sheet never leaves the screen', () => {
    const vp = { w: 1000, h: 600 };
    const v = clampPan({ s: 0.2, tx: -99999, ty: 99999 }, vp, SHEET);
    const tl = toScreenPt(v, 0, 0);
    const br = toScreenPt(v, SHEET.w, SHEET.h);
    expect(br.x).toBeGreaterThanOrEqual(96 - 1e-9);
    expect(tl.y).toBeLessThanOrEqual(600 - 96 + 1e-9);
  });

  it('snaps translation to device pixels', () => {
    const v = snapView({ s: 0.3, tx: 10.26, ty: 7.74 }, 2);
    expect(v).toEqual({ s: 0.3, tx: 10.5, ty: 7.5 });
    expect(snapView({ s: 1, tx: 1.4, ty: 1.6 }, 1)).toEqual({ s: 1, tx: 1, ty: 2 });
    expect(snapView({ s: 1, tx: 1.4, ty: 1.6 }, Number.NaN)).toEqual({ s: 1, tx: 1, ty: 2 });
  });

  it('distance scales: an A0 sheet seen from 3 m by someone 0.5 m from the screen', () => {
    expect(distanceScale('actual')).toBe(1);
    expect(distanceScale('3m')).toBeCloseTo(1 / 6, 12);
    expect(distanceScale('1.5m')).toBeCloseTo(1 / 3, 12);
    expect(distanceScale('fit')).toBeNull();
    expect(distanceScale(undefined)).toBeNull();
    const c = centeredView({ w: 1000, h: 800 }, SHEET, 1 / 6);
    expect(toScreenPt(c, SHEET.w / 2, SHEET.h / 2)).toEqual({ x: 500, y: 400 });
  });

  it('viewAtScale keeps the centre of the screen on the same poster point', () => {
    const vp = { w: 1000, h: 800 };
    const v = { s: 0.2, tx: -50, ty: 30 };
    const c0 = toPosterPt(v, 500, 400);
    const n = viewAtScale(v, vp, SHEET, 1);
    const c1 = toPosterPt(n, 500, 400);
    expect(c1.x).toBeCloseTo(c0.x, 9);
    expect(c1.y).toBeCloseTo(c0.y, 9);
  });

  it('wheel units and zoom factor', () => {
    expect(wheelPx(3, 1, 600)).toBe(48);
    expect(wheelPx(1, 2, 600)).toBe(600);
    expect(wheelPx(5, 0, 600)).toBe(5);
    expect(wheelZoomFactor(-100)).toBeGreaterThan(1);
    expect(wheelZoomFactor(100)).toBeLessThan(1);
    expect(wheelZoomFactor(-100) * wheelZoomFactor(100)).toBeCloseTo(1, 9);
    expect(wheelZoomFactor(-1e6)).toBe(2);
    expect(wheelZoomFactor(1e6)).toBe(0.5);
  });
});

describe('hit testing', () => {
  it('distance to a segment', () => {
    const s = { x1: 0, y1: 0, x2: 10, y2: 0 };
    expect(distToSeg(5, 3, s)).toBe(3);
    expect(distToSeg(-4, 3, s)).toBe(5);
    expect(distToSeg(13, 4, s)).toBe(5);
    expect(distToSeg(1, 1, { x1: 2, y1: 2, x2: 2, y2: 2 })).toBeCloseTo(Math.SQRT2, 9);
  });

  it('edges move outward with a positive offset', () => {
    const r = { x: 10, y: 20, w: 100, h: 50 };
    expect(edgeSeg(r, 'left', 5)).toEqual({ x1: 5, y1: 20, x2: 5, y2: 70 });
    expect(edgeSeg(r, 'right', -5)).toEqual({ x1: 105, y1: 20, x2: 105, y2: 70 });
    expect(edgeSeg(r, 'top', 5)).toEqual({ x1: 10, y1: 15, x2: 110, y2: 15 });
    expect(edgeSeg(r, 'bottom', 0)).toEqual({ x1: 10, y1: 70, x2: 110, y2: 70 });
    expect(nearestEdge(12, 40, r)).toBe('left');
    expect(nearestEdge(60, 68, r)).toBe('bottom');
    expect(inRect(10, 20, r)).toBe(true);
    expect(inRect(9, 20, r)).toBe(false);
    expect(inRect(9, 20, r, 1)).toBe(true);
  });

  it('picks the nearest zone, keeps the current one with hysteresis, and refuses when nothing is near', () => {
    const r = { x: 100, y: 100, w: 200, h: 100 };
    const zones: Zone[] = [
      { key: 'L', hit: edgeSeg(r, 'left', -10), reach: 40, region: r },
      { key: 'R', hit: edgeSeg(r, 'right', -10), reach: 40, region: r },
      { key: 'far', hit: { x1: 900, y1: 0, x2: 900, y2: 600 }, reach: 30 },
    ];
    expect(pickZone(zones, 120, 150, null)?.key).toBe('L');
    expect(pickZone(zones, 280, 150, null)?.key).toBe('R');
    // まんなかを少しこえても、いまの L を保つ
    expect(pickZone(zones, 206, 150, 'L')?.key).toBe('L');
    // はっきりこえたら R
    expect(pickZone(zones, 240, 150, 'L')?.key).toBe('R');
    // 四角の外で遠い → なし
    expect(pickZone(zones, 500, 500, null)).toBeNull();
    // 枝・紙は近くだけ
    expect(pickZone(zones, 880, 300, null)?.key).toBe('far');
    expect(pickZone(zones, 860, 300, null)).toBeNull();
  });
});

describe('sticker math', () => {
  const blocks: Partial<Record<BlockId, Rect>> = { toi: { x: 110, y: 700, w: 880, h: 900 }, kekka: { x: 1057, y: 658, w: 2380, h: 1696 } };
  const s: Sticker = { id: 'k1', assetId: 'a', anchor: 'toi', x: 40, y: 60, w: 400, rot: 30, layer: 'front', z: 1, by: 'u' };

  it('converts between sticker coordinates and boxes (round trip, any anchor)', () => {
    const b = stickerToBox(s, blocks, 2);
    expect(b).toEqual({ cx: 110 + 40 + 200, cy: 700 + 60 + 100, w: 400, h: 200, rot: 30 });
    expect(boxToSticker(b, 'toi', blocks)).toEqual({ anchor: 'toi', x: 40, y: 60, w: 400, rot: 30 });
    const page = boxToSticker(b, 'page', blocks);
    expect(page).toEqual({ anchor: 'page', x: 150, y: 760, w: 400, rot: 30 });
    expect(stickerToBox({ ...s, ...page }, blocks, 2)).toEqual(b);
    const k = boxToSticker(b, 'kekka', blocks);
    expect(stickerToBox({ ...s, ...k }, blocks, 2)).toEqual(b);
    // 描かれていないブロックは紙として扱う（ポスターと同じ）
    expect(stickerToBox({ ...s, anchor: 'refs' }, blocks, 2).cx).toBe(40 + 200);
  });

  it('anchors to the block under the centre, or the page', () => {
    expect(anchorFor(500, 800, blocks)).toBe('toi');
    expect(anchorFor(2000, 1000, blocks)).toBe('kekka');
    expect(anchorFor(1000, 100, blocks)).toBe('page');
    expect(anchorFor(110, 700, blocks)).toBe('toi');
  });

  it('a sticker follows its block when the block moves', () => {
    const moved = { ...blocks, toi: { x: 3000, y: 900, w: 880, h: 900 } };
    const a = stickerToBox(s, blocks, 2);
    const b = stickerToBox(s, moved, 2);
    expect(b.cx - a.cx).toBe(3000 - 110);
    expect(b.cy - a.cy).toBe(900 - 700);
  });

  it('local/world are inverses and hit testing respects rotation', () => {
    const b: Box = { cx: 500, cy: 400, w: 400, h: 100, rot: 90 };
    const p = toWorld(b, 30, -20);
    const l = toLocal(b, p.x, p.y);
    expect(l.x).toBeCloseTo(30, 9);
    expect(l.y).toBeCloseTo(-20, 9);
    // 90° 回すと縦長になる
    expect(hitBox(b, 500, 590)).toBe(true);
    expect(hitBox(b, 690, 400)).toBe(false);
    expect(hitBox(b, 555, 400, 10)).toBe(true);
  });

  it('resizing keeps the aspect ratio and the opposite corner (or the centre)', () => {
    const b: Box = { cx: 1000, cy: 1000, w: 400, h: 200, rot: 25 };
    const opp = cornerPoint(b, 'nw');
    const se = cornerPoint(b, 'se');
    const r = resizeBox(b, 'se', se.x + 120, se.y + 80, false);
    expect(r.w / r.h).toBeCloseTo(2, 9);
    expect(r.w).toBeGreaterThan(400);
    const opp2 = cornerPoint(r, 'nw');
    expect(opp2.x).toBeCloseTo(opp.x, 6);
    expect(opp2.y).toBeCloseTo(opp.y, 6);
    // 角をそのまま置けば、大きさは変わらない
    const same = resizeBox(b, 'se', se.x, se.y, false);
    expect(same.w).toBeCloseTo(400, 6);
    expect(same.cx).toBeCloseTo(b.cx, 6);
    // まんなか基準
    const c = resizeBox(b, 'ne', cornerPoint(b, 'ne').x, cornerPoint(b, 'ne').y, true);
    expect(c.w).toBeCloseTo(400, 6);
    expect(c.cx).toBe(b.cx);
    // 下限・上限
    expect(resizeBox(b, 'se', opp.x, opp.y, false).w).toBe(STICKER_LIMITS.minW);
    expect(resizeBox(b, 'se', 1e6, 1e6, false).w).toBe(STICKER_LIMITS.maxW);
  });

  it('rotation follows the pointer around the centre and snaps to 15° with shift', () => {
    const b: Box = { cx: 0, cy: 0, w: 100, h: 100, rot: 10 };
    const start = { x: 0, y: -100 };
    const r = rotateBox(b, 10, start, { x: 100, y: 0 }, false);
    expect(r.rot).toBeCloseTo(100, 6);
    const snapped = rotateBox(b, 10, start, { x: 100, y: 8 }, true);
    expect(snapped.rot % 15).toBe(0);
    expect(normAngle(190)).toBe(-170);
    expect(normAngle(-180)).toBe(180);
    expect(normAngle(Number.NaN)).toBe(0);
  });

  it('keeps at least a third of the sticker on the sheet', () => {
    const b: Box = { cx: -5000, cy: 99999, w: 600, h: 300, rot: 0 };
    const k = keepOnSheet(b, 4494, 3179);
    expect(k.cx).toBe(-100);
    expect(k.cy).toBe(3179 + 50);
    // 紙の上の幅 = 右のふち (−100 + 300 = 200) → 600 の 1/3
    expect(k.cx + k.w / 2).toBeCloseTo(k.w / 3, 9);
  });

  it('default width is 12% of the sheet width (tall drawings are limited by height)', () => {
    expect(defaultStickerW(4494, 3179, 2)).toBe(Math.round(4494 * 0.12));
    expect(defaultStickerW(4494, 3179, 0.5)).toBe(Math.round(4494 * 0.12 * 0.5));
    expect(defaultStickerW(3179, 4494, 1)).toBe(Math.round(3179 * 0.12));
  });
});
