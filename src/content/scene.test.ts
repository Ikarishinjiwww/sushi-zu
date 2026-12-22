/// <reference types="node" />
/** 場面の図（form: 'scene'）の検査。文字はぜんぶ置き文字 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { ContentPack, SceneFigureBlock } from '../contracts/content.ts';
import { isSceneFigure } from '../contracts/content.ts';
import { sceneSample } from './scene.fixture.ts';
import { validatePack } from './validate.ts';

const DUMMY = JSON.parse(readFileSync(new URL('../../public/packs/dummy.json', import.meta.url), 'utf8')) as ContentPack;
const KJ = JSON.parse(readFileSync(new URL('./fixtures/dummy-kj.json', import.meta.url), 'utf8')) as ContentPack;
type AnyScene = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
function packWith(mut?: (f: AnyScene) => void): ContentPack {
  const f = sceneSample();
  mut?.(f as unknown as AnyScene);
  return { ...DUMMY, blocks: { ...DUMMY.blocks, kekka: f } };
}

describe("validatePack: 図の form = 'scene'", () => {
  it('通り、欄がそのまま残る。もとの図は form を持たないまま', () => {
    const r = validatePack(packWith());
    expect(r.ok, r.ok ? '' : r.reason).toBe(true);
    if (r.ok) expect(r.pack.blocks.kekka).toEqual(sceneSample());
    const old = validatePack(KJ);
    expect(old.ok).toBe(true);
    expect(old.ok && 'form' in (old.pack.blocks.kekka as object)).toBe(false);
    // いまの見本は、横も縦も場面の図
    expect([isSceneFigure(DUMMY.blocks.kekka), isSceneFigure(DUMMY.byOrientation?.portrait?.blocks?.kekka)]).toEqual([true, true]);
  });

  it('知らない欄は落とす。flow・art・voice などは無くてもよい', () => {
    const r = validatePack(
      packWith((f) => {
        f.extra = 1;
        f.kinds[0].extra = 'x';
        delete f.flow;
        delete f.places[0].art;
        delete f.says[0].voice;
        delete f.notes[0].tag;
        delete f.zones[0].label;
        f.notes[0].voices = [];
      }),
    );
    expect(r.ok, r.ok ? '' : r.reason).toBe(true);
    if (r.ok) {
      const f = r.pack.blocks.kekka as SceneFigureBlock;
      expect('extra' in f).toBe(false);
      expect('extra' in f.kinds[0]).toBe(false);
      expect('flow' in f).toBe(false);
    }
  });

  it('縦の差しかえ（byOrientation）でも通り、おかしければ場所を言う', () => {
    const by = (f: SceneFigureBlock) => ({ ...DUMMY, byOrientation: { portrait: { blocks: { kekka: f } } } });
    expect(validatePack(by(sceneSample())).ok).toBe(true);
    const bad = sceneSample();
    (bad.kinds[0] as AnyScene).tone = 'loud';
    const r = validatePack(by(bad));
    expect(!r.ok && r.reason).toContain('byOrientation.portrait.blocks.kekka.kinds[0].tone');
  });

  const bads: [string, string, (f: AnyScene) => void][] = [
    ['知らない form', 'kekka.form', (f) => (f.form = 'kabe')],
    ['size が無い', 'kekka.size', (f) => delete f.size],
    ['場所の四角が外に出る', 'places[1].rect', (f) => (f.places[1].rect.x = f.size.w - 10)],
    ['絵の置き場が外に出る', 'places[0].art', (f) => (f.places[0].art.y = f.size.h)],
    ['場所が重なる', 'places[1].id', (f) => (f.places[1].id = f.places[0].id)],
    ['帯の向き', 'flow.dir', (f) => (f.flow.dir = 'left')],
    ['帯のひとことの場所が重なる', 'flow.cells[1].place', (f) => (f.flow.cells[1].place = f.flow.cells[0].place)],
    ['帯の札の点が外に出る', 'flow.steps[0].at', (f) => (f.flow.steps[0].at = [-1, 0])],
    ['見出しの色あい', 'flow.cells[1].headTone', (f) => (f.flow.cells[1].headTone = 'red')],
    ['区画の色あい', 'zones[0].tone', (f) => (f.zones[0].tone = 'plain')],
    ['項目の番号が無い', 'kinds[0].no', (f) => delete f.kinds[0].no],
    ['項目の id が重なる', 'kinds[1].id', (f) => (f.kinds[1].id = f.kinds[0].id)],
    ['項目の言葉が無い', 'kinds[0].voice', (f) => delete f.kinds[0].voice],
    ['言葉の行が空', 'kinds[0].voice.lines', (f) => (f.kinds[0].voice.lines = [])],
    ['知らない協力者', 'kinds[0].voice.by', (f) => (f.kinds[0].voice.by = 'D')],
    ['項目が多すぎる', 'kekka.kinds', (f) => (f.kinds = Array.from({ length: 10 }, (_, i) => ({ ...f.kinds[0], id: `k${i}` })))],
    ['行が多すぎる', 'kinds[0].things', (f) => (f.kinds[0].things = Array(9).fill('あ'))],
    ['行が長すぎる', 'kinds[0].name[0]', (f) => (f.kinds[0].name = ['あ'.repeat(401)])],
    ['ひとことの形', 'says[0].form', (f) => (f.says[0].form = 'circle')],
    ['四角の幅が 0', 'notes[0].rect', (f) => (f.notes[0].rect.w = 0)],
    ['注の言葉が配列でない', 'notes[0].voices', (f) => delete f.notes[0].voices],
    ['注の言葉が 3 つ', 'notes[0].voices', (f) => f.notes[0].voices.push(f.notes[0].voices[0])],
    ['座標が数でない', 'says[0].rect.x', (f) => (f.says[0].rect.x = '0')],
    ['注記が無い', 'kekka.caption', (f) => delete f.caption],
  ];
  it.each(bads)('読み込まない: %s', (_n, where, mut) => {
    const r = validatePack(packWith(mut));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toContain(where);
  });
});
