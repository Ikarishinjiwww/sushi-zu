/**
 * 小さな PNG の道具（練習用の描き役が使う）。canvas に頼らないので、テスト（node）でもブラウザでも同じ絵になる。
 */

// ───── 絵を描く台（RGBA、透明から始まる） ─────

export class Raster {
  readonly w: number;
  readonly h: number;
  readonly data: Uint8Array;
  constructor(w: number, h: number) {
    this.w = w;
    this.h = h;
    this.data = new Uint8Array(w * h * 4);
  }

  /** inside(x, y) が真の点を塗る（4×4 の副標本でふちをなめらかにする） */
  fill(inside: (x: number, y: number) => boolean, rgb: [number, number, number], box?: { x0: number; y0: number; x1: number; y1: number }) {
    const x0 = Math.max(0, Math.floor(box?.x0 ?? 0));
    const y0 = Math.max(0, Math.floor(box?.y0 ?? 0));
    const x1 = Math.min(this.w, Math.ceil(box?.x1 ?? this.w));
    const y1 = Math.min(this.h, Math.ceil(box?.y1 ?? this.h));
    for (let y = y0; y < y1; y += 1) {
      for (let x = x0; x < x1; x += 1) {
        // 四すみと中心が同じなら、副標本はいらない（ふちだけ細かく見る）
        const c0 = inside(x, y);
        const same = c0 === inside(x + 1, y) && c0 === inside(x, y + 1) && c0 === inside(x + 1, y + 1) && c0 === inside(x + 0.5, y + 0.5);
        let n = 0;
        if (same) n = c0 ? 16 : 0;
        else for (let sy = 0; sy < 4; sy += 1) for (let sx = 0; sx < 4; sx += 1) if (inside(x + (sx + 0.5) / 4, y + (sy + 0.5) / 4)) n += 1;
        if (n === 0) continue;
        const a = n / 16;
        const i = (y * this.w + x) * 4;
        const da = this.data[i + 3] / 255;
        const oa = a + da * (1 - a);
        for (let c = 0; c < 3; c += 1) {
          this.data[i + c] = Math.round((rgb[c] * a + this.data[i + c] * da * (1 - a)) / (oa || 1));
        }
        this.data[i + 3] = Math.round(oa * 255);
      }
    }
  }
}

// ───── PNG にする ─────

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) c = CRC_TABLE[(c ^ bytes[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function adler32(bytes: Uint8Array): number {
  let a = 1;
  let b = 0;
  for (let i = 0; i < bytes.length; i += 1) {
    a = (a + bytes[i]) % 65521;
    b = (b + a) % 65521;
  }
  return ((b << 16) | a) >>> 0;
}

/** 圧縮しない zlib（CompressionStream が無いとき） */
function zlibStored(raw: Uint8Array): Uint8Array {
  const blocks = Math.ceil(raw.length / 65535) || 1;
  const out = new Uint8Array(2 + raw.length + blocks * 5 + 4);
  out[0] = 0x78;
  out[1] = 0x01;
  let o = 2;
  for (let b = 0; b < blocks; b += 1) {
    const start = b * 65535;
    const len = Math.min(65535, raw.length - start);
    out[o++] = b === blocks - 1 ? 1 : 0;
    out[o++] = len & 255;
    out[o++] = len >>> 8;
    out[o++] = ~len & 255;
    out[o++] = (~len >>> 8) & 255;
    out.set(raw.subarray(start, start + len), o);
    o += len;
  }
  const ad = adler32(raw);
  out[o++] = ad >>> 24;
  out[o++] = (ad >>> 16) & 255;
  out[o++] = (ad >>> 8) & 255;
  out[o++] = ad & 255;
  return out;
}

async function zlib(raw: Uint8Array): Promise<Uint8Array> {
  try {
    if (typeof CompressionStream !== 'undefined') {
      const stream = new Blob([raw as BlobPart]).stream().pipeThrough(new CompressionStream('deflate'));
      return new Uint8Array(await new Response(stream).arrayBuffer());
    }
  } catch {
    /* 圧縮しないで作る */
  }
  return zlibStored(raw);
}

function chunk(type: string, body: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + body.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, body.length);
  for (let i = 0; i < 4; i += 1) out[4 + i] = type.charCodeAt(i);
  out.set(body, 8);
  view.setUint32(8 + body.length, crc32(out.subarray(4, 8 + body.length)));
  return out;
}

export async function encodePng(r: Raster): Promise<Uint8Array> {
  const raw = new Uint8Array((r.w * 4 + 1) * r.h);
  for (let y = 0; y < r.h; y += 1) {
    raw[y * (r.w * 4 + 1)] = 0;
    raw.set(r.data.subarray(y * r.w * 4, (y + 1) * r.w * 4), y * (r.w * 4 + 1) + 1);
  }
  const ihdr = new Uint8Array(13);
  const v = new DataView(ihdr.buffer);
  v.setUint32(0, r.w);
  v.setUint32(4, r.h);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', await zlib(raw)), chunk('IEND', new Uint8Array(0))];
  const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

// ───── PNG を読む ─────
// 描き役の絵の透明を確かめる（門番）・参照を白地にのせる、の両方で使う。canvas に頼らないので、
// テスト（node）とブラウザで同じ値が出る。canvas の getImageData は色を前乗算して丸めることがあり、
// 「ふちの透明度の平均」を正しく測るには、PNG の値そのものを読むほうが確か。

/** 読める大きさの上限（描き役の絵は 1024 四方。大きすぎるものは読まない＝メモリを守る） */
const DECODE_MAX_PIXELS = 4096 * 4096;

async function inflate(data: Uint8Array): Promise<Uint8Array | null> {
  try {
    if (typeof DecompressionStream === 'undefined') return null;
    const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  } catch {
    return null;
  }
}

/**
 * PNG を RGBA（8bit）にする。読めない形（飛び越し・こわれた中身・大きすぎる）は null。例外は出さない。
 * 色の型 0/2/3/4/6、ビットの深さ 1/2/4/8/16 を読む。16bit は上位の 8bit を使う。
 */
export async function decodePng(bytes: Uint8Array): Promise<{ w: number; h: number; data: Uint8Array } | null> {
  try {
    if (!isPng(bytes)) return null;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let w = 0;
    let h = 0;
    let depth = 0;
    let type = -1;
    let palette: Uint8Array | null = null;
    let trns: Uint8Array | null = null;
    const idat: Uint8Array[] = [];
    let o = 8;
    while (o + 8 <= bytes.length) {
      const len = view.getUint32(o);
      const name = String.fromCharCode(bytes[o + 4], bytes[o + 5], bytes[o + 6], bytes[o + 7]);
      const body = bytes.subarray(o + 8, o + 8 + len);
      if (body.length !== len) return null;
      if (name === 'IHDR') {
        if (len < 13) return null;
        w = view.getUint32(o + 8);
        h = view.getUint32(o + 12);
        depth = body[8];
        type = body[9];
        if (body[10] !== 0 || body[11] !== 0 || body[12] !== 0) return null; // 圧縮・フィルターの種類・飛び越し
      } else if (name === 'PLTE') palette = body;
      else if (name === 'tRNS') trns = body;
      else if (name === 'IDAT') idat.push(body);
      else if (name === 'IEND') break;
      o += 12 + len;
    }
    const channels = ({ 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 } as Record<number, number>)[type];
    if (!channels || w <= 0 || h <= 0 || w * h > DECODE_MAX_PIXELS || idat.length === 0) return null;
    if (![1, 2, 4, 8, 16].includes(depth) || (depth < 8 && type !== 0 && type !== 3) || (depth === 16 && type === 3)) return null;
    if (type === 3 && !palette) return null;
    const joined = new Uint8Array(idat.reduce((a, b) => a + b.length, 0));
    let p = 0;
    for (const c of idat) {
      joined.set(c, p);
      p += c.length;
    }
    const raw = await inflate(joined);
    const bits = channels * depth;
    const stride = Math.ceil((w * bits) / 8);
    if (!raw || raw.length < (stride + 1) * h) return null;
    const bpp = Math.max(1, bits >> 3);
    const out = new Uint8Array(w * h * 4);
    let prev = new Uint8Array(stride);
    let row = new Uint8Array(stride);
    const maxV = (1 << depth) - 1;
    for (let y = 0; y < h; y += 1) {
      const f = raw[y * (stride + 1)];
      const src = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
      for (let i = 0; i < stride; i += 1) {
        const a = i >= bpp ? row[i - bpp] : 0;
        const b = prev[i];
        const c = i >= bpp ? prev[i - bpp] : 0;
        let v = src[i];
        if (f === 1) v += a;
        else if (f === 2) v += b;
        else if (f === 3) v += (a + b) >> 1;
        else if (f === 4) {
          const q = a + b - c;
          const pa = Math.abs(q - a);
          const pb = Math.abs(q - b);
          const pc = Math.abs(q - c);
          v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
        } else if (f !== 0) return null;
        row[i] = v & 255;
      }
      // 1 画素ずつ RGBA に
      for (let x = 0; x < w; x += 1) {
        const d = (y * w + x) * 4;
        // depth < 8: 1 バイトに複数の画素（グレーかパレットだけ）
        const sample = (k: number): number => {
          if (depth === 8) return row[x * channels + k];
          if (depth === 16) return row[(x * channels + k) * 2];
          const bit = x * depth;
          return (row[bit >> 3] >> (8 - depth - (bit & 7))) & maxV;
        };
        if (type === 3) {
          const idx = sample(0);
          const pi = idx * 3;
          if (pi + 2 >= palette!.length) return null;
          out[d] = palette![pi];
          out[d + 1] = palette![pi + 1];
          out[d + 2] = palette![pi + 2];
          out[d + 3] = trns && idx < trns.length ? trns[idx] : 255;
        } else if (type === 0) {
          const g = depth < 8 ? Math.round((sample(0) * 255) / maxV) : sample(0);
          out[d] = out[d + 1] = out[d + 2] = g;
          out[d + 3] = 255;
        } else if (type === 4) {
          out[d] = out[d + 1] = out[d + 2] = sample(0);
          out[d + 3] = sample(1);
        } else {
          out[d] = sample(0);
          out[d + 1] = sample(1);
          out[d + 2] = sample(2);
          out[d + 3] = type === 6 ? sample(3) : 255;
        }
      }
      const t = prev;
      prev = row;
      row = t;
    }
    return { w, h, data: out };
  } catch {
    return null;
  }
}

// ───── base64 ─────

export function bytesToBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export function base64ToBytes(b64: string): Uint8Array {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i += 1) out[i] = s.charCodeAt(i);
  return out;
}

export async function blobToBase64(b: Blob): Promise<string> {
  return bytesToBase64(new Uint8Array(await b.arrayBuffer()));
}

/** PNG の先頭 8 バイト */
export function isPng(bytes: Uint8Array): boolean {
  const sig = [137, 80, 78, 71, 13, 10, 26, 10];
  return bytes.length > 8 && sig.every((b, i) => bytes[i] === b);
}
