/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import type { ContentPack } from '../contracts/content.ts';
import type { SealedPack } from '../contracts/room.ts';
import { b64urlToBytes, bytesToB64url } from './b64.ts';
import { newKey, openPack, sealPack } from './seal.ts';

async function aesKey(key: string): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', b64urlToBytes(key)! as BufferSource, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

/** 封を開いて、1 バイト目の印（0 = そのまま、1 = gzip）を返す */
async function frameFlag(s: SealedPack, key: string): Promise<number> {
  const framed = new Uint8Array(
    await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64urlToBytes(s.iv)! as BufferSource }, await aesKey(key), b64urlToBytes(s.data)! as BufferSource),
  );
  return framed[0];
}

/** 前の版が作った形（gzip して印 1）の封を作る */
async function sealOldCompressed(pack: ContentPack, key: string): Promise<SealedPack> {
  const plain = new TextEncoder().encode(JSON.stringify(pack));
  const zipped = new Uint8Array(await new Response(new Blob([plain]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
  const framed = new Uint8Array(zipped.length + 1);
  framed[0] = 1;
  framed.set(zipped, 1);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aesKey(key), framed));
  return { v: 1, iv: bytesToB64url(iv), data: bytesToB64url(ct), at: Date.now() };
}

const DUMMY: ContentPack = JSON.parse(readFileSync(new URL('../../public/packs/dummy.json', import.meta.url), 'utf8'));

describe('sealing', () => {
  it('newKey is 32 random bytes in base64url', () => {
    const a = newKey();
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(b64urlToBytes(a)!.length).toBe(32);
    expect(newKey()).not.toBe(a);
  });

  it('round-trips, with a fresh iv each time, uncompressed (flag 0)', async () => {
    const key = newKey();
    const s1 = await sealPack(DUMMY, key);
    const s2 = await sealPack(DUMMY, key);
    expect(s1.iv).not.toBe(s2.iv);
    expect(b64urlToBytes(s1.iv)!.length).toBe(12);
    expect(await frameFlag(s1, key)).toBe(0);
    expect(await openPack(s1, key)).toEqual(DUMMY);
    expect(await openPack(s2, key)).toEqual(DUMMY);
    expect(s1.data).not.toContain('kind');
  });

  it('a pack sealed now opens where DecompressionStream does not exist (iOS 16.0–16.3)', async () => {
    const key = newKey();
    vi.stubGlobal('CompressionStream', undefined);
    vi.stubGlobal('DecompressionStream', undefined);
    try {
      const s = await sealPack(DUMMY, key);
      expect(await openPack(s, key)).toEqual(DUMMY);
    } finally {
      vi.unstubAllGlobals();
    }
    // 圧縮できる環境で封をしても、圧縮しない（受けとる側に DecompressionStream が無くても開ける）
    const s2 = await sealPack(DUMMY, key);
    vi.stubGlobal('DecompressionStream', undefined);
    try {
      expect(await openPack(s2, key)).toEqual(DUMMY);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('an old compressed frame (flag 1) still opens where DecompressionStream exists, and is null (no exception) where it does not', async () => {
    const key = newKey();
    const old = await sealOldCompressed(DUMMY, key);
    expect(await frameFlag(old, key)).toBe(1);
    expect(await openPack(old, key)).toEqual(DUMMY);
    vi.stubGlobal('DecompressionStream', undefined);
    try {
      await expect(openPack(old, key)).resolves.toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('returns null for a wrong key, tampering, or garbage', async () => {
    const key = newKey();
    const s = await sealPack(DUMMY, key);
    expect(await openPack(s, newKey())).toBeNull();
    const bytes = b64urlToBytes(s.data)!;
    bytes[10] ^= 1;
    expect(await openPack({ ...s, data: bytesToB64url(bytes) }, key)).toBeNull();
    expect(await openPack({ ...s, iv: newKey().slice(0, 16) }, key)).toBeNull();
    expect(await openPack({ ...s, v: 2 as 1 }, key)).toBeNull();
    expect(await openPack(null as never, key)).toBeNull();
    expect(await openPack({ v: 1, iv: '***', data: '***', at: 0 }, key)).toBeNull();
    expect(await openPack(s, 'not-a-key')).toBeNull();
    await expect(sealPack(DUMMY, 'not-a-key')).rejects.toThrow();
  });

  it('a sealed non-pack is rejected after opening (validatePack)', async () => {
    const key = newKey();
    const s = await sealPack({ hello: 'world' } as unknown as ContentPack, key);
    expect(await openPack(s, key)).toBeNull();
  });
});
