/**
 * 向きごとの内容（ContentPack.byOrientation）を当てる、純粋な処理。
 *
 * 描く側（src/poster の Poster）・測る係（probe）・印刷・小さい絵は、ぜんぶ Poster を通るので、
 * Poster の中で packFor を 1 回当てれば、どこでも「その向きの内容」で描かれる。
 * 画面の側で内容を読む所（タイトル案の一覧など）も、向きが決まっているなら packFor を通してから読む。
 */
import type { Block, BlockId, ContentPack } from '../contracts/content.ts';
import type { Orientation } from '../contracts/design.ts';

/** 同じ内容包・同じ向きには、同じもの（同じ参照）を返す（描く側・測る係が参照で覚えているため） */
const cache = new WeakMap<ContentPack, Partial<Record<Orientation, ContentPack>>>();

/** その向きの差しかえを持っているか */
export function hasOrientationOverride(pack: ContentPack | null | undefined, orientation: Orientation): boolean {
  const o = pack?.byOrientation?.[orientation];
  return !!o && ((!!o.blocks && Object.keys(o.blocks).length > 0) || !!o.layout);
}

/**
 * その向きで実際に描く内容包。差しかえが無ければ、同じもの（同じ参照）を返す。
 * 返すものには byOrientation を入れない（もう当ててあるので）。ブロックの差しかえが無く layout だけのときも、元のまま返す。
 * 例外を投げない（形のおかしい差しかえは、無いものとする。形は validatePack が先に確かめている）。
 */
export function packFor(pack: ContentPack, orientation: Orientation): ContentPack {
  try {
    const over = pack?.byOrientation?.[orientation]?.blocks;
    if (!over || typeof over !== 'object' || Object.keys(over).length === 0) return pack;
    let byO = cache.get(pack);
    const hit = byO?.[orientation];
    if (hit) return hit;
    const blocks = { ...pack.blocks } as Record<string, Block | undefined>;
    for (const [id, b] of Object.entries(over) as [BlockId, Block | null | undefined][]) {
      if (b === undefined) continue;
      if (b === null) {
        if (id !== 'title') delete blocks[id];
        continue;
      }
      if (typeof b === 'object') blocks[id] = b;
    }
    const { byOrientation: _drop, ...rest } = pack;
    const out: ContentPack = { ...rest, blocks: blocks as ContentPack['blocks'] };
    if (!byO) cache.set(pack, (byO = {}));
    byO[orientation] = out;
    return out;
  } catch {
    return pack;
  }
}
