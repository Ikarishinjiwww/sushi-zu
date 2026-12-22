/**
 * 描き役に渡す参照の絵を、白地にのせた不透明の絵にする（長辺 1024px まで）。
 *
 * なぜ: 透明つきの PNG を参照に渡すと、返ってくる絵の透明がこわれることが多い（統括の実測: 9 枚中 8 枚）。
 * 白地にのせてから渡すと、こわれない（確かめた 13 枚ぜんぶ、ふちの透明度 0）。
 * ルームの絵（透明つき）・紙に描いた絵の写真・タッチの見本、どれもこの道を通す。
 *
 * ブラウザでは canvas で（webp も JPEG も読める。書き出しは JPEG で軽く）。
 * canvas の無い所（テストの node）では、PNG を自前で読み、白地にのせて PNG で書き出す。
 */
import { base64ToBytes, bytesToBase64, decodePng, encodePng, Raster } from './png.ts';

/** 参照の長辺の上限（描き役の絵の大きさと同じ） */
export const REF_MAX_SIDE = 1024;

/** RGBA を白地にのせ、長辺 maxSide までに縮める（面積の平均）。どの点も不透明になる */
export function flattenRgba(src: { w: number; h: number; data: ArrayLike<number> }, maxSide = REF_MAX_SIDE): Raster {
  const k = Math.max(1, Math.max(src.w, src.h) / maxSide);
  const w = Math.max(1, Math.round(src.w / k));
  const h = Math.max(1, Math.round(src.h / k));
  const out = new Raster(w, h);
  const d = src.data;
  for (let y = 0; y < h; y += 1) {
    const y0 = Math.floor((y * src.h) / h);
    const y1 = Math.max(y0 + 1, Math.floor(((y + 1) * src.h) / h));
    for (let x = 0; x < w; x += 1) {
      const x0 = Math.floor((x * src.w) / w);
      const x1 = Math.max(x0 + 1, Math.floor(((x + 1) * src.w) / w));
      let r = 0;
      let g = 0;
      let b = 0;
      let n = 0;
      for (let sy = y0; sy < y1; sy += 1) {
        for (let sx = x0; sx < x1; sx += 1) {
          const i = (sy * src.w + sx) * 4;
          const a = d[i + 3] / 255;
          // 白（255）の上に重ねる
          r += d[i] * a + 255 * (1 - a);
          g += d[i + 1] * a + 255 * (1 - a);
          b += d[i + 2] * a + 255 * (1 - a);
          n += 1;
        }
      }
      const o = (y * w + x) * 4;
      out.data[o] = Math.round(r / n);
      out.data[o + 1] = Math.round(g / n);
      out.data[o + 2] = Math.round(b / n);
      out.data[o + 3] = 255;
    }
  }
  return out;
}

const DATA_URL = /^data:(image\/[a-z+.-]+);base64,([A-Za-z0-9+/=]+)$/;

const canUseCanvas = () =>
  typeof createImageBitmap === 'function' && (typeof OffscreenCanvas !== 'undefined' || typeof document !== 'undefined');

async function blobToDataUrl(b: Blob): Promise<string> {
  return `data:${b.type};base64,${bytesToBase64(new Uint8Array(await b.arrayBuffer()))}`;
}

/** ブラウザ: canvas で白地にのせて、JPEG で書き出す */
async function flattenByCanvas(mime: string, bytes: Uint8Array): Promise<string | null> {
  const bmp = await createImageBitmap(new Blob([bytes as BlobPart], { type: mime }));
  try {
    const k = Math.max(1, Math.max(bmp.width, bmp.height) / REF_MAX_SIDE);
    const w = Math.max(1, Math.round(bmp.width / k));
    const h = Math.max(1, Math.round(bmp.height / k));
    const off = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : null;
    const el = off ? null : Object.assign(document.createElement('canvas'), { width: w, height: h });
    const g = (off ? off.getContext('2d') : el!.getContext('2d')) as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
    if (!g) return null;
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, w, h);
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = 'high';
    g.drawImage(bmp, 0, 0, w, h);
    if (off) {
      const b = await off.convertToBlob({ type: 'image/jpeg', quality: 0.92 });
      return b.size > 0 ? await blobToDataUrl(b) : null;
    }
    const url = el!.toDataURL('image/jpeg', 0.92);
    return url.startsWith('data:image/jpeg') ? url : null;
  } finally {
    bmp.close();
  }
}

/**
 * data URL の絵を、白地にのせた不透明の絵（data URL、PNG か JPEG）にする。読めなければ null。例外は出さない。
 */
export async function flattenRef(url: string): Promise<string | null> {
  try {
    const m = DATA_URL.exec(typeof url === 'string' ? url : '');
    if (!m) return null;
    const mime = m[1];
    const bytes = base64ToBytes(m[2]);
    if (bytes.length < 8) return null;
    if (canUseCanvas()) {
      try {
        const out = await flattenByCanvas(mime, bytes);
        if (out) return out;
      } catch {
        /* 下の自前の道で試す */
      }
    }
    const img = await decodePng(bytes);
    if (img) return `data:image/png;base64,${bytesToBase64(await encodePng(flattenRgba(img)))}`;
    // JPEG は透明を持たない（canvas の無い所では、大きさだけはそのまま）
    if (mime === 'image/jpeg') return url;
    return null;
  } catch {
    return null;
  }
}
