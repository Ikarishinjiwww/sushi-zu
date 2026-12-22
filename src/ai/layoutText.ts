/**
 * ならべ方の木（LayoutNode）の「かっこの書き方」（読みとり役とやりとりする形）。
 *
 *   col(title, row(col(toi, houhou):880, kekka:2380, col(kousatsu, genkai, anata):880), row(refs:3444, shaji:760))
 *
 * - `名前` はブロック（BLOCK_IDS）。`row(...)` は横にならべる、`col(...)` は縦に積む。
 * - それぞれの後ろの `:数` は、row の中の幅の比（無ければ 1）。col の中では使わない。空白は自由。
 * - 読めない文字・知らない名前・数のおかしいものは null（その案は捨てる。「変えない」にはしない）。
 * 読んだ木は、必ず normalizeLayout(…, いまの木) に通してから使う。
 */
import { BLOCK_IDS } from '../contracts/content.ts';
import type { BlockId } from '../contracts/content.ts';
import { isLeaf } from '../contracts/design.ts';
import type { LayoutNode } from '../contracts/design.ts';

const BLOCKS = new Set<string>(BLOCK_IDS);

/** 幅の比を短く書く（小数 3 けたまで） */
function fmtWeight(w: number): string {
  return String(Math.round(w * 1000) / 1000);
}

/** LayoutNode → かっこの書き方 */
export function formatLayout(node: LayoutNode): string {
  if (isLeaf(node)) return node.block;
  const kids = node.children.map((c, i) => {
    const s = formatLayout(c);
    const w = node.weights[i] ?? 1;
    return node.dir === 'row' && Math.abs(w - 1) > 1e-9 ? `${s}:${fmtWeight(w)}` : s;
  });
  return `${node.dir}(${kids.join(', ')})`;
}

type Tok = { k: 'name'; v: string } | { k: 'num'; v: number } | { k: '(' | ')' | ',' | ':' };

function tokenize(s: string): Tok[] | null {
  const out: Tok[] = [];
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (/\s/.test(c)) {
      i += 1;
      continue;
    }
    if (c === '(' || c === ')' || c === ',' || c === ':') {
      out.push({ k: c });
      i += 1;
      continue;
    }
    const rest = s.slice(i);
    const name = /^[A-Za-z_][A-Za-z0-9_]*/.exec(rest);
    if (name) {
      out.push({ k: 'name', v: name[0] });
      i += name[0].length;
      continue;
    }
    const num = /^(?:\d+(?:\.\d+)?|\.\d+)/.exec(rest);
    if (num) {
      out.push({ k: 'num', v: Number(num[0]) });
      i += num[0].length;
      continue;
    }
    return null;
  }
  return out;
}

/**
 * かっこの書き方 → LayoutNode（枝の id は p1, p2…。normalizeLayout が付け直してよい）。
 * 読めなければ null。空の文字も null（「今の木のまま」は呼ぶ側が決める）。
 */
export function parseLayout(text: string): LayoutNode | null {
  if (typeof text !== 'string' || text.length > 2000) return null;
  const toks = tokenize(text);
  if (!toks || toks.length === 0) return null;
  let p = 0;
  let ids = 0;
  const peek = () => toks[p];

  const node = (depth: number): { n: LayoutNode; w: number } | null => {
    if (depth > 12) return null;
    const t = toks[p];
    if (!t || t.k !== 'name') return null;
    p += 1;
    let n: LayoutNode;
    const name = t.v.toLowerCase();
    if ((name === 'row' || name === 'col') && peek()?.k === '(') {
      p += 1;
      const children: LayoutNode[] = [];
      const weights: number[] = [];
      for (;;) {
        if (peek()?.k === ')') break; // 最後の「,」のあとの ) はゆるす
        const kid = node(depth + 1);
        if (!kid) return null;
        children.push(kid.n);
        weights.push(name === 'row' ? kid.w : 1);
        const nx = peek();
        if (nx?.k === ',') {
          p += 1;
          continue;
        }
        if (nx?.k === ')') break;
        return null;
      }
      p += 1; // ')'
      if (children.length === 0) return null;
      ids += 1;
      n = { id: `p${ids}`, dir: name, children, weights };
    } else {
      if (!BLOCKS.has(t.v)) return null;
      n = { block: t.v as BlockId };
    }
    let w = 1;
    if (peek()?.k === ':') {
      p += 1;
      const num = toks[p];
      if (!num || num.k !== 'num' || !(num.v > 0) || num.v > 100000) return null;
      w = num.v;
      p += 1;
    }
    return { n, w };
  };

  const root = node(0);
  if (!root || p !== toks.length) return null;
  return root.n;
}

/** 木の葉が want のブロックをちょうど 1 回ずつ持っているか（足りない・2 回・よけいなもの） */
export function leafProblems(node: LayoutNode, want: BlockId[]): { missing: BlockId[]; twice: BlockId[]; extra: BlockId[] } {
  const seen = new Map<BlockId, number>();
  const walk = (n: LayoutNode) => {
    if (isLeaf(n)) seen.set(n.block, (seen.get(n.block) ?? 0) + 1);
    else n.children.forEach(walk);
  };
  walk(node);
  const wantSet = new Set(want);
  return {
    missing: want.filter((b) => !seen.has(b)),
    twice: [...seen.entries()].filter(([, c]) => c > 1).map(([b]) => b),
    extra: [...seen.keys()].filter((b) => !wantSet.has(b)),
  };
}
