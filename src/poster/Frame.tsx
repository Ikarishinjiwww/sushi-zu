/**
 * SVG で描く枠と面（手がき風のとき・面をゆらすときに使う）。
 * 線は要素の内側に収める（CSS の border と同じ位置）。
 * fill を渡すと面も描く。shadow を渡すと、同じ形を (dx, dy) ずらして塗った影を下に描く（ぼかさない）。
 */
import { rectPath, roughRect, roughRectFill } from './rough.ts';

export function Frame({
  w,
  h,
  radius,
  id,
  sw,
  rough,
  dash,
  cls,
  fill,
  stroke = true,
  shadow,
}: {
  w: number;
  h: number;
  radius: number;
  id: string;
  sw: number;
  rough: boolean;
  dash?: [number, number] | null;
  cls?: string;
  /** 面の色（CSS の色。var(--soft) など） */
  fill?: string;
  stroke?: boolean;
  shadow?: { dx: number; dy: number; color: string } | null;
}) {
  if (!(w > 0) || !(h > 0)) return null;
  const half = sw / 2;
  const r = Math.max(0, radius - half);
  const line = rough ? roughRect(half, half, w - sw, h - sw, r, id, sw) : rectPath(half, half, w - sw, h - sw, r);
  const area = fill || shadow ? (rough ? roughRectFill(half, half, w - sw, h - sw, r, id, sw) : rectPath(half, half, w - sw, h - sw, r)) : '';
  return (
    <svg class={`p-frame${cls ? ` ${cls}` : ''}`} width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true">
      {shadow ? <path d={area} transform={`translate(${shadow.dx} ${shadow.dy})`} style={{ fill: shadow.color, stroke: 'none' }} /> : null}
      {fill ? <path d={area} style={{ fill, stroke: fill }} stroke-width={sw} /> : null}
      {stroke ? <path d={line} stroke-width={sw} stroke-dasharray={dash ? `${dash[0]} ${dash[1]}` : undefined} /> : null}
    </svg>
  );
}
