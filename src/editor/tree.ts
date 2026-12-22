/**
 * タイルの木を変える純粋な処理（ブロックを動かす・境目を動かす・置ける場所を探す）。
 *
 * 幅の計算は、ポスター（src/poster/layout.ts の pruneLayout + blockWidths）と同じ式で行う:
 *   - 描かれないブロック（内容包に無い・シールの欄をしまった）は、木から外して考える
 *   - 子が 1 つになった枝は、その子として振る舞う
 *   - row の子の幅 = (幅 − すき間) × weight / Σweight（CSS の flex: 1 1 0 と同じ）
 * どの関数も入力を変えず、normalizeLayout を通しても変わらない木を返す。
 */
import { BLOCK_IDS } from '../contracts/content.ts';
import type { BlockId } from '../contracts/content.ts';
import { BLOCK_MIN_W, GAP, blockMinWidth, POSTER_PAD, POSTER_SIZE, isLeaf, normalizeLayout } from '../contracts/design.ts';
import type { LayoutLeaf, LayoutNode, LayoutSplit, Orientation } from '../contracts/design.ts';

export type Edge = 'left' | 'right' | 'top' | 'bottom';
export const EDGES: Edge[] = ['left', 'right', 'top', 'bottom'];

/** どこに落とすか: ブロック・枝（id）・紙そのもの */
export type DropTarget = { block: BlockId } | { split: string } | 'sheet';

export interface TreeEnv {
  orientation: Orientation;
  /** theme.density（すき間の倍率） */
  density: number;
  /** 描かれているブロック。省くと木の中のすべて */
  present?: ReadonlySet<BlockId> | null;
  /**
   * その向きで描く内容包（packFor を当てたもの）。図の幅の下限は内容包ごと・向きごとにちがう（blockMinWidth）。
   * 省くと、決め打ちの BLOCK_MIN_W のまま。
   */
  pack?: MinPack | null;
}

/** blockMinWidth が読む所だけ（内容包の形に頼りすぎない） */
type MinPack = Parameters<typeof blockMinWidth>[1];

/** ブロックのいちばん狭くできる幅（内容包があれば、それに合わせる） */
function minOf(id: BlockId, pack?: MinPack | null): number {
  try {
    return pack ? blockMinWidth(id, pack) : (BLOCK_MIN_W[id] ?? 0);
  } catch {
    return BLOCK_MIN_W[id] ?? 0;
  }
}

export interface Drop {
  /** 同じ置き方を表す短い文字列（'block:toi:left' など） */
  key: string;
  target: DropTarget;
  edge: Edge;
  /** 落としたあとの木 */
  tree: LayoutNode;
}

/** 幅の下限に足す、ほんの少しのゆとり（丸めの誤差で下限を割らないため） */
const SLACK = 0.5;
const EPS = 1e-6;

// ───────────── 描かれる形（ポスターと同じ見方） ─────────────

export interface VLeaf {
  kind: 'leaf';
  block: BlockId;
}
export interface VSplit {
  kind: 'split';
  /** もとの木の枝（根を包んだ仮の枝なら null） */
  node: LayoutSplit | null;
  dir: 'row' | 'col';
  children: VNode[];
  /** children に対応する、もとの枝の children の番号 */
  idx: number[];
  weights: number[];
}
export type VNode = VLeaf | VSplit;

function allBlocks(tree: LayoutNode): Set<BlockId> {
  const out = new Set<BlockId>();
  const walk = (n: LayoutNode) => {
    if (isLeaf(n)) out.add(n.block);
    else n.children.forEach(walk);
  };
  walk(tree);
  return out;
}

function presentOf(tree: LayoutNode, env: Partial<TreeEnv> | undefined): ReadonlySet<BlockId> {
  return env?.present ?? allBlocks(tree);
}

/** 描かれる形にする（pruneLayout と同じ規則。もとの枝への参照を残す） */
export function viewTree(tree: LayoutNode, present: ReadonlySet<BlockId>): VSplit {
  const prune = (n: LayoutNode, depth: number): VNode | null => {
    if (!n || depth > 16) return null;
    if (isLeaf(n)) return present.has(n.block) ? { kind: 'leaf', block: n.block } : null;
    const children: VNode[] = [];
    const idx: number[] = [];
    const weights: number[] = [];
    (n.children || []).forEach((c, i) => {
      const r = prune(c, depth + 1);
      if (!r) return;
      children.push(r);
      idx.push(i);
      const w = n.weights?.[i];
      weights.push(typeof w === 'number' && Number.isFinite(w) && w > 0 ? w : 1);
    });
    if (children.length === 0) return null;
    if (children.length === 1) return children[0];
    return { kind: 'split', node: n, dir: n.dir === 'row' ? 'row' : 'col', children, idx, weights };
  };
  const r = prune(tree, 0);
  if (!r) return { kind: 'split', node: null, dir: 'col', children: [], idx: [], weights: [] };
  if (r.kind === 'split' && r.dir === 'col') return r;
  return { kind: 'split', node: null, dir: 'col', children: [r], idx: [0], weights: [1] };
}

export function gapOf(dir: 'row' | 'col', isRoot: boolean, parentIsRoot: boolean, density: number): number {
  if (dir === 'col') return (isRoot ? GAP.rootY : GAP.innerY) * density;
  return (parentIsRoot ? GAP.colX : GAP.innerX) * density;
}

export function innerWidth(orientation: Orientation): number {
  return POSTER_SIZE[orientation].w - POSTER_PAD.x * 2;
}

/** 描かれる形のある節の、いちばん狭くできる幅 */
function vMin(v: VNode, isRoot: boolean, parentIsRoot: boolean, density: number, pack?: MinPack | null): number {
  if (v.kind === 'leaf') return minOf(v.block, pack);
  if (v.children.length === 0) return 0;
  if (v.dir === 'col') return Math.max(...v.children.map((c) => vMin(c, false, isRoot, density, pack)));
  const gap = gapOf('row', isRoot, parentIsRoot, density);
  return v.children.reduce((a, c) => a + vMin(c, false, isRoot, density, pack), 0) + gap * (v.children.length - 1);
}

/**
 * 木（根）の、いちばん狭くできる幅（px）。row = 子の和 + すき間、col = 子のいちばん大きいもの。
 * これが紙の内側の幅をこえていれば、どう weights を変えてもどこかのブロックが下限を割る。
 */
export function minWidth(tree: LayoutNode, env?: Partial<TreeEnv>): number {
  const v = viewTree(tree, presentOf(tree, env));
  return vMin(v, true, false, env?.density ?? 1, env?.pack);
}

export interface Geometry {
  /** ブロックの幅 */
  blocks: Partial<Record<BlockId, number>>;
  /** 描かれる枝の幅（id ごと） */
  splits: Record<string, number>;
  /** もとの木の節 → 幅（描かれない節は入らない。子が 1 つにつぶれた枝は、その子と同じ幅） */
  nodes: Map<LayoutNode, number>;
  view: VSplit;
}

/** 描かれたときの幅を計算する（ポスターの blockWidths と同じ値になる） */
export function geometry(tree: LayoutNode, env: TreeEnv): Geometry {
  const present = presentOf(tree, env);
  const view = viewTree(tree, present);
  const blocks: Partial<Record<BlockId, number>> = {};
  const splits: Record<string, number> = {};
  const vw = new Map<VNode, number>();
  const walk = (v: VNode, w: number, isRoot: boolean, parentIsRoot: boolean) => {
    vw.set(v, w);
    if (v.kind === 'leaf') {
      blocks[v.block] = w;
      return;
    }
    if (v.node) splits[v.node.id] = w;
    if (v.dir === 'col') {
      v.children.forEach((c) => walk(c, w, false, isRoot));
      return;
    }
    const gap = gapOf('row', isRoot, parentIsRoot, env.density);
    const sum = v.weights.reduce((a, x) => a + x, 0) || 1;
    const free = w - gap * (v.children.length - 1);
    v.children.forEach((c, i) => walk(c, (free * v.weights[i]) / sum, false, isRoot));
  };
  walk(view, innerWidth(env.orientation), true, false);

  // もとの木の節ごとの幅（つぶれた枝は、その中の描かれる節と同じ幅）
  const nodes = new Map<LayoutNode, number>();
  const leafW = new Map<BlockId, number>();
  for (const [k, w] of Object.entries(blocks)) leafW.set(k as BlockId, w as number);
  const splitV = new Map<LayoutSplit, number>();
  vw.forEach((w, v) => {
    if (v.kind === 'split' && v.node) splitV.set(v.node, w);
  });
  const fill = (n: LayoutNode): number | null => {
    if (isLeaf(n)) {
      const w = leafW.get(n.block);
      if (w !== undefined) nodes.set(n, w);
      return w ?? null;
    }
    let only: number | null = null;
    for (const c of n.children) {
      const w = fill(c);
      if (w !== null && only === null) only = w;
    }
    const own = splitV.get(n);
    const w = own ?? only;
    if (w !== null) nodes.set(n, w);
    return w;
  };
  fill(tree);
  return { blocks, splits, nodes, view };
}

/** 描かれるブロックがどれも下限以上か */
export function fitsMin(tree: LayoutNode, env: TreeEnv, tol = 0.01): boolean {
  const g = geometry(tree, env);
  for (const [id, w] of Object.entries(g.blocks)) {
    if ((w as number) < minOf(id as BlockId, env.pack) - tol) return false;
  }
  return true;
}

// ───────────── 木の小さな道具 ─────────────

function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

function splitIds(tree: LayoutNode): Set<string> {
  const out = new Set<string>();
  const walk = (n: LayoutNode) => {
    if (isLeaf(n)) return;
    out.add(n.id);
    n.children.forEach(walk);
  };
  walk(tree);
  return out;
}

/** 決まった順に、まだ使っていない id を出す（同じ木からは、いつも同じ id） */
function idMaker(tree: LayoutNode): () => string {
  const used = splitIds(tree);
  let n = 0;
  return () => {
    let id = '';
    do {
      n += 1;
      id = `s${n}`;
    } while (used.has(id));
    used.add(id);
    return id;
  };
}

interface Found {
  node: LayoutNode;
  parent: LayoutSplit | null;
  index: number;
}

function find(tree: LayoutNode, pred: (n: LayoutNode) => boolean): Found | null {
  let out: Found | null = null;
  const walk = (n: LayoutNode, parent: LayoutSplit | null, index: number) => {
    if (out) return;
    if (pred(n)) {
      out = { node: n, parent, index };
      return;
    }
    if (!isLeaf(n)) n.children.forEach((c, i) => walk(c, n, i));
  };
  walk(tree, null, -1);
  return out;
}

function findBlock(tree: LayoutNode, block: BlockId): Found | null {
  return find(tree, (n) => isLeaf(n) && n.block === block);
}

function findSplit(tree: LayoutNode, id: string): Found | null {
  return find(tree, (n) => !isLeaf(n) && n.id === id);
}

/** 形だけ（id と weights を除いた）の文字列。同じ置き方かを比べる */
export function shapeKey(n: LayoutNode): string {
  if (isLeaf(n)) return n.block;
  return `${n.dir === 'row' ? 'R' : 'C'}(${n.children.map(shapeKey).join(',')})`;
}

const round2 = (v: number) => Math.round(v * 100) / 100;

// ───────────── 幅を下限に合わせる ─────────────

/**
 * row の子の幅を、下限を割らないように配り直す（割っていない row はそのまま）。
 * 割っている row では、まず全員に下限を配り、残りを「いまの幅 − 下限」の比で配る。
 * 書きかえるのは weights だけ（木の形は変えない）。tree はこの中で書きかえる。
 */
function fitInPlace(tree: LayoutNode, env: TreeEnv, only?: LayoutSplit | null): void {
  const present = presentOf(tree, env);
  const view = viewTree(tree, present);
  const d = env.density;
  const walk = (v: VNode, w: number, isRoot: boolean, parentIsRoot: boolean, active: boolean) => {
    if (v.kind === 'leaf') return;
    const on = active || (only != null && v.node === only);
    if (v.dir === 'col') {
      v.children.forEach((c) => walk(c, w, false, isRoot, on));
      return;
    }
    const gap = gapOf('row', isRoot, parentIsRoot, d);
    const n = v.children.length;
    const free = w - gap * (n - 1);
    const sum = v.weights.reduce((a, x) => a + x, 0) || 1;
    let shares = v.weights.map((x) => (free * x) / sum);
    const mins = v.children.map((c) => vMin(c, false, isRoot, d, env.pack) + SLACK);
    const bad = shares.some((s, i) => s < mins[i] - EPS);
    if (on && bad && v.node) {
      const total = mins.reduce((a, x) => a + x, 0);
      let next: number[];
      if (total >= free) {
        // どう配っても足りない: 下限の比で配る（いちばんましな形）
        next = mins.map((m) => (free * m) / total);
      } else {
        const extra = free - total;
        const surplus = shares.map((s, i) => Math.max(0, s - mins[i]));
        const ss = surplus.reduce((a, x) => a + x, 0);
        next = mins.map((m, i) => m + (ss > EPS ? (extra * surplus[i]) / ss : extra / n));
      }
      writeWeights(v, next);
      shares = next;
    }
    v.children.forEach((c, i) => walk(c, shares[i], false, isRoot, on));
  };
  walk(view, innerWidth(env.orientation), true, false, only == null);
}

/** 描かれる子の幅（px）を、もとの枝の weights に書く。描かれない子の weights は、同じ比のまま大きさをそろえる */
function writeWeights(v: VSplit, px: number[]): void {
  const node = v.node;
  if (!node) return;
  const oldVisible = v.idx.reduce((a, i) => a + (node.weights[i] ?? 1), 0) || 1;
  const newVisible = px.reduce((a, x) => a + x, 0);
  const k = newVisible / oldVisible;
  const shown = new Set(v.idx);
  node.weights = node.children.map((_, i) => {
    if (shown.has(i)) return Math.max(0.01, round2(px[v.idx.indexOf(i)]));
    const w = node.weights[i];
    return Math.min(100000, Math.max(0.01, round2((typeof w === 'number' && w > 0 ? w : 1) * k)));
  });
}

/** 下限を割っている row を直した木を返す（割っていなければ同じ形・同じ weights） */
export function fitWeights(tree: LayoutNode, env: TreeEnv): LayoutNode {
  const t = clone(normalizeLayout(tree));
  fitInPlace(t, env);
  return normalizeLayout(t);
}

// ───────────── ブロックを動かす ─────────────

function isSameTarget(a: DropTarget, b: DropTarget): boolean {
  if (a === 'sheet' || b === 'sheet') return a === b;
  if ('block' in a && 'block' in b) return a.block === b.block;
  if ('split' in a && 'split' in b) return a.split === b.split;
  return false;
}

export function dropKey(target: DropTarget, edge: Edge): string {
  if (target === 'sheet') return `sheet:${edge}`;
  if ('block' in target) return `block:${target.block}:${edge}`;
  return `split:${target.split}:${edge}`;
}

/**
 * block を target の edge 側へ動かした木を返す。置けない（target が無い・自分自身）なら null。
 * - left / right: target の横に置く（target の親が row ならその中へ、col なら target と 2 つの row を作る）
 * - top / bottom: target の上・下に置く（親が col ならその中へ、row なら 2 つの col を作る）
 * - 'sheet': 紙の上・下は根の最初・最後へ。左・右は、紙全体の横に 1 列で置く
 * 置いたあと、下限を割る row があれば幅を配り直す（env があれば）。
 * widths は、いまの幅（動かすブロックの幅をなるべく保つため）。省くと env から計算する。
 */
export function moveBlock(
  tree: LayoutNode,
  block: BlockId,
  target: DropTarget,
  edge: Edge,
  env: TreeEnv = { orientation: 'landscape', density: 1 },
  widths?: Partial<Record<BlockId, number>>,
): LayoutNode | null {
  if (target !== 'sheet' && 'block' in target && target.block === block) return null;
  const t = clone(normalizeLayout(tree));
  const fresh = idMaker(t);
  const geo = geometry(t, env);
  const myW = widths?.[block] ?? geo.blocks[block] ?? BLOCK_MIN_W[block] ?? 600;
  const minB = minOf(block, env.pack);
  const present = presentOf(t, env);

  // 1. 抜く（枝はつぶさない。あとで normalize がならす）
  const at = findBlock(t, block);
  if (!at || !at.parent) return null;
  const leaf = at.node as LayoutLeaf;
  at.parent.children.splice(at.index, 1);
  at.parent.weights.splice(at.index, 1);

  const horizontal = edge === 'left' || edge === 'right';
  const before = edge === 'left' || edge === 'top';
  const d = env.density;

  /** 幅 W の場所を、B と相手（下限 minT）で分けるときの B の幅 */
  const share = (W: number, gap: number, minT: number) => {
    const hi = W - gap - minT;
    if (hi < minB) return Math.max(1, (W - gap) / 2);
    // いまの幅を保つ。ただし相手より広くはしない（下限がそれを求めるときだけ広く）
    const want = Math.min(myW, Math.max((W - gap) / 2, minB));
    return Math.min(hi, Math.max(minB, want));
  };

  // 2. 置く
  if (target === 'sheet' || ('split' in target && findSplit(t, target.split)?.parent === null)) {
    const root = t as LayoutSplit;
    if (target !== 'sheet' && root.id !== target.split) return null;
    if (!horizontal) {
      if (before) {
        root.children.unshift(leaf);
        root.weights.unshift(1);
      } else {
        root.children.push(leaf);
        root.weights.push(1);
      }
    } else {
      const W = innerWidth(env.orientation);
      const gap = GAP.colX * d;
      const restMin = minWidth({ id: '_', dir: 'col', children: root.children, weights: root.weights }, { ...env, present });
      const b = share(W, gap, restMin);
      const rest: LayoutSplit = { id: fresh(), dir: 'col', children: root.children, weights: root.weights };
      const row: LayoutSplit = {
        id: fresh(),
        dir: 'row',
        children: before ? [leaf, rest] : [rest, leaf],
        weights: before ? [b, W - gap - b] : [W - gap - b, b],
      };
      root.children = [row];
      root.weights = [1];
    }
  } else {
    const found = 'block' in target ? findBlock(t, target.block) : findSplit(t, target.split);
    if (!found || !found.parent) return null;
    const { node: T, parent: P, index: i } = found;
    if (!isLeaf(T) && T.children.length === 0) return null;
    if (!isLeaf(T) && !layoutHasPresent(T, present)) return null;
    const WT = geo.nodes.get(T);
    if (horizontal) {
      if (P.dir === 'row') {
        // 親の row の中へ。いまの weights を px に直してから、相手の幅を分ける
        const pw = rowPx(P, geo, present);
        const gap = GAP.innerX * d;
        const tW = pw[i];
        const minT = nodeMin(T, env, present);
        const b = share(tW, gap, minT);
        pw[i] = Math.max(1, tW - gap - b);
        const pos = before ? i : i + 1;
        P.children.splice(pos, 0, leaf);
        pw.splice(pos, 0, b);
        P.weights = pw.map((x) => Math.max(0.01, round2(x)));
      } else {
        const W = WT ?? innerWidth(env.orientation);
        const gap = (P === t ? GAP.colX : GAP.innerX) * d;
        const minT = nodeMin(T, env, present);
        const b = share(W, gap, minT);
        if (!isLeaf(T) && T.dir === 'row') {
          // 相手がもう row なら、その端に入れる（枝の id を保つ）
          const tw = rowPx(T, geo, present);
          const sum = tw.reduce((a, x) => a + x, 0) || 1;
          const k = (W - gap - b) / sum;
          const px = tw.map((x) => x * k);
          if (before) {
            T.children.unshift(leaf);
            px.unshift(b);
          } else {
            T.children.push(leaf);
            px.push(b);
          }
          T.weights = px.map((x) => Math.max(0.01, round2(x)));
        } else {
          const row: LayoutSplit = {
            id: fresh(),
          dir: 'row',
          children: before ? [leaf, T] : [T, leaf],
            weights: before ? [b, W - gap - b] : [W - gap - b, b],
          };
          P.children[i] = row;
        }
      }
    } else if (P.dir === 'col') {
      P.children.splice(before ? i : i + 1, 0, leaf);
      P.weights.splice(before ? i : i + 1, 0, 1);
    } else if (!isLeaf(T) && T.dir === 'col') {
      // 相手がもう col なら、その端に入れる（枝の id を保つ）
      if (before) {
        T.children.unshift(leaf);
        T.weights.unshift(1);
      } else {
        T.children.push(leaf);
        T.weights.push(1);
      }
    } else {
      const col: LayoutSplit = { id: fresh(), dir: 'col', children: before ? [leaf, T] : [T, leaf], weights: [1, 1] };
      P.children[i] = col;
    }
  }

  // 3. ならして、下限を割る row を直す
  const fitted = clone(normalizeLayout(t));
  fitInPlace(fitted, env);
  return normalizeLayout(fitted);
}

function layoutHasPresent(n: LayoutNode, present: ReadonlySet<BlockId>): boolean {
  if (isLeaf(n)) return present.has(n.block);
  return n.children.some((c) => layoutHasPresent(c, present));
}

function nodeMin(n: LayoutNode, env: TreeEnv, present: ReadonlySet<BlockId>): number {
  if (isLeaf(n)) return present.has(n.block) ? minOf(n.block, env.pack) : 0;
  const v = viewTree({ id: '_w', dir: 'col', children: [n], weights: [1] }, present);
  // 仮の根の子として測る（入れ子の row のすき間は innerX）
  const only = v.children[0];
  if (!only) return 0;
  return vMin(only, false, false, env.density, env.pack);
}

/** row の子の幅（px）。描かれない子は、いまの 1 weight あたりの px で換算する */
function rowPx(P: LayoutSplit, geo: Geometry, present: ReadonlySet<BlockId>): number[] {
  let pxPerW = 0;
  let n = 0;
  P.children.forEach((c, i) => {
    const w = geo.nodes.get(c);
    if (w !== undefined && layoutHasPresent(c, present)) {
      pxPerW += w / (P.weights[i] || 1);
      n += 1;
    }
  });
  pxPerW = n > 0 ? pxPerW / n : 1;
  return P.children.map((c, i) => {
    const w = layoutHasPresent(c, present) ? geo.nodes.get(c) : undefined;
    return w !== undefined ? w : (P.weights[i] || 1) * pxPerW;
  });
}

/**
 * block を動かせる場所をすべて返す。下限を割る置き方・いまと同じ形になる置き方は入れない。
 * 相手は、描かれているブロック（自分以外）、描かれている枝（根以外）、紙。それぞれ 4 辺。
 */
export function validDrops(tree: LayoutNode, block: BlockId, widths: Partial<Record<BlockId, number>> | null, env: TreeEnv): Drop[] {
  const base = normalizeLayout(tree);
  const present = presentOf(base, env);
  if (!present.has(block)) return [];
  const shape0 = shapeKey(viewShape(base, present));
  const targets: DropTarget[] = ['sheet'];
  const view = viewTree(base, present);
  const walk = (v: VNode, isRoot: boolean) => {
    if (v.kind === 'leaf') {
      if (v.block !== block) targets.push({ block: v.block });
      return;
    }
    if (!isRoot && v.node) targets.push({ split: v.node.id });
    v.children.forEach((c) => walk(c, false));
  };
  walk(view, true);
  const out: Drop[] = [];
  const seen = new Set<string>();
  for (const target of targets) {
    for (const edge of EDGES) {
      const next = moveBlock(base, block, target, edge, env, widths ?? undefined);
      if (!next) continue;
      if (shapeKey(viewShape(next, present)) === shape0) continue;
      if (!fitsMin(next, env)) continue;
      const key = dropKey(target, edge);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ key, target, edge, tree: next });
    }
  }
  return out;
}

/** 描かれる形（つぶれた枝をならしたもの）を、比べるための木にする */
function viewShape(tree: LayoutNode, present: ReadonlySet<BlockId>): LayoutNode {
  const v = viewTree(tree, present);
  const back = (n: VNode): LayoutNode => {
    if (n.kind === 'leaf') return { block: n.block };
    const kids: LayoutNode[] = [];
    for (const c of n.children) {
      const k = back(c);
      // 同じ向きの入れ子は、描くと見分けがつかない（すき間だけちがう）ので、ならして比べる
      if (!isLeaf(k) && k.dir === n.dir) kids.push(...k.children);
      else kids.push(k);
    }
    return { id: 'x', dir: n.dir, children: kids, weights: kids.map(() => 1) };
  };
  return back(v);
}

export { isSameTarget };

// ───────────── 境目を動かす・weights を決める ─────────────

/** splitId の枝の weights を置きかえた木（長さがちがう・正でない値があれば、もとのまま） */
export function setWeights(tree: LayoutNode, splitId: string, weights: number[]): LayoutNode {
  const t = clone(normalizeLayout(tree));
  const f = findSplit(t, splitId);
  if (!f) return t;
  const s = f.node as LayoutSplit;
  if (!Array.isArray(weights) || weights.length !== s.children.length) return t;
  if (!weights.every((w) => typeof w === 'number' && Number.isFinite(w) && w > 0)) return t;
  if (s.dir === 'col') return t;
  s.weights = weights.map((w) => Math.min(100000, Math.max(0.01, w)));
  return normalizeLayout(t);
}

export interface DividerResult {
  tree: LayoutNode;
  /** 実際に動いた量（px。下限で止まると、求めた量より小さい） */
  delta: number;
  /** 下限で止まった */
  atLimit: boolean;
  /** 動かせる範囲（px。いまの位置からの量） */
  range: [number, number];
}

/**
 * row の枝 splitId の、描かれている子 gap と gap+1 のあいだの境目を delta px 動かす。
 * 動かすのは両どなりの 2 つだけ。どちらも下限で止まる。中の入れ子の row も下限を割らないように配り直す。
 * つねにドラッグを始めたときの木から計算する（ずれがたまらない）。
 */
export function moveDivider(tree: LayoutNode, splitId: string, gap: number, delta: number, env: TreeEnv): DividerResult | null {
  const t = clone(normalizeLayout(tree));
  const present = presentOf(t, env);
  const view = viewTree(t, present);
  const d = env.density;
  let hit: { v: VSplit; w: number; isRoot: boolean; parentIsRoot: boolean } | null = null;
  const walk = (v: VNode, w: number, isRoot: boolean, parentIsRoot: boolean) => {
    if (v.kind === 'leaf' || hit) return;
    if (v.node && v.node.id === splitId) {
      hit = { v, w, isRoot, parentIsRoot };
      return;
    }
    if (v.dir === 'col') {
      v.children.forEach((c) => walk(c, w, false, isRoot));
      return;
    }
    const g = gapOf('row', isRoot, parentIsRoot, d);
    const sum = v.weights.reduce((a, x) => a + x, 0) || 1;
    const free = w - g * (v.children.length - 1);
    v.children.forEach((c, i) => walk(c, (free * v.weights[i]) / sum, false, isRoot));
  };
  walk(view, innerWidth(env.orientation), true, false);
  if (!hit) return null;
  const { v, w, isRoot, parentIsRoot } = hit as { v: VSplit; w: number; isRoot: boolean; parentIsRoot: boolean };
  if (v.dir !== 'row' || gap < 0 || gap >= v.children.length - 1) return null;
  const g = gapOf('row', isRoot, parentIsRoot, d);
  const free = w - g * (v.children.length - 1);
  const sum = v.weights.reduce((a, x) => a + x, 0) || 1;
  const shares = v.weights.map((x) => (free * x) / sum);
  const minA = vMin(v.children[gap], false, isRoot, d, env.pack) + SLACK;
  const minB = vMin(v.children[gap + 1], false, isRoot, d, env.pack) + SLACK;
  const lo = Math.min(0, minA - shares[gap]);
  const hi = Math.max(0, shares[gap + 1] - minB);
  const want = Number.isFinite(delta) ? delta : 0;
  const dd = Math.min(hi, Math.max(lo, want));
  const next = shares.slice();
  next[gap] += dd;
  next[gap + 1] -= dd;
  writeWeights(v, next);
  // 中の入れ子だけ直す（ほかの row はさわらない）
  fitInPlace(t, env, v.node);
  return { tree: normalizeLayout(t), delta: dd, atLimit: Math.abs(dd - want) > 0.5, range: [lo, hi] };
}

// ───────────── 落としたあとの形の見本（だいたいの四角） ─────────────

export interface RectLike {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * 木を描いたときの、ブロックのだいたいの四角（ポスター座標）。
 * 幅は正確。高さは、いまの高さから見積もる（文字のブロックは幅に反比例、図は幅に比例、題目はそのまま）。
 * ドラッグ中の「落としたらこうなる」のうすい見本に使う。
 */
export function previewRects(tree: LayoutNode, env: TreeEnv, now: Partial<Record<BlockId, RectLike>>): Partial<Record<BlockId, RectLike>> {
  const present = presentOf(tree, env);
  const view = viewTree(tree, present);
  const d = env.density;
  const out: Partial<Record<BlockId, RectLike>> = {};
  const height = (b: BlockId, w: number): number => {
    const r = now[b];
    if (!r || r.w <= 0) return 400;
    if (b === 'title') return r.h;
    const k = w / r.w;
    if (b === 'kekka') return r.h * Math.min(1.6, Math.max(0.4, k));
    return r.h * Math.min(2.2, Math.max(0.45, 1 / k));
  };
  // 1 回目: 高さ。2 回目: 位置
  const hOf = new Map<VNode, number>();
  const measureH = (v: VNode, w: number, isRoot: boolean, parentIsRoot: boolean): number => {
    let h: number;
    if (v.kind === 'leaf') h = height(v.block, w);
    else if (v.dir === 'col') {
      const g = gapOf('col', isRoot, parentIsRoot, d);
      h = v.children.reduce((a, c) => a + measureH(c, w, false, isRoot), 0) + g * Math.max(0, v.children.length - 1);
    } else {
      const g = gapOf('row', isRoot, parentIsRoot, d);
      const sum = v.weights.reduce((a, x) => a + x, 0) || 1;
      const free = w - g * (v.children.length - 1);
      h = Math.max(0, ...v.children.map((c, i) => measureH(c, (free * v.weights[i]) / sum, false, isRoot)));
    }
    hOf.set(v, h);
    return h;
  };
  const place = (v: VNode, x: number, y: number, w: number, hAvail: number, isRoot: boolean, parentIsRoot: boolean) => {
    if (v.kind === 'leaf') {
      out[v.block] = { x, y, w, h: hAvail };
      return;
    }
    if (v.dir === 'col') {
      const g = gapOf('col', isRoot, parentIsRoot, d);
      let cy = y;
      v.children.forEach((c) => {
        const h = hOf.get(c) ?? 0;
        place(c, x, cy, w, h, false, isRoot);
        cy += h + g;
      });
      return;
    }
    const g = gapOf('row', isRoot, parentIsRoot, d);
    const sum = v.weights.reduce((a, x2) => a + x2, 0) || 1;
    const free = w - g * (v.children.length - 1);
    let cx = x;
    v.children.forEach((c, i) => {
      const cw = (free * v.weights[i]) / sum;
      // 横ならびの子は、行の高さまでのびる
      place(c, cx, y, cw, hAvail, false, isRoot);
      cx += cw + g;
    });
  };
  const W = innerWidth(env.orientation);
  const H = measureH(view, W, true, false);
  place(view, POSTER_PAD.x, POSTER_PAD.y, W, H, true, false);
  return out;
}

/** テスト・確認用: 木の葉がちょうど 1 回ずつ、BLOCK_IDS をすべて含むか */
export function hasEveryBlockOnce(tree: LayoutNode): boolean {
  const seen: BlockId[] = [];
  const walk = (n: LayoutNode) => {
    if (isLeaf(n)) seen.push(n.block);
    else n.children.forEach(walk);
  };
  walk(tree);
  return seen.length === BLOCK_IDS.length && new Set(seen).size === BLOCK_IDS.length && BLOCK_IDS.every((b) => seen.includes(b));
}

// ───────────── 入れ替え（ほかのブロックのまんなかに落とす） ─────────────

/**
 * block と other の場所を取りかえた木。取りかえると幅の下限を割る（図や題字のせまい所に入る）なら null。
 * 文章でいっぱいのポスターでは「入れる」と列の長さが大きく変わってはみ出しやすい。入れ替えは列の長さがあまり変わらない。
 */
export function swapBlocks(tree: LayoutNode, block: BlockId, other: BlockId, env: TreeEnv): LayoutNode | null {
  if (block === other) return null;
  const t = clone(normalizeLayout(tree));
  let a: { block: BlockId } | null = null;
  let b: { block: BlockId } | null = null;
  const walk = (n: LayoutNode) => {
    if (isLeaf(n)) {
      if (n.block === block) a = n as { block: BlockId };
      else if (n.block === other) b = n as { block: BlockId };
      return;
    }
    n.children.forEach(walk);
  };
  walk(t);
  if (!a || !b) return null;
  (a as { block: BlockId }).block = other;
  (b as { block: BlockId }).block = block;
  if (!fitsMin(t, env)) return null;
  return t;
}
