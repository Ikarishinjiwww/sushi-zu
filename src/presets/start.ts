/**
 * 始まりの配置を、文章ファイル（内容包）に合わせる決まり。
 * 内容包は自分の配置（byOrientation.*.layout）を持てる。まだだれも配置と大きさを触っていないあいだだけ、内容包といっしょに替える。
 */
import type { ContentPack } from '../contracts/content.ts';
import { normalizeLayout, type DesignState, type LayoutNode, type LayoutPreset } from '../contracts/design.ts';
import { presetFor } from './layouts.ts';

/** 並びが同じか（同じ形に整えてから、欄の順によらずに比べる） */
function sameTree(a: LayoutNode, b: LayoutNode): boolean {
  const eq = (x: unknown, y: unknown): boolean => {
    if (Object.is(x, y)) return true;
    if (!x || !y || typeof x !== 'object' || typeof y !== 'object' || Array.isArray(x) !== Array.isArray(y)) return false;
    const [p, q] = [x as Record<string, unknown>, y as Record<string, unknown>];
    const keys = new Set([...Object.keys(p), ...Object.keys(q)]);
    return [...keys].every((k) => eq(p[k], q[k]));
  };
  return eq(normalizeLayout(a), normalizeLayout(b));
}

const near = (a: number, b: number | undefined): boolean => b !== undefined && Math.abs(a - b) < 1e-6;

/** いまの配置・文字の大きさ・図の大きさが、その内容包の始まりのまま（ブロックごとの大きさも変えていない）か */
export function atStart(d: DesignState, pack: ContentPack | null | undefined): boolean {
  const p = presetFor(pack, d.orientation);
  if (Object.values(d.blockScale ?? {}).some((v) => typeof v === 'number' && !near(v, 1))) return false;
  return near(d.type.scale, p.type?.scale) && near(d.figure.maxScale, p.figure?.maxScale) && sameTree(d.layout, p.layout);
}

/** 内容包が from から to に替わったとき、当てる配置（いまの向き）。だれかが触っていれば・もう同じなら null */
export function followPack(d: DesignState, from: ContentPack | null | undefined, to: ContentPack): LayoutPreset | null {
  return atStart(d, from) && !atStart(d, to) ? presetFor(to, d.orientation) : null;
}
