/**
 * FirebaseAdapter — Firebase Realtime Database の上の SyncAdapter。
 *
 * - SDK（firebase/app と firebase/database だけ）は connect のときに import() する。単機モードでは読みこまない。
 * - 根は rooms/{roomId}。根そのものには購読を付けない（画像まで全部落ちてくるので）。
 * - 書く値は tree.ts の ingest を通す（undefined を落とし、空のものを消し、NaN やおかしなキーをはじく）。
 *   LocalAdapter と同じ関数なので、どちらでも同じ値が入る。
 * - .info/connected で接続の状態を知らせる（最初につながるまでは 'connecting'）。
 * - removeOnDisconnect は onDisconnect().remove()。サーバー側の予約は 1 回切れると消えるので、
 *   つなぎ直すたびに予約し直す。
 * - connect より前に呼ばれた操作は、つながるまで待ってから行う。
 */
import type { FirebaseApp } from 'firebase/app';
import type { Database, DatabaseReference } from 'firebase/database';
import type { ChildHandlers, FirebaseConfig, SyncStatus, Unsubscribe } from '../../contracts/sync.ts';
import { isRoomId } from '../../contracts/room.ts';
import { pushId } from '../pushid.ts';
import { ingest, makeUpdateWrite, splitPath } from './tree.ts';
import type { SyncAdapterX } from './types.ts';

const ROOT_LISTEN = 'listening to the room root is not allowed';

type DbMod = typeof import('firebase/database');
type AppMod = typeof import('firebase/app');

interface Ready {
  app: FirebaseApp;
  db: Database;
  root: DatabaseReference;
  m: DbMod;
}

let appCounter = 0;

function guard(fn: () => void): void {
  try {
    fn();
  } catch (e) {
    setTimeout(() => {
      throw e;
    }, 0);
  }
}

export class FirebaseAdapter implements SyncAdapterX {
  private r: Ready | null = null;
  private connecting: Promise<void> | null = null;
  private roomId = '';
  private closed = false;
  private status: SyncStatus = 'connecting';
  private everConnected = false;
  private offset = 0;
  private readonly statusCbs = new Set<(s: SyncStatus) => void>();
  private readonly waiting: (() => void)[] = [];
  private readonly regs = new Set<string>();
  private readonly infoOffs: (() => void)[] = [];
  private readonly listenerOffs = new Set<() => void>();
  private readonly appName: string;

  private readonly config: FirebaseConfig;

  constructor(config: FirebaseConfig, opts: { appName?: string } = {}) {
    this.config = config;
    appCounter += 1;
    this.appName = opts.appName ?? `sushi-${appCounter}-${Math.random().toString(36).slice(2, 8)}`;
  }

  connect(roomId: string): Promise<void> {
    if (this.connecting) {
      return roomId === this.roomId ? this.connecting : Promise.reject(new Error('already connected to another room'));
    }
    if (!isRoomId(roomId)) return Promise.reject(new Error('invalid room id'));
    this.roomId = roomId;
    this.connecting = (async () => {
      let appMod: AppMod;
      let m: DbMod;
      try {
        [appMod, m] = await Promise.all([import('firebase/app'), import('firebase/database')]);
      } catch (e) {
        this.setStatus('offline');
        throw e;
      }
      if (this.closed) return;
      const app = appMod.initializeApp(
        { apiKey: this.config.apiKey, databaseURL: this.config.databaseURL, projectId: this.config.projectId, appId: this.config.appId },
        this.appName,
      );
      const db = m.getDatabase(app);
      const root = m.ref(db, `rooms/${roomId}`);
      this.r = { app, db, root, m };
      this.infoOffs.push(
        m.onValue(m.ref(db, '.info/serverTimeOffset'), (s) => {
          const v = s.val();
          if (typeof v === 'number' && Number.isFinite(v)) this.offset = v;
        }),
      );
      this.infoOffs.push(
        m.onValue(m.ref(db, '.info/connected'), (s) => {
          if (s.val() === true) {
            if (this.everConnected) this.rearm();
            this.everConnected = true;
            this.setStatus('online');
          } else {
            this.setStatus(this.everConnected ? 'offline' : 'connecting');
          }
        }),
      );
      for (const p of this.regs) this.arm(p);
      const fns = this.waiting.splice(0);
      for (const fn of fns) fn();
    })();
    return this.connecting;
  }

  disconnect(): void {
    if (this.closed) return;
    this.closed = true;
    this.waiting.length = 0;
    this.statusCbs.clear();
    for (const off of this.listenerOffs) off();
    this.listenerOffs.clear();
    for (const off of this.infoOffs) off();
    this.infoOffs.length = 0;
    const r = this.r;
    this.r = null;
    if (!r) return;
    // 予約した場所を自分で消し（届けば早く消える）、少し待ってから接続ごと閉じる（閉じればサーバーの予約も働く）
    const writes = [...this.regs].map((p) => r.m.remove(this.ref(r, p)).catch(() => undefined));
    this.regs.clear();
    const close = (): void => {
      import('firebase/app')
        .then((a) => a.deleteApp(r.app))
        .catch(() => undefined);
    };
    let done = false;
    const t = setTimeout(() => {
      if (!done) {
        done = true;
        close();
      }
    }, 1500);
    void Promise.all(writes).then(() => {
      if (!done) {
        done = true;
        clearTimeout(t);
        close();
      }
    });
  }

  private setStatus(s: SyncStatus): void {
    if (s === this.status) return;
    this.status = s;
    for (const cb of [...this.statusCbs]) guard(() => cb(s));
  }

  private whenReady(fn: (r: Ready) => void): void {
    if (this.closed) return;
    if (this.r) fn(this.r);
    else this.waiting.push(() => this.r && fn(this.r));
  }

  private ref(r: Ready, path: string): DatabaseReference {
    const segs = splitPath(path);
    return segs.length === 0 ? r.root : r.m.child(r.root, segs.join('/'));
  }

  private op(fn: (r: Ready) => Promise<unknown>): Promise<void> {
    if (this.closed) return Promise.reject(new Error('adapter is disconnected'));
    return new Promise<void>((resolve, reject) => {
      this.whenReady((r) => {
        try {
          fn(r).then(() => resolve(), reject);
        } catch (e) {
          reject(e);
        }
      });
    });
  }

  set(path: string, value: unknown): Promise<void> {
    let v: unknown;
    try {
      splitPath(path);
      v = ingest(value);
    } catch (e) {
      return Promise.reject(e);
    }
    return this.op((r) => (v === null ? r.m.remove(this.ref(r, path)) : r.m.set(this.ref(r, path), v)));
  }

  update(path: string, patch: Record<string, unknown>): Promise<void> {
    let clean: Record<string, unknown>;
    try {
      const w = makeUpdateWrite('', patch);
      splitPath(path);
      clean = {};
      w.paths.forEach((p, i) => (clean[p.join('/')] = w.values[i]));
    } catch (e) {
      return Promise.reject(e);
    }
    if (Object.keys(clean).length === 0) return this.op(() => Promise.resolve());
    return this.op((r) => r.m.update(this.ref(r, path), clean));
  }

  remove(path: string): Promise<void> {
    try {
      splitPath(path);
    } catch (e) {
      return Promise.reject(e);
    }
    return this.op((r) => r.m.remove(this.ref(r, path)));
  }

  async push(path: string, value: unknown): Promise<string> {
    const key = pushId(this.now());
    await this.set(path ? `${path}/${key}` : key, value);
    return key;
  }

  get(path: string): Promise<unknown> {
    if (this.closed) return Promise.reject(new Error('adapter is disconnected'));
    try {
      splitPath(path);
    } catch (e) {
      return Promise.reject(e);
    }
    return new Promise((resolve, reject) => {
      this.whenReady((r) => {
        try {
          r.m.get(this.ref(r, path)).then((s) => resolve(s.val()), reject);
        } catch (e) {
          reject(e);
        }
      });
    });
  }

  private listen(attach: (r: Ready) => () => void): Unsubscribe {
    let off: (() => void) | null = null;
    let active = true;
    const stop = (): void => {
      active = false;
      if (off) {
        const f = off;
        off = null;
        this.listenerOffs.delete(stop);
        f();
      }
    };
    this.whenReady((r) => {
      if (!active) return;
      off = attach(r);
      this.listenerOffs.add(stop);
    });
    return stop;
  }

  onValue(path: string, cb: (value: unknown) => void, onCancel?: (err: Error) => void): Unsubscribe {
    try {
      if (splitPath(path).length === 0) throw new Error(ROOT_LISTEN);
    } catch (e) {
      queueMicrotask(() => onCancel?.(e instanceof Error ? e : new Error(String(e))));
      return () => undefined;
    }
    let active = true;
    const off = this.listen((r) =>
      r.m.onValue(
        this.ref(r, path),
        (s) => {
          if (active) guard(() => cb(s.val()));
        },
        (err) => {
          if (active) {
            if (onCancel) guard(() => onCancel(err));
            else console.warn('[sync] listen cancelled', path, err?.message);
          }
        },
      ),
    );
    return () => {
      active = false;
      off();
    };
  }

  onChild(path: string, handlers: ChildHandlers): Unsubscribe {
    try {
      if (splitPath(path).length === 0) throw new Error(ROOT_LISTEN);
    } catch {
      return () => undefined;
    }
    let active = true;
    const off = this.listen((r) => {
      const ref = this.ref(r, path);
      const cancel = (err: Error): void => {
        if (active) console.warn('[sync] listen cancelled', path, err?.message);
      };
      const offs = [
        r.m.onChildAdded(ref, (s) => active && s.key !== null && guard(() => handlers.added?.(s.key!, s.val())), cancel),
        r.m.onChildChanged(ref, (s) => active && s.key !== null && guard(() => handlers.changed?.(s.key!, s.val())), cancel),
        r.m.onChildRemoved(ref, (s) => active && s.key !== null && guard(() => handlers.removed?.(s.key!)), cancel),
      ];
      return () => offs.forEach((o) => o());
    });
    return () => {
      active = false;
      off();
    };
  }

  private arm(path: string): void {
    const r = this.r;
    if (!r) return;
    try {
      r.m.onDisconnect(this.ref(r, path)).remove().catch(() => undefined);
    } catch {
      /* おかしな場所は予約しない */
    }
  }

  private rearm(): void {
    for (const p of this.regs) this.arm(p);
  }

  removeOnDisconnect(path: string): void {
    if (this.closed) return;
    let key: string;
    try {
      key = splitPath(path).join('/');
    } catch {
      return;
    }
    this.regs.add(key);
    this.arm(key);
  }

  cancelRemoveOnDisconnect(path: string): void {
    let key: string;
    try {
      key = splitPath(path).join('/');
    } catch {
      return;
    }
    if (!this.regs.delete(key)) return;
    const r = this.r;
    if (!r) return;
    try {
      r.m.onDisconnect(this.ref(r, key)).cancel().catch(() => undefined);
    } catch {
      /* なし */
    }
  }

  now(): number {
    return Date.now() + this.offset;
  }

  onStatus(cb: (s: SyncStatus) => void): Unsubscribe {
    if (this.closed) return () => undefined;
    this.statusCbs.add(cb);
    guard(() => cb(this.status));
    return () => {
      this.statusCbs.delete(cb);
    };
  }
}
