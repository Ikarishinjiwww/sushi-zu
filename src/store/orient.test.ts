/**
 * 紙の向きを変えたとき（applyPreset）の、置いてある絵のあつかい。
 * 授業の途中で「たてにそろえて」と言われて向きを変えても、置いた絵が紙の外に固まらないこと。
 */
import { afterEach, describe, expect, it } from 'vitest';
import { POSTER_SIZE, remapPageStickers } from '../contracts/design.ts';
import type { Sticker } from '../contracts/design.ts';
import { LAYOUT_PRESETS } from '../presets/layouts.ts';
import { party, tinyImages } from './testkit.ts';
import type { Party } from './testkit.ts';

let parties: Party[] = [];
async function room(guests = 1): Promise<Party> {
  const p = await party(guests);
  parties.push(p);
  return p;
}
afterEach(() => {
  for (const p of parties) {
    for (const s of p.all) expect(s.lastError.value, `lastError of ${s.uid}`).toBeNull();
    p.destroy();
  }
  parties = [];
});

const LAND = LAYOUT_PRESETS.find((p) => p.orientation === 'landscape')!;
const PORT = LAYOUT_PRESETS.find((p) => p.orientation === 'portrait')!;

function st(over: Partial<Sticker>): Sticker {
  return { id: 'a', assetId: 'x', anchor: 'page', x: 0, y: 0, w: 400, rot: 0, layer: 'front', z: 1, by: 'u', ...over };
}

describe('remapPageStickers（純粋な処理）', () => {
  it('まんなかの割合を保って移す。大きさ・向き・重なりは変えない', () => {
    const L = POSTER_SIZE.landscape;
    const P = POSTER_SIZE.portrait;
    // よこの紙のまんなかに置いた絵 → たての紙のまんなか
    const mid = st({ x: L.w / 2 - 200, y: L.h / 2 - 200, rot: 12, z: 7, layer: 'back' });
    const r = remapPageStickers({ a: mid }, 'landscape', 'portrait');
    expect(r.ids).toEqual(['a']);
    expect(r.all.a.x + 200).toBeCloseTo(P.w / 2, -1);
    expect(r.all.a.y + 200).toBeCloseTo(P.h / 2, -1);
    expect(r.all.a).toMatchObject({ w: 400, rot: 12, z: 7, layer: 'back', anchor: 'page', assetId: 'x' });
  });

  it('よこの右のふちに置いた絵も、たての紙の中に収まる', () => {
    const L = POSTER_SIZE.landscape;
    const P = POSTER_SIZE.portrait;
    const right = st({ x: L.w - 420, y: 100 });
    const r = remapPageStickers({ a: right }, 'landscape', 'portrait');
    expect(r.all.a.x).toBeGreaterThanOrEqual(0);
    expect(r.all.a.x + 400).toBeLessThanOrEqual(P.w);
    expect(r.all.a.y).toBeGreaterThanOrEqual(0);
    expect(r.all.a.y + 400).toBeLessThanOrEqual(P.h);
  });

  it('ブロックから測っている絵は変えない。向きが同じなら何も変えない', () => {
    const anchored = st({ id: 'b', anchor: 'toi', x: 900, y: 50 });
    const r = remapPageStickers({ b: anchored }, 'landscape', 'portrait');
    expect(r.ids).toEqual([]);
    expect(r.all.b).toEqual(anchored);
    const same = remapPageStickers({ a: st({ x: 3000, y: 2000 }) }, 'landscape', 'landscape');
    expect(same.ids).toEqual([]);
  });

  it('行って戻ると、ほぼ元の場所（丸めの 2px 以内。ふちで止められた絵をのぞく）', () => {
    const s0 = st({ x: 1500, y: 900 });
    const there = remapPageStickers({ a: s0 }, 'landscape', 'portrait');
    const back = remapPageStickers(there.all, 'portrait', 'landscape');
    expect(Math.abs(back.all.a.x - s0.x)).toBeLessThanOrEqual(2);
    expect(Math.abs(back.all.a.y - s0.y)).toBeLessThanOrEqual(2);
  });
});

describe('applyPreset で向きを変える', () => {
  it('紙から測っている絵が、新しい紙の中に移る。全員に届く。元に戻すと、向きも絵の場所も戻る', async () => {
    const p = await room(1);
    const [h, g] = p.all;
    h.applyPreset(LAND);
    await p.settle();
    const L = POSTER_SIZE.landscape;
    const P = POSTER_SIZE.portrait;
    const asset = await h.addAsset({ kind: 'drawing', label: 'え', mock: false }, tinyImages());
    await p.settle();
    const id = h.addSticker({ assetId: asset, anchor: 'page', x: L.w - 500, y: 300, w: 400 })!;
    expect(id).toBeTruthy();
    await p.settle();
    const before = { ...g.design.value.stickers[id] };
    expect(before.x).toBe(L.w - 500);

    h.applyPreset(PORT);
    await p.settle();
    for (const s of [h, g]) {
      expect(s.design.value.orientation).toBe('portrait');
      const now = s.design.value.stickers[id];
      expect(now.x).toBeGreaterThanOrEqual(0);
      expect(now.x + now.w).toBeLessThanOrEqual(P.w);
      expect(now.w).toBe(400);
    }
    const hist = h.history.value;
    expect(hist[hist.length - 1].kind).toBe('layout');

    h.undo();
    await p.settle();
    for (const s of [h, g]) {
      expect(s.design.value.orientation).toBe('landscape');
      expect(s.design.value.stickers[id].x).toBe(before.x);
      expect(s.design.value.stickers[id].y).toBe(before.y);
    }
  });

  it('向きを変えたあとで、ほかの人が動かした絵は、元に戻しても、動かした場所のまま', async () => {
    const p = await room(1);
    const [h, g] = p.all;
    h.applyPreset(LAND);
    await p.settle();
    const L = POSTER_SIZE.landscape;
    const asset = await h.addAsset({ kind: 'drawing', label: 'え', mock: false }, tinyImages());
    await p.settle();
    const a = h.addSticker({ assetId: asset, anchor: 'page', x: L.w - 500, y: 300, w: 400 })!;
    const b = h.addSticker({ assetId: asset, anchor: 'page', x: L.w - 900, y: 1800, w: 300 })!;
    await p.settle();
    const b0 = { ...h.design.value.stickers[b] };
    h.applyPreset(PORT);
    await p.settle();
    g.updateSticker(a, { x: 111, y: 222 });
    await p.settle();
    h.undo();
    await p.settle();
    for (const s of [h, g]) {
      expect(s.design.value.orientation).toBe('landscape');
      // a は、向きを変えたあとで動かされた → そのまま
      expect(s.design.value.stickers[a].x).toBe(111);
      expect(s.design.value.stickers[a].y).toBe(222);
      // b は、だれも動かしていない → 元の場所へ
      expect(s.design.value.stickers[b].x).toBe(b0.x);
      expect(s.design.value.stickers[b].y).toBe(b0.y);
    }
  });

  it('向きが同じならびを当てても、絵は動かない', async () => {
    const p = await room(1);
    const [h, g] = p.all;
    h.applyPreset(LAND);
    await p.settle();
    const asset = await h.addAsset({ kind: 'drawing', label: 'え', mock: false }, tinyImages());
    await p.settle();
    const id = h.addSticker({ assetId: asset, anchor: 'page', x: 3000, y: 300, w: 400 })!;
    await p.settle();
    h.setTypeScale(0.95);
    await p.settle();
    h.applyPreset(LAND);
    await p.settle();
    expect(g.design.value.stickers[id].x).toBe(3000);
  });

  it('余白（density）も同じ書きこみで変えられる: 履歴 1 件・元に戻す 1 回で、向き・ならべ方・文字・図・余白・絵の場所がぜんぶ戻る', async () => {
    const p = await room(1);
    const [h, g] = p.all;
    h.applyPreset(LAND);
    await p.settle();
    const L = POSTER_SIZE.landscape;
    const asset = await h.addAsset({ kind: 'drawing', label: 'え', mock: false }, tinyImages());
    await p.settle();
    const id = h.addSticker({ assetId: asset, anchor: 'page', x: L.w - 500, y: 300, w: 400 })!;
    await p.settle();
    const before = JSON.stringify(g.design.value);
    const n0 = h.history.value.length;
    h.applyPreset({ ...PORT, type: { scale: 0.9 }, figure: { maxScale: 1 } }, { density: 0.92 });
    await p.settle();
    for (const s of [h, g]) {
      const d = s.design.value;
      expect(d.orientation).toBe('portrait');
      expect(d.type.scale).toBe(0.9);
      expect(d.figure.maxScale).toBe(1);
      expect(d.theme.density).toBeCloseTo(0.92, 6);
      expect(d.stickers[id].x + 400).toBeLessThanOrEqual(POSTER_SIZE.portrait.w);
    }
    expect(h.history.value.length).toBe(n0 + 1);
    const top = h.history.value.find((x) => x.kind === 'layout' && Array.isArray(x.scope) && x.scope.includes('orientation'));
    expect(top?.scope).toContain('theme');
    h.undo();
    await p.settle();
    for (const s of [h, g]) expect(JSON.stringify(s.design.value)).toBe(before);
  });

  it('density を渡さない・範囲の外・数でないときは、今までと同じ書きこみ（余白は変えない）', async () => {
    const writesOf = async (opts?: { density?: number }) => {
      const p = await room(1);
      const [h] = p.all;
      h.applyPreset(LAND);
      await p.settle();
      p.adapters[0].writes.length = 0;
      const d0 = h.design.value.theme.density;
      h.applyPreset(PORT, opts);
      await p.settle();
      expect(h.design.value.theme.density).toBe(d0);
      // 履歴の id（pushId）は回ごとにちがうので、形だけを比べる
      return p.adapters[0].writes.map((w) => w.replace(/history\/[^,\s]+/g, 'history/*'));
    };
    const plain = await writesOf(undefined);
    expect(plain.length).toBeGreaterThan(0);
    for (const bad of [{}, { density: 1.5 }, { density: 0.5 }, { density: Number.NaN }, { density: '1' as unknown as number }]) {
      expect(await writesOf(bad)).toEqual(plain);
    }
  });
});
