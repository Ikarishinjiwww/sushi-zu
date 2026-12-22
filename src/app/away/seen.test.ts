import { describe, expect, it } from 'vitest';
import type { HistoryEntry } from '../../contracts/room.ts';
import { changesSince, seenLabel } from './seen.ts';

const h = (by: string, at: number, label = 'x'): HistoryEntry => ({ id: `${by}${at}`, kind: 'theme', label, by, at, before: '{}' });

describe('前回のあとの変更', () => {
  it('はじめて（覚えていない）なら何も出さない', () => {
    expect(changesSince([h('a', 10)], null, 'me')).toEqual([]);
  });
  it('前に見た時刻よりあとの、ほかの人の変更だけ・新しい順', () => {
    const r = changesSince([h('a', 5), h('me', 20), h('b', 30), h('a', 25)], 10, 'me');
    expect(r.map((x) => x.at)).toEqual([30, 25]);
  });
  it('時刻の見せ方', () => {
    expect(seenLabel(new Date(2026, 11, 23, 11, 40).getTime())).toBe('12/23 11:40');
  });
});
