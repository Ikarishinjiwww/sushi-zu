import { describe, expect, it } from 'vitest';
import type { Snapshot } from '../../../contracts/room.ts';
import { defaultDesign } from '../../../store/index.ts';
import { finishedFrom } from './finished.ts';

const d = defaultDesign();
const snap = (design: unknown, p: Partial<Snapshot> = {}): Snapshot => ({ id: 's', name: '完成', by: 'a', at: 1, design: JSON.stringify(design), ...p }) as Snapshot;

describe('完成とロックは別', () => {
  it('ロックだけ（「完成」の保存が無い）では、完成ではない', () => {
    expect(finishedFrom(true, [], d)).toBe(false);
    expect(finishedFrom(true, [snap(d, { name: 'ほかの案' })], d)).toBe(false);
  });
  it('〔完成にする〕のあと（保存 + ロック）は完成。キーの並びが変わっていてもよい', () => {
    const turned = Object.fromEntries(Object.entries(d).reverse());
    expect(finishedFrom(true, [snap(turned)], d)).toBe(true);
  });
  it('ロックを外したら、または完成のあとでデザインを変えたら、完成ではない', () => {
    expect(finishedFrom(false, [snap(d)], d)).toBe(false);
    expect(finishedFrom(true, [snap(d)], { ...d, type: { ...d.type, scale: 0.9 } })).toBe(false);
  });
});
