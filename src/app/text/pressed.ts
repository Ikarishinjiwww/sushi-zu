/**
 * ポスターの、押した所にある文と、結果の図ならそのまとまり（figure.ts の key）。
 * 場面の図は、構図ごとに置き場所がちがう（内容包の四角のとおりなのは basho だけ）ので、描いてある要素の data-group を読む。
 * もとの図は data-group を持たないので、内容包の四角で見る。
 */
import { isSceneFigure, type BlockId, type ContentPack, type FigureBlock, type SceneFigureBlock } from '../../contracts/content.ts';
import { groupAt } from './figure.ts';

/** その要素がじかに持つ文字が、その点にあるとき、その文字と、行の高さ（無ければ null） */
function textAt(el: Element, x: number, y: number): { text: string; h: number } | null {
  for (const n of el.childNodes) {
    if (n.nodeType !== Node.TEXT_NODE || !n.textContent?.trim()) continue;
    const r = document.createRange();
    r.selectNodeContents(n);
    for (const b of r.getClientRects()) if (x >= b.left && x <= b.right && y >= b.top && y <= b.bottom) return { text: n.textContent.trim(), h: b.height };
  }
  return null;
}

/** 舞台のポスターは押せない（pointer-events: none）ので、読むあいだだけ押せるようにして、その点の要素を手前から */
function elementsUnder(poster: HTMLElement, x: number, y: number): Element[] {
  const slot = poster.closest<HTMLElement>('.ui-poster-slot');
  const was = slot?.style.pointerEvents ?? '';
  if (slot) slot.style.pointerEvents = 'auto';
  try {
    return document.elementsFromPoint(x, y).filter((el) => poster.contains(el));
  } finally {
    if (slot) slot.style.pointerEvents = was;
  }
}

/**
 * 欄を探すための文字。協力者の呼び名（文の中では {A}）と、1 字だけの文字（かぎかっこなど）は、それだけでは欄が分からないので、
 * となりの文字か、その行の文字にする
 */
function wordsAt(el: Element, text: string): string {
  const who = el.closest('.p-attr') ?? el.closest('.p-who');
  if (who) {
    const near = [who.previousSibling, who.nextSibling].map((n) => n?.textContent?.trim() ?? '').find((t) => Array.from(t).length > 1);
    return near ?? text;
  }
  return Array.from(text).length > 1 ? text : (el.parentElement?.textContent?.trim() || text);
}

export interface PressedSpot {
  block: BlockId;
  /** 結果の図のまとまり（figure.ts の key）。図でなければ null */
  group: string | null;
  /** 押した文字（1 つづき）。文字の上でなければ null。欄を探すためだけに、この画面の中で使う */
  text: string | null;
}

/** ポスターの、押した所。どのブロックの上でもなければ null */
export function pressedSpot(poster: HTMLElement, pack: ContentPack, x: number, y: number): PressedSpot | null {
  const els = elementsUnder(poster, x, y);
  const root = els.map((el) => el.closest<HTMLElement>('[data-block]')).find((b) => !!b);
  if (!root) return null;
  const block = root.dataset.block as BlockId;
  // 文字の上を押したら、その文字のまとまり。部品の空きや、大きな数字の行の高さが、となりの小さい見出しに重なるので、
  // 文字が 2 つ重なっていれば、小さいほう
  let hit: { el: Element; text: string; h: number } | null = null;
  let first: string | null = null;
  for (const el of els) {
    if (!root.contains(el)) continue;
    first ??= groupOf(el);
    const t = textAt(el, x, y);
    if (t && (!hit || t.h < hit.h)) hit = { el, ...t };
  }
  const text = hit ? wordsAt(hit.el, hit.text) : null;
  const b = pack.blocks.kekka;
  if (block !== 'kekka' || !b) return { block, group: null, text };
  const drawn = (hit ? groupOf(hit.el) : null) ?? first;
  return { block, group: drawn ?? byRect(root, b, x, y), text };
}

const groupOf = (el: Element): string | null => el.closest('[data-group]')?.getAttribute('data-group') ?? null;

/** 四角のとおりに置く図（もとの図・basho）は、要素のすきま（帯の地など）も四角で分かる。ほかの構図では、四角はちがう場所を指すので使わない */
function byRect(root: HTMLElement, block: FigureBlock | SceneFigureBlock, x: number, y: number): string | null {
  const fig = root.querySelector<HTMLElement>('.p-fig');
  if (!fig || (isSceneFigure(block) && fig.dataset.comp !== 'basho')) return null;
  const r = fig.getBoundingClientRect();
  if (!(r.width > 0) || !(r.height > 0)) return null;
  return groupAt(block, ((x - r.left) / r.width) * block.size.w, ((y - r.top) / r.height) * block.size.h);
}
