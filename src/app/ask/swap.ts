/**
 * 絵の案をクリックしたとき、どこに入れるか。
 *   場所（「Aさんのマーク」など）についてのリクエスト → その場所に入れる
 *   ポスターに置いてある絵についてのリクエスト       → その場で入れかえる（まんなかと大きさはそのまま。新しく置かない。lane の swapAsset）
 *   ほか                                             → ポスターの空いている所に置く
 * 入れかえたあと、同じリクエストの別の案を押したら、もう一度その場で入れかわる（3 つを見くらべられる）。
 */
import type { AiOptions, AiRequest } from '../../contracts/ai.ts';
import { SLOT_IDS, type SlotId } from '../../contracts/design.ts';
import type { AppContextX } from '../context.ts';
import { assignSlot, placeOnSheet, swapAsset, usesOf } from '../lane/index.ts';

function slotOf(req: AiRequest): SlotId | null {
  return (SLOT_IDS as readonly string[]).includes(req.target) ? (req.target as SlotId) : null;
}

/** いま、このリクエストの案で入れかわる絵（元の絵か、さっき入れかえた別の案）。無ければ null */
export function swapTarget(ctx: AppContextX, req: AiRequest, options: AiOptions | undefined): string | null {
  const from = req.about?.assetId;
  if (!from) return null;
  const d = ctx.store.design.value;
  const ids = [from, ...(options?.cards ?? []).flatMap((c) => (c.kind === 'image' ? [c.assetId] : []))];
  return ids.find((id) => {
    const u = usesOf(d, id);
    return u.stickers.length + u.slots.length > 0;
  }) ?? null;
}

export type UseResult = 'placed' | 'swapped' | 'slot' | 'same' | null;

export function applyImage(ctx: AppContextX, req: AiRequest, options: AiOptions | undefined, assetId: string): UseResult {
  const slot = slotOf(req);
  if (slot) return assignSlot(ctx, slot, assetId) ? 'slot' : null;
  const from = swapTarget(ctx, req, options);
  if (!from) return placeOnSheet(ctx, assetId) ? 'placed' : null;
  if (from === assetId) return 'same';
  return swapAsset(ctx, from, assetId) ? 'swapped' : null;
}
