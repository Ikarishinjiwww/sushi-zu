/** 〔元に戻す〕= 自分のいちばん新しい変更だけ。ほかの人の変更は戻さない・上書きしない */
import { afterEach, expect, it } from 'vitest';
import type { AssetMeta } from '../contracts/assets.ts';
import { THEMES } from '../presets/themes.ts';
import { party, sleep, tinyImages } from './testkit.ts';
import type { Party } from './testkit.ts';

let p: Party;
afterEach(() => {
  for (const s of p.all) expect(s.lastError.value).toBeNull();
  p.destroy();
});
const theme = (id: string) => THEMES.find((t) => t.id === id)!;
const asset = (label: string) => p.host.addAsset({ kind: 'upload', label, mock: false } as Partial<AssetMeta> as Parameters<typeof p.host.addAsset>[0], tinyImages());
const at = { anchor: 'page' as const, x: 100, y: 200, w: 300 };
/** 同じ時刻の履歴の前後があいまいにならないように、少し空ける */
const next = () => p.settle(20);

it('2 人が交互に変えて、それぞれ自分の分だけが戻る', async () => {
  p = await party(2);
  const [h, a, b] = p.all;
  const s0 = JSON.stringify(h.design.value.blockScale ?? null);
  const t0 = h.design.value.theme.id;
  const pic = await asset('星');
  a.applyTheme(theme('mint'));
  await next();
  const sid = b.addSticker({ assetId: pic, ...at })!;
  await next();
  a.setBlockScale('houhou', 1.2);
  await next();
  const s2 = b.addSticker({ assetId: pic, ...at, x: 700 })!;
  await next();
  // いちばん新しいのは b の絵。a が押すと a の大きさが戻る
  expect(a.undoTarget.value?.by).toBe(a.uid);
  expect(a.newestIsSticker(s2)).toBe(false);
  expect(b.newestIsSticker(s2)).toBe(true);
  expect(a.undo()).toBe(true);
  await p.settle(120);
  for (const s of p.all) {
    expect(JSON.stringify(s.design.value.blockScale ?? null)).toBe(s0);
    expect(Object.keys(s.design.value.stickers).sort()).toEqual([sid, s2].sort());
    expect(s.design.value.theme.id).toBe('mint');
  }
  expect(b.undo()).toBe(true);
  await p.settle(120);
  expect(Object.keys(h.design.value.stickers)).toEqual([sid]);
  expect(a.undo()).toBe(true);
  await p.settle(120);
  expect(h.design.value.theme.id).toBe(t0);
  expect(Object.keys(h.design.value.stickers)).toEqual([sid]);
  // a はもう無い。何もしていない人（ホスト）も押せない
  for (const s of [a, h]) {
    expect(s.undoBlocked.value).toBe('nothing');
    expect(s.canUndo.value).toBe(false);
    expect(s.undo()).toBe(false);
  }
  expect(b.canUndo.value).toBe(true);
});

it('絵を 2 つ動かして片方をほかの人が動かしたあと: 自分のだけ戻す', async () => {
  p = await party(1);
  const [h, b] = p.all;
  const pic = await asset('星');
  const s1 = h.addSticker({ assetId: pic, ...at })!;
  await next();
  const s2 = h.addSticker({ assetId: pic, ...at, x: 900 })!;
  await next();
  b.updateSticker(s2, { x: 1700 });
  await next();
  h.updateSticker(s1, { x: 300 });
  await next();
  expect(h.undo()).toBe(true);
  await p.settle(120);
  expect([h.design.value.stickers[s1].x, h.design.value.stickers[s2].x]).toEqual([100, 1700]);
  expect(h.undoBlocked.value).toBe('overwritten');
});

it('ほかの人が同じ所を変えたあとは、さわらずに断る。だれかが分かる。その人が戻せば、また戻せる', async () => {
  p = await party(2);
  const [h, a, b] = p.all;
  const t0 = h.design.value.theme.id;
  a.applyTheme(theme('mint'));
  await next();
  b.applyTheme(theme('yuuyake'));
  await next();
  expect(a.undoBlocked.value).toBe('overwritten');
  expect(a.undoBlockedBy.value).toMatchObject({ uid: b.uid, name: '人2' });
  expect(a.undoBlockedBy.value!.label).not.toBe('');
  expect(a.canUndo.value).toBe(false);
  const n = h.history.value.length;
  expect(a.undo()).toBe(false);
  await p.settle(120);
  expect(h.design.value.theme.id).toBe('yuuyake');
  expect(h.history.value.length).toBe(n);
  expect(b.undo()).toBe(true);
  await p.settle(120);
  expect(h.design.value.theme.id).toBe('mint');
  expect(a.undoBlocked.value).toBeNull();
  expect(a.undoBlockedBy.value).toBeNull();
  expect(a.undo()).toBe(true);
  await p.settle(120);
  expect(h.design.value.theme.id).toBe(t0);
});

it('自分が置いた絵をほかの人が動かした: 外さない。自分で動かしたあとなら、動き → 置いたこと、の順に戻る', async () => {
  p = await party(1);
  const [h, b] = p.all;
  const pic = await asset('星');
  const sid = h.addSticker({ assetId: pic, ...at })!;
  await next();
  b.updateSticker(sid, { x: 1500, y: 900 });
  await sleep(700);
  expect(h.design.value.stickers[sid].x).toBe(1500);
  expect(b.undoTarget.value?.by).toBe(b.uid);
  expect(h.undoBlocked.value).toBe('overwritten');
  expect(h.undoBlockedBy.value?.uid).toBe(b.uid);
  expect(h.undo()).toBe(false);
  await p.settle(60);
  expect(h.design.value.stickers[sid].x).toBe(1500);
});

it('自分が置いた絵をほかの人が外した: 戻すものが無いので飛ばして、その前の変更を戻す', async () => {
  p = await party(1);
  const [h, b] = p.all;
  const t0 = h.design.value.theme.id;
  const pic = await asset('星');
  h.applyTheme(theme('mint'));
  await next();
  const sid = h.addSticker({ assetId: pic, ...at })!;
  await next();
  b.removeSticker(sid);
  await next();
  expect(h.newestIsSticker(sid)).toBe(false);
  expect(h.undo()).toBe(true);
  await p.settle(120);
  expect(h.design.value.theme.id).toBe(t0);
  expect(h.design.value.stickers).toEqual({});
});

it('id を渡すと、それが自分の最後の変更のときだけ戻す', async () => {
  p = await party(0);
  const h = p.host;
  h.applyTheme(theme('mint'));
  await next();
  const old = h.undoTarget.value!.id;
  h.setBlockScale('houhou', 1.2);
  await next();
  expect(h.undo(old)).toBe(false);
  expect(h.undo(h.undoTarget.value!.id)).toBe(true);
  await p.settle(120);
  expect(h.undoTarget.value!.id).toBe(old);
});

it('確かめているあいだに、ほかの人が同じ所を変えた: 上書きしない', async () => {
  p = await party(1, { latency: 20 });
  const [h, b] = p.all;
  h.applyTheme(theme('mint'));
  await p.settle(150);
  b.applyTheme(theme('yuuyake'));
  expect(h.undo()).toBe(true);
  await p.settle(300);
  for (const s of p.all) expect(s.design.value.theme.id).toBe('yuuyake');
  expect(h.undoBlocked.value).toBe('overwritten');
});

it('setMission の call: 同じタブでも missionAt が新しくなる。無ければ動かない', async () => {
  p = await party(1);
  const [h, g] = p.all;
  await h.setMission('funiki');
  await p.settle();
  const t = g.meta.value!.missionAt!;
  await h.setMission('funiki', 5);
  await p.settle();
  expect(g.meta.value!.missionAt).toBe(t);
  await h.setMission('funiki', undefined, { call: true });
  await p.settle();
  expect(g.meta.value!.missionAt!).toBeGreaterThan(t);
});

it('画風: だれが変えたか・だれが「おまかせ」に戻したかが分かる', async () => {
  p = await party(1);
  const [h, g] = p.all;
  expect(h.artStyleChange.value).toBeNull();
  g.setArtStyle({ label: '水彩', promptEn: 'watercolor' });
  await p.settle();
  expect(h.artStyle.value).toMatchObject({ label: '水彩', by: g.uid });
  expect(h.artStyleChange.value).toMatchObject({ by: g.uid, label: '水彩' });
  h.setArtStyle(null);
  await p.settle();
  expect(g.artStyle.value).toBeNull();
  expect(g.artStyleChange.value).toMatchObject({ by: h.uid, label: null });
});
