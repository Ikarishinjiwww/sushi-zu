/// <reference types="node" />
/**
 * The app's adapter conformance suite (src/store/adapters/conformance.ts) on the app's FirebaseAdapter,
 * against the local emulator.
 *
 * The suite writes to scratch paths `t/c1`, `t/c2`, … which are not application branches. Under the old rules
 * (anything inside the room) it runs as-is. Under the new rules, writes are only allowed on the application's
 * branches, so the suite runs through a thin wrapper that moves every path under `options/zzconformance/`
 * (a collection branch whose children are writable and whose shape is not validated). Paths '' stay '' so the
 * "refuses to listen to the room root" test still tests the root. RULES_CONFORMANCE_MAP=raw|mapped picks.
 */
import { runConformance } from '../../src/store/adapters/conformance.ts';
import { FirebaseAdapter } from '../../src/store/index.ts';
import type { SyncAdapterX } from '../../src/store/index.ts';

const DB_URL = process.env.RULES_DB_URL ?? 'http://127.0.0.1:9100/?ns=demo-sushi';
const HOST = new URL(DB_URL).origin;
const NS = new URL(DB_URL).searchParams.get('ns') ?? 'demo-sushi';
const CFG = { apiKey: 'demo-key', databaseURL: DB_URL, projectId: NS };
const MAP = process.env.RULES_CONFORMANCE_MAP ?? 'mapped';
const PREFIX = 'options/zzconformance';

function mapPath(p: string): string {
  const clean = p.replace(/^\/+|\/+$/g, '');
  return clean === '' ? '' : `${PREFIX}/${clean}`;
}

/** Same adapter, every path moved under PREFIX (update('') keys too) */
function mapped(a: FirebaseAdapter): SyncAdapterX {
  return {
    connect: (r) => a.connect(r),
    disconnect: () => a.disconnect(),
    set: (p, v) => a.set(mapPath(p), v),
    update: (p, patch) => {
      if (p.replace(/^\/+|\/+$/g, '') !== '') return a.update(mapPath(p), patch);
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(patch)) out[mapPath(k)] = v;
      return a.update('', out);
    },
    remove: (p) => a.remove(mapPath(p)),
    push: (p, v) => a.push(mapPath(p), v),
    get: (p) => a.get(mapPath(p)),
    onValue: (p, cb, onCancel) => a.onValue(mapPath(p), cb, onCancel),
    onChild: (p, h) => a.onChild(mapPath(p), h),
    removeOnDisconnect: (p) => a.removeOnDisconnect(mapPath(p)),
    cancelRemoveOnDisconnect: (p) => a.cancelRemoveOnDisconnect(mapPath(p)),
    now: () => a.now(),
    onStatus: (cb) => a.onStatus(cb),
  };
}

function roomId(): string {
  const c = 'abcdefghijkmnpqrstuvwxyz23456789';
  let s = 'zzconf';
  while (s.length < 22) s += c[Math.floor(Math.random() * c.length)];
  return s;
}

const room = roomId();
runConformance(
  `FirebaseAdapter on the emulator, ${process.env.RULES_SET ?? '?'} rules, ${MAP} paths`,
  async () => ({
    make: async () => {
      const a = new FirebaseAdapter(CFG);
      await a.connect(room);
      return MAP === 'raw' ? a : mapped(a);
    },
    cleanup: async () => {
      await fetch(`${HOST}/rooms/${room}.json?ns=${NS}`, { method: 'DELETE', headers: { Authorization: 'Bearer owner' } });
    },
  }),
  { timeoutMs: 4000 },
);
