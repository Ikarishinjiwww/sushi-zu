/**
 * 舞台の見え方（拡大・移動）の純粋な計算。
 * 画面の座標 = 舞台の左上 + (tx, ty) + ポスター座標 × s
 */
import type { ViewDistance } from '../contracts/poster.ts';

export interface View {
  s: number;
  tx: number;
  ty: number;
}

export interface Size {
  w: number;
  h: number;
}

/** 実寸の 1.5 倍まで */
export const MAX_SCALE = 1.5;
/** 紙ぜんぶが画面の 60% になる大きさまで小さくできる */
export const MIN_FRACTION = 0.6;

/** 紙のまわりの余白（px） */
export function fitMargin(vp: Size): number {
  return Math.round(Math.min(56, Math.max(16, Math.min(vp.w, vp.h) * 0.06)));
}

/**
 * 紙ぜんぶ（と、はみ出した分 extraH）が見える大きさで、まんなかに置く。
 * extraH はポスター座標の px（紙の下にはみ出した分。見せたいときに渡す）。
 * reserve は、舞台の上・下のふちに浮いている道具の高さ（画面 px）。そこには紙を置かない。
 */
export function fitView(vp: Size, sheet: Size, extraH = 0, reserve: { top?: number; bottom?: number } = {}): View {
  if (!(vp.w > 0) || !(vp.h > 0) || !(sheet.w > 0) || !(sheet.h > 0)) return { s: 0.1, tx: 0, ty: 0 };
  const m = fitMargin(vp);
  const safe = (v: number | undefined) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.min(v, vp.h * 0.45) : 0);
  const top = Math.max(m, safe(reserve.top));
  const bottom = Math.max(m, safe(reserve.bottom));
  const h = sheet.h + Math.max(0, extraH);
  const s = Math.max(0.001, Math.min((vp.w - 2 * m) / sheet.w, (vp.h - top - bottom) / h));
  return { s, tx: (vp.w - sheet.w * s) / 2, ty: top + (vp.h - top - bottom - h * s) / 2 };
}

export function scaleLimits(vp: Size, sheet: Size): { min: number; max: number } {
  const whole = Math.min(vp.w / sheet.w, vp.h / sheet.h);
  const min = Math.max(0.005, whole * MIN_FRACTION);
  return { min: Math.min(min, MAX_SCALE), max: MAX_SCALE };
}

export function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

/** (px, py)（舞台の中の画面 px）の下にあるポスターの点を動かさずに、factor 倍する */
export function zoomAt(v: View, factor: number, px: number, py: number, lim: { min: number; max: number }): View {
  const s = clamp(v.s * (Number.isFinite(factor) && factor > 0 ? factor : 1), lim.min, lim.max);
  const x = (px - v.tx) / v.s;
  const y = (py - v.ty) / v.s;
  return { s, tx: px - x * s, ty: py - y * s };
}

/** 紙が画面から消えてしまわないように、少なくとも keep px は見えているようにする */
export function clampPan(v: View, vp: Size, sheet: Size, keep = 96): View {
  const sw = sheet.w * v.s;
  const sh = sheet.h * v.s;
  const kx = Math.min(keep, sw * 0.5, vp.w * 0.5);
  const ky = Math.min(keep, sh * 0.5, vp.h * 0.5);
  return { s: v.s, tx: clamp(v.tx, kx - sw, vp.w - kx), ty: clamp(v.ty, ky - sh, vp.h - ky) };
}

/** 画面の画素にそろえる（にじまない・ふるえない） */
export function snapView(v: View, dpr: number): View {
  const k = dpr > 0 && Number.isFinite(dpr) ? dpr : 1;
  return { s: v.s, tx: Math.round(v.tx * k) / k, ty: Math.round(v.ty * k) / k };
}

/**
 * はなれて見る: 画面から 0.5 m に座っている人に、その距離から見た紙と同じ大きさで見せる倍率。
 * 実寸 = 1（画面の 1px = ポスターの 1px = 0.2646mm、の目安）。'fit' は null。
 */
export function distanceScale(d: ViewDistance | undefined): number | null {
  if (d === 'actual') return 1;
  if (d === '3m') return 0.5 / 3;
  if (d === '1.5m') return 0.5 / 1.5;
  return null;
}

/** 倍率 s で、紙をまんなかに置く */
export function centeredView(vp: Size, sheet: Size, s: number): View {
  return { s, tx: (vp.w - sheet.w * s) / 2, ty: (vp.h - sheet.h * s) / 2 };
}

/** 倍率を s にする。画面のまんなかに見えている点を保つ（紙が画面より小さければ、まんなかに置く） */
export function viewAtScale(v: View, vp: Size, sheet: Size, s: number): View {
  const c = toPosterPt(v, vp.w / 2, vp.h / 2);
  const next: View = { s, tx: vp.w / 2 - c.x * s, ty: vp.h / 2 - c.y * s };
  if (sheet.w * s <= vp.w) next.tx = (vp.w - sheet.w * s) / 2;
  if (sheet.h * s <= vp.h) next.ty = (vp.h - sheet.h * s) / 2;
  return next;
}

export function toPosterPt(v: View, x: number, y: number): { x: number; y: number } {
  return { x: (x - v.tx) / v.s, y: (y - v.ty) / v.s };
}

export function toScreenPt(v: View, x: number, y: number): { x: number; y: number } {
  return { x: v.tx + x * v.s, y: v.ty + y * v.s };
}

/** ホイールの量を px にそろえる（行・ページ単位のマウスもある） */
export function wheelPx(delta: number, mode: number, page: number): number {
  if (mode === 1) return delta * 16;
  if (mode === 2) return delta * page;
  return delta;
}

/** ctrl + ホイール（トラックパッドのつまみもこれ）の量 → 倍率。1 回で 0.5〜2 倍まで */
export function wheelZoomFactor(deltaPx: number): number {
  return clamp(Math.exp(-deltaPx * 0.0022), 0.5, 2);
}
