/**
 * 結果の図の、押した所にあるまとまり（figure.ts の key）。
 * 場面の図は、構図ごとに置き場所がちがう（内容包の四角のとおりなのは basho だけ）ので、描いてある要素の data-group を読む。
 * もとの図は data-group を持たないので、内容包の四角で見る。
 */
import { isSceneFigure, type FigureBlock, type SceneFigureBlock } from '../../contracts/content.ts';
import { groupAt } from './figure.ts';

/** その要素がじかに持つ文字が、その点にあるとき、その行の高さ（無ければ null） */
function textAt(el: Element, x: number, y: number): number | null {
  for (const n of el.childNodes) {
    if (n.nodeType !== Node.TEXT_NODE || !n.textContent?.trim()) continue;
    const r = document.createRange();
    r.selectNodeContents(n);
    for (const b of r.getClientRects()) if (x >= b.left && x <= b.right && y >= b.top && y <= b.bottom) return b.height;
  }
  return null;
}

/** その点にある要素のうち、図の中で、いちばん手前のまとまり。舞台のポスターは押せない（pointer-events: none）ので、読むあいだだけ押せるようにする */
function groupUnder(fig: HTMLElement, x: number, y: number): string | null {
  const slot = fig.closest<HTMLElement>('.ui-poster-slot');
  const was = slot?.style.pointerEvents ?? '';
  if (slot) slot.style.pointerEvents = 'auto';
  try {
    let first: string | null = null;
    let text: { g: string; h: number } | null = null;
    for (const el of document.elementsFromPoint(x, y)) {
      if (!fig.contains(el)) continue;
      const g = el.closest('[data-group]')?.getAttribute('data-group');
      if (!g) continue;
      first ??= g;
      // 文字の上を押したら、その文字のまとまり。部品の空きや、大きな数字の行の高さが、となりの小さい見出しに重なるので、
      // 文字が 2 つ重なっていれば、小さいほう
      const h = textAt(el, x, y);
      if (h !== null && (!text || h < text.h)) text = { g, h };
    }
    return text?.g ?? first;
  } finally {
    if (slot) slot.style.pointerEvents = was;
  }
}

export function pressedGroup(fig: HTMLElement, block: FigureBlock | SceneFigureBlock, clientX: number, clientY: number): string | null {
  if (isSceneFigure(block)) {
    const g = groupUnder(fig, clientX, clientY);
    // 四角のとおりに置く構図では、要素のすきま（帯の地など）も四角で分かる。ほかの構図では、四角はちがう場所を指すので使わない
    if (g || fig.dataset.comp !== 'basho') return g;
  }
  const r = fig.getBoundingClientRect();
  if (!(r.width > 0) || !(r.height > 0)) return null;
  return groupAt(block, ((clientX - r.left) / r.width) * block.size.w, ((clientY - r.top) / r.height) * block.size.h);
}
