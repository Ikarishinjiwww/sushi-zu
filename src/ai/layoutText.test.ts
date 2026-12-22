import { describe, expect, it } from 'vitest';
import { normalizeLayout } from '../contracts/design.ts';
import { LAYOUT_PRESETS } from '../presets/layouts.ts';
import { formatLayout, leafProblems, parseLayout } from './layoutText.ts';

describe('かっこの書き方', () => {
  it('例の文を読める', () => {
    const t = 'col(title, row(col(toi, houhou):880, col(kekka, row(dokomade:1036, chuumoku:1284)):2380, col(kousatsu, genkai, anata):880), row(refs:3444, shaji:760))';
    const n = parseLayout(t);
    expect(n).not.toBeNull();
    expect(formatLayout(n!)).toBe(t);
    expect(leafProblems(n!, ['title', 'toi', 'houhou', 'kekka', 'dokomade', 'chuumoku', 'kousatsu', 'genkai', 'anata', 'refs', 'shaji'])).toEqual({ missing: [], twice: [], extra: [] });
  });

  it('型はどれも、書いて読むと同じ木にもどる', () => {
    for (const p of LAYOUT_PRESETS) {
      const s = formatLayout(p.layout);
      const back = normalizeLayout(parseLayout(s), p.layout);
      expect(formatLayout(back)).toBe(formatLayout(normalizeLayout(p.layout)));
    }
  });

  it('空白・小数・最後の「,」はゆるす', () => {
    const n = parseLayout(' col( title ,row( toi:1.5 , houhou , ) ) ');
    expect(n).not.toBeNull();
    expect(formatLayout(n!)).toBe('col(title, row(toi:1.5, houhou))');
  });

  it('読めないものは null', () => {
    for (const bad of ['', 'col(', 'col(title', 'col(title, foo)', 'col(title):', 'col(title:-1)', 'col(title) x', '{"block":"title"}', 'row()']) {
      expect(parseLayout(bad)).toBeNull();
    }
  });
});
