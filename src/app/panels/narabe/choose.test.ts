import { describe, expect, it } from 'vitest';
import { LAYOUT_PRESETS } from '../../../presets/layouts.ts';
import { decideTarget } from '../daimoku/index.tsx';
import { OUTLOOK_START, orientationTarget, overOrientation, presetForCard } from './index.tsx';

const ok = (steps: number) => ({ text: '', ok: true, steps });
const over = { text: '文章が入りきりません', ok: false, steps: null };

describe('overOrientation（片方だけが入りきらない向き）', () => {
  it('たてだけが入りきらないなら portrait', () => {
    expect(overOrientation({ landscape: ok(0), portrait: over })).toBe('portrait');
  });
  it('よこだけが入りきらないなら landscape', () => {
    expect(overOrientation({ landscape: over, portrait: ok(2) })).toBe('landscape');
  });
  it('両方入る・両方入りきらない・まだ分からないときは null（投票を消さない）', () => {
    expect(overOrientation({ landscape: ok(0), portrait: ok(3) })).toBeNull();
    expect(overOrientation({ landscape: over, portrait: over })).toBeNull();
    expect(overOrientation({ landscape: ok(0), portrait: null })).toBeNull();
    expect(overOrientation({})).toBeNull();
  });
});

describe('orientationTarget（ホストが決める向き）', () => {
  it('プレビュー中の向きが先', () => {
    expect(orientationTarget({ landscape: [1, 2] }, 'portrait', 'landscape', null)).toBe('portrait');
  });
  it('票の多い向き。同数なら、いまの向き', () => {
    expect(orientationTarget({ landscape: [1], portrait: [1, 2] }, null, 'landscape', null)).toBe('portrait');
    expect(orientationTarget({ landscape: [1], portrait: [2] }, null, 'portrait', null)).toBe('portrait');
    expect(orientationTarget({}, null, 'landscape', null)).toBe('landscape');
  });
  it('入りきらない向きは、プレビュー中でも票が多くても選ばない', () => {
    expect(orientationTarget({ portrait: [1, 2, 3] }, 'portrait', 'portrait', 'portrait')).toBe('landscape');
  });
});

describe('presetForCard（向きのカードは標準の文字から探す）', () => {
  it('たて向きの組み込みの倍率（0.85）から探さない', () => {
    for (const p of LAYOUT_PRESETS) expect(presetForCard(p).type?.scale).toBe(OUTLOOK_START);
    expect(OUTLOOK_START).toBe(1);
  });
});

describe('decideTarget（ホストが決めるタイトル案）', () => {
  const vs = [{ id: 'toi' }, { id: 'ketsuron' }, { id: 'katari' }];
  it('プレビュー中（最後に押した）の案が先', () => {
    expect(decideTarget(vs, { ketsuron: [1, 2] }, 'katari', 'toi')).toBe('katari');
  });
  it('票のいちばん多い案があらかじめ選ばれる', () => {
    expect(decideTarget(vs, { ketsuron: [1, 2], katari: [3] }, null, 'toi')).toBe('ketsuron');
  });
  it('同数なら、いまポスターに出ている案', () => {
    expect(decideTarget(vs, { ketsuron: [1], toi: [2] }, null, 'toi')).toBe('toi');
  });
  it('票が無ければ、いまの案', () => {
    expect(decideTarget(vs, {}, null, 'katari')).toBe('katari');
  });
  it('知らない id は相手にしない', () => {
    expect(decideTarget(vs, {}, 'zzz', 'toi')).toBe('toi');
  });
});
