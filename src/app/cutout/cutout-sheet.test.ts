import { describe, expect, it } from 'vitest';
import { cleanLabel, fitInBox, friendly, fullFrame, lineInkFor, nextDrawingName, quadOk, rotateCorners, shrinkPixels } from './logic.ts';

describe('絵の名前', () => {
  it('はじめの名前は「イラスト1」「イラスト2」…（いちばん大きい番号の次）', () => {
    expect(nextDrawingName([])).toBe('イラスト1');
    expect(nextDrawingName(['まぐろ', 'イラスト1'])).toBe('イラスト2');
    // 12/22 より前の名前（「絵 3」）も数える
    expect(nextDrawingName(['絵 3', 'イラスト1', '絵 ２'])).toBe('イラスト4');
    expect(nextDrawingName(['イラスト5', 'イラスト１２'])).toBe('イラスト13');
    expect(nextDrawingName(['絵 かき'])).toBe('イラスト1');
  });
  it('整える: 空白をつめて 12 字まで。空なら null', () => {
    expect(cleanLabel('  まぐろ  ')).toBe('まぐろ');
    expect(cleanLabel('あ\nい')).toBe('あ い');
    expect(cleanLabel('一二三四五六七八九十一二三')).toBe('一二三四五六七八九十一二');
    expect(cleanLabel('   ')).toBeNull();
  });
});

describe('画面の上の写真と 4 すみ', () => {
  it('箱に収める（まんなか）', () => {
    const f = fitInBox(400, 300, 4000, 3000);
    expect(f.k).toBeCloseTo(0.1);
    expect(f.x).toBe(0);
    const g = fitInBox(400, 400, 3000, 4000);
    expect(g.h).toBe(400);
    expect(g.x).toBeCloseTo(50);
    expect(fitInBox(0, 10, 10, 10).k).toBe(0);
  });
  it('回すと、左上になる角が 1 つずれる。4 回で元どおり', () => {
    const c = fullFrame(40, 30);
    const r = rotateCorners(c);
    expect(r[0]).toEqual(c[3]);
    expect(rotateCorners(rotateCorners(rotateCorners(r)))).toEqual(c);
  });
  it('つぶれた・ねじれた四角を見分ける', () => {
    expect(quadOk(fullFrame(10, 10))).toBe(true);
    expect(quadOk([{ x: 0, y: 0 }, { x: 10, y: 10 }, { x: 10, y: 0 }, { x: 0, y: 10 }])).toBe(false);
    expect(quadOk([{ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 0 }])).toBe(false);
  });
  it('写真を縮める（箱の平均）', () => {
    const w = 8;
    const h = 4;
    const src = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < w * h; i += 1) src.set(i % 2 ? [200, 100, 0, 255] : [0, 100, 200, 255], i * 4);
    const out = shrinkPixels(src, w, h, 4);
    expect(out.w).toBe(4);
    expect(out.h).toBe(2);
    expect(Array.from(out.data.slice(0, 4))).toEqual([100, 100, 100, 255]);
    expect(shrinkPixels(src, w, h, 100).data).toBe(src);
  });
});

describe('できあがりの線の色・ことば', () => {
  it('線の絵は、地の上の文字の色', () => {
    expect(lineInkFor('paper', '#f7f0e0', '#222222')).toBe('#222222');
    expect(lineInkFor('dark', '#f7f0e0', '#222222')).toBe('#fffaf0');
    expect(lineInkFor('white', '#101820', '#f5f5f5')).toBe('#2a2420');
  });
  it('やさしい日本語はそのまま、ほかは決まった 1 文', () => {
    expect(friendly(new Error('画像を読めなかった'), 'x')).toBe('画像を読めなかった');
    expect(friendly(new Error('TypeError: foo'), 'もう一度')).toBe('もう一度');
    expect(friendly(null, 'もう一度')).toBe('もう一度');
  });
});
