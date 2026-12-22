/**
 * タイルの木 → 描く木（純粋な処理）。
 * - 内容包に無いブロック、flags.anata が false の anata は描かない
 * - 子が無くなった枝は消える。子が 1 つになった枝は、その子として振る舞う
 * - 根は必ず col
 * 幅は CSS の flex と同じ式で前もって計算できる（図の倍率を測らずに決めるため）。
 */
import type { BlockId, ContentPack } from '../contracts/content.ts';
import { GAP, POSTER_PAD, POSTER_SIZE, isLeaf } from '../contracts/design.ts';
import type { DesignState, LayoutNode, Orientation } from '../contracts/design.ts';

export type RLeaf = { kind: 'leaf'; block: BlockId };
export type RSplit = { kind: 'split'; id: string; dir: 'row' | 'col'; children: RNode[]; weights: number[] };
export type RNode = RLeaf | RSplit;

export function presentBlocks(pack: ContentPack, flags: DesignState['flags']): Set<BlockId> {
  const out = new Set<BlockId>();
  const blocks = (pack && pack.blocks) || ({} as ContentPack['blocks']);
  for (const [id, b] of Object.entries(blocks)) {
    if (!b || typeof b !== 'object') continue;
    if (id === 'anata' && !flags.anata) continue;
    out.add(id as BlockId);
  }
  return out;
}

function prune(node: LayoutNode, present: Set<BlockId>, depth: number): RNode | null {
  if (depth > 16 || !node) return null;
  if (isLeaf(node)) return present.has(node.block) ? { kind: 'leaf', block: node.block } : null;
  const children: RNode[] = [];
  const weights: number[] = [];
  (node.children || []).forEach((c, i) => {
    const r = prune(c, present, depth + 1);
    if (!r) return;
    children.push(r);
    const w = node.weights?.[i];
    weights.push(typeof w === 'number' && Number.isFinite(w) && w > 0 ? w : 1);
  });
  if (children.length === 0) return null;
  if (children.length === 1) return children[0];
  return { kind: 'split', id: String(node.id), dir: node.dir === 'row' ? 'row' : 'col', children, weights };
}

/** 描く木。根は col（何も無ければ空の col） */
export function pruneLayout(layout: LayoutNode, present: Set<BlockId>): RSplit {
  const r = prune(layout, present, 0);
  if (!r) return { kind: 'split', id: 'root', dir: 'col', children: [], weights: [] };
  if (r.kind === 'split' && r.dir === 'col') return r;
  return { kind: 'split', id: r.kind === 'split' ? `${r.id}-root` : 'root', dir: 'col', children: [r], weights: [1] };
}

/**
 * 台紙ありのときの、カードの寸法（px。density を掛ける前）。
 *   padX・padY … カードのふちから文字までの余白
 *   gutter     … カードとカードのあいだに見える台紙の幅（縦も横も同じにする）
 * 縦のすき間は gutter + 2 × padY にする（カードは上下に padY だけ張り出す。文字の位置は張り出しの無いときと同じ）。
 * 横のすき間は今までどおり（GAP.colX・innerX）。編集の側（src/editor/tree.ts）が同じ式で幅を出しているので、幅を変えない。
 * そのぶん横は、となりのカードとのあいだで (すき間 − gutter) / 2 だけ張り出し、残りを内側の余白にする。
 */
export const GROUND_CARD = { padX: 32, padY: 26, gutter: 26 };

/** 枝の子どうしのすき間（px）。parent は枝の親（根なら null）。ground = 台紙あり（縦のすき間だけ変わる） */
export function gapFor(split: RSplit, isRoot: boolean, parentIsRoot: boolean, density: number, ground = false): number {
  if (split.dir === 'col') {
    if (ground) return (GROUND_CARD.gutter + 2 * GROUND_CARD.padY) * density;
    return (isRoot ? GAP.rootY : GAP.innerY) * density;
  }
  return (parentIsRoot ? GAP.colX : GAP.innerX) * density;
}

/** ブロックの四辺の、となりとのすき間（px）。null = 流れのふち（その先は紙の余白） */
export interface Sides {
  l: number | null;
  r: number | null;
  t: number | null;
  b: number | null;
}

/** ブロックごとの四辺のすき間（台紙ありのカードの張り出しを決めるため。純粋な処理） */
export function blockSides(root: RSplit, density: number, ground: boolean): Partial<Record<BlockId, Sides>> {
  const out: Partial<Record<BlockId, Sides>> = {};
  const walk = (n: RNode, s: Sides, isRoot: boolean, parentIsRoot: boolean) => {
    if (n.kind === 'leaf') {
      out[n.block] = s;
      return;
    }
    const gap = gapFor(n, isRoot, parentIsRoot, density, ground);
    const last = n.children.length - 1;
    n.children.forEach((c, i) => {
      const cs: Sides =
        n.dir === 'row'
          ? { l: i > 0 ? gap : s.l, r: i < last ? gap : s.r, t: s.t, b: s.b }
          : { l: s.l, r: s.r, t: i > 0 ? gap : s.t, b: i < last ? gap : s.b };
      walk(c, cs, false, isRoot);
    });
  };
  walk(root, { l: null, r: null, t: null, b: null }, true, false);
  return out;
}

/** ブロックごとの幅（px、ポスター座標）。CSS の flex（basis 0・grow = weight）と同じ式 */
export function blockWidths(root: RSplit, orientation: Orientation, density: number): Partial<Record<BlockId, number>> {
  const out: Partial<Record<BlockId, number>> = {};
  const innerW = POSTER_SIZE[orientation].w - POSTER_PAD.x * 2;
  const walk = (n: RNode, w: number, isRoot: boolean, parentIsRoot: boolean) => {
    if (n.kind === 'leaf') {
      out[n.block] = w;
      return;
    }
    const gap = gapFor(n, isRoot, parentIsRoot, density);
    if (n.dir === 'col') {
      n.children.forEach((c) => walk(c, w, false, isRoot));
      return;
    }
    const sum = n.weights.reduce((a, v) => a + v, 0) || 1;
    const free = w - gap * (n.children.length - 1);
    n.children.forEach((c, i) => walk(c, (free * n.weights[i]) / sum, false, isRoot));
  };
  walk(root, innerW, true, false);
  return out;
}

/** 葉を読む順に */
export function rLeaves(n: RNode): BlockId[] {
  return n.kind === 'leaf' ? [n.block] : n.children.flatMap(rLeaves);
}

/** 「これまで → 3人の語り」の組（pair）を左右 2 列にする、ブロックの内側の幅の下限と、1 列の幅の下限（px、文字の倍率 1 のとき） */
export const PAIRS_MIN_W = 1700;
export const PAIR_COL_MIN_W = 800;

/** 列の間（px）。ブロックの中の列どうし（根より深い row）と同じ決まり */
export function pairsGap(density: number): number {
  return GAP.innerX * density;
}

/** pair を左右 2 列にならべる幅か。文字が大きいほど、広い幅が要る */
export function pairsSideBySide(contentW: number, scale: number, density: number): boolean {
  return contentW >= PAIRS_MIN_W * scale && (contentW - pairsGap(density)) / 2 >= PAIR_COL_MIN_W * scale;
}

/** つづいて 2 つある pair の、はじめの番号。3 つ以上つづくときは、上下に積むまま */
export function pairRuns(kinds: readonly (string | undefined)[]): number[] {
  const out: number[] = [];
  for (let i = 0; i < kinds.length; i += 1) {
    if (kinds[i] !== 'pair') continue;
    let j = i;
    while (kinds[j] === 'pair') j += 1;
    if (j - i === 2) out.push(i);
    i = j;
  }
  return out;
}

/** 図の倍率: ブロックの中の幅に合わせ、上限で止める */
export function figureScale(contentW: number, figW: number, maxScale: number): number {
  if (!(figW > 0) || !(contentW > 0)) return 0;
  return Math.max(0.01, Math.min(contentW / figW, maxScale));
}
