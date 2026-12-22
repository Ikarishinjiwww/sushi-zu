/**
 * 絵（ステッカー・場所の絵）を描く。
 * 線だけの絵（AssetMeta.lineArt）は、絵の画素ではなく「テーマの文字の色」で描く:
 * 文字の色で塗った面を、絵の形（アルファ）で切り抜く（mask-image）。こい色の紙でも線が見え、テーマに合わせて色が変わる。
 */
import { useContext } from 'preact/hooks';
import { Ctx } from './ctx.ts';

export function Art({ assetId, alt = '', fit = 'contain' }: { assetId: string; alt?: string; fit?: 'contain' | 'fill' }) {
  const ctx = useContext(Ctx)!;
  const src = ctx.assets.src(assetId);
  if (!src) return null;
  const meta = ctx.assets.meta(assetId);
  // 強調の色のスタンプ（reqId が stamp:<形>:accent: で始まる）は、線の絵と同じ描き方で、色だけ強調の色に（スタイルについていく）
  const accentStamp = typeof meta?.reqId === 'string' && /^stamp:[^:]+:accent:/.test(meta.reqId);
  if (meta?.lineArt || accentStamp) {
    const url = `url("${src.replace(/"/g, '%22')}")`;
    return (
      <span
        class={`p-art p-lineart${fit === 'fill' ? ' p-lineart-fill' : ''}`}
        data-tint={accentStamp ? 'accent' : undefined}
        role={alt ? 'img' : undefined}
        aria-label={alt || undefined}
        aria-hidden={alt ? undefined : 'true'}
        style={{ maskImage: url, WebkitMaskImage: url }}
      />
    );
  }
  return <img class="p-art" src={src} alt={alt} decoding="async" draggable={false} />;
}
