/**
 * ステッカー（自由に置いた絵）。back = 文字の下、front = 文字の上。
 */
import type { BlockId, Rect } from '../contracts/content.ts';
import type { Sticker } from '../contracts/design.ts';
import type { PosterAssets, PosterMode } from '../contracts/poster.ts';
import { Art } from './Art.tsx';

export function stickerBox(
  s: Sticker,
  blocks: Partial<Record<BlockId, Rect>>,
  aspect: number | null,
): { x: number; y: number; w: number; h: number | null } {
  const a = s.anchor !== 'page' ? blocks[s.anchor] : undefined;
  const ox = a ? a.x : 0;
  const oy = a ? a.y : 0;
  return { x: ox + s.x, y: oy + s.y, w: s.w, h: aspect && aspect > 0 ? s.w / aspect : null };
}

export function Stickers({
  layer,
  stickers,
  blocks,
  assets,
}: {
  layer: 'back' | 'front';
  stickers: Record<string, Sticker>;
  blocks: Partial<Record<BlockId, Rect>>;
  assets: PosterAssets;
  /** どのモードでも同じに描く（絵の作られ方は出さない） */
  mode?: PosterMode;
}) {
  const list = Object.values(stickers || {})
    .filter((s) => s && s.layer === layer)
    .sort((a, b) => a.z - b.z || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return (
    <div class={layer === 'back' ? 'poster-back' : 'poster-front'}>
      {list.map((s) => {
        const src = assets.src(s.assetId);
        if (!src) return null;
        const meta = assets.meta(s.assetId);
        const aspect = meta && meta.w > 0 && meta.h > 0 ? meta.w / meta.h : null;
        const b = stickerBox(s, blocks, aspect);
        return (
          <div
            key={s.id}
            class="p-sticker"
            data-sticker={s.id}
            data-lineart={meta?.lineArt ? '1' : undefined}
            style={{
              left: `${b.x}px`,
              top: `${b.y}px`,
              width: `${b.w}px`,
              height: b.h != null ? `${b.h}px` : undefined,
              transform: s.rot ? `rotate(${s.rot}deg)` : undefined,
              zIndex: String(Math.round(s.z) || 0),
            }}
          >
            <Art assetId={s.assetId} alt={meta?.label ?? ''} fit="fill" />
          </div>
        );
      })}
    </div>
  );
}
