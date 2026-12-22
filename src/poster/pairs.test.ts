import { describe, expect, it } from 'vitest';
import { pairRuns, pairsSideBySide } from './layout.ts';

describe('pair を左右にならべる', () => {
  it('広いブロックだけ。文字が大きいほど、広い幅が要る', () => {
    expect(pairsSideBySide(1928, 1, 1)).toBe(true);
    expect(pairsSideBySide(1700, 1, 1)).toBe(true);
    expect(pairsSideBySide(1699, 1, 1)).toBe(false);
    expect(pairsSideBySide(880, 1, 1)).toBe(false);
    expect(pairsSideBySide(1600, 0.9, 1)).toBe(true);
    expect(pairsSideBySide(1928, 1.15, 1)).toBe(false);
  });
  it('つづいて 2 つのときだけ', () => {
    expect(pairRuns(['pair', 'pair'])).toEqual([0]);
    expect(pairRuns(['p', 'pair', 'pair', 'small'])).toEqual([1]);
    expect(pairRuns(['pair', 'p', 'pair'])).toEqual([]);
    expect(pairRuns(['pair', 'pair', 'pair'])).toEqual([]);
    expect(pairRuns([])).toEqual([]);
  });
});
