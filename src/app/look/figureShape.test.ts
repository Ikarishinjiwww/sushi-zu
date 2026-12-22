/** 図の形: 選びもの・もとの形・「形だけがちがう」の見分け・部分の呼び名 */
import { describe, expect, it } from 'vitest';
import { figureSkinOf, sanitizeTheme } from '../../contracts/design.ts';
import { PART_NAMES, partNameOf } from '../../contracts/poster.ts';
import { lookHistoryLabel } from '../../store/lookLabel.ts';
import { THEMES } from '../../presets/themes.ts';
import { compositionOf } from '../../poster/scene/skin.ts';
import { pagesFor } from '../parts/rows.tsx';
import { SHAPE_HISTORY, SHAPE_ORDER, ownShape, shapeItems, shapeName, shapeOnly } from './figureShape.tsx';

describe('図の形', () => {
  it('どのスタイルでも 7 つ。「適用中」はいつも 1 枚だけで、スタイルの形には控えめな印', () => {
    for (const t of THEMES) {
      for (const now of SHAPE_ORDER) {
        const items = shapeItems({ ...t, figure: { skin: now } }, false);
        expect(items).toHaveLength(7);
        expect(items.filter((x) => x.applied).map((x) => x.key), `${t.id} ${now}`).toEqual([now === ownShape(t) ? 'shape:follow' : `shape:${now}`]);
        expect(items.filter((x) => x.own).map((x) => x.skin)).toEqual([ownShape(t)]);
        expect(items.slice(1).filter((x) => x.same).map((x) => x.skin)).toEqual([now]);
      }
    }
  });
  it('名前は、横でも縦でも 6 つとも違う。縦で構図が変わる形は、出ていない枠・ふせん・窓の名前を使わない', () => {
    for (const tall of [false, true]) expect(new Set(SHAPE_ORDER.map((k) => shapeName(k, tall))).size).toBe(6);
    for (const k of SHAPE_ORDER) {
      if (compositionOf(k, false) !== compositionOf(k, true) && k !== 'akari') expect(shapeName(k, true)).not.toBe(shapeName(k, false));
    }
    expect(shapeName('fukidashi', true)).toBe('ふきだし');
    expect(shapeItems(THEMES[0], true).find((x) => x.skin === 'fusen')!.pick.toast).toBe('図の形を「マーカー」に変更しました');
  });
  it('形を変えても、ほかの値・id・名前は変わらず、「合わせる」で元の形に戻る（手を入れた custom でも）', () => {
    for (const t of THEMES) {
      const from = { ...t, id: 'custom', name: `${t.name}＋` };
      for (const it of shapeItems(from, false).slice(1)) {
        const next = sanitizeTheme(it.pick.look.theme, from);
        expect(figureSkinOf(next)).toBe(it.skin);
        expect({ ...next, figure: null }).toEqual({ ...sanitizeTheme(from, from), figure: null });
        const back = shapeItems(next, false)[0];
        expect(back.skin, t.id).toBe(figureSkinOf(t));
        expect(back.applied).toBe(it.skin === ownShape(t));
      }
    }
  });
  it('お知らせと適用中の札が合う: スタイルの形は「戻しました」、ほかの形は「変更しました」', () => {
    for (const t of THEMES) {
      const other = SHAPE_ORDER.find((k) => k !== ownShape(t))!;
      for (const it of shapeItems({ ...t, figure: { skin: other } }, false).slice(1)) {
        const after = shapeItems({ ...t, figure: { skin: it.skin } }, false);
        expect(after[0].applied, `${t.id} ${it.skin}`).toBe(it.own);
        expect(it.pick.toast).toMatch(it.own ? /スタイルの形「.+」に戻しました$/ : /を「.+」に変更しました$/);
      }
    }
  });
  it('形だけがちがうときだけ、その形を返す', () => {
    const t = THEMES[0];
    const other = SHAPE_ORDER.find((k) => k !== figureSkinOf(t))!;
    expect(shapeOnly(t, t)).toBeNull();
    expect(shapeOnly(t, { ...t, figure: { skin: other } })).toBe(other);
    expect(shapeOnly(t, { ...t, figure: { skin: other }, palette: { ...t.palette, accent: '#d7263d' } })).toBeNull();
  });
  it('履歴の文は、店がそのまま通す', () => {
    expect(lookHistoryLabel('style', SHAPE_HISTORY)).toBe(SHAPE_HISTORY);
  });
  it('場面の図では、その形で効かない段を出さない。もとの図では全部出す', () => {
    const ids = (part: 'card' | 'relation', skin: (typeof SHAPE_ORDER)[number], scene = true, portrait = false) =>
      pagesFor(part, { theme: { ...THEMES[0], figure: { skin } }, titleSample: '', scene, portrait }).flatMap((p) => p.rows.map((r) => r.id));
    expect(ids('card', 'waku')).toEqual(['card-fill', 'card-shadow', 'line', 'strong', 'colors', 'figure-shape']);
    expect(ids('card', 'fusen')).toEqual(['colors', 'figure-shape']);
    expect(ids('relation', 'kappan')).toEqual(['colors', 'figure-shape']);
    expect(ids('card', 'fukidashi')).toEqual(['colors', 'figure-shape']);
    expect(ids('card', 'waku', true, true)).toEqual(['colors', 'figure-shape']);
    expect(ids('card', 'fusen', false)).toEqual(['card-fill', 'card-shadow', 'line', 'strong', 'colors']);
    expect(ids('relation', 'fusen', false)).toEqual(['line', 'stroke', 'colors']);
  });
  it('「部分ごと」の図の形と呼び名は、場面の図のときだけ', () => {
    for (const part of ['card', 'relation', 'place'] as const) {
      const ids = (scene: boolean) => pagesFor(part, { theme: THEMES[0], titleSample: '', scene }).flatMap((p) => p.rows.map((r) => r.id));
      expect(ids(true)).toContain('figure-shape');
      expect(ids(false)).not.toContain('figure-shape');
      expect(partNameOf(part, false)).toBe(PART_NAMES[part]);
    }
    expect(partNameOf('card', true)).toBe('図の項目');
    expect(partNameOf('relation', true)).toBe('図の流れ');
  });
});
