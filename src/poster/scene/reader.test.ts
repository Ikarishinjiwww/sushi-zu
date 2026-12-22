/** 読みとり役に渡す数字（geometryOf）が、場面の図の大きさでも出ること。文字は置き文字 */
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { geometryOf } from '../../ai/work.ts';
import { sceneSample } from '../../content/scene.fixture.ts';
import type { ContentPack } from '../../contracts/content.ts';
import { FIGURE_SCALE, blockMinWidth, makeDesign } from '../../contracts/design.ts';
import { LAYOUT_PRESETS } from '../../presets/layouts.ts';
import { SHIROKURO } from '../../presets/themes.ts';

const dummy = JSON.parse(readFileSync(new URL('../../../public/packs/dummy.json', import.meta.url), 'utf8')) as ContentPack;

it('図の幅の下限と大きさは、その向きの場面の図から決まる。図の文字は 1 つも入らない', () => {
  const tall = { ...sceneSample(), size: { w: 1500, h: 700 } };
  const pack: ContentPack = { ...dummy, blocks: { ...dummy.blocks, kekka: sceneSample() }, byOrientation: { portrait: { blocks: { kekka: tall } } } };
  for (const p of LAYOUT_PRESETS) {
    const want = p.orientation === 'portrait' ? tall.size : sceneSample().size;
    const g = geometryOf(makeDesign(p, SHIROKURO), null, pack);
    expect(g.figure, p.id).toMatchObject(want);
    expect(g.minW.kekka, p.id).toBe(Math.round(want.w * FIGURE_SCALE.min));
    const json = JSON.stringify(g);
    for (const w of ['図の見出しの文', '項目の言葉', '注の本文', '帯の見出し']) expect(json).not.toContain(w);
  }
  expect(blockMinWidth('kekka', pack)).toBe(Math.round(1200 * FIGURE_SCALE.min));
});
