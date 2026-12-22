import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { ContentPack, SceneFigureBlock } from '../../contracts/content.ts';
import { packFor, textFields } from '../../content/index.ts';
import { groupAt, groupFields } from './figure.ts';

const read = (p: string) => JSON.parse(readFileSync(new URL(p, import.meta.url), 'utf8')) as ContentPack;
const SCENE = read('../../../public/packs/dummy.json');
const KJ = read('../../content/fixtures/dummy-kj.json');
const mid = (r: { x: number; y: number; w: number; h: number }): [number, number] => [r.x + r.w / 2, r.y + r.h / 2];

describe('結果の図の欄', () => {
  for (const o of ['landscape', 'portrait'] as const) {
    const b = packFor(SCENE, o).blocks.kekka as SceneFigureBlock;
    const fields = textFields(SCENE, {}, o, 'kekka');
    const g = groupFields(fields, b);
    it(`場面の図（${o}）: ポスターの上で読む順。どの欄も 1 回ずつ`, () => {
      expect(g.map((x) => x.title)).toEqual([null, '場所の名前と説明', '場所ごとの短い文', '図の中の小さい見出し', '項目 ①', '項目 ②', '項目 ③', '項目 ④', '①②③ のまとめ', '④ のまとめ', '①②③ の補足', '④ の補足', null]);
      expect(g.flatMap((x) => x.fields.map((f) => f.path)).sort()).toEqual(fields.map((f) => f.path).sort());
      expect(g[4]!.fields.map((f) => f.label)).toEqual(['名前', '協力者の言葉', '具体例']);
      expect(g[1]!.fields.map((f) => f.label)).toEqual(['場所 1 の名前', '場所 1 の説明', '場所 2 の名前', '場所 2 の説明', '場所 3 の名前', '場所 3 の説明']);
    });
    it(`場面の図（${o}）: もとの図の呼び名が出ない。同じまとまりに同じ名前が 2 つ無い。鍵は協力者の言葉だけ`, () => {
      for (const x of g) {
        // 置き場所や形は、スタイルと向きで変わる
        expect(x.title ?? '').not.toMatch(/左|右|中央|帯|矢印|組/);
        const names = x.fields.map((f) => f.label);
        expect(new Set(names).size).toBe(names.length);
        for (const f of x.fields) {
          expect(f.label).not.toMatch(/カード|図の行|図の場所|項目 \d|左|右|中央|帯|矢印|組/);
          expect(f.voice).toBe(/\/voices?\//.test(f.path));
        }
      }
    });
    it(`場面の図（${o}）: 押した所のまとまり`, () => {
      const keys = new Set(g.map((x) => x.key));
      b.kinds.forEach((k) => expect(groupAt(b, ...mid(k.rect))).toBe(`kinds/${k.id}`));
      b.says.forEach((s) => expect(groupAt(b, ...mid(s.rect))).toBe(`says/${s.id}`));
      b.notes.forEach((n) => expect(groupAt(b, ...mid(n.rect))).toBe(`notes/${n.id}`));
      expect(groupAt(b, ...mid(b.places[0]!.rect))).toBe('places');
      expect(groupAt(b, -50, -50)).toBeNull();
      for (const x of [...b.kinds, ...b.says, ...b.notes]) expect(keys.has(groupAt(b, ...mid(x.rect))!)).toBe(true);
    });
  }
  it('もとの図は、今までどおりカードごと', () => {
    const b = packFor(KJ, 'landscape').blocks.kekka!;
    const g = groupFields(textFields(KJ, {}, 'landscape', 'kekka'), b);
    expect(g[0]!.title).toBeNull();
    expect(g.map((x) => x.title)).toEqual(expect.arrayContaining(['列と行の名前', 'カード 1', 'カード 8', '線と囲みの言葉', '図の見方']));
    if ('cards' in b) expect(groupAt(b, ...mid(b.cards[2]!.rect))).toBe(`cards/${b.cards[2]!.id}`);
  });
});
