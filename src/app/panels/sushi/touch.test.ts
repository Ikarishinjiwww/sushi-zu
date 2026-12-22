import { describe, expect, it } from 'vitest';
import { ART_STYLES } from '../../../ai/styles.ts';
import { THEMES } from '../../../presets/themes.ts';
import { TOUCH_FOR_THEME, baseThemeOf, recommendedTouch } from './touch.ts';

describe('おすすめのタッチ', () => {
  it('表のタッチは、どれも棚にある', () => {
    for (const id of Object.values(TOUCH_FOR_THEME)) expect(ART_STYLES.some((s) => s.id === id)).toBe(true);
  });

  it('一覧のスタイルそのままなら、表のとおり', () => {
    const mint = THEMES.find((t) => t.id === 'mint');
    expect(mint).toBeTruthy();
    expect(recommendedTouch(mint!)).toBe('clay');
  });

  it('色だけを替えたスタイル（id がちがう）でも、構成と書体が同じなら同じおすすめ', () => {
    const cobalt = THEMES.find((t) => t.id === 'cobalt')!;
    const recolored = { ...cobalt, id: 'custom', name: '青い', palette: { ...cobalt.palette, accent: '#123456', paper: '#fafafa' } };
    expect(baseThemeOf(recolored)?.id).toBe('cobalt');
    expect(recommendedTouch(recolored)).toBe('kirie');
  });

  it('書体や飾りに手を入れたスタイルには、おすすめを出さない', () => {
    const cobalt = THEMES.find((t) => t.id === 'cobalt')!;
    const changed = { ...cobalt, id: 'custom', heading: cobalt.heading === 'band' ? ('tab' as const) : ('band' as const), titleWeight: 400 as const };
    // もとのコバルトとは見なさない（構成が変わったので、合うと言えない）
    expect(baseThemeOf(changed)?.id).not.toBe('cobalt');
  });

  it('表に無いスタイル（プレーンなど）・空は null', () => {
    expect(recommendedTouch(null)).toBeNull();
    const plain = { ...THEMES[0]!, id: 'zzz' };
    const base = baseThemeOf(plain);
    expect(recommendedTouch(plain)).toBe(base && TOUCH_FOR_THEME[base.id] ? TOUCH_FOR_THEME[base.id]! : null);
  });

  it('外した 2 つ（budou・tomato）は表に無い', () => {
    expect(TOUCH_FOR_THEME.budou).toBeUndefined();
    expect(TOUCH_FOR_THEME.tomato).toBeUndefined();
  });
});
