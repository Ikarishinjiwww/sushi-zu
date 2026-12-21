import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { newRoomId } from '../../contracts/room.ts';
import type { SyncStatus } from '../../contracts/sync.ts';
import { openKV } from '../idb.ts';
import { TabBridge } from './bridge.ts';
import type { ChannelLike } from './bridge.ts';
import { runConformance, waitFor } from './conformance.ts';
import { LocalAdapter, MemoryHub } from './local.ts';
import { compareKeys, egress, ingest, makeUpdateWrite, setAt } from './tree.ts';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

for (const latency of [0, 15]) {
  runConformance(`LocalAdapter (latency ${latency}ms)`, async () => {
    const hub = new MemoryHub({ latency });
    const roomId = newRoomId();
    return {
      make: async () => {
        const ad = new LocalAdapter({ hub });
        await ad.connect(roomId);
        return ad;
      },
      cleanup: async () => undefined,
    };
  });
}

describe('tree helpers', () => {
  it('ingest strips, validates and copies', () => {
    expect(ingest({ a: undefined, b: null, c: [], d: {}, e: [undefined, null] })).toBeNull();
    expect(ingest([1, null, 3])).toEqual({ 0: 1, 2: 3 });
    expect(() => ingest({ 'a/b': 1 })).toThrow();
    expect(() => ingest({ x: () => 1 })).toThrow();
    expect(() => ingest(new Date())).toThrow();
    expect(() => ingest(10n as unknown)).toThrow();
    expect(ingest(-0)).toBe(0);
  });
  it('egress converts array-like objects like RTDB', () => {
    expect(egress({ 0: 'a', 1: 'b' })).toEqual(['a', 'b']);
    expect(egress({ 0: 'a', 2: 'c' })).toEqual(['a', undefined, 'c']);
    expect(Array.isArray(egress({ 0: 'a', 9: 'b' }))).toBe(false);
    expect(Array.isArray(egress({ 0: 'a', x: 'b' }))).toBe(false);
  });
  it('setAt keeps references of untouched branches and prunes empties', () => {
    const t = ingest({ a: { x: 1 }, b: { y: 2 } });
    const t2 = setAt(t, ['a', 'x'], 5);
    expect((t2 as Record<string, unknown>).b).toBe((t as Record<string, unknown>).b);
    expect(setAt(t2, ['a', 'x'], 5)).toBe(t2);
    expect(setAt(setAt(t2, ['a', 'x'], null), ['b', 'y'], null)).toBeNull();
  });
  it('orders keys like RTDB', () => {
    expect(['b', '10', 'a', '2'].sort(compareKeys)).toEqual(['2', '10', 'a', 'b']);
  });
  it('update keys that overlap are rejected', () => {
    expect(() => makeUpdateWrite('p', { a: 1, 'a/b': 2 })).toThrow();
    expect(() => makeUpdateWrite('p', { ab: 1, 'a/b': 2 })).not.toThrow();
  });
});

describe('MemoryHub: network simulation', () => {
  it('a client that goes offline keeps its own writes locally, sends them on reconnect', async () => {
    const hub = new MemoryHub({ latency: 5 });
    const roomId = newRoomId();
    const a = new LocalAdapter({ hub });
    const b = new LocalAdapter({ hub });
    await a.connect(roomId);
    await b.connect(roomId);
    const sa: SyncStatus[] = [];
    a.onStatus((s) => sa.push(s));
    const seenA: unknown[] = [];
    const seenB: unknown[] = [];
    a.onValue('x', (v) => seenA.push(v));
    b.onValue('x', (v) => seenB.push(v));
    hub.setOnline(a, false);
    expect(sa).toEqual(['online', 'offline']);
    const w = a.set('x', 1);
    expect(seenA).toEqual([null, 1]); // 手元にはすぐ見える
    await sleep(40);
    expect(seenB).toEqual([null]); // 相手には届かない
    expect(await a.get('x')).toBe(1);
    expect(await b.get('x')).toBeNull();
    await b.set('y', 2);
    await sleep(30);
    expect(await a.get('y')).toBeNull(); // 切れている間は、相手の書きこみも届かない
    hub.setOnline(a, true);
    await w;
    await waitFor(() => seenB.length === 2);
    expect(seenB[1]).toBe(1);
    expect(await a.get('y')).toBe(2);
    expect(sa).toEqual(['online', 'offline', 'online']);
  });

  it('removeOnDisconnect runs when the client drops, and is re-armed after reconnect', async () => {
    const hub = new MemoryHub();
    const roomId = newRoomId();
    const a = new LocalAdapter({ hub });
    const b = new LocalAdapter({ hub });
    await a.connect(roomId);
    await b.connect(roomId);
    await a.set('members/a', { n: 1 });
    a.removeOnDisconnect('members/a');
    let seen: unknown = 'init';
    b.onValue('members/a', (v) => (seen = v));
    hub.setOnline(a, false);
    await waitFor(() => seen === null);
    // 切れている間に自分で書き直し、つながったら届く
    void a.set('members/a', { n: 2 });
    hub.setOnline(a, true);
    await waitFor(() => (seen as { n: number } | null)?.n === 2);
    // 予約し直されている: もう一度切れたら、また消える
    hub.setOnline(a, false);
    await waitFor(() => seen === null);
  });

  it('later writes from a slow client do not reorder for anyone (server order wins)', async () => {
    const hub = new MemoryHub({ latency: 10 });
    const roomId = newRoomId();
    const a = new LocalAdapter({ hub });
    const b = new LocalAdapter({ hub });
    await a.connect(roomId);
    await b.connect(roomId);
    void a.set('k', 'a');
    void b.set('k', 'b');
    await sleep(40);
    expect(await a.get('k')).toBe('b');
    expect(await b.get('k')).toBe('b');
    let va: unknown;
    a.onValue('k', (v) => (va = v));
    expect(va).toBe('b');
  });

  it('a callback that throws does not break other listeners', async () => {
    const hub = new MemoryHub();
    const roomId = newRoomId();
    const a = new LocalAdapter({ hub });
    await a.connect(roomId);
    const errors: unknown[] = [];
    const onErr = (e: unknown) => errors.push(e);
    const proc = (globalThis as unknown as { process: { on(e: string, f: (x: unknown) => void): void; off(e: string, f: (x: unknown) => void): void } }).process;
    proc.on('uncaughtException', onErr);
    let got = 0;
    a.onValue('z', (v) => {
      if (v === 1) throw new Error('boom');
    });
    a.onValue('z', () => (got += 1));
    await a.set('z', 1);
    await sleep(20);
    proc.off('uncaughtException', onErr);
    expect(got).toBe(2);
    expect(errors.length).toBe(1);
  });

  it('operations before connect wait; operations after disconnect are refused quietly', async () => {
    const hub = new MemoryHub();
    const roomId = newRoomId();
    const a = new LocalAdapter({ hub });
    const seen: unknown[] = [];
    a.onValue('q', (v) => seen.push(v));
    const w = a.set('q', 1);
    await a.connect(roomId);
    await w;
    expect(seen).toEqual([null, 1]);
    a.disconnect();
    await expect(a.set('q', 2)).rejects.toThrow();
    expect(a.onValue('q', () => undefined)).toBeTypeOf('function');
    expect(hub.peek(roomId, 'q')).toBe(1);
  });

  it('refuses a bad room id', async () => {
    await expect(new LocalAdapter({ hub: new MemoryHub() }).connect('short')).rejects.toThrow();
  });
});

// ───── タブどうし（BroadcastChannel + IndexedDB）。Node にも BroadcastChannel がある ─────

describe('TabBridge: tabs of one browser', () => {
  const opened: TabBridge[] = [];
  afterEach(() => {
    for (const b of opened.splice(0)) b.dispose();
  });

  function tab(roomId: string, kvName: string, extra: { channel?: ChannelLike | null } = {}) {
    const hub = new MemoryHub();
    const channel = extra.channel !== undefined ? extra.channel : (new BroadcastChannel(`sushi-room-${roomId}`) as unknown as ChannelLike);
    const bridge = new TabBridge(hub, roomId, { channel, kv: openKV(kvName), helloWaitMs: 60, heartbeatMs: 50, deadMs: 200, persistDelayMs: 20 });
    opened.push(bridge);
    const ad = new LocalAdapter({ hub });
    return { hub, bridge, ad };
  }

  it('syncs writes between tabs and converges on concurrent writes', async () => {
    const roomId = newRoomId();
    const t1 = tab(roomId, 'kv-a');
    await t1.bridge.ready;
    await t1.ad.connect(roomId);
    await t1.ad.set('design/x', 1);
    const t2 = tab(roomId, 'kv-b');
    await t2.bridge.ready;
    await t2.ad.connect(roomId);
    expect(await t2.ad.get('design/x')).toBe(1); // 新しいタブは、ほかのタブから今の木をもらう
    // 同時に書く
    void t1.ad.set('k', 'one');
    void t2.ad.set('k', 'two');
    await sleep(80);
    const v1 = await t1.ad.get('k');
    const v2 = await t2.ad.get('k');
    expect(v1).toBe(v2);
    for (let i = 0; i < 20; i += 1) {
      void t1.ad.update('', { [`m/${i % 3}`]: `a${i}` });
      void t2.ad.update('', { [`m/${(i + 1) % 3}`]: `b${i}` });
    }
    await sleep(100);
    expect(await t1.ad.get('m')).toEqual(await t2.ad.get('m'));
  });

  it('a new tab with no peers loads the saved room; ephemeral paths are not saved', async () => {
    const roomId = newRoomId();
    const t1 = tab(roomId, 'kv-persist');
    await t1.ad.connect(roomId);
    await t1.ad.set('design/theme', { id: 'x' });
    await t1.ad.set('members/me', { name: 'a' });
    t1.ad.removeOnDisconnect('members/me');
    await sleep(80);
    await t1.bridge.persist();
    t1.ad.disconnect();
    t1.bridge.dispose();
    const t2 = tab(roomId, 'kv-persist');
    await t2.ad.connect(roomId);
    expect(await t2.ad.get('design/theme')).toEqual({ id: 'x' });
    expect(await t2.ad.get('members')).toBeNull();
  });

  it('works without BroadcastChannel and without IndexedDB', async () => {
    const roomId = newRoomId();
    const hub = new MemoryHub();
    const bridge = new TabBridge(hub, roomId, { channel: null, kv: null });
    opened.push(bridge);
    const ad = new LocalAdapter({ hub });
    await ad.connect(roomId);
    await ad.set('a', 1);
    expect(await ad.get('a')).toBe(1);
  });

  it('a tab that vanishes without saying goodbye has its presence removed by the others', async () => {
    const roomId = newRoomId();
    const t1 = tab(roomId, 'kv-c');
    await t1.ad.connect(roomId);
    const t2 = tab(roomId, 'kv-d');
    await t2.ad.connect(roomId);
    await t2.ad.set('members/two', { n: 2 });
    t2.ad.removeOnDisconnect('members/two');
    await sleep(120); // 心拍で予約が伝わる
    // t2 が落ちる（何も送らずに消える）
    (t2.bridge as unknown as { opts: { channel: ChannelLike | null } }).opts.channel!.onmessage = null;
    clearInterval((t2.bridge as unknown as { heartbeat: ReturnType<typeof setInterval> }).heartbeat);
    (t2.bridge as unknown as { post: (m: unknown) => void }).post = () => undefined;
    let gone = false;
    for (let i = 0; i < 60 && !gone; i += 1) {
      await sleep(20);
      gone = (await t1.ad.get('members/two')) === null;
    }
    expect(gone).toBe(true);
  });

  it('ignores garbage messages on the channel', async () => {
    const roomId = newRoomId();
    const t1 = tab(roomId, 'kv-e');
    await t1.ad.connect(roomId);
    const raw = new BroadcastChannel(`sushi-room-${roomId}`);
    raw.postMessage(null);
    raw.postMessage({ type: 'op', e: { id: 1 } });
    raw.postMessage({ type: 'op', e: { id: 'x', l: 1, tab: 'zz', w: { paths: [['a.b']], values: [1] } } });
    raw.postMessage({ type: 'state', to: 'nobody' });
    raw.postMessage({ type: 'alive', tab: 5 });
    raw.postMessage({ type: 'op', e: { id: 'y', l: 1, tab: 'zz', w: { paths: [['otherroom0000000000', 'ok']], values: [1] } } });
    raw.postMessage({ type: 'op', e: { id: 'z', l: 1, tab: 'zz', w: { paths: [[roomId, 'n']], values: [{ x: Number.NaN }] } } });
    await sleep(50);
    raw.close();
    await t1.ad.set('fine', 1);
    expect(await t1.ad.get('fine')).toBe(1);
    expect(await t1.ad.get('n')).toBeNull();
    expect(t1.hub.tree).toEqual({ [roomId]: { fine: 1 } });
  });
});
