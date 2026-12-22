import { BLOCK_NAMES } from '../../contracts/content.ts';
import { packFor } from '../../content/index.ts';
import type { AppContextX } from '../context.ts';
import type { TextTarget } from './open.ts';

/** 画面での呼び名: ブロックは「問い」、タイトルは案の名前（「問いかけ」） */
export function blockLabel(ctx: AppContextX, t: Pick<TextTarget, 'block' | 'variant'>): string {
  if (t.block !== 'title') return BLOCK_NAMES[t.block];
  const v = packFor(ctx.packs.pack.value, ctx.store.design.value.orientation).blocks.title.variants.find((x) => x.id === t.variant);
  return v?.label ?? BLOCK_NAMES.title;
}
