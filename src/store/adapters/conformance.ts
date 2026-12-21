/**
 * SyncAdapter の「同じ意味で動く」ことの確認（LocalAdapter と FirebaseAdapter の両方に流す）。
 * テストからだけ import する。
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { SyncAdapter, SyncStatus } from '../../contracts/sync.ts';
import type { SyncAdapterX } from './types.ts';

export interface ConformanceEnv {
  /** 同じ部屋につながった adapter を新しく 1 つ作る（connect まで済ませる） */
  make(): Promise<SyncAdapterX>;
  /** 部屋を片づける */
  cleanup(): Promise<void>;
}

export async function waitFor(pred: () => boolean, timeoutMs = 4000, label = 'condition'): Promise<void> {
  const start = Date.now();
  while (!pred()) {
    if (Date.now() - start > timeoutMs) throw new Error(`timed out waiting for ${label}`);
    await new Promise((r) => setTimeout(r, 10));
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function runConformance(label: string, setup: () => Promise<ConformanceEnv>, opts: { timeoutMs?: number } = {}): void {
  const T = opts.timeoutMs ?? 2000;
  describe(`SyncAdapter conformance: ${label}`, () => {
    let env: ConformanceEnv;
    let a: SyncAdapterX;
    let b: SyncAdapterX;
    let n = 0;
    const base = () => `t/c${(n += 1)}`;
    const all: SyncAdapter[] = [];

    beforeAll(async () => {
      env = await setup();
      a = await env.make();
      b = await env.make();
      all.push(a, b);
    });
    afterAll(async () => {
      try {
        await env?.cleanup();
      } finally {
        for (const x of all) x.disconnect();
      }
    });

    it('reports online', async () => {
      let s: SyncStatus = 'connecting';
      const off = a.onStatus((v) => (s = v));
      await waitFor(() => s === 'online', T * 3, 'online');
      off();
      expect(Number.isFinite(a.now())).toBe(true);
      expect(Math.abs(a.now() - Date.now())).toBeLessThan(10 * 60_000);
    });

    it('set / get round-trip, and the other client sees it', async () => {
      const p = base();
      await a.set(`${p}/x`, { n: 1, s: 'すし', b: true, nested: { deep: [1, 2, 3] } });
      expect(await a.get(`${p}/x`)).toEqual({ n: 1, s: 'すし', b: true, nested: { deep: [1, 2, 3] } });
      expect(await b.get(`${p}/x/nested/deep`)).toEqual([1, 2, 3]);
      expect(await b.get(`${p}/missing`)).toBeNull();
    });

    it('values read back are deep copies', async () => {
      const p = base();
      const v = { list: { a: 1 } };
      await a.set(p, v);
      v.list.a = 99; // 書いたあとに元の値を変えても、木は変わらない
      const got = (await a.get(p)) as { list: { a: number } };
      expect(got.list.a).toBe(1);
      got.list.a = 5;
      expect(((await a.get(p)) as { list: { a: number } }).list.a).toBe(1);
      let seen: { list: { a: number } } | null = null;
      const off = a.onValue(p, (x) => (seen = x as typeof seen));
      await waitFor(() => seen !== null, T);
      seen!.list.a = 7;
      expect(((await a.get(p)) as { list: { a: number } }).list.a).toBe(1);
      off();
    });

    it('set(path, null) is remove; removing the last child removes the parent', async () => {
      const p = base();
      await a.set(`${p}/k/v`, 1);
      await a.set(`${p}/k/v`, null);
      expect(await b.get(`${p}/k`)).toBeNull();
      await a.set(`${p}/k2`, { x: 1, y: 2 });
      await a.remove(`${p}/k2/x`);
      expect(await b.get(`${p}/k2`)).toEqual({ y: 2 });
      await a.remove(`${p}/k2/y`);
      expect(await b.get(`${p}`)).toBeNull();
    });

    it('undefined is stripped; empty objects and arrays vanish', async () => {
      const p = base();
      await a.set(p, { keep: 1, gone: undefined, empty: {}, emptyArr: [], inner: { only: undefined } });
      expect(await b.get(p)).toEqual({ keep: 1 });
      await a.set(`${p}/e`, {});
      expect(await b.get(`${p}/e`)).toBeNull();
      await a.update(p, { u: undefined, v: 2 });
      expect(await b.get(p)).toEqual({ keep: 1, v: 2 });
    });

    it('arrays come back as arrays; sparse objects stay objects', async () => {
      const p = base();
      await a.set(p, { arr: ['a', 'b', 'c'], obj: { 0: 'x', 5: 'y' } });
      const got = (await b.get(p)) as { arr: unknown; obj: unknown };
      expect(got.arr).toEqual(['a', 'b', 'c']);
      expect(Array.isArray(got.obj)).toBe(false);
    });

    it('update writes several children atomically, deep keys with /, leaves siblings', async () => {
      const p = base();
      await a.set(p, { keep: 'k', d: { x: 1, y: 1 } });
      const events: unknown[] = [];
      const off = b.onValue(p, (v) => events.push(v));
      await waitFor(() => events.length === 1, T);
      await a.update(p, { 'd/x': 2, 'd/z': 3, 'n/m/o': 'deep', gone: null });
      await waitFor(() => events.length === 2, T);
      await sleep(150);
      expect(events.length).toBe(2); // 1 回の update は 1 回のイベント
      expect(events[1]).toEqual({ keep: 'k', d: { x: 2, y: 1, z: 3 }, n: { m: { o: 'deep' } } });
      off();
    });

    it('update to the room root with deep keys works', async () => {
      const p = base();
      await a.update('', { [`${p}/r1`]: 1, [`${p}/r2/x`]: 2 });
      expect(await b.get(p)).toEqual({ r1: 1, r2: { x: 2 } });
    });

    it('rejects overlapping update paths, bad keys and non-finite numbers (as rejected promises)', async () => {
      const p = base();
      await expect(a.update(p, { x: 1, 'x/y': 2 })).rejects.toThrow();
      await expect(a.set(`${p}/a.b`, 1)).rejects.toThrow();
      await expect(a.set(p, { 'bad#key': 1 })).rejects.toThrow();
      await expect(a.set(p, { n: Number.NaN })).rejects.toThrow();
      await expect(a.set(p, { n: Infinity })).rejects.toThrow();
      expect(await b.get(p)).toBeNull();
    });

    it('onValue fires once with the current value (or null), then on changes at, below and above', async () => {
      const p = base();
      await a.set(`${p}/x/y`, 1);
      const seen: unknown[] = [];
      const off = b.onValue(`${p}/x`, (v) => seen.push(v));
      await waitFor(() => seen.length === 1, T);
      expect(seen[0]).toEqual({ y: 1 });
      const empty: unknown[] = [];
      const off2 = b.onValue(`${p}/none`, (v) => empty.push(v));
      await waitFor(() => empty.length === 1, T);
      expect(empty[0]).toBeNull();

      await a.set(`${p}/x/y`, 2); // 下
      await waitFor(() => seen.length === 2, T);
      expect(seen[1]).toEqual({ y: 2 });
      await a.set(`${p}/x`, { z: 1 }); // そこ
      await waitFor(() => seen.length === 3, T);
      expect(seen[2]).toEqual({ z: 1 });
      await a.set(p, { x: { w: 1 }, other: 1 }); // 上
      await waitFor(() => seen.length === 4, T);
      expect(seen[3]).toEqual({ w: 1 });
      await a.set(`${p}/other`, 2); // 関係のない場所
      await a.set(`${p}/x/w`, 1); // 同じ値
      await sleep(250);
      expect(seen.length).toBe(4);
      await a.remove(`${p}/x`);
      await waitFor(() => seen.length === 5, T);
      expect(seen[4]).toBeNull();
      off();
      off2();
    });

    it('onChild: added for existing children first, then added / changed / removed of direct children', async () => {
      const p = base();
      await a.set(p, { k1: { v: 1 }, k2: { v: 2 } });
      const log: string[] = [];
      const off = b.onChild(p, {
        added: (k, v) => log.push(`+${k}:${JSON.stringify(v)}`),
        changed: (k, v) => log.push(`~${k}:${JSON.stringify(v)}`),
        removed: (k) => log.push(`-${k}`),
      });
      await waitFor(() => log.length === 2, T);
      expect(log).toEqual(['+k1:{"v":1}', '+k2:{"v":2}']);
      await a.set(`${p}/k3`, 3);
      await waitFor(() => log.length === 3, T);
      await a.set(`${p}/k1/v`, 10); // 孫の変化 → 子の changed
      await waitFor(() => log.length === 4, T);
      await a.remove(`${p}/k2`);
      await waitFor(() => log.length === 5, T);
      expect(log.slice(2)).toEqual(['+k3:3', '~k1:{"v":10}', '-k2']);
      off();
      await a.set(`${p}/k4`, 4);
      await sleep(200);
      expect(log.length).toBe(5);
    });

    it('refuses to listen to the room root (cancel, not a throw)', async () => {
      let cancelled: Error | null = null;
      let called = false;
      const off = a.onValue('', () => (called = true), (e) => (cancelled = e));
      const off2 = a.onChild('/', { added: () => (called = true) });
      await waitFor(() => cancelled !== null, T);
      await sleep(50);
      expect(called).toBe(false);
      off();
      off2();
    });

    it('push keys sort in the order they were made', async () => {
      const p = base();
      const keys: string[] = [];
      for (let i = 0; i < 6; i += 1) keys.push(await a.push(p, { i }));
      expect([...keys].sort()).toEqual(keys);
      const got = (await b.get(p)) as Record<string, { i: number }>;
      expect(Object.keys(got).sort()).toEqual(keys);
      expect(keys.map((k) => got[k].i)).toEqual([0, 1, 2, 3, 4, 5]);
    });

    it('listeners added or removed inside a callback are safe', async () => {
      const p = base();
      await a.set(`${p}/v`, 1);
      const inner: unknown[] = [];
      let outerCalls = 0;
      let innerOff: (() => void) | null = null;
      // eslint-disable-next-line prefer-const
      let selfOff: (() => void) | null = null;
      selfOff = a.onValue(`${p}/v`, (v) => {
        outerCalls += 1;
        if (v === 2 && !innerOff) innerOff = a.onValue(`${p}/v`, (x) => inner.push(x));
        if (v === 3) selfOff?.(); // 自分の中で自分を外す
      });
      await waitFor(() => outerCalls === 1, T);
      await a.set(`${p}/v`, 2);
      await waitFor(() => inner.length === 1, T);
      expect(inner[0]).toBe(2);
      await a.set(`${p}/v`, 3);
      await waitFor(() => inner.length === 2, T);
      await a.set(`${p}/v`, 4);
      await waitFor(() => inner.length === 3, T);
      expect(outerCalls).toBe(3);
      expect(inner).toEqual([2, 3, 4]);
      // 子の購読の中で、別の購読を外す
      const log: string[] = [];
      let offB: (() => void) | null = null;
      const offA = a.onChild(p, { added: (k) => { log.push(`A${k}`); offB?.(); } });
      offB = a.onChild(p, { added: (k) => log.push(`B${k}`) });
      await a.set(`${p}/w`, 1);
      await sleep(100);
      expect(log.filter((x) => x === 'Bw').length).toBe(0);
      offA();
      (innerOff as (() => void) | null)?.();
    });

    it('removeOnDisconnect removes the path when the client disconnects', async () => {
      const p = base();
      const c = await env.make();
      await c.set(`${p}/me`, { here: true });
      c.removeOnDisconnect(`${p}/me`);
      await c.set(`${p}/stay`, 1);
      c.removeOnDisconnect(`${p}/cancelled`);
      await c.set(`${p}/cancelled`, 1);
      c.cancelRemoveOnDisconnect?.(`${p}/cancelled`);
      let seen: unknown = 'init';
      const off = b.onValue(`${p}/me`, (v) => (seen = v));
      await waitFor(() => seen !== 'init' && seen !== null, T);
      await sleep(200); // 予約がサーバーに届くまで
      c.disconnect();
      await waitFor(() => seen === null, T * 3, 'removal on disconnect');
      expect(await b.get(`${p}/stay`)).toBe(1);
      if (c.cancelRemoveOnDisconnect) expect(await b.get(`${p}/cancelled`)).toBe(1);
      off();
    });
  });
}
