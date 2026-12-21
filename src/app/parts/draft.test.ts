import { describe, expect, it } from 'vitest';
import { contrast, sanitizeTheme } from '../../contracts/design.ts';
import { POSTER_PARTS, PART_TOKENS } from '../../contracts/poster.ts';
import { SWATCHES, THEMES } from '../../presets/themes.ts';
import { applyChoice, deepMerge, leaves, plusName, readableInk, sameTokens } from './draft.ts';
import { FONT_NAMES, colorName, pagesFor, swatchesFor } from './rows.tsx';
import { currentPresetId, isDarkPaper, withDensity } from '../panels/funiki/look.ts';

const white = THEMES[0]!;
const noren = THEMES[1]!;

describe('parts: 下書きに選んだものを足す', () => {
  it('ふつうの選択は、そのまま入る（直さない）', () => {
    const r = applyChoice(white, { heading: 'band' });
    expect(r.theme.heading).toBe('band');
    expect(r.corrected).toBe(false);
  });
  it('読めない色（白い紙に明るい強調色）は直して、そう知らせる', () => {
    const r = applyChoice(white, { palette: { accent: '#ffb347' } });
    expect(contrast(r.theme.palette.paper, r.theme.palette.accent)).toBeGreaterThanOrEqual(3);
    expect(r.theme.palette.accent).toBe(white.palette.accent);
    expect(r.corrected).toBe(true);
  });
  it('読める色なら、直さない', () => {
    const r = applyChoice(white, { palette: { accent: '#d7263d' } });
    expect(r.theme.palette.accent).toBe('#d7263d');
    expect(r.corrected).toBe(false);
  });
  it('こい紙を選ぶと、紙はそのままで、文字を読める色に替える', () => {
    const r = applyChoice(white, { palette: { paper: '#182033' } });
    expect(r.theme.palette.paper).toBe('#182033');
    expect(contrast(r.theme.palette.paper, r.theme.palette.ink)).toBeGreaterThanOrEqual(7);
    expect(r.inkChanged).toBe(true);
    expect(r.corrected).toBe(false);
  });
  it('直すときは、ひとつ前の見え方にもどる（下書きで替えた紙を消さない）', () => {
    const dark = applyChoice(white, { palette: { paper: '#182033' } }).theme;
    const r = applyChoice(dark, { palette: { ink: '#000000' } });
    expect(r.theme.palette.paper).toBe('#182033');
    expect(r.corrected).toBe(true);
  });
  it('結果は、いつも sanitizeTheme を通したもの', () => {
    for (const t of THEMES) {
      for (const c of SWATCHES.accent) {
        const r = applyChoice(t, { palette: { accent: c } });
        expect(sanitizeTheme(r.theme, r.theme)).toEqual(r.theme);
      }
    }
  });
  it('道具: deepMerge と leaves', () => {
    expect(deepMerge({ a: { b: 1, c: 2 } }, { a: { b: 3 } })).toEqual({ a: { b: 3, c: 2 } });
    expect(leaves({ palette: { ink: '#000' }, heading: 'band' })).toEqual([
      ['palette.ink', '#000'],
      ['heading', 'band'],
    ]);
  });
  it('読める文字の色をさがす', () => {
    expect(readableInk('#182033', '#000000')).toBe('#f7f0df');
    expect(readableInk('#ffffff', '#17233f')).toBe('#17233f');
  });
  it('当てるときの名前は「＋」つき、12 字まで、二重にしない', () => {
    expect(plusName('のれん')).toBe('のれん＋');
    expect(plusName('のれん＋')).toBe('のれん＋');
    expect(Array.from(plusName('あいうえおかきくけこさしす')).length).toBe(12);
  });
  it('同じ見た目か（id・名前・指定したものは見ない。キーの順も見ない）', () => {
    expect(sameTokens(noren, { ...noren, id: 'custom', name: 'x' })).toBe(true);
    expect(sameTokens(noren, { ...noren, density: 0.9 })).toBe(false);
    expect(sameTokens(noren, { ...noren, density: 0.9 }, ['density'])).toBe(true);
    const { palette, ...rest } = noren;
    const shuffled = JSON.parse(JSON.stringify({ ...rest, palette }));
    expect(sameTokens(noren, shuffled)).toBe(true);
  });
});

describe('parts: 部分ごとの選択肢', () => {
  const TOKEN_WORDS = /plain|underline|band|tab|marker|pill|number|bubble|tape|open|line|box|fill|soft|paper|none|hard|solid|rough|grid|dots|stripe|washi|left|center|accent|mark|ink|radius|density|stroke|titleBand|font/i;
  for (const part of POSTER_PARTS) {
    it(`${part}: 1 ページ 2 段まで、最後は色、ことばに値の名前がない`, () => {
      const pages = pagesFor(part, { theme: noren, titleSample: 'すしず' });
      expect(pages.length).toBeGreaterThan(0);
      for (const p of pages) {
        expect(p.rows.length).toBeLessThanOrEqual(2);
        expect(p.label).not.toMatch(TOKEN_WORDS);
        for (const r of p.rows) {
          expect(r.label).not.toMatch(TOKEN_WORDS);
          if (r.kind === 'tiles') {
            expect(r.tiles.filter((t) => t.selected).length).toBeLessThanOrEqual(1);
            for (const t of r.tiles) expect(t.caption).not.toMatch(TOKEN_WORDS);
          }
        }
      }
      const lastRows = pages[pages.length - 1]!.rows;
      const last = lastRows[lastRows.length - 1]!;
      if (PART_TOKENS[part].palette.length > 0) expect(last.kind).toBe('colors');
    });
  }
  it('選択肢の値は、そのまま当てても sanitizeTheme で変わらない（色以外）', () => {
    for (const part of POSTER_PARTS) {
      for (const p of pagesFor(part, { theme: noren, titleSample: 'すしず' })) {
        for (const r of p.rows) {
          if (r.kind !== 'tiles') continue;
          for (const t of r.tiles) {
            const res = applyChoice(noren, t.patch);
            for (const [path, v] of leaves(t.patch)) {
              const got = path.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown>)[k], res.theme);
              expect(got, `${part}/${r.id}/${t.id} ${path}`).toEqual(v);
            }
          }
        }
      }
    }
  });
  it('いまの値に印が付く', () => {
    const pages = pagesFor('heading', { theme: noren, titleSample: 'すしず' });
    const deco = pages[0]!.rows.find((r) => r.id === 'heading');
    expect(deco && deco.kind === 'tiles' && deco.tiles.find((t) => t.selected)?.id).toBe('heading:band');
  });
  it('本文の書体は、本文に使える書体だけ', () => {
    const row = pagesFor('body', { theme: noren, titleSample: '' })[0]!.rows[0]!;
    expect(row.kind === 'tiles' && row.tiles.length).toBe(8);
  });
  it('色の一覧には、いまの色が入っている', () => {
    expect(swatchesFor('accent', '#123456')[0]).toBe('#123456');
    expect(swatchesFor('paper', '#ffffff')).toEqual([...SWATCHES.paper]);
  });
  it('書体と色に、やさしい名前がある', () => {
    for (const v of Object.values(FONT_NAMES)) expect(Array.from(v).length).toBeLessThanOrEqual(4);
    expect(colorName('#d7263d')).toContain('あか');
    expect(colorName('#ffffff')).toBe('しろ');
    expect(colorName('#182033')).toContain('あお');
  });
});

describe('funiki: ふんいきの一覧', () => {
  it('こい紙のふんいきを見分ける', () => {
    expect(THEMES.filter(isDarkPaper).map((t) => t.id)).toEqual(['yatai']);
  });
  it('すき間を変えても、どのふんいきかは分かる', () => {
    expect(currentPresetId(THEMES, { ...noren, id: 'custom', density: 0.94 })).toBe('noren');
    expect(currentPresetId(THEMES, { ...noren, heading: 'plain' })).toBeNull();
  });
  it('ふんいきを替えても、いまのすき間を引きつぐ', () => {
    expect(withDensity(noren, 0.94).density).toBe(0.94);
    expect(withDensity(noren, 1)).toBe(noren);
  });
});
