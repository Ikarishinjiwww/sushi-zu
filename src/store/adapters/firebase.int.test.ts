/// <reference types="node" />
/**
 * 本物の Realtime Database での確認。/home/claude/sushi-private/firebase.json があるときだけ動く。
 * 設定の値はテストのときに読むだけで、リポジトリには書かない。
 * 使い捨ての部屋（zztest + 20 文字）を使い、最後に消す。
 */
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { FirebaseConfig } from '../../contracts/sync.ts';
import { runConformance, waitFor } from './conformance.ts';
import { FirebaseAdapter } from './firebase.ts';
import type { SyncAdapterX } from './types.ts';

const CONFIG_PATH = '/home/claude/sushi-private/firebase.json';
const HAS_CONFIG = existsSync(CONFIG_PATH);

function testRoomId(): string {
  const chars = 'abcdefghijklmnopqrstuvwxyz';
  const b = new Uint8Array(20);
  crypto.getRandomValues(b);
  return 'zztest' + Array.from(b, (x) => chars[x % 26]).join('');
}

function config(): FirebaseConfig {
  return JSON.parse(readFileSync(CONFIG_PATH, 'utf8')) as FirebaseConfig;
}

export async function firebaseEnv(roomId: string) {
  const cfg = config();
  const made: SyncAdapterX[] = [];
  return {
    make: async () => {
      const a = new FirebaseAdapter(cfg);
      made.push(a);
      await a.connect(roomId);
      return a;
    },
    cleanup: async () => {
      const a = new FirebaseAdapter(cfg);
      await a.connect(roomId);
      await a.remove('');
      a.disconnect();
    },
  };
}

if (HAS_CONFIG) {
  const roomId = testRoomId();
  runConformance('FirebaseAdapter (real database)', () => firebaseEnv(roomId), { timeoutMs: 6000 });

  describe('FirebaseAdapter extras (real database)', () => {
    it('re-arms onDisconnect after a reconnect (goOffline / goOnline)', async () => {
      const id = testRoomId();
      const env = await firebaseEnv(id);
      const a = (await env.make()) as FirebaseAdapter;
      const b = await env.make();
      try {
        await a.set('members/a', { n: 1 });
        a.removeOnDisconnect('members/a');
        let seen: unknown = 'init';
        b.onValue('members/a', (v) => (seen = v));
        await waitFor(() => seen !== 'init' && seen !== null, 8000);
        const m = await import('firebase/database');
        const db = (a as unknown as { r: { db: import('firebase/database').Database } }).r.db;
        const statuses: string[] = [];
        a.onStatus((s) => statuses.push(s));
        m.goOffline(db);
        await waitFor(() => seen === null, 15000, 'removed after going offline');
        m.goOnline(db);
        await waitFor(() => statuses.at(-1) === 'online', 15000, 'back online');
        await a.set('members/a', { n: 2 });
        await waitFor(() => (seen as { n: number } | null)?.n === 2, 8000);
        await new Promise((r) => setTimeout(r, 500));
        m.goOffline(db);
        await waitFor(() => seen === null, 15000, 'removed again (re-armed)');
        m.goOnline(db);
        expect(statuses).toContain('offline');
      } finally {
        a.disconnect();
        b.disconnect();
        await env.cleanup();
      }
    }, 60000);
  });
} else {
  describe.skip('FirebaseAdapter (real database)', () => {
    it('needs /home/claude/sushi-private/firebase.json', () => undefined);
  });
}
