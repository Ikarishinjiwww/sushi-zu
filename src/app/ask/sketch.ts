/**
 * 小さな見取り図の四角（0..1）。測る係（probe）が無いときの、ならべ方とふんいきの見本に使う。
 * 測りもの（metrics）があればそれを使い、無ければブロックの高さの見当から組み立てる。
 */
import type { BlockId, Rect } from '../../contracts/content.ts';
import { POSTER_PAD, POSTER_SIZE, isLeaf } from '../../contracts/design.ts';
import type { LayoutNode, Orientation } from '../../contracts/design.ts';

export interface SketchBox {
  x: number;
  y: number;
  w: number;
  h: number;
  block: BlockId;
}

/** ブロックの高さの見当（本文の行の数くらいの、ざっくりした比） */
const EST_H: Record<BlockId, number> = {
  title: 0.55,
  toi: 1.1,
  houhou: 1.2,
  kekka: 2.4,
  dokomade: 0.9,
  chuumoku: 1,
  kousatsu: 1.05,
  genkai: 0.85,
  anata: 0.75,
  refs: 0.45,
  shaji: 0.4,
};

interface Sized {
  h: number;
  place(x: number, y: number, w: number, out: SketchBox[], rowH?: number): void;
}

function build(node: LayoutNode): Sized {
  if (isLeaf(node)) {
    const h = EST_H[node.block] ?? 1;
    return {
      h,
      place: (x, y, w, out, rowH) => out.push({ x, y, w, h: rowH ?? h, block: node.block }),
    };
  }
  const kids = node.children.map(build);
  if (node.dir === 'col') {
    const gap = 0.06;
    const h = kids.reduce((a, k) => a + k.h, 0) + gap * Math.max(0, kids.length - 1);
    return {
      h,
      place: (x, y, w, out, rowH) => {
        // 行の中で高さを伸ばされたら、最後の子を伸ばす
        const extra = rowH !== undefined ? Math.max(0, rowH - h) : 0;
        let cy = y;
        kids.forEach((k, i) => {
          const kh = k.h + (i === kids.length - 1 ? extra : 0);
          k.place(x, cy, w, out, kh);
          cy += kh + gap;
        });
      },
    };
  }
  const gap = 0.05;
  const sum = node.weights.reduce((a, v) => a + (v > 0 ? v : 0), 0) || 1;
  const h = Math.max(...kids.map((k) => k.h));
  return {
    h,
    place: (x, y, w, out, rowH) => {
      const total = w - gap * Math.max(0, kids.length - 1);
      let cx = x;
      kids.forEach((k, i) => {
        const kw = (total * Math.max(0, node.weights[i] ?? 1)) / sum;
        k.place(cx, y, kw, out, rowH ?? h);
        cx += kw + gap;
      });
    },
  };
}

/** 木から見当で組んだ四角（紙の内側に収める。0..1） */
export function estimateBoxes(layout: LayoutNode, orientation: Orientation): SketchBox[] {
  const out: SketchBox[] = [];
  try {
    const root = build(layout);
    const size = POSTER_SIZE[orientation] ?? POSTER_SIZE.landscape;
    const px = POSTER_PAD.x / size.w;
    const py = POSTER_PAD.y / size.h;
    // 幅 1 の座標で組んでから、紙の比に合わせて高さを縮める
    root.place(0, 0, 1, out);
    const usedH = Math.max(root.h, 0.01);
    // 横の単位と縦の単位をそろえる（見当なので、紙の高さいっぱいに広げる）
    const sy = (1 - py * 2) / usedH;
    const sx = 1 - px * 2;
    return out.map((b) => ({ block: b.block, x: px + b.x * sx, w: b.w * sx, y: py + b.y * sy, h: b.h * sy }));
  } catch {
    return [];
  }
}

/** 測りものの四角（ポスター座標）を 0..1 にする */
export function boxesFromMetrics(blocks: Partial<Record<BlockId, Rect>>, orientation: Orientation): SketchBox[] {
  const size = POSTER_SIZE[orientation] ?? POSTER_SIZE.landscape;
  const out: SketchBox[] = [];
  for (const [id, r] of Object.entries(blocks)) {
    if (!r || !(r.w > 0) || !(r.h > 0)) continue;
    out.push({ block: id as BlockId, x: r.x / size.w, y: r.y / size.h, w: r.w / size.w, h: Math.min(r.h / size.h, 1.2) });
  }
  return out;
}
