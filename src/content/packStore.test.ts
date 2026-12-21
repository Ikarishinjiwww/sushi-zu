/// <reference types="node" />
import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { openKV } from '../store/idb.ts';
import { PLACEHOLDER_PACK, createPackStore } from './packStore.ts';

const TEXT = readFileSync(new URL('../../public/packs/dummy.json', import.meta.url), 'utf8');
const DUMMY = JSON.parse(TEXT);

let n = 0;
function fakeFetch(body: string | null): typeof fetch {
  return (async () =>
    body === null ? new Response('nope', { status: 404 }) : new Response(body, { status: 200, headers: { 'content-type': 'application/json' } })) as typeof fetch;
}
function realPack() {
  const p = JSON.parse(TEXT);
  p.kind = 'real';
  p.name = 'ほんもの';
  return p;
}

describe('createPackStore', () => {
  it('starts with a placeholder and loads the dummy', async () => {
    const s = createPackStore({ fetch: fakeFetch(TEXT), kv: openKV(`packs-${(n += 1)}`) });
    expect(s.pack.value).toEqual(PLACEHOLDER_PACK);
    await s.init();
    expect(s.pack.value).toEqual(DUMMY);
    expect(s.source.value).toBe('dummy');
  });

  it('a saved pack wins over the dummy and survives a new store (reload)', async () => {
    const kvName = `packs-${(n += 1)}`;
    const s = createPackStore({ fetch: fakeFetch(TEXT), kv: openKV(kvName) });
    await s.init();
    const r = await s.loadFile(new Blob([JSON.stringify(realPack())]));
    expect(r).toEqual({ ok: true });
    expect(s.pack.value.name).toBe('ほんもの');
    expect(s.source.value).toBe('file');
    const s2 = createPackStore({ fetch: fakeFetch(TEXT), kv: openKV(kvName) });
    await s2.init();
    expect(s2.pack.value.name).toBe('ほんもの');
    expect(s2.source.value).toBe('file');
    await s2.forget();
    expect(s2.source.value).toBe('dummy');
    expect(s2.pack.value).toEqual(DUMMY);
    const s3 = createPackStore({ fetch: fakeFetch(TEXT), kv: openKV(kvName) });
    await s3.init();
    expect(s3.source.value).toBe('dummy');
  });

  it('rejects bad files with a reason and keeps the current pack', async () => {
    const s = createPackStore({ fetch: fakeFetch(TEXT), kv: openKV(`packs-${(n += 1)}`) });
    await s.init();
    const r1 = await s.loadFile(new Blob(['{ not json']));
    expect(r1.ok).toBe(false);
    if (!r1.ok) expect(r1.reason).toMatch(/JSON/);
    const bad = realPack();
    bad.blocks.title.variants = [];
    const r2 = await s.loadFile(new Blob([JSON.stringify(bad)]));
    expect(r2.ok).toBe(false);
    const r3 = await s.loadFile(new Blob([new Uint8Array(3_000_000)]));
    expect(r3.ok).toBe(false);
    expect(s.pack.value).toEqual(DUMMY);
  });

  it('a corrupted saved pack is discarded', async () => {
    const kvName = `packs-${(n += 1)}`;
    const kv = openKV(kvName)!;
    await kv.set('pack', { v: 1, kind: 'real', name: 'x', blocks: 'broken' });
    const s = createPackStore({ fetch: fakeFetch(TEXT), kv: openKV(kvName) });
    await s.init();
    expect(s.source.value).toBe('dummy');
    expect(await kv.get('pack')).toBeNull();
  });

  it('works without storage and when the dummy cannot be fetched', async () => {
    const s = createPackStore({ fetch: fakeFetch(null), kv: null });
    await s.init();
    expect(s.pack.value).toEqual(PLACEHOLDER_PACK);
    expect((await s.loadFile(new Blob([JSON.stringify(realPack())]))).ok).toBe(true);
    expect(s.pack.value.name).toBe('ほんもの');
  });

  it('useShared uses a pack without saving; garbage is ignored', async () => {
    const kvName = `packs-${(n += 1)}`;
    const s = createPackStore({ fetch: fakeFetch(TEXT), kv: openKV(kvName) });
    await s.init();
    s.useShared(realPack());
    expect(s.source.value).toBe('shared');
    s.useShared({ nope: 1 } as never);
    expect(s.pack.value.name).toBe('ほんもの');
    expect(await openKV(kvName)!.get('pack')).toBeNull();
  });

  it('a file chosen while init is still running is not overwritten by init', async () => {
    let release: () => void = () => undefined;
    const slow = (async () => {
      await new Promise<void>((r) => (release = r));
      return new Response(TEXT, { status: 200 });
    }) as unknown as typeof fetch;
    const s = createPackStore({ fetch: slow, kv: null });
    const init = s.init();
    await s.loadFile(new Blob([JSON.stringify(realPack())]));
    release();
    await init;
    expect(s.pack.value.name).toBe('ほんもの');
  });
});
