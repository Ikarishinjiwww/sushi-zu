/** 絵を置く・外す・場所に入れる が履歴に入る（T-05）と、名前の無いメンバーの記録（T-06 の Firebase の側） */
import { afterEach, expect, it } from 'vitest';
import type { AssetMeta } from '../contracts/assets.ts';
import { THEMES } from '../presets/themes.ts';
import { forgetHistory, party, tinyImages } from './testkit.ts';
import type { Party } from './testkit.ts';

let p: Party;
afterEach(() => {
  for (const s of p.all) expect(s.lastError.value).toBeNull();
  p.destroy();
});
const asset = (label: string, reqId?: string) => p.host.addAsset({ kind: 'upload', label, mock: false, ...(reqId ? { reqId } : {}) } as Partial<AssetMeta> as Parameters<typeof p.host.addAsset>[0], tinyImages());
const top = () => p.host.history.value[0]?.label;
const at = { anchor: 'page' as const, x: 100, y: 200, w: 300 };

it('色を変える → スタンプを置く → 元に戻す = スタンプだけが消える → もう一度 = 色が戻る。置いたあと動かしていても外れる', async () => {
  p = await party(1);
  const [h, g] = p.all;
  const t0 = h.design.value.theme.id;
  const star = await asset('星', 'stamp:star:accent:');
  h.applyTheme(THEMES.find((t) => t.id === 'mint')!);
  const sid = h.addSticker({ assetId: star, ...at })!;
  await p.settle();
  expect(top()).toBe('スタンプ「星」を追加');
  expect(h.newestIsSticker(sid)).toBe(true);
  expect(g.newestIsSticker(sid)).toBe(false);
  // つかんだだけで手前に出る（履歴に残らない）・履歴の消えた動きがあっても、置いたものは外れる
  await forgetHistory(p, () => h.updateSticker(sid, { x: 1200, y: 700 }));
  expect(h.undo()).toBe(true);
  await p.settle(120);
  for (const s of p.all) {
    expect(s.design.value.stickers).toEqual({});
    expect(s.design.value.theme.id).toBe('mint');
  }
  expect(h.undo()).toBe(true);
  await p.settle(30);
  expect(g.design.value.theme.id).toBe(t0);
});

it('外す → 元に戻す = 同じ id・場所・重なりで戻る。ほかの人があとから置いた絵にはさわらない。素材が無ければ、何もしない', async () => {
  p = await party(1);
  const [h, g] = p.all;
  const a = await asset('まぐろ');
  const s1 = h.addSticker({ assetId: a, ...at, rot: 12, layer: 'back' })!;
  h.addSticker({ assetId: a, ...at });
  await p.settle();
  const was = { ...h.design.value.stickers[s1] };
  h.removeSticker(s1);
  await p.settle();
  expect(top()).toBe('イラスト「まぐろ」を削除');
  // 履歴に残らない書きこみ（古い版の人が置いた絵）
  p.hub.poke(p.roomId, 'design/stickers/zz', { ...was, id: 'zz', x: 5 });
  await p.settle();
  h.undo();
  await p.settle(30);
  expect(g.design.value.stickers[s1]).toEqual(was);
  expect(Object.keys(g.design.value.stickers)).toHaveLength(3);
  h.removeSticker(s1);
  h.removeAsset(a);
  await p.settle();
  // 素材がもう無いので、戻すものが無い（飛ばす。絵はよみがえらない）
  expect(h.undo()).toBe(false);
  await p.settle(30);
  expect(h.design.value.stickers).toEqual({});
});

it('お知らせの〔元に戻す〕（removeSticker）のあとで履歴の〔元に戻す〕を続けても、こけずに 1 つずつ戻る', async () => {
  p = await party(0);
  const h = p.host;
  const sid = h.addSticker({ assetId: await asset('星', 'stamp:star:accent:'), ...at })!;
  h.removeSticker(sid);
  await p.settle();
  h.undo();
  await p.settle(30);
  expect(Object.keys(h.design.value.stickers)).toEqual([sid]);
  h.undo();
  await p.settle(30);
  expect(h.design.value.stickers).toEqual({});
  h.removeSticker(sid);
  expect(h.undo()).toBe(false);
});

it('場所に入れる・入れかえる・外す も 1 件ずつ。元に戻すと前の絵に', async () => {
  p = await party(1);
  const [h, g] = p.all;
  const a = await asset('まぐろ');
  const b = await asset('えび');
  h.setSlot('hero', a);
  expect(top()).toBe('「タイトルの横」にイラスト「まぐろ」を配置');
  h.setSlot('hero', b);
  h.setSlot('place:self', a, { place: '図の「自分」' });
  expect(top()).toBe('「図の「自分」」にイラスト「まぐろ」を配置');
  h.setSlot('place:self', null);
  await p.settle();
  expect(top()).toBe('「図の行1」からイラスト「まぐろ」を削除');
  for (const want of [{ hero: b, 'place:self': a }, { hero: b }, { hero: a }, {}]) {
    expect(h.undo()).toBe(true);
    await p.settle(30);
    expect(g.design.value.slots).toEqual(want);
  }
});

it('自分の記録が消えて、タブだけが残っても（読みこみ直しの後片づけ）、「ゲスト」にならず、元の名前に書き直す', async () => {
  p = await party(1);
  const [h, g] = p.all;
  p.hub.poke(p.roomId, `members/${g.uid}`, { tab: 'funiki' });
  await p.settle();
  expect(h.members.value.map((m) => m.name)).not.toContain('ゲスト');
  await p.settle(600);
  expect(h.members.value.find((m) => m.uid === g.uid)).toMatchObject({ name: '人1', avatar: 'ebi' });
});

it('ホストの決定（T-11）: メンバーは元に戻せない。あとの変更は戻せる。ホストが戻すと、印も外れる', async () => {
  const { LAYOUT_PRESETS } = await import('../presets/layouts.ts');
  const PORT = LAYOUT_PRESETS.find((x) => x.orientation === 'portrait')!;
  p = await party(1);
  const [h, g] = p.all;
  // メンバーが替えた案を、ホストがそのまま決定する
  g.setTitleVariant('katari');
  await p.settle();
  expect(g.canUndo.value).toBe(true);
  h.decide('title', 'katari');
  await p.settle();
  expect([g.undoBlocked.value, g.canUndo.value, g.undo()]).toEqual(['host-decision', false, false]);
  expect([h.undoBlocked.value, h.canUndo.value]).toEqual(['nothing', false]);
  // 決定のあとの変更は戻せる。戻しきると、また止まる
  g.setTypeScale(0.95);
  await p.settle();
  expect(g.undo()).toBe(true);
  await p.settle(30);
  expect(g.undo()).toBe(false);
  // 向きの決定
  h.applyPreset(PORT);
  h.decide('orientation', 'portrait');
  await p.settle();
  expect(g.undo()).toBe(false);
  expect(h.undo()).toBe(true);
  await p.settle(30);
  for (const s of p.all) {
    expect(s.design.value.orientation).toBe('landscape');
    expect(s.meta.value?.decided).toEqual({ title: 'katari' });
  }
  // メンバーが替えた案は、ホストの「元に戻す」では戻らない。決定を外せば、替えた本人が戻せる
  expect([h.undo(), g.undo()]).toEqual([false, false]);
  h.decide('title', null);
  await p.settle();
  expect(g.undo()).toBe(true);
  await p.settle(30);
  for (const s of p.all) {
    expect(s.design.value.titleVariant).toBe('toi');
    expect(s.meta.value?.decided?.title).toBeUndefined();
  }
});

it('動かす・大きさ・回転・重なり・色も、引きおわり 1 回で 1 件。元に戻すと、引きはじめに戻る', async () => {
  const { isQuietArt } = await import('./artLabel.ts');
  p = await party(1);
  const [h, g] = p.all;
  const red = await asset('星', 'stamp:star:accent:');
  const ink = await asset('星', 'stamp:star:ink:');
  const maguro = await asset('まぐろ');
  const sid = h.addSticker({ assetId: red, ...at })!;
  await p.settle();
  const n0 = h.history.value.length;
  const states = [{ ...h.design.value.stickers[sid] }];
  const drag = async (patch: Parameters<typeof h.updateSticker>[1]) => {
    h.lock(sid);
    h.updateSticker(sid, { x: 700 }, { transient: true });
    h.updateSticker(sid, { ...states.at(-1), ...patch }, { transient: true });
    await p.settle(100);
    h.updateSticker(sid, { ...states.at(-1), ...patch });
    h.unlock(sid);
    await p.settle();
    states.push({ ...h.design.value.stickers[sid] });
  };
  await drag({ x: 900, y: 800, anchor: 'toi' });
  await drag({ x: 850, w: 450 });
  await drag({ rot: 30 });
  h.updateSticker(sid, { layer: 'back' });
  states.push({ ...h.design.value.stickers[sid] });
  h.updateSticker(sid, { assetId: ink });
  states.push({ ...h.design.value.stickers[sid] });
  h.updateSticker(sid, { assetId: maguro });
  await p.settle();
  const labels = h.history.value.slice(0, 6).map((x) => x.label).reverse();
  expect(labels).toEqual(['スタンプ「星」を移動', 'スタンプ「星」の大きさを変更', 'スタンプ「星」を回転', 'スタンプ「星」の重なりを変更', 'スタンプ「星」の色を変更', 'スタンプ「星」をイラスト「まぐろ」に入れ替え']);
  expect(h.history.value.length).toBe(n0 + 6);
  expect(h.history.value.slice(0, 6).reverse().map(isQuietArt)).toEqual([true, true, true, true, false, false]);
  expect(isQuietArt(h.history.value[6])).toBe(false);
  // 記録は、動かした絵 1 つ分だけ
  expect(h.history.value[0].before.length).toBeLessThan(400);
  for (const want of states.reverse()) {
    expect(h.undo()).toBe(true);
    await p.settle(30);
    expect(g.design.value.stickers[sid]).toEqual(want);
  }
});

it('動かすのをやめた・同じ所で離した は、履歴に残らない。つかみ直して手前に出ても、位置は戻せる。ほかの人が動かしたあとなら、さわらない', async () => {
  p = await party(1);
  const [h, g] = p.all;
  const a = await asset('まぐろ');
  const s1 = h.addSticker({ assetId: a, ...at })!;
  const s2 = h.addSticker({ assetId: a, ...at, x: 2000 })!;
  await p.settle();
  const n = h.history.value.length;
  h.lock(s1);
  h.updateSticker(s1, { x: 900 }, { transient: true });
  h.updateSticker(s1, { x: at.x });
  h.unlock(s1);
  h.updateSticker(s1, { x: at.x });
  expect(h.history.value.length).toBe(n);
  h.updateSticker(s1, { x: 900 });
  h.raiseSticker(s1); // つかんだだけ
  await p.settle();
  expect(h.history.value.length).toBe(n + 1);
  h.undo();
  await p.settle(30);
  expect(g.design.value.stickers[s1]).toMatchObject({ x: at.x, z: 3 });
  // 引いている途中で手放した（窓を切りかえた、など）でも、1 件残る
  h.lock(s2);
  h.updateSticker(s2, { x: 1500 }, { transient: true });
  h.unlock(s2);
  await p.settle();
  expect(top()).toBe('イラスト「まぐろ」を移動');
  // 入れ替えたあと、もとの素材を消す → 元に戻しても、置いた絵は消えない
  const b = await asset('えび');
  h.updateSticker(s2, { assetId: b });
  h.updateSticker(s1, { assetId: b });
  h.removeAsset(a);
  await p.settle();
  // 入れ替えは戻せない（飛ばす）。その前の移動は戻る
  expect(h.undoTarget.value?.label).toBe('イラスト「まぐろ」を移動');
  expect(h.undo()).toBe(true);
  await p.settle(60);
  expect(g.design.value.stickers[s2].x).toBe(2000);
  expect(Object.values(g.design.value.stickers).map((x) => x.assetId)).toEqual([b, b]);
});

it('決定と食いちがう保存・ファイルに戻せるのは、ホストだけ。ホストが戻すと、食いちがう印だけが外れる', async () => {
  const { LAYOUT_PRESETS } = await import('../presets/layouts.ts');
  const PORT = LAYOUT_PRESETS.find((x) => x.orientation === 'portrait')!;
  p = await party(1);
  const [h, g] = p.all;
  const old = h.saveSnapshot('はじめ');
  await p.settle();
  const file = await h.exportProject();
  h.setTitleVariant('katari');
  h.decide('title', 'katari');
  h.applyPreset(PORT);
  h.decide('orientation', 'portrait');
  await p.settle();
  const same = h.saveSnapshot('決定のあと');
  h.setTypeScale(0.95);
  await p.settle();
  expect(g.restoreConflicts(old)).toEqual(['title', 'orientation']);
  expect(g.restoreSnapshot(old)).toBe(false);
  expect(g.importDesign(file)).toBe(false);
  expect(await g.importProject(file)).toEqual({ ok: false, reason: 'タイトル・用紙の向きが今の決定とちがうため、ホストだけが読み込めます' });
  expect(g.design.value.titleVariant).toBe('katari');
  // 決定と同じ保存なら、だれでも。印は残る
  expect(g.restoreConflicts(same)).toEqual([]);
  expect(g.restoreSnapshot(same)).toBe(true);
  await p.settle();
  expect(h.meta.value?.decided).toEqual({ title: 'katari', orientation: 'portrait' });
  expect(h.restoreSnapshot(old)).toBe(true);
  await p.settle();
  for (const s of p.all) {
    expect(s.design.value).toMatchObject({ titleVariant: 'toi', orientation: 'landscape' });
    expect(s.meta.value?.decided ?? {}).toEqual({});
  }
});
