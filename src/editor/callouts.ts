/**
 * 〔使い方〕の札の置き場所を決める（純粋な計算）。
 * 決まり（12/22 持ち主の指摘）: 札どうし・札と枠は重ならない。札が指す先は、線と点で分かる。
 */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface CalloutIn {
  key: string;
  text: string;
  /** 指す先 */
  target: Box;
}
export interface Callout extends CalloutIn {
  box: Box;
  /** 線の両はし: 指す先の点と、札のふち */
  from: { x: number; y: number };
  to: { x: number; y: number };
}

const FS = 13;
const LH = 18;
const PAD_X = 11;
const PAD_Y = 6;
const MAX_TEXT_W = 232;

/** 札の大きさ。全角 = 1 字ぶん、半角 = 0.6 字ぶんで数える（描く前に決めたいので、測らない） */
export function calloutSize(text: string): { w: number; h: number } {
  let em = 0;
  for (const ch of text) em += /[ -~]/.test(ch) ? 0.6 : 1;
  const full = Math.ceil(em * FS) + 2;
  if (full <= MAX_TEXT_W) return { w: full + PAD_X * 2, h: LH + PAD_Y * 2 };
  const lines = Math.ceil(full / MAX_TEXT_W);
  // 2 行の長さがそろうように、せまくする
  const tw = Math.min(MAX_TEXT_W, Math.ceil(full / lines) + FS * 2);
  return { w: tw + PAD_X * 2, h: LH * lines + PAD_Y * 2 };
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const overlap = (a: Box, b: Box, gap: number) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) + gap - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) + gap - Math.max(a.y, b.y));

type P = { x: number; y: number };
/** 2 つの箱を結ぶ、いちばん短い線のはし */
function link(t: Box, b: Box): { from: P; to: P } {
  const near = (o: Box, p: P): P => ({ x: clamp(p.x, o.x, o.x + o.w), y: clamp(p.y, o.y, o.y + o.h) });
  let to = near(b, { x: t.x + t.w / 2, y: t.y + t.h / 2 });
  const from = near(t, to);
  to = near(b, from);
  return { from, to };
}
/** 線が箱を横切る長さのめやす（等間隔に 12 点で見る） */
function crosses(a: P, b: P, box: Box): boolean {
  for (let i = 1; i < 12; i += 1) {
    const x = a.x + ((b.x - a.x) * i) / 12;
    const y = a.y + ((b.y - a.y) * i) / 12;
    if (x > box.x && x < box.x + box.w && y > box.y && y < box.y + box.h) return true;
  }
  return false;
}
function linesCross(a: P, b: P, c: P, d: P): boolean {
  const o = (p: P, q: P, r: P) => Math.sign((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x));
  return o(a, b, c) !== o(a, b, d) && o(c, d, a) !== o(c, d, b);
}

/**
 * hard = 重ねてはいけないもの（枠・つまみ・ほかの部品）。soft = なるべくよけるもの（題字など）。
 * 近い所から順に、重ならない置き場所をさがす。どこにも置けない札は出さない（重ねるより、出さない）。
 */
export function placeCallouts(items: CalloutIn[], bounds: Box, hard: Box[], soft: Box[] = []): Callout[] {
  const out: Callout[] = [];
  for (const it of items) {
    const { w, h } = calloutSize(it.text);
    const t = it.target;
    const block = [...hard, ...items.map((x) => x.target)];
    let best: { box: Box; cost: number; from: P; to: P } | null = null;
    for (const d of [14, 26, 44, 70, 100, 140, 190, 250, 320, 400, 500]) {
      for (let k = 0; k < 24; k += 1) {
        const a = (k / 24) * Math.PI * 2;
        const cx = t.x + t.w / 2 + Math.cos(a) * (t.w / 2 + w / 2 + d);
        const cy = t.y + t.h / 2 + Math.sin(a) * (t.h / 2 + h / 2 + d);
        const box = { x: clamp(cx - w / 2, bounds.x, bounds.x + bounds.w - w), y: clamp(cy - h / 2, bounds.y, bounds.y + bounds.h - h), w, h };
        if (block.some((b) => overlap(box, b, 6) > 0) || out.some((o) => overlap(box, o.box, 8) > 0)) continue;
        const { from, to } = link(t, box);
        const len = Math.hypot(to.x - from.x, to.y - from.y);
        if (len < 8) continue;
        if (out.some((o) => crosses(from, to, o.box) || crosses(o.from, o.to, box) || linesCross(from, to, o.from, o.to))) continue;
        let cost = len;
        for (const b of hard) if (crosses(from, to, b)) cost += 120;
        for (const b of soft) cost += (overlap(box, b, 0) / (w * h)) * 90;
        if (!best || cost < best.cost) best = { box, cost, from, to };
      }
    }
    if (best) out.push({ ...it, box: best.box, from: best.from, to: best.to });
  }
  return out;
}
