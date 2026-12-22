/**
 * 絵（ステッカー・場所の絵）を描く。
 * 線だけの絵（AssetMeta.lineArt）は、絵の画素ではなく「テーマの文字の色」で描く:
 * 文字の色で塗った面を、絵の形（アルファ）で切り抜く（mask-image）。こい色の紙でも線が見え、テーマに合わせて色が変わる。
 */
import { useContext } from 'preact/hooks';
import { Ctx } from './ctx.ts';

/** スタンプを何色で塗るか（reqId の印から）。塗り直さないもの（文字の色のスタンプは lineArt のほう）なら null */
export function stampTint(reqId: string | undefined): 'accent' | 'white' | null {
  const m = typeof reqId === 'string' ? /^stamp:[^:]+:(accent|white):/.exec(reqId) : null;
  return m ? (m[1] as 'accent' | 'white') : null;
}

export function Art({ assetId, alt = '', fit = 'contain' }: { assetId: string; alt?: string; fit?: 'contain' | 'fill' }) {
  const ctx = useContext(Ctx)!;
  const src = ctx.assets.src(assetId);
  if (!src) return null;
  const meta = ctx.assets.meta(assetId);
  // スタンプ（reqId が stamp:<形>:<色>:）は、線の絵と同じ描き方で、色だけ変える。強調の色は、スタイルについていく。
  // 白も絵の形で切り抜いて塗る（作ったスタンプは画素が黒いので、そのまま出すと白くならない）
  const tint = stampTint(meta?.reqId);
  if (meta?.lineArt || tint) {
    const url = `url("${src.replace(/"/g, '%22')}")`;
    return (
      <span
        class={`p-art p-lineart${fit === 'fill' ? ' p-lineart-fill' : ''}`}
        data-tint={tint ?? undefined}
        role={alt ? 'img' : undefined}
        aria-label={alt || undefined}
        aria-hidden={alt ? undefined : 'true'}
        style={{ maskImage: url, WebkitMaskImage: url }}
      />
    );
  }
  return <img class="p-art" src={src} alt={alt} decoding="async" draggable={false} />;
}
