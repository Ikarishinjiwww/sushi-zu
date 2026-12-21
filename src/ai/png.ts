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
