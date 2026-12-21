/**
 * 「おさまり」の純粋な処理: はみ出しの cm、余っているときの一手、こまかくの値の見せ方。
 */
import { FIGURE_SCALE, TYPE_SCALE } from '../../../contracts/design.ts';
import type { DesignState } from '../../../contracts/design.ts';
import type { PosterMetrics } from '../../../contracts/poster.ts';

/** 1px = 0.02646 cm（96dpi） */
export const PX_CM = 0.02646;
export const DENSITY = { min: 0.9, max: 1.1, step: 0.02 };
export const FIGURE_STEP = 0.05;
/** 本文 40px（10.6mm）が倍率 1 */
export const BODY_MM = 10.6;
/** これより余っていれば「はっきり余っている」（px。約 1.6cm） */
export const ROOM_PX = 60;

export const round2 = (v: number): number => Math.round(v * 100) / 100;

export function overflowCm(overflowY: number): number {
  return Math.round(overflowY * PX_CM * 10) / 10;
}

/** 目もりの「ぴったり」の幅（cm）。はみ出しているときは小さく（少しでもはみ出したら、そう言う） */
export function fitTolerance(overflowY: number): number {
  return overflowY > 0 ? 0.04 : 0.5;
}

// はみ出しの直し方は、測って探す（src/poster/fitplan.ts と ./FitPlan.tsx）。
// 前は「文字を1段小さく」などの一手を 1 つずつ出していたが、17cm はみ出していると 6 回押すことになっていた。

/** はっきり余っていて、文字をもう 1 段大きくできそうなら、その倍率（たしかめは probe でする） */
export function growCandidate(d: DesignState, m: Pick<PosterMetrics, 'overflowY'> | null): number | null {
  if (!m || !(m.overflowY < -ROOM_PX)) return null;
  if (d.type.scale >= TYPE_SCALE.max - 1e-6) return null;
  return Math.min(TYPE_SCALE.max, round2(d.type.scale + TYPE_SCALE.step));
}

export function bodyMm(scale: number): string {
  return (Math.round(BODY_MM * scale * 10) / 10).toFixed(1);
}

export function densityText(v: number): string {
  if (Math.abs(v - 1) < 0.005) return 'ふつう';
  return `${Math.round(v * 100)}%`;
}

/**
 * 「図の大きさ」の目もりに出す値と上限。図が紙の幅で決まっていて、上限（maxScale）より小さく見えているときは、
 * 見えている大きさから増やし減らしする（上限を上げても大きくならないので、〔大きく〕は押せない）。
 * 見えている値をきざみに切り下げない: 0.97 のとき 0.95 と出すと、下限に見えて〔小さく〕が押せなかった（0.95 にはまだ下げられる）。
 */
export function figureStepper(maxScale: number, visible: number | null | undefined): { value: number; max: number; limited: boolean } {
  const limited = typeof visible === 'number' && visible > 0 && visible < maxScale - 0.01;
  if (!limited) return { value: round2(maxScale), max: FIGURE_SCALE.max, limited: false };
  const value = Math.max(FIGURE_SCALE.min, round2(visible));
  return { value, max: value, limited: true };
}

export function figureText(v: number): string {
  return `${Math.round(v * 100)}%`;
}

/** Stepper の値を、きざみにそろえて範囲に収める（0.1 + 0.2 のずれを残さない） */
export function snapTo(v: number, min: number, max: number, step: number): number {
  const n = Math.round((v - min) / step);
  return round2(Math.min(max, Math.max(min, min + n * step)));
}
