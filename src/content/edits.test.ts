/** 文の直しを重ねる処理。文字はぜんぶ作りもの */
/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import type { ContentPack, FigureBlock, TextBlock } from '../contracts/content.ts';
import type { TextEdit, TextEdits } from '../contracts/edits.ts';
import { applyTextEdits, checkOwnTitle, checkText, editOrientation, isVoiceLine, mergeTextEdits, mergeTextPreview, mergeTexts, ownTitleScale, textFields, textHash } from './edits.ts';
import { sceneSample } from './scene.fixture.ts';
import { packFor } from './orientation.ts';
import { validatePack } from './validate.ts';

const text = (p: string): TextBlock => ({
  kind: 'text',
  id: 'toi',
  label: 'ラベル',
  heading: ['見出し一', '見出し二'],
  headingLevel: 2,
  items: [
    { t: 'p', text: p },
    { t: 'lines', lines: ['ふつうの行', '「作りものの言葉」（{A}）'] },
    { t: 'rows', rows: [{ key: '{A}', text: '右の文' }] },
    { t: 'pair', a: { label: 'エー', text: '前の文' }, b: { label: 'ビー', text: '後の文' } },
  ],
});
const figure: FigureBlock = {
  kind: 'figure',
  id: 'kekka',
  label: '図',
  heading: ['図の見出し'],
  size: { w: 100, h: 100 },
  heads: [],
  places: [],
  cards: [
    { id: 'K4', place: 'self', rect: { x: 0, y: 0, w: 10, h: 10 }, name: ['名前'], things: ['もの'], voice: { lines: ['「声」'], by: 'A' }, emphasis: 'normal' },
    { id: 'あ.い', place: 'self', rect: { x: 0, y: 0, w: 10, h: 10 }, name: ['名前二'], things: [], voice: { lines: [], by: 'B' }, emphasis: 'normal' },
  ],
  relations: [],
  groups: [],
  legend: { title: '見方', lines: [], rect: { x: 0, y: 0, w: 1, h: 1 } },
  caption: '説明',
};
const make = (portrait?: TextBlock): ContentPack => {
  const r = validatePack({
    v: 1,
    kind: 'dummy',
    name: 'テスト',
    participants: { A: { letter: 'A', sushi: 'まぐろ' }, B: { letter: 'B', sushi: 'えび' }, C: { letter: 'C', sushi: 'たまご' } },
    blocks: {
      title: { kind: 'title', id: 'title', variants: [{ id: 'toi', label: '問いかけ', h1: ['もとの題'], h1Scale: 1, sub: '副題', lead: [] }], identity: [] },
      toi: text('もとの段落'),
      kekka: figure,
    },
    ...(portrait ? { byOrientation: { portrait: { blocks: { toi: portrait } } } } : {}),
  });
  if (!r.ok) throw new Error(r.reason);
  return r.pack;
};
const edit = (pack: ContentPack, path: string, value: TextEdit['value'], o: TextEdit['o'] = 'both'): TextEdits => {
  const f = textFields(pack, {}, o === 'both' ? 'landscape' : o, path.split('/')[0] as 'toi').find((x) => x.path === path)!;
  return { [o === 'both' ? path : `${path}@${o}`]: { path, value, base: textHash(f.original), o, by: 'u', at: 1 } };
};
const p0 = (pack: ContentPack, o: 'landscape' | 'portrait') => (packFor(pack, o).blocks.toi!.items[0] as { text: string }).text;

it('直しが無い・当たらないときは同じ参照。同じ直しには同じ参照。もとの内容包は変わらない', () => {
  const pack = make();
  const was = JSON.stringify(pack);
  expect(mergeTextEdits(pack, {})).toBe(pack);
  expect(applyTextEdits(pack, {}, 'landscape')).toBe(pack);
  const e = edit(pack, 'toi/items/0/text', '新しい段落');
  const m = mergeTextEdits(pack, e);
  expect(mergeTextEdits(pack, e)).toBe(m);
  expect(p0(m, 'landscape')).toBe('新しい段落');
  expect(m.blocks.kekka).toBe(pack.blocks.kekka);
  expect(JSON.stringify(pack)).toBe(was);
});

it('もとの文が変わっていたら当てない（stale に数える）', () => {
  const pack = make();
  const e = edit(pack, 'toi/items/0/text', '新しい段落');
  const other: ContentPack = { ...pack, blocks: { ...pack.blocks, toi: text('差しかえた段落') } };
  expect(mergeTexts(other, e)).toEqual({ pack: other, applied: 0, stale: ['toi/items/0/text'] });
  expect(mergeTexts(other, e).pack).toBe(other);
});

it('向き: 同じ文なら both、ちがう文なら見えている向きだけに当たる', () => {
  const same = make(text('もとの段落'));
  expect(editOrientation(same, 'toi/items/0/text', 'portrait')).toBe('both');
  const m = mergeTextEdits(same, edit(same, 'toi/items/0/text', '新しい段落'));
  expect([p0(m, 'landscape'), p0(m, 'portrait')]).toEqual(['新しい段落', '新しい段落']);
  const diff = make(text('縦の段落'));
  expect(editOrientation(diff, 'toi/items/0/text', 'portrait')).toBe('portrait');
  expect(editOrientation(diff, 'toi/heading', 'portrait')).toBe('both');
  const both = { ...edit(diff, 'toi/items/0/text', '縦の新', 'portrait'), ...edit(diff, 'toi/items/0/text', '横の新', 'landscape') };
  const n = mergeTextEdits(diff, both);
  expect([p0(n, 'landscape'), p0(n, 'portrait')]).toEqual(['横の新', '縦の新']);
  expect(validatePack(n).ok).toBe(true);
});

it('協力者の言葉は変えられない（カードの voice・語りだけの行）', () => {
  const pack = make();
  expect(isVoiceLine('「あ」（{Aさん}）')).toBe(true);
  expect(isVoiceLine('地の文「あ」（{A}）')).toBe(false);
  expect(checkText(pack, 'landscape', 'kekka/cards/K4/voice/lines', ['「別」'])).toEqual({ ok: false, reason: 'voice' });
  expect(checkText(pack, 'landscape', 'toi/items/1/lines', ['直した行', '「変えた言葉」（{A}）'])).toEqual({ ok: false, reason: 'voice' });
  expect(checkText(pack, 'landscape', 'toi/items/1/lines', ['直した行', '「作りものの言葉」（{A}）'])).toMatchObject({ ok: true });
  const f = textFields(pack, {}, 'landscape', 'toi').find((x) => x.path === 'toi/items/1/lines')!;
  expect([f.voice, f.voiceLines]).toEqual([false, [1]]);
  expect(textFields(pack, {}, 'landscape', 'kekka').filter((x) => x.voice).length).toBe(2);
});

it('上限・空の題目・改行・知らない path', () => {
  const pack = make();
  const ck = (path: string, v: unknown) => checkText(pack, 'landscape', path, v);
  expect(ck('toi/items/0/text', 'あ'.repeat(401))).toEqual({ ok: false, reason: 'too-long' });
  expect(ck('toi/heading', Array(9).fill('行'))).toEqual({ ok: false, reason: 'too-long' });
  expect(ck('title/toi/h1', ['', ' '])).toEqual({ ok: false, reason: 'empty' });
  expect(ck('toi/items/0/text', '一\n二\u0007')).toMatchObject({ ok: true, value: '一二' });
  expect(ck('toi/items/9/text', 'x')).toEqual({ ok: false, reason: 'unknown' });
  expect(ck('nai/heading', ['x'])).toEqual({ ok: false, reason: 'unknown' });
  expect(checkOwnTitle({ h1: [''], sub: '', lead: [] })).toEqual({ ok: false, reason: 'empty' });
});

it('欄の一覧: 読む順・もとの文・直した印。英数字でない id は番号', () => {
  const pack = make();
  const fs = textFields(pack, edit(pack, 'toi/items/3/b/text', '直し'), 'landscape', 'toi');
  expect(fs.map((f) => f.path)).toEqual(['label', 'heading', 'items/0/text', 'items/1/lines', 'items/2/rows/0/key', 'items/2/rows/0/text', 'items/3/a/label', 'items/3/a/text', 'items/3/b/label', 'items/3/b/text'].map((x) => `toi/${x}`));
  expect(fs.at(-1)).toMatchObject({ value: '直し', original: '後の文', edited: true, by: 'u' });
  expect(fs[0].edited).toBe(false);
  expect(textFields(pack, {}, 'landscape', 'kekka').some((f) => f.path === 'kekka/cards/@1/name')).toBe(true);
});

it('自分たちの案: 最後に足される・大きさの始まり・ファイルに入れて読みこみ直せる', () => {
  const pack = make();
  const own = { h1: ['ためしの題名'], sub: '', lead: [] };
  const m = mergeTextEdits(pack, { 'title/jibun': { path: 'title/jibun', value: own, base: '', o: 'both', by: 'u', at: 1 } });
  expect(m.blocks.title.variants.map((v) => v.id)).toEqual(['toi', 'jibun']);
  expect(validatePack(JSON.parse(JSON.stringify(m))).ok).toBe(true);
  expect([ownTitleScale(['あ'.repeat(10)]), ownTitleScale(['あ'.repeat(16)]), ownTitleScale(['あ'.repeat(17)])]).toEqual([1.4375, 1.2, 1]);
});

it('のぞき見は base を見ない。重ねたあとの内容包にも当てられる', () => {
  const pack = make(text('縦の段落'));
  const m = mergeTextEdits(pack, edit(pack, 'toi/items/0/text', '一回目', 'landscape'));
  const v = mergeTextPreview(m, { 'toi/items/0/text': '二回目', 'title/toi/h1': ['題'] }, 'landscape');
  expect([p0(v, 'landscape'), p0(v, 'portrait'), v.blocks.title.variants[0].h1[0]]).toEqual(['二回目', '縦の段落', '題']);
  expect(mergeTextPreview(m, {}, 'landscape')).toBe(m);
});

// ───── 場面の図（form: 'scene'） ─────
const NOW = (() => {
  const r = validatePack(JSON.parse(readFileSync(new URL('../../public/packs/dummy.json', import.meta.url), 'utf8')));
  if (!r.ok) throw new Error(r.reason);
  return r.pack;
})();
/** 図の中の文字を、置き場の情報（id・番号・形・色あい・語った人）を除いてぜんぶ集める */
function words(v: unknown, key = ''): string[] {
  if (typeof v === 'string') return ['id', 'no', 'kind', 'form', 'place', 'by', 'dir', 'tone', 'headTone'].includes(key) ? [] : [v];
  if (Array.isArray(v)) return v.flatMap((x) => words(x, key));
  return v && typeof v === 'object' ? Object.entries(v).flatMap(([k, x]) => words(x, k)) : [];
}
const sceneOf = (pack: ContentPack, o: 'landscape' | 'portrait') => packFor(pack, o).blocks.kekka!;
/** 横と縦で、項目 1 の名前の行の切り方だけがちがう 2 つの場面の図 */
const twoScenes = (): ContentPack => {
  const tate = sceneSample();
  tate.kinds[0].name = ['項目', 'いち'];
  return validPack({ ...make(), blocks: { ...make().blocks, kekka: sceneSample() }, byOrientation: { portrait: { blocks: { kekka: tate } } } });
};
const validPack = (p: unknown): ContentPack => {
  const r = validatePack(p);
  if (!r.ok) throw new Error(r.reason);
  return r.pack;
};

it('場面の図: 見本でも置き文字の図でも、図の文字がぜんぶ欄に出る。path と名前は重ならない', () => {
  for (const pack of [NOW, twoScenes()]) {
    for (const o of ['landscape', 'portrait'] as const) {
      const fs = textFields(pack, {}, o, 'kekka');
      expect(fs.flatMap((f) => f.value).sort()).toEqual(words(sceneOf(pack, o)).sort());
      expect(new Set(fs.map((f) => f.path)).size).toBe(fs.length);
      expect(new Set(fs.map((f) => f.label)).size).toBe(fs.length);
      for (const f of fs) {
        expect(f.voice).toBe(/\/(voice|voices\/\d+)\/lines$/.test(f.path));
        const v = Array.isArray(f.original) ? ['x'] : 'x';
        const r = checkText(pack, o, f.path, v);
        if (f.voice) expect(r).toEqual({ ok: false, reason: 'voice' });
        else if (f.voiceLines.length === 0) expect(r, f.path).toMatchObject({ ok: true });
      }
    }
  }
  expect(textFields(twoScenes(), {}, 'landscape', 'kekka').map((f) => f.path.slice('kekka/'.length))).toEqual([
    'label', 'heading', 'places/self/name', 'places/self/sub', 'places/screen/name', 'places/screen/sub',
    'flow/label', 'flow/cells/self/voice/lines', 'flow/cells/screen/head', 'flow/cells/screen/lines', 'flow/steps/0/label',
    'zones/z1/label', 'labels/l1/text', 'kinds/k1/name', 'kinds/k1/voice/lines', 'kinds/k1/things', 'kinds/k2/name', 'kinds/k2/voice/lines', 'kinds/k2/things',
    'says/s1/lines', 'says/s1/voice/lines', 'notes/n1/tag', 'notes/n1/head', 'notes/n1/lines', 'notes/n1/voices/0/lines', 'notes/n1/voices/1/lines', 'caption',
  ]);
});

it('場面の図: 具体例や注の文に「」がまじっていても直せる。行ぜんたいが言葉の行だけは残す', () => {
  const s = sceneSample();
  s.kinds[0].things = ['「引いた言葉」のある行'];
  s.notes[0].lines = ['地の文「言葉」（{A}）のある行', '「まるごと言葉」（{A}）'];
  const pack = { ...make(), blocks: { ...make().blocks, kekka: s } };
  expect(checkText(pack, 'landscape', 'kekka/kinds/k1/things', ['直した行'])).toMatchObject({ ok: true });
  expect(checkText(pack, 'landscape', 'kekka/notes/n1/lines', ['直した行'])).toEqual({ ok: false, reason: 'voice' });
  expect(checkText(pack, 'landscape', 'kekka/notes/n1/lines', ['直した行', '「まるごと言葉」（{A}）'])).toMatchObject({ ok: true });
});

it('場面の図: 同じ文なら両方の向きに、行の切り方がちがえば見ている向きだけに入る', () => {
  const pack = twoScenes();
  expect(editOrientation(pack, 'kekka/caption', 'portrait')).toBe('both');
  expect(editOrientation(pack, 'kekka/kinds/k1/name', 'portrait')).toBe('portrait');
  const m = mergeTextEdits(pack, { ...edit(pack, 'kekka/caption', '新しい注記'), ...edit(pack, 'kekka/kinds/k1/name', ['縦だけ'], 'portrait') });
  const see = (o: 'landscape' | 'portrait') => textFields(m, {}, o, 'kekka').filter((f) => /caption|k1\/name/.test(f.path)).map((f) => f.value);
  expect(see('landscape')).toEqual([['項目いち'], '新しい注記']);
  expect(see('portrait')).toEqual([['縦だけ'], '新しい注記']);
  expect(validatePack(m).ok).toBe(true);
});

it('検査に落ちる直しは、保存の前に理由つきで断る（欄の上限にも出る）', () => {
  const pack = twoScenes();
  const ck = (path: string, v: unknown, p = pack) => checkText(p, 'landscape', path, v);
  expect(ck('kekka/kinds/k1/things', Array(9).fill('行'))).toEqual({ ok: false, reason: 'too-long' });
  expect(ck('kekka/caption', 'あ'.repeat(401))).toEqual({ ok: false, reason: 'too-long' });
  expect(ck('kekka/caption', '𠮷'.repeat(300))).toEqual({ ok: false, reason: 'too-long' }); // 検査は 2 と数える字
  for (const id of ['kekka', 'toi'] as const) {
    expect(textFields(pack, {}, 'landscape', id)[0].maxChars).toBe(80);
    expect(ck(`${id}/label`, 'あ'.repeat(81))).toEqual({ ok: false, reason: 'too-long' });
    expect(ck(`${id}/label`, 'あ'.repeat(80))).toMatchObject({ ok: true });
  }
  expect(ck('kekka/cards/K4/name', Array(7).fill('行'), make())).toEqual({ ok: false, reason: 'too-long' });
});

it('合わない直し・こわれた直しが 1 件まじっても、ほかの直しは当たる（のぞき見も）', () => {
  const pack = twoScenes();
  const good = { ...edit(pack, 'toi/items/0/text', '新しい段落'), ...edit(pack, 'kekka/caption', '新しい注記') };
  const bads: TextEdits = {
    ...edit(pack, 'kekka/kinds/k1/things', Array(9).fill('長い')),
    ...edit(pack, 'kekka/flow/label', 'あ'.repeat(500)),
    'kekka/kinds/k2/name': { path: 'kekka/kinds/k2/name', value: [3] as unknown as string[], base: textHash(['項目にの名前']), o: 'both', by: 'u', at: 1 },
    'constructor/x': { path: 'constructor/x', value: 'x', base: '', o: 'both', by: 'u', at: 1 },
  };
  for (const [k, bad] of Object.entries(bads)) {
    const r = mergeTexts(pack, { ...good, [k]: bad });
    expect([r.applied, r.stale], k).toEqual([2, [k]]);
  }
  const r = mergeTexts(pack, { ...bads, ...good });
  expect([r.applied, r.stale.sort()]).toEqual([2, Object.keys(bads).sort()]);
  expect([p0(r.pack, 'landscape'), p0(r.pack, 'portrait')]).toEqual(['新しい段落', '新しい段落']);
  const v = mergeTextPreview(pack, { 'kekka/kinds/k1/things': Array(9).fill('長い'), 'toi/items/0/text': '入力中' }, 'landscape');
  expect(p0(v, 'landscape')).toBe('入力中');
});
