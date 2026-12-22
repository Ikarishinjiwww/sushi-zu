/**
 * 内容包を配るときの封（AES-GCM）。鍵は招待リンクの # の後ろにだけある。
 *
 * 中身: 1 バイトの印（0 = そのまま、1 = gzip）+ JSON の UTF-8。封のたびに新しい 12 バイトの iv。
 * 封をするときは、いつも 0（そのまま）で書く。iOS 16.0–16.3 の Safari には DecompressionStream が無く、
 * gzip の封を開けずにダミーのままになるため（内容包は 25KB ほどなので、圧縮しなくてよい）。
 * 開くときは、前の版が書いた 1（gzip）も、DecompressionStream があれば読む（無ければ null）。
 * 開くときは、どこかでこけたら null。開いたものは validatePack を通す。
 */
import type { ContentPack } from '../contracts/content.ts';
import type { SealedPack } from '../contracts/room.ts';
import { validatePack } from '../content/validate.ts';
import { b64urlToBytes, bytesToB64url, fromUtf8, randomBytes, utf8 } from './b64.ts';
import { isKey } from './link.ts';

/** 開いたあとの大きさの上限（内容包の上限 1MB に、少しゆとり） */
const MAX_PLAIN = 2_000_000;

export function newKey(): string {
  return bytesToB64url(randomBytes(32));
}

async function importKey(key: string): Promise<CryptoKey | null> {
  if (!isKey(key)) return null;
  const raw = b64urlToBytes(key);
  if (!raw) return null;
  try {
    return await crypto.subtle.importKey('raw', raw as BufferSource, 'AES-GCM', false, ['encrypt', 'decrypt']);
  } catch {
    return null;
  }
}

async function readAll(stream: ReadableStream<Uint8Array>, max: number): Promise<Uint8Array | null> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > max) {
        await reader.cancel().catch(() => undefined);
        return null;
      }
      chunks.push(value);
    }
  } catch {
    return null;
  }
  const out = new Uint8Array(total);
  let o = 0;
  for (const c of chunks) {
    out.set(c, o);
    o += c.length;
  }
  return out;
}

async function gunzip(data: Uint8Array): Promise<Uint8Array | null> {
  if (typeof DecompressionStream === 'undefined') return null;
  try {
    const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip'));
    return await readAll(stream as ReadableStream<Uint8Array>, MAX_PLAIN);
  } catch {
    return null;
  }
}

/** 封をする。鍵がおかしいときは例外（呼ぶ側のまちがい） */
export async function sealPack(pack: ContentPack, key: string): Promise<SealedPack> {
  const k = await importKey(key);
  if (!k) throw new Error('キーの形式が正しくありません');
  const plain = utf8(JSON.stringify(pack));
  // 印 0（そのまま）。どの端末でも開けるように、圧縮しない
  const framed = new Uint8Array(plain.length + 1);
  framed[0] = 0;
  framed.set(plain, 1);
  const iv = randomBytes(12);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv as BufferSource }, k, framed as BufferSource));
  return { v: 1, iv: bytesToB64url(iv), data: bytesToB64url(ct), at: Date.now() };
}

/** 小さい JSON（文の直し）の封。内容包と同じ鍵・同じやり方（印 0 + UTF-8）。鍵がおかしければ null */
export async function sealJson(value: unknown, key: string): Promise<{ iv: string; data: string } | null> {
  const k = await importKey(key);
  if (!k) return null;
  const plain = utf8(JSON.stringify(value));
  const framed = new Uint8Array(plain.length + 1);
  framed.set(plain, 1);
  const iv = randomBytes(12);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv as BufferSource }, k, framed as BufferSource));
  return { iv: bytesToB64url(iv), data: bytesToB64url(ct) };
}

/** 開けなければ undefined */
export async function openJson(sealed: { iv: string; data: string }, key: string): Promise<unknown> {
  try {
    const k = await importKey(key);
    const iv = b64urlToBytes(sealed.iv);
    const data = b64urlToBytes(sealed.data);
    if (!k || !iv || iv.length !== 12 || !data) return undefined;
    const framed = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: iv as BufferSource }, k, data as BufferSource));
    const text = framed[0] === 0 ? fromUtf8(framed.subarray(1)) : null;
    return text === null ? undefined : (JSON.parse(text) as unknown);
  } catch {
    return undefined;
  }
}

/** 封を開く。鍵がちがう・こわれている・形がおかしい → null */
export async function openPack(sealed: SealedPack, key: string): Promise<ContentPack | null> {
  try {
    if (!sealed || sealed.v !== 1) return null;
    const k = await importKey(key);
    if (!k) return null;
    const iv = b64urlToBytes(sealed.iv);
    const data = b64urlToBytes(sealed.data);
    if (!iv || iv.length !== 12 || !data || data.length < 17 || data.length > MAX_PLAIN * 2) return null;
    let framed: Uint8Array;
    try {
      framed = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: iv as BufferSource }, k, data as BufferSource));
    } catch {
      return null;
    }
    if (framed.length < 1) return null;
    let body: Uint8Array | null = framed.subarray(1);
    if (framed[0] === 1) body = await gunzip(body);
    else if (framed[0] !== 0) return null;
    if (!body || body.length > MAX_PLAIN) return null;
    const text = fromUtf8(body);
    if (text === null) return null;
    const r = validatePack(JSON.parse(text));
    return r.ok ? r.pack : null;
  } catch {
    return null;
  }
}
