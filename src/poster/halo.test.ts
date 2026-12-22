/**
 * 線だけの絵のふちどり（artHalo）: 濃い台紙で ink が読めないスタイルだけに付く。
 */
import { describe, expect, it } from 'vitest';
import { contrast, hasGround } from '../contracts/design.ts';
import { THEMES } from '../presets/themes.ts';
import { artHalo, themeVars } from './theme.ts';

describe('artHalo', () => {
  it('台紙が無いスタイルには付けない', () => {
    for (const t of THEMES.filter((x) => !hasGround(x))) expect(artHalo(t)).toBe('none');
  });
  it('台紙の上で ink が 3 を割るスタイルにだけ、紙の色のふちどり', () => {
    const got: string[] = [];
    for (const t of THEMES.filter((x) => hasGround(x))) {
      const weak = contrast(t.palette.ink, t.palette.ground) < 3 || contrast(t.palette.ink, t.palette.ground2) < 3;
      expect(artHalo(t) !== 'none').toBe(weak);
      if (weak) {
        expect(artHalo(t)).toContain(t.palette.paper);
        got.push(t.id);
      }
    }
    // 深夜営業（紺の台紙に紺の文字）は必ず入る
    expect(got).toContain('shinya');
  });
  it('themeVars に --art-halo が入る', () => {
    const shinya = THEMES.find((t) => t.id === 'shinya')!;
    expect(themeVars(shinya, 1)['--art-halo']).toBe(artHalo(shinya));
  });
});
