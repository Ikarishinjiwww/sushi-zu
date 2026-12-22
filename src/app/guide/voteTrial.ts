/**
 * タイトル案・向きのプレビュー（「投票 → ホストが決定」で決まるもの）の印。
 *
 * なぜ: タイトルと向きは、投票とホストの決定だけで決まる。プレビューの帯に「全員に反映」があると、
 * 決定のあとでも、決定の前から開いていたメンバーのプレビューから決まった案が書きかわってしまう（R が 2 回出した）。
 * そこで、この種類のプレビューは、帯の主ボタンを、メンバー「この案に投票」・ホスト「この案に決定」にする。
 *
 * 約束（contracts の TryState）は変えずに、当てる関数（apply）に印を付ける（tryOut は apply をそのまま持つ）。
 */
import type { TitleVariantId } from '../../contracts/content.ts';
import type { Orientation } from '../../contracts/design.ts';

export type VoteTrial = { kind: 'title'; value: TitleVariantId } | { kind: 'orientation'; value: Orientation };

const marks = new WeakMap<object, VoteTrial>();

/** apply に「投票で決まるもののプレビュー」の印を付けて、そのまま返す */
export function markVoteTrial<T extends object>(apply: T, v: VoteTrial): T {
  marks.set(apply, v);
  return apply;
}

/** いまのプレビューが、投票で決まるもののプレビューなら、その中身 */
export function voteTrialOf(t: { apply: unknown } | null | undefined): VoteTrial | null {
  if (!t || typeof t.apply !== 'function') return null;
  return marks.get(t.apply as object) ?? null;
}

const overflow = new WeakSet<object>();
/** 文字をいちばん小さくしても入りきらないプレビュー（「全員に反映」の前に 1 回たずねる）の印 */
export function markOverflowTrial<T extends object>(apply: T): T {
  overflow.add(apply);
  return apply;
}
export function isOverflowTrial(t: { apply: unknown } | null | undefined): boolean {
  return !!t && typeof t.apply === 'function' && overflow.has(t.apply as object);
}

/** ホストの「この案に決定」の中身。それぞれのパネルが、自分の決め方（答えごと当てる・お祝いの印など）を置く */
export const decideHooks: { title?: (id: TitleVariantId) => void; orientation?: (o: Orientation) => void } = {};
