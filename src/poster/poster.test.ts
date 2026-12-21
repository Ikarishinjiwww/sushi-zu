import { describe, expect, it } from 'vitest';
import type { ContentPack } from '../contracts/content.ts';
import { BLOCK_IDS } from '../contracts/content.ts';
import { FONT_IDS, POSTER_PAD, POSTER_SIZE, makeDesign, normalizeLayout } from '../contracts/design.ts';
import type { LayoutNode } from '../contracts/design.ts';
import { LAYOUT_PRESETS } from '../presets/layouts.ts';
import { SHIROKURO, THEMES } from '../presets/themes.ts';
import { cssUrl, fontStack, FONTS, hasDistinctBold, nearestWeight } from './fonts.ts';
import { arrowGeom, bounds } from './geometry.ts';
import { blockWidths, figureScale, presentBlocks, pruneLayout, rLeaves } from './layout.ts';
import { parseRich, plainRich, startsWithOpenBracket, whoText } from './rich.ts';
import { roughPolyline, roughRect, rng, seedOf } from './rough.ts';
import { mixHex, panelInset, themeAttrs, themeVars } from './theme.ts';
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
    const dark = THEMES.find((t) => t.id === 'yatai')!;
    const line = themeVars(dark, 1)['--line'];
    expect(line).not.toBe(dark.palette.line);
    expect(contrast(line, dark.palette.paper)).toBeGreaterThanOrEqual(3);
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
