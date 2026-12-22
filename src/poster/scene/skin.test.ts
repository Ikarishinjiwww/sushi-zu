import { describe, expect, it } from 'vitest';
import { figureSkinOf, sanitizeTheme } from '../../contracts/design.ts';
import type { ThemeTokens } from '../../contracts/design.ts';
import { SHIROKURO, THEMES, themeById } from '../../presets/themes.ts';
import { contrast } from '../../contracts/design.ts';
import { compositionOf, fitInside, headDepth, sceneLook, splitCircled, tailX, tiltOf } from './skin.ts';

describe('図のスキンの決まり', () => {
  const make = (p: Partial<ThemeTokens>): ThemeTokens => ({ ...SHIROKURO, id: 'custom', figure: undefined, ...p });
  it('figure が無いテーマは、ほかの値から決まる（上から順に）', () => {
    const { shape, card, palette } = SHIROKURO;
    expect(figureSkinOf(make({}))).toBe('waku');
    expect(figureSkinOf(make({ shape: { ...shape, radius: 2 } }))).toBe('kappan');
    expect(figureSkinOf(make({ card: { ...card, shadow: 'hard' }, shape: { ...shape, radius: 0 } }))).toBe('mado');
    expect(figureSkinOf(make({ palette: { ...palette, paper: '#14161d', ink: '#f4f4f6' }, card: { ...card, shadow: 'hard' } }))).toBe('akari');
    expect(figureSkinOf(make({ voice: 'bubble', palette: { ...palette, paper: '#14161d' } }))).toBe('fukidashi');
    expect(figureSkinOf(make({ voice: 'tape' }))).toBe('fusen');
    expect(figureSkinOf(make({ shape: { ...shape, stroke: 'rough' }, voice: 'bubble' }))).toBe('fusen');
  });
  it('決まったスタイルは、figure が無くても id で同じスキンになる', () => {
    for (const t of THEMES) expect(figureSkinOf({ ...t, figure: undefined }), t.id).toBe(t.figure!.skin);
  });
  it('sanitizeTheme は、正しい値を残し、無い・知らない値を補う（base からは借りない）', () => {
    expect(sanitizeTheme({ ...SHIROKURO, figure: { skin: 'akari' } }, SHIROKURO).figure).toEqual({ skin: 'akari' });
    const cobalt = { ...themeById('cobalt')!, figure: { skin: 'nazo' } };
    expect(sanitizeTheme(cobalt, SHIROKURO).figure).toEqual({ skin: 'kappan' });
    expect(sanitizeTheme({ ...cobalt, figure: undefined }, SHIROKURO).figure).toEqual({ skin: 'kappan' });
  });
});

describe('スキンと向きから決まる構図', () => {
  it('ふきだしは、横も縦もまんがのコマ。ほかのスキンは、縦では場所が行の一覧。横で一覧なのは活字だけ', () => {
    for (const t of THEMES) {
      const skin = figureSkinOf(t);
      expect(compositionOf(skin, true), t.id).toBe(skin === 'fukidashi' ? 'koma' : 'ichiran');
      if (skin === 'fukidashi') expect(compositionOf(skin, false), t.id).toBe('koma');
      if (skin === 'kappan') expect(compositionOf(skin, false), t.id).toBe('ichiran');
      else expect(compositionOf(skin, false), t.id).not.toBe('ichiran');
    }
  });
});

describe('場面の図の小さな決まり', () => {
  it('丸つき数字を切り出す。太字の印がある行は切らない', () => {
    expect(splitCircled('①②あ')).toEqual([{ text: '①', no: '1' }, { text: '②', no: '2' }, { text: 'あ' }]);
    expect(splitCircled('**①あ**')).toEqual([{ text: '**①あ**' }]);
    expect(splitCircled('あ')).toEqual([{ text: 'あ' }]);
  });
  it('矢じりは、先が入っている区画のふちから始まる（短すぎ・長すぎにしない）', () => {
    const flow = { x: 0, w: 1000, h: 200 };
    expect(headDepth(flow, [{ rect: { x: 930, w: 400 } }])).toBe(70);
    expect(headDepth(flow, [{ rect: { x: 500, w: 900 } }])).toBe(120);
    expect(headDepth(flow, [])).toBe(66);
  });
});

describe('スキンの色と形', () => {
  it('ふきだしの面・帯の上の文字は、どのスタイルの色でも読める（7 以上）', () => {
    for (const t of THEMES) {
      const { vars } = sceneLook(t, 'fukidashi');
      for (const k of ['--sc-face', '--sc-face-accent', '--sc-ribbon']) expect(contrast(vars[k], t.palette.ink), `${t.id} ${k}`).toBeGreaterThanOrEqual(7);
    }
  });
  it('ふせん・窓・ネオンの面の上の文字も読める。スキンの色は、どのスタイルに当てても # の色になる', () => {
    for (const t of THEMES)
      for (const skin of ['fusen', 'mado', 'akari'] as const) {
        const { vars } = sceneLook(t, skin);
        for (const k of ['--sc-face', '--sc-face-accent', '--sc-flow-b']) if (vars[k]) expect(contrast(vars[k], t.palette.ink), `${t.id} ${skin} ${k}`).toBeGreaterThanOrEqual(7);
      }
  });
  it('傾きは、いつも同じ。広いものでも、はしのずれが小さい', () => {
    expect(tiltOf('k1', 700)).toBe(tiltOf('k1', 700));
    for (const id of ['k1', 'k2', 'k3', 'k4']) {
      const t = Math.abs(tiltOf(id, 820));
      expect(t).toBeGreaterThan(0.4);
      expect(Math.tan((t * Math.PI) / 180) * 410).toBeLessThanOrEqual(8.1);
    }
  });
  it('絵は、縦横比のまま置き場に収まる。大きさが分からない絵は正方形', () => {
    const r = { x: 0, y: 0, w: 200, h: 200 };
    expect(fitInside(r, { w: 400, h: 200 }, 1)).toEqual({ width: '200px', height: '100px' });
    expect(fitInside(r, { w: 100, h: 400 }, 0.5)).toEqual({ width: '25px', height: '100px' });
    expect(fitInside(r, null, 1)).toEqual({ width: '200px', height: '200px' });
  });
  it('しっぽは、すぐ上の段の名前をよける', () => {
    const k = { x: 20, y: 600, w: 600, h: 300 };
    expect(tailX(k, [])).toBe(96);
    expect(tailX(k, [{ id: 'a', at: [0, 540], text: 'あ'.repeat(8) }])).toBe(8 * 26 - 20 + 24);
    expect(tailX(k, [{ id: 'a', at: [0, 200], text: 'あ'.repeat(8) }])).toBe(96);
  });
});
