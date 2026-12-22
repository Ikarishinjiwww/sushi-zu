/**
 * ポスター座標で測る（祖先の transform: scale() に左右されない offset 系だけを使う）。
 * すべて読むだけ。書くのは呼び出し側。
 */
import type { BlockId, Rect } from '../contracts/content.ts';
import { BLOCK_MIN_W, POSTER_PAD } from '../contracts/design.ts';
import type { PosterMetrics } from '../contracts/poster.ts';

const PX_MM = 25.4 / 96;

/** el の四角（root の左上から） */
export function rectIn(el: HTMLElement, root: HTMLElement): Rect {
  let x = 0;
  let y = 0;
  let cur: HTMLElement | null = el;
  while (cur && cur !== root) {
    x += cur.offsetLeft;
    y += cur.offsetTop;
    const parent = cur.offsetParent as HTMLElement | null;
    if (parent && parent !== root && !root.contains(parent)) break;
    cur = parent;
  }
  return { x, y, w: el.offsetWidth, h: el.offsetHeight };
}

/**
 * 要素の本来の高さ（横ならびの中で縦にのばされた分を除く）。読むだけ。
 * - col の枝: 子の本来の高さの和 + すき間
 * - row の枝: 子の本来の高さのいちばん大きいもの
 * - ブロック: のばされていれば、最後の子の下のふち + 下の余白（ブロックの中身は上から詰めてある）
 */
export function naturalHeight(el: HTMLElement, stretched: boolean): number {
  // 縦の外側の余白（面を張り出させた囲みは負の値）も、流れの中で占める高さに入れる
  const cs0 = getComputedStyle(el);
  const outer = (parseFloat(cs0.marginTop) || 0) + (parseFloat(cs0.marginBottom) || 0);
  return innerNatural(el, stretched) + outer;
}

function growing(el: HTMLElement): boolean {
  return (parseFloat(getComputedStyle(el).flexGrow) || 0) > 0;
}

function innerNatural(el: HTMLElement, stretched: boolean): number {
  const split = el.getAttribute('data-split') != null;
  if (split) {
    const dir = el.getAttribute('data-dir');
    const kids = Array.from(el.children) as HTMLElement[];
    if (dir === 'row') return kids.reduce((m, k) => Math.max(m, naturalHeight(k, true)), 0);
    const gap = parseFloat(getComputedStyle(el).rowGap) || 0;
    // 台紙ありでは、縦に積んだ子がのびる（flex-grow）。のびたブロックは、のびる前の高さで数える
    return kids.reduce((a, k) => a + naturalHeight(k, growing(k)), 0) + gap * Math.max(0, kids.length - 1);
  }
  if (!stretched || el.getAttribute('data-block') == null) return el.offsetHeight;
  const kids = (Array.from(el.children) as HTMLElement[]).filter((k) => {
    const pos = getComputedStyle(k).position;
    return pos !== 'absolute' && pos !== 'fixed';
  });
  const last = kids[kids.length - 1];
  const cs = getComputedStyle(el);
  const tail = parseFloat(cs.paddingBottom) + parseFloat(cs.borderBottomWidth);
  if (!last) return parseFloat(cs.paddingTop) + tail;
  const lcs = getComputedStyle(last);
  return Math.min(el.offsetHeight, last.offsetTop + last.offsetHeight + (parseFloat(lcs.marginBottom) || 0) + tail);
}

export interface Measured {
  metrics: Omit<PosterMetrics, 'fit' | 'fontsReady' | 'figureScale'>;
  /** 手がきの枠を描くための大きさ（data-frame="<id>" の要素） */
  frames: Record<string, { w: number; h: number }>;
}

/** minW: ブロックの幅の下限の上書き（図は内容包の図の幅から決まる。無ければ BLOCK_MIN_W） */
export function measure(root: HTMLElement, sheetH: number, minW?: Partial<Record<BlockId, number>>): Measured {
  const blocks: Partial<Record<BlockId, Rect>> = {};
  const tooNarrow: BlockId[] = [];
  root.querySelectorAll<HTMLElement>('[data-block]').forEach((el) => {
    const id = el.getAttribute('data-block') as BlockId;
    const r = rectIn(el, root);
    blocks[id] = r;
    const min = minW?.[id] ?? BLOCK_MIN_W[id];
    if (typeof min === 'number' && r.w < min - 0.5) tooNarrow.push(id);
  });
  const splits: PosterMetrics['splits'] = {};
  root.querySelectorAll<HTMLElement>('[data-split]').forEach((el) => {
    const id = el.getAttribute('data-split') ?? '';
    const dir = el.getAttribute('data-dir') === 'row' ? 'row' : 'col';
    const kids = Array.from(el.children).filter((c) => !(c as HTMLElement).classList.contains('p-rule')) as HTMLElement[];
    splits[id] = { rect: rectIn(el, root), dir, children: kids.map((k) => rectIn(k, root)) };
  });
  // 中身の高さ（のびる前の、本来の高さ）: 根の col の子の本来の高さ + 最小のすき間
  const flowRoot = root.querySelector<HTMLElement>('.poster-flow > [data-split], .poster-flow > [data-block]');
  const innerH = sheetH - POSTER_PAD.y * 2;
  const overflowY = flowRoot ? Math.round((naturalHeight(flowRoot, false) - innerH) * 10) / 10 : -innerH;
  // 読む文字の下限。2 つに分けて数える（約束 READABLE_MM）:
  //   data-minbody="body"  … 本文の組（段落・表の行・対の b）→ minBodyMm
  //   data-minbody="small" … 行のならび・図のカードの中 → body とあわせて minTextMm
  // 図の中は data-figscale を掛ける。1 行におさめるために縮んだ行は、その縮んだ大きさで数える
  // （縮みはまとまり [data-fg] の --fit で、まとまりの行ぜんぶに data-fit="shrunk" が付く）。
  // 引用文献・謝辞・対の a（わざと小さい脇の声）は数えない。
  let bodyPx = Infinity;
  let textPx = Infinity;
  let textInFig = false;
  root.querySelectorAll<HTMLElement>('[data-minbody]').forEach((el) => {
    if (el.closest('[data-block="refs"], [data-block="shaji"]')) return;
    if (el.closest('.p-pair-a')) return;
    const fig = el.closest<HTMLElement>('[data-figscale]');
    const k = fig ? parseFloat(fig.getAttribute('data-figscale') ?? '1') || 1 : 1;
    let px = parseFloat(getComputedStyle(el).fontSize);
    if (!(Number.isFinite(px) && px > 0)) return;
    el.querySelectorAll<HTMLElement>('[data-fit="shrunk"], [data-fit="broken"]').forEach((line) => {
      const f = parseFloat(getComputedStyle(line).fontSize);
      if (Number.isFinite(f) && f > 0) px = Math.min(px, f);
    });
    px *= k;
    if (el.getAttribute('data-minbody') === 'body') bodyPx = Math.min(bodyPx, px);
    if (px < textPx) {
      textPx = px;
      textInFig = !!fig;
    }
  });
  const mm = (px: number) => (Number.isFinite(px) ? Math.round(px * PX_MM * 100) / 100 : 0);
  const frames: Measured['frames'] = {};
  root.querySelectorAll<HTMLElement>('[data-frame]').forEach((el) => {
    frames[el.getAttribute('data-frame') ?? ''] = { w: el.offsetWidth, h: el.offsetHeight };
  });
  return {
    metrics: {
      blocks,
      splits,
      overflowY,
      tooNarrow,
      minBodyMm: mm(bodyPx),
      minTextMm: mm(textPx),
      ...(Number.isFinite(textPx) ? { minTextAt: textInFig ? ('figure' as const) : ('block' as const) } : {}),
    },
    frames,
  };
}
