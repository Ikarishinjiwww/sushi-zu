/** 文の直し（店）: 封・履歴・元に戻す・自分たちの案。文字はぜんぶ作りもの */
import { afterEach, expect, it } from 'vitest';
import type { ContentPack } from '../contracts/content.ts';
import { mergeTextEdits } from '../content/edits.ts';
import { sceneSample } from '../content/scene.fixture.ts';
import { newKey } from './seal.ts';
import { party } from './testkit.ts';
import type { Party } from './testkit.ts';

let p: Party;
afterEach(() => {
  for (const s of p.all) expect(s.lastError.value).toBeNull();
  p.destroy();
});
const KEY = newKey();
const MARK = 'めじるしの文字列ゼット';
const pack: ContentPack = {
  v: 1,
  kind: 'dummy',
  name: 'テスト',
  participants: { A: { letter: 'A', sushi: 'まぐろ' }, B: { letter: 'B', sushi: 'えび' }, C: { letter: 'C', sushi: 'たまご' } },
  blocks: {
    title: { kind: 'title', id: 'title', variants: [{ id: 'toi', label: '問いかけ', h1: ['もと題'], h1Scale: 1, sub: '', lead: [] }], identity: [] },
    toi: { kind: 'text', id: 'toi', label: '札', heading: ['もと見出し'], headingLevel: 2, items: [{ t: 'p', text: 'もと段落' }] },
  },
};
const PATH = 'toi/items/0/text';
const own = (t = MARK) => ({ path: 'title/jibun', value: { h1: [t], sub: '', lead: [] } });
const open = (n: number, keys = true) => party(n, { textKey: () => (keys ? KEY : null) });
/** 部屋の全部（書きこまれたもの） */
const room = () => JSON.stringify(p.hub.peek(p.roomId, ''));

it('直す → 相手に届く。部屋のどこにも、直した文字ももとの文字も無い。元に戻すと、無くなる', async () => {
  p = await open(1);
  const [h, g] = p.all;
  expect(g.textBlocked.value).toBeNull();
  expect(await g.setTexts([{ path: PATH, value: MARK }, { path: 'toi/heading', value: ['見出し' + MARK] }], pack)).toEqual({ ok: true, changed: 2 });
  await p.settle(40);
  expect(h.textEdits.value[PATH]).toMatchObject({ value: MARK, by: g.uid, o: 'both' });
  expect(JSON.stringify(mergeTextEdits(pack, h.textEdits.value))).toContain(MARK);
  expect(room()).toContain('toi|items|0|text');
  for (const w of [MARK, 'もと段落', 'もと見出し']) expect(room()).not.toContain(w);
  expect(h.history.value.map((x) => x.label)).toEqual(['「問い」の文を変更']);
  // ホストの元に戻すでは戻らない。本人のなら、1 回で両方戻る
  expect(h.undo()).toBe(false);
  expect(g.undo()).toBe(true);
  await p.settle(120);
  expect(h.textEdits.value).toEqual({});
  expect(h.history.value).toEqual([]);
});

it('直しの上に直し → 元に戻す = 前の直しに。履歴の前の値も封のまま。もとの文に戻す', async () => {
  p = await open(0);
  const h = p.host;
  await h.setTexts([{ path: PATH, value: '一回目' }], pack);
  await p.settle(20);
  await h.setTexts([{ path: PATH, value: MARK }], pack);
  await p.settle(20);
  expect(h.undo()).toBe(true);
  await p.settle(120);
  expect(h.textEdits.value[PATH].value).toBe('一回目');
  expect(await h.setTexts([{ path: PATH, value: 'もと段落' }], pack)).toEqual({ ok: true, changed: 1 });
  await p.settle(20);
  expect(h.textEditsCount.value).toBe(0);
  expect(h.history.value[0].label).toBe('「問い」の文をもとに戻す');
  expect(await h.setTexts([{ path: PATH, value: null }], pack)).toEqual({ ok: true, changed: 0 });
  expect(h.undo()).toBe(true);
  await p.settle(120);
  expect(h.textEdits.value[PATH].value).toBe('一回目');
  expect(room()).not.toContain('一回目');
});

it('ほかの人が同じ文を直したあとは、元に戻さない', async () => {
  p = await open(1);
  const [h, g] = p.all;
  await h.setTexts([{ path: PATH, value: 'ホストの文' }], pack);
  await p.settle(30);
  await g.setTexts([{ path: PATH, value: 'メンバーの文' }], pack);
  await p.settle(30);
  expect([h.undoBlocked.value, h.undoBlockedBy.value?.uid]).toEqual(['overwritten', g.uid]);
  expect(h.undo()).toBe(false);
  expect(g.undo()).toBe(true);
  await p.settle(120);
  expect(h.textEdits.value[PATH].value).toBe('ホストの文');
});

it('鍵が無い・ちがう・ロック中・上限', async () => {
  p = await party(2, { textKey: (i) => (i === 0 ? KEY : i === 1 ? null : newKey()) });
  const [h, none, wrong] = p.all;
  await h.setTexts([{ path: PATH, value: MARK }], pack);
  await p.settle(30);
  expect(none.textBlocked.value).toBe('no-key');
  expect(await none.setTexts([{ path: PATH, value: 'x' }], pack)).toEqual({ ok: false, reason: 'no-key' });
  expect([none.textEdits.value, wrong.textEdits.value, none.textEditsCount.value]).toEqual([{}, {}, 1]);
  h.setLocked(true);
  await p.settle(20);
  expect(await wrong.setTexts([{ path: PATH, value: 'x' }], pack)).toEqual({ ok: false, reason: 'locked' });
  expect(await h.setTexts([{ path: PATH, value: 'あ'.repeat(401) }], pack)).toEqual({ ok: false, reason: 'too-long', path: PATH });
  for (let i = 0; i < 199; i += 1) p.hub.poke(p.roomId, `design/edits/toi|items|${i + 10}|text`, { v: 1, iv: 'a', data: 'b', by: 'x', at: 1 });
  await p.settle(30);
  expect(h.textEditsCount.value).toBe(200);
  expect(await h.setTexts([{ path: 'toi/heading', value: ['x'] }], pack)).toEqual({ ok: false, reason: 'limit' });
});

it('自分たちの案: 足すまで選べない → 足す → 投票・決定 → 消せるのはホストだけ。消すと、投票も選択も決定も外れる', async () => {
  p = await open(1);
  const [h, g] = p.all;
  g.vote('title', 'jibun');
  g.setTitleVariant('jibun');
  h.decide('title', 'jibun');
  await p.settle();
  expect([h.votes.value.title, h.design.value.titleVariant, h.meta.value!.decided?.title]).toEqual([{}, 'toi', undefined]);
  await g.setTexts([own()], pack);
  await p.settle(30);
  expect(h.hasOwnTitle.value).toBe(true);
  expect(h.history.value[0].label).toBe('タイトルに「自分たちの案」を追加');
  g.vote('title', 'jibun');
  h.setTitleVariant('jibun');
  h.decide('title', 'jibun');
  await p.settle(20);
  expect([h.votes.value.title[g.uid], g.design.value.titleVariant, g.meta.value!.decided?.title]).toEqual(['jibun', 'jibun', 'jibun']);
  expect(g.undoBlocked.value).toBe('host-decision');
  expect(await g.setTexts([{ path: 'title/jibun', value: null }], pack)).toEqual({ ok: false, reason: 'host-decision', path: 'title/jibun' });
  expect(await h.setTexts([{ path: 'title/jibun', value: null }], pack)).toEqual({ ok: true, changed: 1 });
  await p.settle(30);
  expect([g.votes.value.title, g.design.value.titleVariant, g.meta.value!.decided?.title, g.hasOwnTitle.value]).toEqual([{}, 'toi', undefined, false]);
  expect(room()).not.toContain(MARK);
  // 消したのを元に戻すと、案も、選んでいたことも戻る
  expect(h.undo()).toBe(true);
  await p.settle(120);
  expect([g.hasOwnTitle.value, g.design.value.titleVariant]).toEqual([true, 'jibun']);
  // 足した本人が元に戻す（決定は外れている）
  expect(g.undo()).toBe(true);
  await p.settle(120);
  expect([h.hasOwnTitle.value, h.design.value.titleVariant]).toEqual([false, 'toi']);
});

it('いま直している所（presence）: text だけ渡してもタブは残る', async () => {
  p = await open(1);
  const [h, g] = p.all;
  g.setPresence({ tab: 'daimoku' });
  g.setPresence({ text: 'title/toi' });
  await p.settle(400);
  expect(h.presence.value[g.uid]).toEqual({ tab: 'daimoku', text: 'title/toi' });
  g.setPresence({ text: null });
  await p.settle(400);
  expect(h.presence.value[g.uid]).toEqual({ tab: 'daimoku' });
});

it('外へ出るデザイン・ファイル・保存に、直しは（封のままでも）入らない。ファイルに edits があっても捨てる。保存に戻しても、文はそのまま', async () => {
  p = await open(1);
  const [h, g] = p.all;
  const s0 = h.saveSnapshot('まえ');
  await h.setTexts([{ path: PATH, value: MARK }, own()], pack);
  await p.settle(30);
  const same = JSON.stringify(h.design.value);
  const file = await h.exportProject();
  for (const x of [h.design.value, g.design.value, h.exportDesign(), file]) {
    expect(JSON.stringify(x)).not.toMatch(/edits|"iv"|めじるし/);
  }
  const s1 = h.saveSnapshot('あと');
  await p.settle(20);
  expect(h.snapshots.value.find((x) => x.id === s1)!.design).not.toMatch(/edits|"iv"/);
  // 封を書き直しても（iv が変わる）、デザインは同じ・決定と食いちがう扱いにならない
  await h.setTexts([{ path: PATH, value: '別の文' }], pack);
  await p.settle(30);
  expect(JSON.stringify(h.design.value)).toBe(same);
  h.decide('title', h.design.value.titleVariant);
  await p.settle(20);
  expect(g.restoreConflicts(s0)).toEqual([]);
  h.applyTheme({ ...h.design.value.theme, id: 'custom' });
  expect(h.restoreSnapshot(s0)).toBe(true);
  await p.settle(30);
  expect(g.textEdits.value[PATH].value).toBe('別の文');
  const bad = { ...file, design: { ...file.design, titleVariant: 'toi', edits: { 'toi|heading': { v: 1, iv: 'BADIV', data: 'x', by: 'z', at: 1 } } } };
  expect((await h.importProject(JSON.parse(JSON.stringify(bad)))).ok).toBe(true);
  h.importDesign(JSON.parse(JSON.stringify(bad.design)));
  await p.settle(60);
  expect(room()).not.toContain('BADIV');
  expect(h.textEditsCount.value).toBe(2);
});

it('上限いっぱい（200 件 × 400 字）を 1 回で保存・もう一度直す・元に戻す。封をした大きさ', async () => {
  p = await open(1);
  const [h, g] = p.all;
  const rows = Array.from({ length: 200 }, (_, i) => ({ key: '', text: `も${i}` }));
  const big: ContentPack = { ...pack, blocks: { ...pack.blocks, toi: { ...pack.blocks.toi!, items: [{ t: 'rows', rows }] } } };
  const all = (c: string) => rows.map((_, i) => ({ path: `toi/items/0/rows/${i}/text`, value: c.repeat(400) }));
  expect(await h.setTexts(all('あ'), big)).toEqual({ ok: true, changed: 200 });
  expect(await h.setTexts(all('い'), big)).toEqual({ ok: true, changed: 200 });
  await p.settle(300);
  expect(Object.keys(g.textEdits.value)).toHaveLength(200);
  expect(JSON.stringify(p.hub.peek(p.roomId, 'design/edits')).length).toBeLessThan(500_000);
  expect(h.undo()).toBe(true);
  await p.settle(400);
  expect(g.textEdits.value['toi/items/0/rows/7/text'].value).toBe('あ'.repeat(400));
});

it('場面の図の文: 縦だけの直しと両方の直しが、封のまま相手に届く。鍵の付く欄は断る。元に戻すと両方戻る', async () => {
  p = await open(1);
  const [h, g] = p.all;
  const tate = sceneSample();
  tate.kinds[0].name = ['項目', 'いち'];
  const scene: ContentPack = { ...pack, blocks: { ...pack.blocks, kekka: sceneSample() }, byOrientation: { portrait: { blocks: { kekka: tate } } } };
  const name = 'kekka/kinds/k1/name';
  const say = 'kekka/flow/cells/screen/lines';
  expect(await g.setTexts([{ path: 'kekka/notes/n1/voices/1/lines', value: ['「別」'] }], scene)).toEqual({ ok: false, reason: 'voice', path: 'kekka/notes/n1/voices/1/lines' });
  expect(await g.setTexts([{ path: name, value: [MARK] }, { path: say, value: [MARK] }], scene)).toEqual({ ok: true, changed: 2 });
  await p.settle(40);
  expect(Object.keys(h.textEdits.value).sort()).toEqual([say, `${name}@landscape`]);
  const m = mergeTextEdits(scene, h.textEdits.value);
  const count = (x: unknown) => JSON.stringify(x).split(MARK).length - 1;
  expect([count(m.blocks.kekka), count(m.byOrientation!.portrait!.blocks!.kekka)]).toEqual([2, 1]);
  expect(room()).not.toContain(MARK);
  expect(h.history.value[0].label).toBe('「結果の図」の文を変更');
  expect(g.undo()).toBe(true);
  await p.settle(120);
  expect(h.textEditsCount.value).toBe(0);
});
