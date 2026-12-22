import { describe, expect, it } from 'vitest';
import { BLOCK_IDS } from '../contracts/content.ts';
import type { BlockId } from '../contracts/content.ts';
import { isLeaf, normalizeLayout } from '../contracts/design.ts';
import type { LayoutNode, LayoutSplit } from '../contracts/design.ts';
import { blockWidths, pruneLayout } from '../poster/layout.ts';
import { LAYOUT_PRESETS } from '../presets/layouts.ts';
import {
  fitWeights,
  fitsMin,
  geometry,
  hasEveryBlockOnce,
  minWidth,
  moveBlock,
  moveDivider,
  previewRects,
  setWeights,
  shapeKey,
  validDrops,
  viewTree,
} from './tree.ts';
import type { TreeEnv } from './tree.ts';

const YOKO = normalizeLayout(LAYOUT_PRESETS[0].layout);
const TATE = normalizeLayout(LAYOUT_PRESETS[1].layout);
const ENV_Y: TreeEnv = { orientation: 'landscape', density: 1 };
const ENV_T: TreeEnv = { orientation: 'portrait', density: 1 };

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function leaves(n: LayoutNode): BlockId[] {
  return isLeaf(n) ? [n.block] : n.children.flatMap(leaves);
}

function splitIds(n: LayoutNode): string[] {
  return isLeaf(n) ? [] : [n.id, ...n.children.flatMap(splitIds)];
}

function findSplit(n: LayoutNode, id: string): LayoutSplit | null {
  if (isLeaf(n)) return null;
  if (n.id === id) return n;
  for (const c of n.children) {
    const f = findSplit(c, id);
    if (f) return f;
  }
  return null;
}

function rowSplits(tree: LayoutNode, present: Set<BlockId>): { id: string; n: number }[] {
  const out: { id: string; n: number }[] = [];
  const walk = (v: ReturnType<typeof viewTree> | { kind: 'leaf' }) => {
    if (v.kind === 'leaf') return;
    const s = v as ReturnType<typeof viewTree>;
    if (s.dir === 'row' && s.node) out.push({ id: s.node.id, n: s.children.length });
    s.children.forEach((c) => walk(c as never));
  };
  walk(viewTree(tree, present));
  return out;
}

describe('geometry', () => {
  it('matches the poster’s own width formula for presets and random trees', () => {
    const r = rng(7);
    for (const [tree, env] of [
      [YOKO, ENV_Y],
      [TATE, ENV_T],
    ] as const) {
      for (let i = 0; i < 60; i += 1) {
        const present = new Set(BLOCK_IDS.filter(() => r() > 0.15));
        const density = 0.9 + r() * 0.2;
        const g = geometry(tree, { ...env, density, present });
        const ref = blockWidths(pruneLayout(tree, present), env.orientation, density);
        for (const b of present) expect(g.blocks[b]).toBeCloseTo(ref[b] as number, 6);
        expect(Object.keys(g.blocks).length).toBe(present.size);
      }
    }
  });

  it('presets satisfy every minimum width', () => {
    expect(fitsMin(YOKO, ENV_Y)).toBe(true);
    expect(fitsMin(TATE, ENV_T)).toBe(true);
    expect(minWidth(YOKO)).toBeLessThanOrEqual(4274);
  });

  it('図の幅の下限は、内容包の図の大きさで決まる（内容包が無ければ決め打ちのまま）', () => {
    const col: LayoutNode = { id: 'r', dir: 'col', weights: [1, 1], children: [{ block: 'toi' }, { block: 'kekka' }] };
    const pack = { blocks: { kekka: { size: { w: 1600 } } } };
    // 1600 × 0.95 = 1520
    expect(minWidth(col, { orientation: 'portrait', density: 1, pack })).toBe(1520);
    expect(minWidth(col, { orientation: 'portrait', density: 1, pack: null })).toBe(2261);
    // 大きさが読めない内容包も、決め打ちのまま
    expect(minWidth(col, { orientation: 'portrait', density: 1, pack: { blocks: {} } })).toBe(2261);
  });

  it('minWidth: row = sum + gaps, col = max', () => {
    const row: LayoutNode = { id: 'r', dir: 'col', weights: [1], children: [{ id: 'x', dir: 'row', weights: [1, 1], children: [{ block: 'toi' }, { block: 'houhou' }] }] };
    // 根の直下の row のすき間は colX = 67。ほかのブロックは木に無いので数えない
    expect(minWidth(row)).toBe(720 + 720 + 67);
    const col: LayoutNode = { id: 'r', dir: 'col', weights: [1, 1], children: [{ block: 'toi' }, { block: 'kekka' }] };
    expect(minWidth(col)).toBe(2261);
    // 描かれないブロックは数えない
    expect(minWidth(row, { present: new Set<BlockId>(['toi']) })).toBe(720);
  });
});

describe('moveBlock', () => {
  it('moves a block into another column (top edge of a block in a col)', () => {
    const t = moveBlock(YOKO, 'toi', { block: 'kousatsu' }, 'top', ENV_Y)!;
    expect(t).not.toBeNull();
    const right = findSplit(t, 'right')!;
    expect(leaves(right)).toEqual(['toi', 'kousatsu', 'genkai', 'anata']);
    // left は houhou だけになり、つぶれる
    expect(findSplit(t, 'left')).toBeNull();
    expect(hasEveryBlockOnce(t)).toBe(true);
    expect(normalizeLayout(t)).toEqual(t);
    expect(fitsMin(t, ENV_Y)).toBe(true);
  });

  it('left/right of a block in a column makes a row and keeps the moved block’s width when it can', () => {
    const t = moveBlock(YOKO, 'shaji', { block: 'kekka' }, 'right', ENV_Y, { shaji: 760 })!;
    expect(hasEveryBlockOnce(t)).toBe(true);
    // 入る場合は、動かすブロックの幅を保つ: shaji を toi の右へ（left 列 880 の中には入らない）→ refs の右
    const t2 = moveBlock(YOKO, 'toi', { block: 'refs' }, 'right', ENV_Y, { toi: 880 })!;
    expect(Math.abs(geometry(t2, ENV_Y).blocks.toi! - 880)).toBeLessThan(4);
    expect(fitsMin(t2, ENV_Y)).toBe(true);
    // kekka (2261) + shaji (480) + 60 は mid (2380) に入らない → 下限を割るので validDrops には出ない
    expect(fitsMin(t, ENV_Y)).toBe(false);
    expect(validDrops(YOKO, 'shaji', null, ENV_Y).some((d) => d.key === 'block:kekka:right')).toBe(false);
  });

  it('top/bottom of a block in a row makes a column in place', () => {
    const t = moveBlock(YOKO, 'shaji', { block: 'dokomade' }, 'bottom', ENV_Y)!;
    const matome = findSplit(t, 'matome')!;
    expect(matome.dir).toBe('row');
    const col = matome.children[0] as LayoutSplit;
    expect(isLeaf(col)).toBe(false);
    expect(col.dir).toBe('col');
    expect(leaves(col)).toEqual(['dokomade', 'shaji']);
    // foot は refs だけになってつぶれる
    expect(findSplit(t, 'foot')).toBeNull();
    expect(normalizeLayout(t)).toEqual(t);
  });

  it('sheet edges: top and bottom go to the root column', () => {
    const top = moveBlock(YOKO, 'refs', 'sheet', 'top', ENV_Y) as LayoutSplit;
    expect(isLeaf(top.children[0]) && (top.children[0] as { block: BlockId }).block).toBe('refs');
    const bottom = moveBlock(YOKO, 'title', 'sheet', 'bottom', ENV_Y) as LayoutSplit;
    const last = bottom.children[bottom.children.length - 1];
    expect(isLeaf(last) && last.block).toBe('title');
  });

  it('sheet left/right wraps everything in a row (refused when the title cannot fit beside it)', () => {
    const t = moveBlock(YOKO, 'shaji', 'sheet', 'left', ENV_Y)!;
    expect(hasEveryBlockOnce(t)).toBe(true);
    expect(normalizeLayout(t)).toEqual(t);
    // title (2300) + kekka 列 … 紙の横にもう 1 列は入らない
    const drops = validDrops(YOKO, 'shaji', null, ENV_Y).map((d) => d.key);
    expect(drops).not.toContain('sheet:left');
    expect(drops).toContain('sheet:top');
  });

  it('a split as target: left of the right column inserts a new column into the main row', () => {
    const t = moveBlock(YOKO, 'shaji', { split: 'right' }, 'left', ENV_Y)!;
    const main = findSplit(t, 'main')!;
    expect(main.children.length).toBe(4);
    expect(isLeaf(main.children[2]) && (main.children[2] as { block: BlockId }).block).toBe('shaji');
  });

  it('dropping on the edge of a split that already runs that way keeps its id', () => {
    const t = moveBlock(YOKO, 'toi', { split: 'right' }, 'top', ENV_Y)!;
    expect(leaves(findSplit(t, 'right')!)).toEqual(['toi', 'kousatsu', 'genkai', 'anata']);
    // 同じ形になる 2 つの置き方は、同じ木になる
    expect(t).toEqual(moveBlock(YOKO, 'toi', { block: 'kousatsu' }, 'top', ENV_Y));
    const r = moveBlock(YOKO, 'toi', { split: 'matome' }, 'right', ENV_Y)!;
    expect(findSplit(r, 'matome')).not.toBeNull();
  });

  it('refuses positions that would break minimum widths', () => {
    const keys = validDrops(YOKO, 'kekka', null, ENV_Y).map((d) => d.key);
    expect(keys).not.toContain('block:toi:right');
    expect(keys).not.toContain('block:toi:left');
    expect(keys).not.toContain('split:left:right');
    // toi は matome の row（dokomade 860 + chuumoku 1040）の中には入らない
    const k2 = validDrops(YOKO, 'toi', null, ENV_Y).map((d) => d.key);
    expect(k2).not.toContain('block:dokomade:right');
    expect(k2).not.toContain('block:chuumoku:left');
    expect(k2).toContain('block:kousatsu:top');
  });

  it('never offers a no-op', () => {
    for (const [tree, env] of [
      [YOKO, ENV_Y],
      [TATE, ENV_T],
    ] as const) {
      const s0 = shapeKey(tree);
      for (const b of BLOCK_IDS) {
        for (const d of validDrops(tree, b, null, env)) expect(shapeKey(d.tree)).not.toBe(s0);
      }
    }
  });

  it('is deterministic and does not mutate its input', () => {
    const before = JSON.stringify(YOKO);
    const a = moveBlock(YOKO, 'toi', { block: 'kekka' }, 'left', ENV_Y);
    const b = moveBlock(YOKO, 'toi', { block: 'kekka' }, 'left', ENV_Y);
    expect(JSON.stringify(YOKO)).toBe(before);
    expect(a).toEqual(b);
  });

  it('returns null for itself or a missing target', () => {
    expect(moveBlock(YOKO, 'toi', { block: 'toi' }, 'left', ENV_Y)).toBeNull();
    expect(moveBlock(YOKO, 'toi', { split: 'nope' }, 'left', ENV_Y)).toBeNull();
  });
});

describe('moveDivider / setWeights / fitWeights', () => {
  it('moves only the two neighbours and stops at their minimum widths', () => {
    const g0 = geometry(YOKO, ENV_Y);
    const r = moveDivider(YOKO, 'main', 0, -5000, ENV_Y)!;
    expect(r.atLimit).toBe(true);
    const g = geometry(r.tree, ENV_Y);
    expect(g.splits.left ?? g.blocks.toi).toBeCloseTo(720.5, 1);
    expect(g.blocks.toi).toBeGreaterThanOrEqual(720);
    expect(g.splits.right).toBeCloseTo(g0.splits.right, 6);
    expect(g.splits.mid).toBeCloseTo(g0.splits.mid + (g0.splits.left - 720.5), 1);
    expect(fitsMin(r.tree, ENV_Y)).toBe(true);
    // 逆へ: mid は kekka (2261) の下限で止まる
    const r2 = moveDivider(YOKO, 'main', 0, 5000, ENV_Y)!;
    expect(geometry(r2.tree, ENV_Y).splits.mid).toBeCloseTo(2261.5, 1);
    expect(r2.range[0]).toBeLessThan(0);
    expect(r2.range[1]).toBeGreaterThan(0);
  });

  it('rebalances nested rows so they never break their own minimums', () => {
    // mid を細くすると、中の matome（dokomade 860 + chuumoku 1040 + 60）も細くなる
    const r = moveDivider(YOKO, 'main', 1, 5000, ENV_Y)!;
    expect(fitsMin(r.tree, ENV_Y)).toBe(true);
    const r2 = moveDivider(YOKO, 'main', 0, 5000, ENV_Y)!;
    const g = geometry(r2.tree, ENV_Y);
    expect(g.blocks.dokomade).toBeGreaterThanOrEqual(860);
    expect(g.blocks.chuumoku).toBeGreaterThanOrEqual(1040);
  });

  it('delta 0 keeps widths', () => {
    const r = moveDivider(YOKO, 'main', 0, 0, ENV_Y)!;
    const a = geometry(r.tree, ENV_Y).blocks;
    const b = geometry(YOKO, ENV_Y).blocks;
    for (const k of Object.keys(b)) expect(a[k as BlockId]).toBeCloseTo(b[k as BlockId]!, 1);
    expect(moveDivider(YOKO, 'left', 0, 10, ENV_Y)).toBeNull();
    expect(moveDivider(YOKO, 'main', 7, 10, ENV_Y)).toBeNull();
  });

  it('setWeights replaces weights and ignores bad input', () => {
    const t = setWeights(YOKO, 'main', [1, 2, 1]);
    expect(findSplit(t, 'main')!.weights).toEqual([1, 2, 1]);
    expect(setWeights(YOKO, 'main', [1, 2])).toEqual(YOKO);
    expect(setWeights(YOKO, 'main', [1, -2, 1])).toEqual(YOKO);
    expect(normalizeLayout(t)).toEqual(t);
  });

  it('fitWeights repairs a row that breaks its minimums and leaves good rows alone', () => {
    const bad = setWeights(YOKO, 'main', [1, 10, 1]);
    expect(fitsMin(bad, ENV_Y)).toBe(false);
    const fixed = fitWeights(bad, ENV_Y);
    expect(fitsMin(fixed, ENV_Y)).toBe(true);
    expect(fitWeights(YOKO, ENV_Y)).toEqual(YOKO);
  });

  it('hidden blocks keep their weights in proportion and do not count', () => {
    const present = new Set(BLOCK_IDS.filter((b) => b !== 'shaji'));
    const env = { ...ENV_Y, present };
    // foot は refs だけが描かれる（row がつぶれる）ので、境目は無い
    expect(moveDivider(YOKO, 'foot', 0, 10, env)).toBeNull();
    const r = moveDivider(YOKO, 'main', 0, 100, env)!;
    expect(findSplit(r.tree, 'foot')!.weights).toEqual(findSplit(YOKO, 'foot')!.weights);
  });
});

describe('previewRects', () => {
  it('gives exact widths and stacked positions', () => {
    const now = Object.fromEntries(BLOCK_IDS.map((b) => [b, { x: 0, y: 0, w: 1000, h: 500 }]));
    const r = previewRects(YOKO, ENV_Y, now);
    const g = geometry(YOKO, ENV_Y);
    for (const b of BLOCK_IDS) expect(r[b]!.w).toBeCloseTo(g.blocks[b]!, 6);
    expect(r.title!.y).toBe(100);
    expect(r.toi!.y).toBeGreaterThan(r.title!.y + r.title!.h);
    expect(r.houhou!.y).toBeGreaterThan(r.toi!.y);
    expect(r.kekka!.x).toBeGreaterThan(r.toi!.x + r.toi!.w);
  });
});

describe('property: random valid operations', () => {
  const runs: [string, LayoutNode, TreeEnv][] = [
    ['yoko', YOKO, ENV_Y],
    ['tate', TATE, ENV_T],
    ['yoko (anata hidden, dense)', YOKO, { orientation: 'landscape', density: 1.1, present: new Set(BLOCK_IDS.filter((b) => b !== 'anata')) }],
    ['tate (airy)', TATE, { orientation: 'portrait', density: 0.9 }],
  ];
  for (const [name, start, env] of runs) {
    it(`${name}: thousands of moves keep the tree whole, normalized and wide enough`, () => {
      const r = rng(name.length * 977);
      let tree = start;
      let moves = 0;
      let divs = 0;
      const present = env.present ?? new Set(BLOCK_IDS);
      for (let step = 0; step < 2000; step += 1) {
        if (r() < 0.7) {
          const shown = BLOCK_IDS.filter((b) => present.has(b));
          const b = shown[Math.floor(r() * shown.length)];
          const drops = validDrops(tree, b, null, env);
          if (drops.length === 0) continue;
          const d = drops[Math.floor(r() * drops.length)];
          // validDrops の木は、同じ引数で moveBlock を呼んだものと同じ
          if (step % 50 === 0) expect(moveBlock(tree, b, d.target, d.edge, env)).toEqual(d.tree);
          tree = d.tree;
          moves += 1;
        } else {
          const rows = rowSplits(tree, present as Set<BlockId>);
          if (rows.length === 0) continue;
          const row = rows[Math.floor(r() * rows.length)];
          const res = moveDivider(tree, row.id, Math.floor(r() * (row.n - 1)), (r() - 0.5) * 3000, env);
          expect(res).not.toBeNull();
          tree = res!.tree;
          divs += 1;
        }
        expect(hasEveryBlockOnce(tree)).toBe(true);
        expect(normalizeLayout(tree)).toEqual(tree);
        expect(fitsMin(tree, env, 1e-6)).toBe(true);
        const ids = splitIds(tree);
        expect(new Set(ids).size).toBe(ids.length);
        expect(ids.every((id) => /^[A-Za-z0-9_-]{1,24}$/.test(id))).toBe(true);
      }
      expect(moves).toBeGreaterThan(900);
      expect(divs).toBeGreaterThan(300);
    }, 120_000);
  }
});
