import { describe, expect, it } from 'vitest';
import { snapStep } from './inputs.tsx';

describe('Stepper のきざみ（結合で見つかったこと: 0.85 起点のきざみが 0.9000000001 や 0.8 になった）', () => {
  it('min を起点にそろえ、小数のずれを残さない', () => {
    expect(snapStep(0.85 + 0.05, 0.85, 1.2, 0.05)).toBe(0.9);
    expect(snapStep(0.1 + 0.2, 0, 1, 0.1)).toBe(0.3);
    expect(snapStep(0.979, 0.9, 1.1, 0.02)).toBe(0.98);
    expect(snapStep(1.11, 0.9, 1.1, 0.02)).toBe(1.1);
    expect(snapStep(0.5, 0.85, 1.2, 0.05)).toBe(0.85);
    expect(snapStep(Number.NaN, 0.85, 1.2, 0.05)).toBe(0.85);
  });
});
