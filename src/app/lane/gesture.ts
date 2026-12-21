/**
 * 引っぱる・スクロールする・タップする の見分け（純粋な処理）。
 *
 * マウス: 押して 5px 動いたら引っぱる。
 * 指・ペン: レーンは横にスクロールするので、横に動いたらスクロールにまかせる。
 *   - 少し押さえたまま（holdMs）動かさなければ、持ち上がる（長押し）
 *   - はっきり縦に引き出したら（pullMin）、すぐ持ち上がる
 *   - それより先に横（か斜め）に動いたら、スクロール（引っぱらない）
 *   縦にスクロールする一覧（出てきた案）では、縦と横を入れかえて考える。
 */
import type { SlotId } from '../../contracts/design.ts';
import { SLOT_IDS } from '../../contracts/design.ts';

export const GESTURE = {
  mouseSlop: 5,
  touchSlop: 9,
  holdMs: 280,
  /** 縦に引き出したと見なす長さ（px） */
  pullMin: 14,
  /** 縦の動きが横の何倍あれば「縦に引き出した」か */
  pullRatio: 1.5,
} as const;

export type PointerKind = 'mouse' | 'touch' | 'pen';
export type Decision = 'pending' | 'drag' | 'scroll';

export function pointerKind(t: string | undefined): PointerKind {
  return t === 'touch' ? 'touch' : t === 'pen' ? 'pen' : 'mouse';
}

/**
 * 押してから dx, dy 動き、dt ms たったとき、どうするか。
 * axis = その場所がスクロールする向き（レーンは 'x'、縦にならんだ一覧は 'y'）。その向きと直角に引き出すと持ち上がる
 */
export function decide(kind: PointerKind, dx: number, dy: number, dt: number, axis: 'x' | 'y' = 'x'): Decision {
  const ax = Math.abs(axis === 'x' ? dx : dy);
  const ay = Math.abs(axis === 'x' ? dy : dx);
  const dist = Math.hypot(dx, dy);
  if (kind === 'mouse') return dist >= GESTURE.mouseSlop ? 'drag' : 'pending';
  if (ay >= GESTURE.pullMin && ay >= ax * GESTURE.pullRatio) return 'drag';
  if (dist >= GESTURE.touchSlop) {
    // 長押しで持ち上がる前に動いた。縦にはっきりでなければスクロール
    return ay >= ax * GESTURE.pullRatio ? 'pending' : 'scroll';
  }
  return dt >= GESTURE.holdMs ? 'drag' : 'pending';
}

// ───── 落とす先 ─────

/** 落とす先の印（DOM の属性）。ほかの担当が印を付けるときも、これを使う */
export const DROP_ATTR = {
  /** 場所のタイル: data-drop-slot="participant:A" など */
  slot: 'data-drop-slot',
  /** ことばでたのむ欄: data-ask-drop */
  ask: 'data-ask-drop',
  /** 舞台: data-drop-stage（無ければ data-testid="stage"） */
  stage: 'data-drop-stage',
  /** いま上にあるものに付ける（見た目のため） */
  over: 'data-drop-over',
} as const;

export const DROP_SELECTOR = {
  slot: `[${DROP_ATTR.slot}]`,
  ask: `[${DROP_ATTR.ask}]`,
  stage: `[${DROP_ATTR.stage}], [data-testid="stage"]`,
};

export interface ElementLike {
  closest(selector: string): ElementLike | null;
  getAttribute(name: string): string | null;
}

export type DropTarget<E extends ElementLike = ElementLike> =
  | { kind: 'slot'; slot: SlotId; el: E }
  | { kind: 'ask'; el: E }
  | { kind: 'stage'; el: E }
  | null;

/** 指（ポインター）の下の要素から、落とす先を決める。内側の印が先 */
export function resolveDrop<E extends ElementLike>(hit: E | null): DropTarget<E> {
  if (!hit) return null;
  const slotEl = hit.closest(DROP_SELECTOR.slot) as E | null;
  if (slotEl) {
    const v = slotEl.getAttribute(DROP_ATTR.slot);
    if (v && (SLOT_IDS as string[]).includes(v)) return { kind: 'slot', slot: v as SlotId, el: slotEl };
  }
  const askEl = hit.closest(DROP_SELECTOR.ask) as E | null;
  if (askEl) return { kind: 'ask', el: askEl };
  const stageEl = hit.closest(DROP_SELECTOR.stage) as E | null;
  if (stageEl) return { kind: 'stage', el: stageEl };
  return null;
}
