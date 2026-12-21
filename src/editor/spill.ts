/**
 * はみ出しの札（「紙から x cm はみ出している」）を、舞台の上に浮いている部品（ためしの帯・左下のお知らせ・右下の見え方の道具）に
 * かくれない所に置く計算。DOM を持たない（四角は画面の px。PosterEditor が測って渡す）。
 *
 * 決め方: ふつうは紙の下のふちの、まんなかのすぐ下。重なる部品があれば、その部品の上のふちより上へずらす
 * （横にはずらさない。札は、はみ出している紙のまんなかを指すもの）。舞台の左右のふちからは出さない。
 */
export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

const overlaps = (a: Box, b: Box, gap: number) =>
  a.left < b.left + b.width + gap && b.left < a.left + a.width + gap && a.top < b.top + b.height + gap && b.top < a.top + a.height + gap;

/**
 * 札を、ずらす前の四角 tag から、どれだけずらすか（dx は横、dy は上へ負）。
 * bounds は舞台の四角（左右のふちから出さないため）。上へずらしたせいで、ほかの部品とまた重なれば、それより上へ。
 */
export function placeSpillTag(tag: Box, obstacles: Box[], bounds: Box, gap = 8): { dx: number; dy: number } {
  let dx = 0;
  const minL = bounds.left + gap;
  const maxR = bounds.left + bounds.width - gap;
  if (tag.left < minL) dx = minL - tag.left;
  else if (tag.left + tag.width > maxR) dx = Math.max(minL - tag.left, maxR - (tag.left + tag.width));
  const solid = obstacles.filter((o) => o.width > 0 && o.height > 0);
  let dy = 0;
  // 上へずらすたびに、新しく重なる部品が出るかもしれないので、重ならなくなるまで（部品の数だけ）くり返す
  for (let i = 0; i <= solid.length; i += 1) {
    const cur = { ...tag, left: tag.left + dx, top: tag.top + dy };
    const hit = solid.filter((o) => overlaps(cur, o, gap));
    if (hit.length === 0) break;
    const top = Math.min(...hit.map((o) => o.top));
    dy = top - gap - tag.height - tag.top;
  }
  // 舞台の上のふちより上には出さない
  if (tag.top + dy < bounds.top + gap) dy = bounds.top + gap - tag.top;
  return { dx: Math.round(dx), dy: Math.round(dy) };
}
