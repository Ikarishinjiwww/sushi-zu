/**
 * ステッカー（自由に置いた絵）の位置・大きさ・向きの純粋な計算。
 * Sticker の x, y は「アンカー（紙かブロック）の左上から、絵の四角の左上まで」。回転は四角のまんなかを中心にする。
 */
import type { BlockId, Rect } from '../contracts/content.ts';
import { STICKER_LIMITS } from '../contracts/design.ts';
import type { Sticker } from '../contracts/design.ts';

/** 紙の上での絵: まんなか (cx, cy)、幅 w、高さ h、回転 rot（度） */
export interface Box {
  cx: number;
  cy: number;
  w: number;
  h: number;
  rot: number;
}

type Blocks = Partial<Record<BlockId, Rect>>;

export function anchorOrigin(anchor: Sticker['anchor'], blocks: Blocks): { x: number; y: number } {
  if (anchor === 'page') return { x: 0, y: 0 };
  const r = blocks[anchor];
  return r ? { x: r.x, y: r.y } : { x: 0, y: 0 };
}

/** 縦横比（幅 / 高さ）。分からなければ 1 */
export function safeAspect(a: number | null | undefined): number {
  return typeof a === 'number' && Number.isFinite(a) && a > 0.02 && a < 50 ? a : 1;
}

/** Sticker → 紙の上の四角（ポスターの Stickers と同じ置き方） */
export function stickerToBox(s: Pick<Sticker, 'anchor' | 'x' | 'y' | 'w' | 'rot'>, blocks: Blocks, aspect: number): Box {
  const o = anchorOrigin(s.anchor, blocks);
  const h = s.w / safeAspect(aspect);
  return { cx: o.x + s.x + s.w / 2, cy: o.y + s.y + h / 2, w: s.w, h, rot: s.rot || 0 };
}

/** 紙の上の四角 → アンカーからの x, y（四捨五入） */
export function boxToSticker(b: Box, anchor: Sticker['anchor'], blocks: Blocks): Pick<Sticker, 'anchor' | 'x' | 'y' | 'w' | 'rot'> {
  const o = anchorOrigin(anchor, blocks);
  const w = Math.round(b.w);
  return { anchor, x: Math.round(b.cx - b.w / 2 - o.x), y: Math.round(b.cy - b.h / 2 - o.y), w, rot: normAngle(b.rot) };
}

/** まんなかが入っているブロック（無ければ 'page'）。題目にも付く */
export function anchorFor(cx: number, cy: number, blocks: Blocks): Sticker['anchor'] {
  let best: BlockId | null = null;
  let area = Infinity;
  for (const [id, r] of Object.entries(blocks) as [BlockId, Rect][]) {
    if (!r) continue;
    if (cx >= r.x && cx <= r.x + r.w && cy >= r.y && cy <= r.y + r.h && r.w * r.h < area) {
      best = id;
      area = r.w * r.h;
    }
  }
  return best ?? 'page';
}

/** -180 < a ≤ 180 */
export function normAngle(a: number): number {
  if (!Number.isFinite(a)) return 0;
  let r = ((a % 360) + 360) % 360;
  if (r > 180) r -= 360;
  return Math.round(r * 100) / 100;
}

const rad = (d: number) => (d * Math.PI) / 180;

/** 点を四角の中の座標（まんなかが 0、回転をもどしたもの）に直す */
export function toLocal(b: Box, x: number, y: number): { x: number; y: number } {
  const c = Math.cos(-rad(b.rot));
  const s = Math.sin(-rad(b.rot));
  const dx = x - b.cx;
  const dy = y - b.cy;
  return { x: dx * c - dy * s, y: dx * s + dy * c };
}

export function toWorld(b: Box, lx: number, ly: number): { x: number; y: number } {
  const c = Math.cos(rad(b.rot));
  const s = Math.sin(rad(b.rot));
  return { x: b.cx + lx * c - ly * s, y: b.cy + lx * s + ly * c };
}

/** 点が絵の上か（pad はまわりのゆとり、ポスター px） */
export function hitBox(b: Box, x: number, y: number, pad = 0): boolean {
  const l = toLocal(b, x, y);
  return Math.abs(l.x) <= b.w / 2 + pad && Math.abs(l.y) <= b.h / 2 + pad;
}

export type Corner = 'nw' | 'ne' | 'se' | 'sw';
export const CORNERS: Corner[] = ['nw', 'ne', 'se', 'sw'];
const SIGN: Record<Corner, [number, number]> = { nw: [-1, -1], ne: [1, -1], se: [1, 1], sw: [-1, 1] };

export function cornerPoint(b: Box, c: Corner): { x: number; y: number } {
  const [sx, sy] = SIGN[c];
  return toWorld(b, (sx * b.w) / 2, (sy * b.h) / 2);
}

export function clampW(w: number): number {
  return Math.min(STICKER_LIMITS.maxW, Math.max(STICKER_LIMITS.minW, w));
}

/**
 * 角 c をつかんで (px, py) へ引いたときの四角。縦横比は変えない。
 * fromCenter = false: 反対の角を動かさない。true: まんなかを動かさない。
 */
export function resizeBox(b: Box, c: Corner, px: number, py: number, fromCenter: boolean): Box {
  const [sx, sy] = SIGN[c];
  const aspect = b.w / b.h;
  // 対角線の向き（中の座標）
  const dl = Math.hypot(b.w, b.h);
  const ux = (sx * b.w) / dl;
  const uy = (sy * b.h) / dl;
  const k = Math.sqrt(1 + 1 / (aspect * aspect));
  if (fromCenter) {
    const l = toLocal(b, px, py);
    const t = l.x * ux + l.y * uy;
    const w = clampW((2 * t) / k);
    return { ...b, w, h: w / aspect };
  }
  const o = cornerPoint(b, opposite(c));
  // 反対の角から見た点を、中の向きで測る
  const cs = Math.cos(-rad(b.rot));
  const sn = Math.sin(-rad(b.rot));
  const dx = px - o.x;
  const dy = py - o.y;
  const lx = dx * cs - dy * sn;
  const ly = dx * sn + dy * cs;
  const t = lx * ux + ly * uy;
  const w = clampW(t / k);
  const h = w / aspect;
  // 新しいまんなか = 反対の角 + 回転(sx·w/2, sy·h/2)
  const c2 = Math.cos(rad(b.rot));
  const s2 = Math.sin(rad(b.rot));
  const hx = (sx * w) / 2;
  const hy = (sy * h) / 2;
  return { ...b, w, h, cx: o.x + hx * c2 - hy * s2, cy: o.y + hx * s2 + hy * c2 };
}

export function opposite(c: Corner): Corner {
  return c === 'nw' ? 'se' : c === 'se' ? 'nw' : c === 'ne' ? 'sw' : 'ne';
}

/** まわす: つかんだときの角度 a0 から、いまの点までの角度の差だけまわす。snap なら 15° きざみ */
export function rotateBox(b: Box, startRot: number, startPt: { x: number; y: number }, pt: { x: number; y: number }, snap: boolean): Box {
  const a0 = Math.atan2(startPt.y - b.cy, startPt.x - b.cx);
  const a1 = Math.atan2(pt.y - b.cy, pt.x - b.cx);
  let r = startRot + ((a1 - a0) * 180) / Math.PI;
  if (snap) r = Math.round(r / 15) * 15;
  return { ...b, rot: normAngle(r) };
}

/** 絵の 3 分の 1 以上が紙の上に残るように、まんなかを収める（回転は考えない四角で） */
export function keepOnSheet(b: Box, sheetW: number, sheetH: number): Box {
  const mx = b.w / 6;
  const my = b.h / 6;
  return { ...b, cx: Math.min(sheetW + mx, Math.max(-mx, b.cx)), cy: Math.min(sheetH + my, Math.max(-my, b.cy)) };
}

/** 素材をドロップしたときの最初の幅: 紙の幅の 12%（縦長の絵は高さも 12% をこえないように） */
export function defaultStickerW(sheetW: number, sheetH: number, aspect: number): number {
  const a = safeAspect(aspect);
  const base = sheetW * 0.12;
  const byH = Math.max(sheetW, sheetH) * 0.12 * a;
  return Math.round(clampW(Math.min(base, byH)));
}
