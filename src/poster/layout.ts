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

/** 枝の子どうしのすき間（px）。parent は枝の親（根なら null） */
export function gapFor(split: RSplit, isRoot: boolean, parentIsRoot: boolean, density: number): number {
  if (split.dir === 'col') return (isRoot ? GAP.rootY : GAP.innerY) * density;
  return (parentIsRoot ? GAP.colX : GAP.innerX) * density;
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

/** 図の倍率: ブロックの中の幅に合わせ、上限で止める */
export function figureScale(contentW: number, figW: number, maxScale: number): number {
  if (!(figW > 0) || !(contentW > 0)) return 0;
  return Math.max(0.01, Math.min(contentW / figW, maxScale));
}
