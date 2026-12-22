import { describe, expect, it } from 'vitest';
import { BODY_FONT_IDS, FONT_IDS, contrast, hasGround, sanitizeTheme } from '../../contracts/design.ts';
import { POSTER_PARTS, PART_TOKENS } from '../../contracts/poster.ts';
import { SWATCHES, THEMES } from '../../presets/themes.ts';
import { applyChoice, deepMerge, leaves, plusName, readableInk, sameTokens } from './draft.ts';
import { FONTS } from '../../poster/index.ts';
import { FONT_NAMES, colorName, gradientTarget, groundChoices, pagesFor, readableFor, swatchesFor } from './rows.tsx';
import { currentPresetId, isDarkPaper, withDensity } from '../panels/funiki/look.ts';

const white = THEMES[0]!;
// スタイルの一式は入れかわることがあるので、名前ではなく「2 つ目のスタイル」として使う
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
    // 濃い紙には、文字の色の候補から、コントラスト 7 以上のものを選ぶ（候補はスタイルの一式で変わるので、値は決め打ちしない）
    const dark = readableInk('#182033', '#000000')!;
    expect(SWATCHES.ink).toContain(dark);
    expect(contrast('#182033', dark)).toBeGreaterThanOrEqual(7);
    const light = readableInk('#ffffff', '#17233f')!;
    expect(SWATCHES.ink).toContain(light);
    expect(contrast('#ffffff', light)).toBeGreaterThanOrEqual(7);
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
          // 書体の段の見出しは書体そのものの名前（「LINE Seed JP」など。決定7）なので、値の名前の確かめから外す
          if (r.kind === 'tiles' && !r.id.endsWith('-font')) {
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
          const tiles = r.kind === 'tiles' ? r.tiles : r.kind === 'fonts' ? r.groups.flatMap((g) => g.fonts) : [];
          for (const t of tiles) {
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
    expect(deco && deco.kind === 'tiles' && deco.tiles.find((t) => t.selected)?.id).toBe(`heading:${noren.heading}`);
  });
  it('本文の書体は、本文に使える書体だけ（組に分けても数は同じ）', () => {
    const row = pagesFor('body', { theme: noren, titleSample: '' })[0]!.rows[0]!;
    expect(row.kind).toBe('fonts');
    if (row.kind !== 'fonts') return;
    expect(row.groups.flatMap((g) => g.fonts).length).toBe(BODY_FONT_IDS.length);
    for (const g of row.groups) expect(g.fonts.length).toBeGreaterThan(0);
  });
  it('タイトルの書体は 5 つの組（ゴシック／丸ゴシック／明朝／手書き／デザイン）に、どの書体も 1 回ずつ', () => {
    const row = pagesFor('title', { theme: noren, titleSample: 'すしず' })[0]!.rows[0]!;
    expect(row.kind).toBe('fonts');
    if (row.kind !== 'fonts') return;
    expect(row.groups.map((g) => g.label)).toEqual(['ゴシック', '丸ゴシック', '明朝', '手書き', 'デザイン']);
    const all = row.groups.flatMap((g) => g.fonts.map((t) => t.id));
    expect(new Set(all).size).toBe(all.length);
    expect(all.length).toBe(FONT_IDS.length);
    expect(row.groups.flatMap((g) => g.fonts).filter((t) => t.selected).length).toBe(1);
    expect(row.current).toBe(noren.fonts.title);
  });
  it('色の一覧には、いまの色が入っている', () => {
    expect(swatchesFor('accent', '#123456')[0]).toBe('#123456');
    // 一覧にある色なら、足さずに、その場所のまま
    expect(swatchesFor('paper', '#FFFFFF')[0]).toBe('#ffffff');
  });
  it('色の一覧は、ほとんど同じに見える色を 1 つだけ出す（今の色は必ず残る）', () => {
    // 紙の色: 黒に近い 2 つ（#14161d と #101936）だけが 1 つになり、ほかは順番も数もそのまま
    expect(swatchesFor('paper', '#ffffff')).toEqual(SWATCHES.paper.filter((c) => c !== '#101936'));
    // 隠れる側の色を使っているときは、そちらが残って、もう片方が隠れる
    expect(swatchesFor('paper', '#101936')).toEqual(SWATCHES.paper.filter((c) => c !== '#14161d'));
    for (const role of ['paper', 'ink', 'accent', 'mark'] as const) {
      for (const cur of SWATCHES[role]) {
        const list = swatchesFor(role, cur);
        expect(list.filter((c) => c === cur), `${role} ${cur}`).toHaveLength(1);
        expect(new Set(list).size).toBe(list.length);
        for (const c of list) expect(SWATCHES[role] as readonly string[]).toContain(c);
      }
    }
  });
  it('書体は書体そのものの名前、色はふつうの色の名前', () => {
    for (const id of FONT_IDS) expect(FONT_NAMES[id]).toBe(FONTS[id].family);
    expect(colorName('#d7263d')).toContain('赤');
    expect(colorName('#ffffff')).toBe('白');
    expect(colorName('#182033')).toContain('青');
  });
});

describe('funiki: ふんいきの一覧', () => {
  it('こい紙のふんいきを見分ける', () => {
    // 紙が濃いもの・台紙が濃いか色が強いものだけ。白い紙で台紙なしのものは入らない
    for (const t of THEMES) {
      const darkPaper = contrast(t.palette.paper, '#ffffff') > contrast(t.palette.paper, '#000000');
      if (darkPaper) expect(isDarkPaper(t), t.id).toBe(true);
      if (!darkPaper && !hasGround(t)) expect(isDarkPaper(t), t.id).toBe(false);
    }
    expect(THEMES.some(isDarkPaper)).toBe(true);
  });
  it('すき間を変えても、どのふんいきかは分かる', () => {
    expect(currentPresetId(THEMES, { ...noren, id: 'custom', density: 0.94 })).toBe(noren.id);
    expect(currentPresetId(THEMES, { ...noren, heading: noren.heading === 'plain' ? 'band' : 'plain' })).toBeNull();
  });
  it('ふんいきを替えても、いまのすき間を引きつぐ', () => {
    expect(withDensity(noren, 0.94).density).toBe(0.94);
    expect(withDensity(noren, 1)).toBe(noren);
  });
});

describe('parts: 12/22 に足した選択肢（台紙・グラデーション・題目の飾り・面の影・見出しの bar）', () => {
  it('どの書体にも、画面に出す名前がある', () => {
    for (const id of FONT_IDS) expect(FONT_NAMES[id], id).toBeTruthy();
  });
  it('台紙の候補は、どのスタイルからでも sanitizeTheme を通って台紙のまま残る（読める）', () => {
    for (const t of THEMES) {
      const list = groundChoices(t);
      expect(list[0]!.id).toBe('none');
      expect(list.length, t.id).toBeGreaterThanOrEqual(3);
      for (const g of list) {
        const r = applyChoice(t, { palette: { ground: g.ground } });
        expect(r.theme.palette.ground.toLowerCase(), `${t.id}/${g.id}`).toBe(g.ground.toLowerCase());
        expect(r.corrected).toBe(false);
        expect(hasGround(r.theme)).toBe(g.id !== 'none');
        expect(readableFor('ground', g.ground, t)).toBe(true);
      }
    }
  });
  it('グラデーションの行き先は、読める色だけ（台紙を選んだあとも）', () => {
    const withGrounds = THEMES.flatMap((t) => [t, ...groundChoices(t).map((g) => applyChoice(t, { palette: { ground: g.ground } }).theme)]);
    for (const t of withGrounds) {
      const g2 = gradientTarget(t);
      expect(g2, t.id).not.toBeNull();
      const r = applyChoice(t, { background: { kind: 'gradient', strength: 1 }, palette: { ground2: g2! } });
      expect(r.theme.palette.ground2).toBe(g2);
      expect(r.theme.background.kind).toBe('gradient');
    }
  });
  it('台紙なしで紙の色を変えても、もとの紙の色が台紙として残らない', () => {
    const r = applyChoice(noren, { palette: { paper: '#ffffff' } });
    expect(r.theme.palette.paper).toBe('#ffffff');
    expect(hasGround(r.theme)).toBe(false);
    expect(r.theme.palette.ground2).toBe('#ffffff');
  });
  it('台紙ありで紙の色を変えても、台紙はそのまま', () => {
    const withGround = applyChoice(white, { palette: { ground: '#1f46e0' } }).theme;
    const r = applyChoice(withGround, { palette: { paper: '#fbfaf5' } });
    expect(r.theme.palette.ground).toBe('#1f46e0');
  });
  it('新しい選択肢が、それぞれの部分に出る', () => {
    const ids = (part: Parameters<typeof pagesFor>[0]) => pagesFor(part, { theme: noren, titleSample: 'すしず' }).flatMap((p) => p.rows.flatMap((r) => (r.kind === 'tiles' ? r.tiles.map((t) => t.id) : r.kind === 'fonts' ? r.groups.flatMap((g) => g.fonts.map((t) => t.id)) : [r.id])));
    expect(ids('title')).toEqual(expect.arrayContaining(['title-style:plain', 'title-style:marker', 'title-style:shadow', 'title-style:outline']));
    expect(ids('heading')).toContain('heading:bar');
    expect(ids('panel')).toEqual(expect.arrayContaining(['panel-shadow:none', 'panel-shadow:hard', 'panel-shadow:soft']));
    expect(ids('paper')).toEqual(expect.arrayContaining(['ground:none', 'ground:accent', 'pattern:gradient']));
  });
  it('色の濃い台紙・強い台紙のスタイルには、インクの注意が出る', () => {
    expect(isDarkPaper(applyChoice(white, { palette: { ground: '#1f46e0' } }).theme)).toBe(true);
    expect(isDarkPaper(applyChoice(white, { palette: { ground: '#12172b' } }).theme)).toBe(true);
    expect(isDarkPaper(applyChoice(white, { palette: { ground: '#fff1d6' } }).theme)).toBe(false);
  });
});

