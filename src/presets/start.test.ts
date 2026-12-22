/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { ContentPack } from '../contracts/content.ts';
import { normalizeLayout, type LayoutNode, type Orientation } from '../contracts/design.ts';
import { defaultDesign } from '../store/index.ts';
import { LAYOUT_PRESETS, presetFor } from './layouts.ts';
import { atStart, followPack } from './start.ts';

const SAMPLE = JSON.parse(readFileSync(new URL('../../public/packs/dummy.json', import.meta.url), 'utf8')) as ContentPack;
/** 段の幅だけがちがう、見本の写し */
function otherPack(): ContentPack {
  const p = structuredClone(SAMPLE);
  for (const o of ['landscape', 'portrait'] as const) {
    const root = p.byOrientation![o]!.layout!.layout as { children: LayoutNode[] };
    const row = root.children.find((c) => 'dir' in c && c.dir === 'row') as { weights: number[] };
    row.weights = row.weights.map((w, i) => (i === 0 ? w * 1.3 : w));
  }
  return p;
}
const plain = (): ContentPack => {
  const p = structuredClone(SAMPLE);
  delete p.byOrientation;
  return p;
};
const at = (p: ContentPack, o: Orientation) => {
  const s = presetFor(p, o);
  return { ...defaultDesign(p), orientation: o, layout: normalizeLayout(s.layout), type: s.type!, figure: s.figure! };
};

describe('始まりの配置は、文章ファイルに合わせる', () => {
  it('新しい部屋: 内容包の配置・文字・図の大きさで始まる。内容包が無い・配置を持たないときは組み込み', () => {
    const d = defaultDesign(SAMPLE);
    const p = presetFor(SAMPLE, 'landscape');
    expect([d.orientation, d.layout, d.type, d.figure]).toEqual(['landscape', normalizeLayout(p.layout), p.type, p.figure]);
    for (const x of [undefined, null, plain()]) expect(defaultDesign(x).layout).toEqual(normalizeLayout(LAYOUT_PRESETS[0]!.layout));
  });
  it('触っていなければ、いまの向きのまま、新しい内容包の配置に替える（配置を持たないファイルなら組み込み）', () => {
    const next = otherPack();
    for (const o of ['landscape', 'portrait'] as const) {
      expect(followPack(at(SAMPLE, o), SAMPLE, next)).toBe(presetFor(next, o));
      expect(followPack(at(SAMPLE, o), SAMPLE, plain())).toBe(LAYOUT_PRESETS.find((p) => p.orientation === o));
      expect(followPack(at(next, o), next, SAMPLE)).toBe(presetFor(SAMPLE, o));
    }
  });
  it('同じ配置のファイルなら、何もしない', () => {
    expect(followPack(at(SAMPLE, 'landscape'), SAMPLE, structuredClone(SAMPLE))).toBeNull();
  });
  it('並べかえた・文字か図の大きさ・ブロックの大きさを変えたあとは、そのまま', () => {
    const d = at(SAMPLE, 'landscape');
    const layout = structuredClone(d.layout) as { children: LayoutNode[] };
    layout.children.reverse();
    for (const x of [
      { ...d, layout: layout as LayoutNode },
      { ...d, layout: presetFor(otherPack(), 'landscape').layout },
      { ...d, type: { scale: 0.95 } },
      { ...d, figure: { maxScale: 1.1 } },
      { ...d, blockScale: { toi: 1.1 } },
    ])
      expect(followPack(x, SAMPLE, otherPack())).toBeNull();
  });
  it('スタイル・タイトル・絵は、配置を触ったうちに入らない。データベースを通って欄の順が変わっても同じ', () => {
    const d = at(SAMPLE, 'landscape');
    expect(atStart({ ...d, titleVariant: 'katari', theme: { ...d.theme, density: 0.95 } }, SAMPLE)).toBe(true);
    const turn = (v: unknown): unknown => (Array.isArray(v) ? v.map(turn) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).reverse().map(([k, x]) => [k, turn(x)])) : v);
    expect(atStart({ ...d, layout: turn(d.layout) as LayoutNode }, SAMPLE)).toBe(true);
  });
});
