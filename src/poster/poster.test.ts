import { describe, expect, it } from 'vitest';
import type { ContentPack } from '../contracts/content.ts';
import { BLOCK_IDS } from '../contracts/content.ts';
import { FONT_IDS, POSTER_PAD, POSTER_SIZE, makeDesign, normalizeLayout } from '../contracts/design.ts';
import type { LayoutNode } from '../contracts/design.ts';
import { LAYOUT_PRESETS } from '../presets/layouts.ts';
import { SHIROKURO, THEMES } from '../presets/themes.ts';
import { cssUrl, fontStack, FONTS, hasDistinctBold, lacksHeavy, nearestWeight } from './fonts.ts';
import { arrowGeom, bounds } from './geometry.ts';
import { blockWidths, figureScale, presentBlocks, pruneLayout, rLeaves } from './layout.ts';
import { parseRich, plainRich, startsWithOpenBracket, whoText } from './rich.ts';
import { roughPolyline, roughRect, rng, seedOf } from './rough.ts';
import { cardBleed, isDark, lineOnDark, mixHex, outlineShadows, panelInset, panelShadowColors, themeAttrs, themeVars, titleDecor } from './theme.ts';
import { GROUND_CARD, blockSides, gapFor } from './layout.ts';
import { hasGround, sanitizeTheme } from '../contracts/design.ts';
import type { ThemeTokens } from '../contracts/design.ts';
import { contrast } from '../contracts/design.ts';

const pack = {
  v: 1,
  kind: 'dummy',
  name: 't',
  participants: { A: { letter: 'A', sushi: 'まぐろ' }, B: { letter: 'B', sushi: 'えび' }, C: { letter: 'C', sushi: 'たまご' } },
  blocks: {},
} as unknown as ContentPack;

describe('rich text', () => {
  it('parses bold, italic and participants', () => {
    expect(parseRich('a**b**c')).toEqual([
      { kind: 'text', text: 'a', b: false, i: false },
      { kind: 'text', text: 'b', b: true, i: false },
      { kind: 'text', text: 'c', b: false, i: false },
    ]);
    expect(parseRich('_48_(9)')).toEqual([
      { kind: 'text', text: '48', b: false, i: true },
      { kind: 'text', text: '(9)', b: false, i: false },
    ]);
    const sp = parseRich('**{A}と{Bさん}**');
    expect(sp[0]).toEqual({ kind: 'who', key: 'A', honor: false, b: true, i: false });
    expect(sp[2]).toEqual({ kind: 'who', key: 'B', honor: true, b: true, i: false });
  });
  it('leaves unmatched markers and other braces as text', () => {
    expect(plainRich('a ** b', pack, 'letter')).toBe('a ** b');
    expect(plainRich('snake_case', pack, 'letter')).toBe('snake_case');
    expect(plainRich('{D}{A', pack, 'letter')).toBe('{D}{A');
    expect(plainRich('<b>x</b>&amp;', pack, 'letter')).toBe('<b>x</b>&amp;');
  });
  it('names participants by mode', () => {
    expect(plainRich('{A}・{Cさん}', pack, 'letter')).toBe('A・C');
    expect(plainRich('{A}・{Cさん}', pack, 'sushi')).toBe('まぐろ・たまごさん');
    expect(whoText({ ...pack, participants: {} } as unknown as ContentPack, 'B', true, 'sushi')).toBe('Bさん');
  });
  it('never throws on junk', () => {
    expect(parseRich(undefined)).toEqual([]);
    expect(parseRich(42)).toEqual([{ kind: 'text', text: '42', b: false, i: false }]);
  });
  it('detects opening brackets for hanging', () => {
    expect(startsWithOpenBracket('「あ」')).toBe(true);
    expect(startsWithOpenBracket('あ「')).toBe(false);
  });
});

describe('layout pruning', () => {
  const preset = LAYOUT_PRESETS[0];
  const all = new Set(BLOCK_IDS);
  it('keeps every block when all are present', () => {
    const t = pruneLayout(normalizeLayout(preset.layout), all);
    expect(rLeaves(t).sort()).toEqual([...BLOCK_IDS].sort());
    expect(t.dir).toBe('col');
  });
  it('drops absent blocks, collapses single-child splits and removes empty ones', () => {
    const present = new Set(BLOCK_IDS.filter((b) => b !== 'dokomade' && b !== 'kousatsu' && b !== 'genkai' && b !== 'anata'));
    const t = pruneLayout(normalizeLayout(preset.layout), present);
    expect(rLeaves(t)).not.toContain('dokomade');
    // matome（row）は chuumoku だけになり、葉として mid に直接入る
    const main = t.children[1];
    expect(main.kind).toBe('split');
    if (main.kind !== 'split') return;
    const mid = main.children[1];
    expect(mid.kind === 'split' && mid.children.map((c) => (c.kind === 'leaf' ? c.block : c.id))).toEqual(['kekka', 'chuumoku']);
    // right（kousatsu・genkai・anata）は全部無いので消える
    expect(main.children.length).toBe(2);
  });
  it('hides anata when the flag is off', () => {
    const p = { ...pack, blocks: { title: {}, anata: {}, toi: {} } } as unknown as ContentPack;
    expect([...presentBlocks(p, { anata: false, participantNames: 'letter' })].sort()).toEqual(['title', 'toi']);
    expect([...presentBlocks(p, { anata: true, participantNames: 'letter' })].sort()).toEqual(['anata', 'title', 'toi']);
  });
  it('wraps a non-col result in a root col', () => {
    const lay: LayoutNode = { id: 'r', dir: 'col', weights: [1], children: [{ id: 'x', dir: 'row', weights: [1, 1], children: [{ block: 'toi' }, { block: 'title' }] }] };
    const t = pruneLayout(lay, new Set(['toi', 'title']));
    expect(t.dir).toBe('col');
    expect(t.children[0].kind).toBe('split');
  });
  it('computes widths like flex (basis 0, grow = weight)', () => {
    const t = pruneLayout(normalizeLayout(preset.layout), all);
    const w = blockWidths(t, 'landscape', 1);
    const inner = POSTER_SIZE.landscape.w - POSTER_PAD.x * 2;
    expect(w.title).toBe(inner);
    expect(w.kekka).toBeCloseTo(2380, 6); // 素案の図の幅
    expect(w.toi).toBeCloseTo(880, 6);
    expect(w.dokomade! + w.chuumoku! + 60).toBeCloseTo(2380, 6);
  });
  it('figure scale is width-limited and capped', () => {
    expect(figureScale(2380, 2380, 1.3)).toBe(1);
    expect(figureScale(2959, 2380, 1.1)).toBe(1.1);
    expect(figureScale(1190, 2380, 1.3)).toBe(0.5);
    expect(figureScale(0, 2380, 1.3)).toBe(0);
  });
});

describe('figure geometry', () => {
  it('puts the arrow tip on the last point and shortens the line', () => {
    const g = arrowGeom([[0, 100], [0, 0]], 4, true);
    expect(g.head![0]).toEqual([0, 0]);
    const end = g.line[g.line.length - 1];
    expect(end[1]).toBeGreaterThan(0);
    expect(end[1]).toBeLessThan(16);
    // 幅は太さ × 4
    expect(Math.abs(g.head![1][0] - g.head![2][0])).toBeCloseTo(16, 6);
  });
  it('handles a duplicated last point and no-arrow lines', () => {
    const g = arrowGeom([[0, 0], [100, 0], [100, 0]], 9, true);
    expect(g.head![0]).toEqual([100, 0]);
    expect(arrowGeom([[0, 0], [10, 0]], 4, false).head).toBeNull();
    expect(arrowGeom([[0, 0]], 4, true).head).toBeNull();
  });
  it('bounds', () => {
    expect(bounds([[1, 2], [5, 9]], 1)).toEqual({ x: 0, y: 1, w: 6, h: 9 });
  });
});

describe('rough strokes', () => {
  it('are deterministic per id and differ between ids', () => {
    expect(roughRect(0, 0, 630, 420, 14, 'card-K1', 3)).toBe(roughRect(0, 0, 630, 420, 14, 'card-K1', 3));
    expect(roughRect(0, 0, 630, 420, 14, 'card-K1', 3)).not.toBe(roughRect(0, 0, 630, 420, 14, 'card-K2', 3));
    expect(roughPolyline([[0, 0], [300, 0], [300, 200]], 'rel-R1', 4)).toBe(roughPolyline([[0, 0], [300, 0], [300, 200]], 'rel-R1', 4));
    const a = rng(seedOf('x'));
    const b = rng(seedOf('x'));
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
  });
  it('stays close to the ideal outline', () => {
    const d = roughRect(10, 10, 600, 400, 20, 'k', 3);
    const nums = d.match(/-?\d+(\.\d+)?/g)!.map(Number);
    for (let i = 0; i < nums.length; i += 2) {
      expect(nums[i]).toBeGreaterThan(10 - 8);
      expect(nums[i]).toBeLessThan(610 + 8);
      expect(nums[i + 1]).toBeGreaterThan(10 - 8);
      expect(nums[i + 1]).toBeLessThan(410 + 8);
    }
  });
  it('keeps polyline end points exact (arrow tips stay on cards)', () => {
    const d = roughPolyline([[5, 5], [205, 5]], 'r', 4);
    expect(d.startsWith('M5 5')).toBe(true);
    expect(d.endsWith('205 5')).toBe(true);
  });
  it('returns empty for degenerate input', () => {
    expect(roughRect(0, 0, 0, 10, 4, 'z')).toBe('');
  });
  it('閉じた一本の線で、つなぎ目が二重にならない（結合で見つかったこと: 左上で線が重なって太く見えた）', () => {
    const d = roughRect(0, 0, 2000, 1200, 44, 'frame-g1', 5);
    expect(d.endsWith('Z')).toBe(true);
    expect(d.match(/M/g)!.length).toBe(1);
    // 始点と、最後の曲線の終点が同じ（重ね描きの点がない）
    const nums = d.match(/-?\d+(\.\d+)?/g)!.map(Number);
    const segs = (d.match(/C/g) ?? []).length;
    expect(nums.length).toBe(2 + segs * 6);
    expect(nums[nums.length - 2]).toBeCloseTo(nums[0], 1);
    expect(nums[nums.length - 1]).toBeCloseTo(nums[1], 1);
    // 終わり近くの点も、始点の近くでとぎれずにつながる（はなれすぎない）
    const ex = nums[nums.length - 8], ey = nums[nums.length - 7];
    expect(Math.hypot(ex - nums[0], ey - nums[1])).toBeLessThan(60);
    expect(roughPolyline([[0, 0]], 'z')).toBe('');
  });
});

describe('fonts', () => {
  it('maps every FontId', () => {
    for (const id of FONT_IDS) {
      expect(FONTS[id].family.length).toBeGreaterThan(0);
      expect(fontStack(id)).toContain(FONTS[id].family);
      expect(fontStack(id)).toMatch(/Yu (Gothic|Mincho)/);
      expect(cssUrl(id)).toMatch(/^https:\/\/fonts\.googleapis\.com\/css2\?family=/);
    }
  });
  it('picks the nearest available weight, heavier on ties', () => {
    expect(nearestWeight('klee', 700)).toBe(600);
    expect(nearestWeight('yusei', 900)).toBe(400);
    expect(nearestWeight('zen-kaku', 800)).toBe(900);
    expect(nearestWeight('shippori', 900)).toBe(800);
    expect(nearestWeight('noto-sans', 700)).toBe(700);
    expect(nearestWeight('biz-udp', 500)).toBe(400);
    expect(nearestWeight('kaisei-decol', 600)).toBe(700);
  });
  it('knows which fonts have a real bold', () => {
    expect(hasDistinctBold('noto-sans')).toBe(true);
    expect(hasDistinctBold('klee')).toBe(true);
    expect(hasDistinctBold('dela')).toBe(false);
    // Klee One の 600 は、本文の中では見分けにくい（細いふちで助ける）
    expect(lacksHeavy('klee')).toBe(true);
    expect(lacksHeavy('kiwi-maru')).toBe(true);
    expect(lacksHeavy('biz-udp')).toBe(false);
  });
});

describe('theme mapping', () => {
  it('produces variables and attributes for every theme', () => {
    for (const t of THEMES) {
      const v = themeVars(t, 1);
      expect(v['--paper']).toBe(t.palette.paper);
      expect(v['--t-body']).toBe('40px');
      expect(v['--l-body']).toBe('60px');
      const a = themeAttrs(t);
      expect(a['data-heading']).toBe(t.heading);
      expect(a['data-voice']).toBe(t.voice);
    }
    expect(themeVars(SHIROKURO, 0.9)['--t-body']).toBe('36px');
    // こい紙では細い線を紙に寄せるが、紙とのコントラストは 3 以上を保つ
    // 紙が濃いスタイル（名前では選ばない。一式は入れかわる）
    const darks = THEMES.filter((t) => isDark(t));
    expect(darks.length).toBeGreaterThan(0);
    for (const dark of darks) {
      const line = themeVars(dark, 1)['--line'];
      expect(line).not.toBe(dark.palette.line);
      expect(contrast(line, dark.palette.paper)).toBeGreaterThanOrEqual(3);
    }
  });
  it('dims thin lines on dark paper without dropping below contrast 3', () => {
    const paper = '#14161d';
    // 明るい線: いつもの寄せ方（62%）で、まだ十分に見える
    expect(lineOnDark('#f4f4f6', paper)).toBe(mixHex('#f4f4f6', paper, 0.62));
    // 中間の濃さの線: 62% だと 2.3 まで落ちる（線が消えかける）。3 を保てる所まで寄せ方を弱める
    expect(contrast(mixHex('#6b7499', paper, 0.62), paper)).toBeLessThan(3);
    const mid = lineOnDark('#6b7499', paper);
    expect(mid).not.toBe('#6b7499');
    expect(contrast(mid, paper)).toBeGreaterThanOrEqual(3);
    // どう寄せても 3 に届かない線は、寄せない（そのままの色）
    expect(lineOnDark('#4f5672', paper)).toBe('#4f5672');
    // 明るい紙では変えない
    expect(themeVars(SHIROKURO, 1)['--line']).toBe(SHIROKURO.palette.line);
  });
  it('mixes colours', () => {
    expect(mixHex('#ffffff', '#000000', 0.5)).toBe('#808080');
  });
  it('keeps the baseline figure at scale 1 in the plain theme', () => {
    const d = makeDesign(LAYOUT_PRESETS[0], SHIROKURO);
    const t = pruneLayout(d.layout, new Set(BLOCK_IDS));
    const w = blockWidths(t, d.orientation, SHIROKURO.density);
    const inset = panelInset(SHIROKURO, false);
    expect(inset).toEqual({ x: 0, y: 0, border: 0, bleedX: 0, bleedY: 0 });
    expect(figureScale(w.kekka!, 2380, 1.3)).toBe(1);
  });
});

// ───── 12/22: 台紙・グラデーション・題目の飾り・面の影・書体 15 種 ─────

const withPal = (t: ThemeTokens, pal: Partial<ThemeTokens['palette']>, over: Partial<ThemeTokens> = {}): ThemeTokens => sanitizeTheme({ ...t, ...over, palette: { ...t.palette, ...pal } }, t);

describe('sanitizeTheme の新しい値（描く側が頼るところ）', () => {
  it('古いデータ（ground・titleStyle・panelShadow が無い）は、今までと同じ見た目の値になる', () => {
    // 台紙・グラデーション・題目の飾り・面の影を使っていないスタイルだけが、古いデータと同じ形になる
    const plainOnes = THEMES.filter((t) => !hasGround(t) && t.palette.ground2 === t.palette.paper && t.titleStyle === 'plain' && t.panelShadow === 'none' && t.background.kind !== 'gradient');
    expect(plainOnes.length).toBeGreaterThan(0);
    for (const t of plainOnes) {
      const old = JSON.parse(JSON.stringify(t));
      delete old.palette.ground;
      delete old.palette.ground2;
      delete old.titleStyle;
      delete old.panelShadow;
      const s2 = sanitizeTheme(old, SHIROKURO);
      expect(s2).toEqual(t);
      expect(hasGround(s2)).toBe(false);
      expect(themeAttrs(s2)['data-ground']).toBe('0');
      expect(themeAttrs(s2)['data-title-style']).toBe('plain');
    }
  });
  it('今あるスタイルは sanitizeTheme で変わらない', () => {
    for (const t of THEMES) expect(sanitizeTheme(t, SHIROKURO)).toEqual(t);
  });
  it('読めない台紙（台紙の上の文字が読めない・紙と見分けがつかない）は、台紙なしにもどる', () => {
    // 台紙の上の文字（紙の色・文字の色のどちらでも）が 4.5 に届かない灰色
    expect(withPal(SHIROKURO, { paper: '#fbfaf5', ink: '#3a3a3a', ground: '#7a7a7a' }).palette.ground).toBe('#fbfaf5');
    expect(withPal(SHIROKURO, { ground: '#fefefe' }).palette.ground).toBe('#ffffff');
    expect(withPal(SHIROKURO, { ground: '#1f46e0' }).palette.ground).toBe('#1f46e0');
  });
  it('読めないグラデーションの行き先は、出発の色にもどる', () => {
    // 台紙なし: 本文がじかにのるので、文字とのコントラスト 7
    expect(withPal(SHIROKURO, { ground2: '#777777' }, { background: { kind: 'gradient', strength: 1 } }).palette.ground2).toBe('#ffffff');
    expect(withPal(SHIROKURO, { ground2: '#dff5ea' }).palette.ground2).toBe('#dff5ea');
    // 台紙あり: 台紙の上の文字と 4.5
    const g = withPal(SHIROKURO, { ground: '#12172b', ground2: '#f0f0f0' });
    expect(g.palette.ground2).toBe('#12172b');
  });
});

describe('台紙ありのカードの寸法', () => {
  const d = makeDesign(LAYOUT_PRESETS[0], SHIROKURO);
  const tree = pruneLayout(d.layout, new Set(BLOCK_IDS));
  const cobalt = withPal(SHIROKURO, { ground: '#1f46e0' });
  it('panelInset: 台紙ありなら、open・line でも box・fill と同じ考えの余白（枠の太さも数える）', () => {
    for (const panel of ['open', 'line', 'box', 'fill'] as const) {
      const t = { ...cobalt, panel };
      const i = panelInset(t, false);
      expect(i.x + i.border).toBe(GROUND_CARD.padX);
      expect(i.y + i.border).toBe(GROUND_CARD.padY);
    }
    // 台紙なしは今までどおり
    expect(panelInset(SHIROKURO, false)).toEqual({ x: 0, y: 0, border: 0, bleedX: 0, bleedY: 0 });
    expect(panelInset({ ...SHIROKURO, panel: 'box' }, false)).toEqual({ x: 26, y: 22, border: 3, bleedX: 14, bleedY: 14 });
  });
  it('縦のすき間だけ広がる（横は今までどおり: 編集の側と同じ幅）', () => {
    const root = tree;
    expect(gapFor(root, true, false, 1, true)).toBe(GROUND_CARD.gutter + 2 * GROUND_CARD.padY);
    expect(gapFor(root, true, false, 1, false)).toBe(32);
    const row = root.children.find((c) => c.kind === 'split' && c.dir === 'row')!;
    if (row.kind === 'split') expect(gapFor(row, false, true, 1, true)).toBe(gapFor(row, false, true, 1, false));
  });
  it('となりのカードとのあいだに見える台紙は、縦も横も gutter（24px 以上）', () => {
    const sides = blockSides(tree, 1, true);
    const toi = cardBleed(cobalt, sides.toi);
    const kekka = cardBleed(cobalt, sides.kekka);
    const houhou = cardBleed(cobalt, sides.houhou);
    // 横: 問い（左の列）と結果（まんなかの列）のあいだ（すき間 67）
    expect(67 - toi.r - kekka.l).toBeCloseTo(GROUND_CARD.gutter, 5);
    // 縦: 問いと方法のあいだ
    expect(gapFor(tree, false, false, 1, true) - toi.b - houhou.t).toBeCloseTo(GROUND_CARD.gutter, 5);
    expect(GROUND_CARD.gutter).toBeGreaterThanOrEqual(24);
  });
  it('紙のふちの側でよけいに張り出し、文字の幅は台紙なしと同じ（ただし文字は紙のふちから 70px より内側）', () => {
    const sides = blockSides(tree, 1, true);
    for (const id of ['toi', 'houhou', 'kousatsu', 'genkai', 'anata', 'refs', 'shaji'] as const) {
      const b = cardBleed(cobalt, sides[id]);
      const inset = panelInset(cobalt, false);
      // 文字の幅 = ブロックの幅 + 左右の張り出し − 左右の余白
      expect(b.l + b.r - 2 * (inset.x + inset.border), id).toBeCloseTo(0, 5);
      const s = sides[id]!;
      // 紙のふち側で、文字の位置（POSTER_PAD − 張り出し + 余白）が 70px より内側
      if (s.l == null) expect(POSTER_PAD.x - b.l + GROUND_CARD.padX).toBeGreaterThanOrEqual(70);
      if (s.r == null) expect(POSTER_PAD.x - b.r + GROUND_CARD.padX).toBeGreaterThanOrEqual(70);
    }
  });
});

describe('題目の飾りの色（読めない組み合わせでは飾らない・別の色をさがす）', () => {
  const base = withPal(SHIROKURO, { paper: '#ffffff', ink: '#1a1a1a', accent: '#e03131', mark: '#ffe066', soft: '#fff9db' });
  it('明るい紙のマーカーは mark（文字とのコントラスト 3 以上）', () => {
    const d2 = titleDecor({ ...base, titleStyle: 'marker' });
    expect(d2.style).toBe('marker');
    expect(d2.vars['--title-mark']).toBe('#ffe066');
    expect(contrast(d2.vars['--title-mark']!, '#1a1a1a')).toBeGreaterThanOrEqual(3);
  });
  it('どの地でも、選ばれた色は文字と見分けがつく', () => {
    const grounds: ThemeTokens[] = [
      base,
      withPal(SHIROKURO, { paper: '#182033', ink: '#f7f0df', accent: '#ffb347', mark: '#2c3a5c', soft: '#222c45', line: '#f7f0df' }),
      withPal(SHIROKURO, { ground: '#12172b', paper: '#fbfaf5', ink: '#171a2b', accent: '#e64980', mark: '#ffe3ec', soft: '#f1efe6' }),
      { ...base, titleBand: 'filled' as const, palette: { ...base.palette, accent: '#1f46e0' } },
    ];
    for (const g of grounds) {
      for (const st of ['marker', 'shadow', 'outline'] as const) {
        const d2 = titleDecor({ ...g, titleStyle: st });
        const v = d2.vars;
        if (d2.style === 'marker') expect(contrast(v['--title-mark']!, themeVars({ ...g, titleStyle: st }, 1)['--title-fg']!)).toBeGreaterThanOrEqual(3);
        if (d2.style === 'shadow') expect(contrast(v['--title-shadow']!, themeVars({ ...g, titleStyle: st }, 1)['--title-fg']!)).toBeGreaterThanOrEqual(1.6);
        if (d2.style === 'outline') expect(contrast(v['--title-fill']!, v['--title-stroke']!)).toBeGreaterThanOrEqual(7);
      }
    }
  });
  it('ふくろ文字の影は、ふちの輪 16 + ずらした輪 16（ぼかさない）', () => {
    const sh = outlineShadows('#000000', '#ff0000');
    expect(sh.split(', #').length).toBe(1);
    expect(sh.match(/ 0 #000000/g)!.length).toBe(16);
    expect(sh.match(/ 0 #ff0000/g)!.length).toBe(16);
  });
  it('面の影の色は、地（台紙）の上で見える', () => {
    const yoru = withPal(SHIROKURO, { ground: '#12172b', paper: '#fbfaf5', ink: '#171a2b', accent: '#e64980' });
    const c = panelShadowColors(yoru);
    expect(contrast(c.hard, '#12172b')).toBeGreaterThanOrEqual(2);
    const gb = withPal(SHIROKURO, { ground: '#0f380f', paper: '#e0f8cf', ink: '#0f380f', accent: '#306230', mark: '#c4e8a8', soft: '#d2efba', line: '#0f380f' });
    expect(contrast(panelShadowColors(gb).hard, '#0f380f')).toBeGreaterThanOrEqual(2);
  });
  it('グラデーションは CSS 変数で（台紙なしなら紙から）', () => {
    const t = withPal(SHIROKURO, { ground2: '#dff5ea' }, { background: { kind: 'gradient', strength: 1 } });
    expect(themeVars(t, 1)['--ground-fill']).toBe('linear-gradient(160deg, #ffffff, #dff5ea)');
    expect(themeVars(SHIROKURO, 1)['--ground-fill']).toBeUndefined();
  });
});

describe('書体 15 種', () => {
  it('css2 で確かめた太さだけを書いている（2026-12-22）', () => {
    expect(FONTS['line-seed'].weights).toEqual([100, 400, 700, 800]);
    expect(FONTS['ibm-plex'].weights).toEqual([100, 200, 300, 400, 500, 600, 700]);
    expect(FONTS['noto-serif'].weights).toEqual([200, 300, 400, 500, 600, 700, 800, 900]);
    expect(FONTS['kaisei-tokumin'].weights).toEqual([400, 500, 700, 800]);
    expect(FONTS['kiwi-maru'].weights).toEqual([300, 400, 500]);
    for (const id of ['zen-antique', 'shippori-antique', 'yuji-syuku', 'hachi-maru', 'potta', 'rocknroll', 'reggae', 'wdxl', 'dotgothic', 'rampart'] as const) {
      expect(FONTS[id].weights, id).toEqual([400]);
      // 太さが 1 つの書体は、css2 の URL に太さを書かない（書くと読めない）
      expect(cssUrl(id)).not.toContain('wght');
    }
    expect(cssUrl('line-seed')).toBe('https://fonts.googleapis.com/css2?family=LINE+Seed+JP:wght@100;400;700;800&display=swap');
    expect(fontStack('noto-serif')).toMatch(/Yu Mincho/);
  });
});

