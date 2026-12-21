import { describe, expect, it } from 'vitest';
import { BLOCK_IDS } from './content.ts';
import { contrast, layoutLeaves, makeDesign, normalizeDesign, normalizeLayout, sanitizeTheme } from './design.ts';
import { LAYOUT_PRESETS } from '../presets/layouts.ts';
import { SHIROKURO, THEMES } from '../presets/themes.ts';

describe('themes', () => {
  it('are unchanged by sanitizeTheme and readable', () => {
    for (const t of THEMES) {
      expect(sanitizeTheme(t, SHIROKURO), t.id).toEqual(t);
      expect(contrast(t.palette.paper, t.palette.ink), t.id).toBeGreaterThanOrEqual(7);
      expect(contrast(t.palette.soft, t.palette.ink), t.id).toBeGreaterThanOrEqual(7);
      expect(contrast(t.palette.mark, t.palette.ink), t.id).toBeGreaterThanOrEqual(7);
      expect(contrast(t.palette.paper, t.palette.accent), t.id).toBeGreaterThanOrEqual(3);
    }
  });
  it('sanitizeTheme repairs garbage', () => {
    const t = sanitizeTheme({ palette: { paper: '#777777', ink: '#888888', accent: 'red' }, fonts: { body: 'dela' }, shape: { radius: 999 }, density: 'x' }, SHIROKURO);
    expect(t.palette.paper).toBe('#ffffff');
    expect(t.fonts.body).toBe('noto-sans');
    expect(t.shape.radius).toBe(40);
    expect(t.density).toBe(1);
  });
});

describe('layouts', () => {
  it('presets contain every block exactly once and survive normalize', () => {
    for (const p of LAYOUT_PRESETS) {
      const n = normalizeLayout(p.layout);
      expect(n, p.id).toEqual(p.layout);
      expect([...layoutLeaves(n)].sort(), p.id).toEqual([...BLOCK_IDS].sort());
    }
  });
  it('normalizeLayout repairs garbage, strings and database-shaped arrays', () => {
    const fb = LAYOUT_PRESETS[0].layout;
    expect(layoutLeaves(normalizeLayout('not json', fb)).length).toBe(BLOCK_IDS.length);
    expect(layoutLeaves(normalizeLayout(null)).length).toBe(BLOCK_IDS.length);
    const viaString = normalizeLayout(JSON.stringify(fb));
    expect(viaString).toEqual(fb);
    const dbShaped = { id: 'root', dir: 'col', children: { 0: { block: 'title' }, 1: { block: 'title' }, 2: { block: 'nope' }, 3: { id: 'r', dir: 'row', children: [{ block: 'toi' }], weights: [3] } }, weights: { 0: 1 } };
    const n = normalizeLayout(dbShaped);
    const leaves = layoutLeaves(n);
    expect(new Set(leaves).size).toBe(leaves.length);
    expect([...leaves].sort()).toEqual([...BLOCK_IDS].sort());
  });
  it('normalizeDesign never throws and fills gaps', () => {
    const base = makeDesign(LAYOUT_PRESETS[0], SHIROKURO);
    for (const bad of [null, 1, 'x', {}, { layout: 5, theme: [], stickers: { a: { assetId: 'q', x: 'no' } }, type: { scale: 9 } }]) {
      const d = normalizeDesign(bad, base);
      expect(layoutLeaves(d.layout).length).toBe(BLOCK_IDS.length);
      expect(d.type.scale).toBeLessThanOrEqual(1.15);
    }
    expect(normalizeDesign(JSON.parse(JSON.stringify(base)), base)).toEqual(base);
  });
});
