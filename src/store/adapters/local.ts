/**
 * LocalAdapter — サーバーを使わない SyncAdapter。
 *
 * - テスト: new LocalAdapter({ hub }) を何個も同じ MemoryHub につなぐと、何人もいる部屋になる。
 * - ブラウザ（hub を渡さないとき）: 部屋ごとに 1 つの hub をこのタブに作り、
 *   BroadcastChannel で同じブラウザのほかのタブとつなぎ、IndexedDB に保存する（bridge.ts）。
 *   どちらも使えなければ、このタブの中だけの部屋になる。
 * - pagehide で「切れた」ことにし（予約した場所を消す）、bfcache から戻ったら（pageshow）つなぎ直す。
 */
import type { ChildHandlers, SyncStatus, Unsubscribe } from '../../contracts/sync.ts';
import { isRoomId } from '../../contracts/room.ts';
import { pushId } from '../pushid.ts';
import { openKV } from '../idb.ts';
import { TabBridge } from './bridge.ts';
import type { ChannelLike } from './bridge.ts';
import { HubClient, MemoryHub } from './hub.ts';
import { makeSetWrite, makeUpdateWrite, splitPath } from './tree.ts';
import type { Write } from './tree.ts';
import type { SyncAdapterX } from './types.ts';

export { MemoryHub } from './hub.ts';

/** 部屋の根に購読を付けると、画像まで全部落ちてくる。どちらの adapter でも断る */
export const ROOT_LISTEN = 'listening to the room root is not allowed';

export interface LocalAdapterOptions {
  /** つなぐ hub。省くと、ブラウザのタブどうしで同期する hub を部屋ごとに作る */
  hub?: MemoryHub;
}

// ───── ブラウザ用: 部屋ごとに 1 つの hub（このタブの中で共有） ─────

interface BrowserHub {
  hub: MemoryHub;
  bridge: TabBridge;
  refs: number;
  cleanup: () => void;
}
const browserHubs = new Map<string, BrowserHub>();

function makeChannel(roomId: string): ChannelLike | null {
  try {
    if (typeof BroadcastChannel === 'undefined') return null;
    return new BroadcastChannel(`sushi-room-${roomId}`) as unknown as ChannelLike;
  } catch {
    return null;
  }
}

function acquireBrowserHub(roomId: string): BrowserHub {
  let bh = browserHubs.get(roomId);
  if (bh) {
    bh.refs += 1;
    return bh;
  }
  const hub = new MemoryHub();
  const bridge = new TabBridge(hub, roomId, { channel: makeChannel(roomId), kv: openKV('sushi-local-rooms') });
  const w = typeof window !== 'undefined' && typeof window.addEventListener === 'function' ? window : null;
  const onHide = (): void => {
    for (const c of [...hub.clients]) c.setOnline(false);
    void bridge.persist();
  };
  const onShow = (e: PageTransitionEvent): void => {
    if (!e.persisted) return;
    for (const c of [...hub.clients]) c.setOnline(true);
  };
  w?.addEventListener('pagehide', onHide);
  w?.addEventListener('pageshow', onShow);
  bh = {
    hub,
    bridge,
    refs: 1,
    cleanup: () => {
      w?.removeEventListener('pagehide', onHide);
      w?.removeEventListener('pageshow', onShow);
      bridge.dispose();
    },
  };
  browserHubs.set(roomId, bh);
  return bh;
}

function releaseBrowserHub(roomId: string): void {
  const bh = browserHubs.get(roomId);
  if (!bh) return;
  bh.refs -= 1;
  if (bh.refs <= 0) {
    browserHubs.delete(roomId);
    bh.cleanup();
  }
}

// ───── LocalAdapter ─────

export class LocalAdapter implements SyncAdapterX {
  private hub: MemoryHub | null;
  private readonly ownsBrowserHub: boolean;
  private client: HubClient | null = null;
  private roomId = '';
  private connecting: Promise<void> | null = null;
  private closed = false;
  private status: SyncStatus = 'connecting';
  private readonly statusCbs = new Set<(s: SyncStatus) => void>();
  private readonly waiting: (() => void)[] = [];
  /** removeOnDisconnect の予約（つなぎ直したら hub に予約し直す） */
  private readonly regs = new Map<string, string[]>();

  constructor(opts: LocalAdapterOptions = {}) {
    this.hub = opts.hub ?? null;
    this.ownsBrowserHub = !opts.hub;
  }

  /** テスト用（hub.setOnline に渡す） */
  hubClient(): HubClient | null {
    return this.client;
  }

  connect(roomId: string): Promise<void> {
    if (this.connecting) {
      return roomId === this.roomId ? this.connecting : Promise.reject(new Error('already connected to another room'));
    }
    if (!isRoomId(roomId)) return Promise.reject(new Error('invalid room id'));
    this.roomId = roomId;
    this.connecting = (async () => {
      if (!this.hub) this.hub = acquireBrowserHub(roomId).hub;
      await this.hub.ready;
      if (this.closed) return;
      const c = this.hub!.attach();
      this.client = c;
      c.statusCbs.add((online) => {
        if (online) for (const segs of this.regs.values()) c.addOnDisconnect(this.abs(segs));
        this.setStatus(online ? 'online' : 'offline');
      });
      for (const segs of this.regs.values()) c.addOnDisconnect(this.abs(segs));
      this.setStatus(c.online ? 'online' : 'offline');
      const fns = this.waiting.splice(0);
      for (const fn of fns) fn();
    })();
    return this.connecting;
  }

  disconnect(): void {
    if (this.closed) return;
    this.closed = true;
    const c = this.client;
    if (c) {
      // 予約した場所を、自分で消してから抜ける（切断の後始末）
      if (this.regs.size > 0 && c.online) {
        const paths = [...this.regs.values()].map((r) => this.abs(r));
        c.write({ paths, values: paths.map(() => null) }).catch(() => undefined);
      }
      c.onDisconnect.clear();
      c.detach();
    }
    this.regs.clear();
    this.client = null;
    this.waiting.length = 0;
    this.statusCbs.clear();
    if (this.ownsBrowserHub && this.connecting) releaseBrowserHub(this.roomId);
  }

  private setStatus(s: SyncStatus): void {
    if (s === this.status) return;
    this.status = s;
    for (const cb of [...this.statusCbs]) {
      try {
        cb(s);
      } catch (e) {
        setTimeout(() => {
          throw e;
        }, 0);
      }
    }
  }

  /** つながったら fn を呼ぶ（もうつながっていればすぐ） */
  private whenReady(fn: (c: HubClient) => void): void {
    if (this.closed) return;
    if (this.client) fn(this.client);
    else this.waiting.push(() => this.client && fn(this.client));
  }

  /** 部屋の中のパス → hub の中のパス（roomId は connect のあとで決まるので、使うときに付ける） */
  private abs(rel: string[]): string[] {
    return [this.roomId, ...rel];
  }

  private run(make: () => Write): Promise<void> {
    if (this.closed) return Promise.reject(new Error('adapter is disconnected'));
    let w: Write;
    try {
      w = make();
    } catch (e) {
      return Promise.reject(e instanceof Error ? e : new Error(String(e)));
    }
    return new Promise<void>((resolve, reject) => {
      this.whenReady((c) => {
        c.write({ paths: w.paths.map((p) => [this.roomId, ...p]), values: w.values }).then(resolve, reject);
      });
    });
  }

  set(path: string, value: unknown): Promise<void> {
    return this.run(() => makeSetWrite(path, value));
  }

  update(path: string, patch: Record<string, unknown>): Promise<void> {
    return this.run(() => makeUpdateWrite(path, patch));
  }

  remove(path: string): Promise<void> {
    return this.run(() => makeSetWrite(path, null));
  }

  async push(path: string, value: unknown): Promise<string> {
    const key = pushId(this.now());
    await this.set(path ? `${path}/${key}` : key, value);
    return key;
  }

  get(path: string): Promise<unknown> {
    if (this.closed) return Promise.reject(new Error('adapter is disconnected'));
    let segs: string[];
    try {
      segs = splitPath(path);
    } catch (e) {
      return Promise.reject(e);
    }
    return new Promise((resolve, reject) => this.whenReady((c) => c.get(this.abs(segs)).then(resolve, reject)));
  }

  onValue(path: string, cb: (value: unknown) => void, onCancel?: (err: Error) => void): Unsubscribe {
    let segs: string[];
    try {
      segs = splitPath(path);
      if (segs.length === 0) throw new Error(ROOT_LISTEN);
    } catch (e) {
      // 読めない場所: 購読は打ち切り（Firebase と同じく、例外ではなく cancel で知らせる）
      queueMicrotask(() => onCancel?.(e instanceof Error ? e : new Error(String(e))));
      return () => undefined;
    }
    let off: (() => void) | null = null;
    let active = true;
    this.whenReady((c) => {
      if (active) off = c.onValue(this.abs(segs), cb);
    });
    return () => {
      active = false;
      off?.();
      off = null;
    };
  }

  onChild(path: string, handlers: ChildHandlers): Unsubscribe {
    let segs: string[];
    try {
      segs = splitPath(path);
      if (segs.length === 0) throw new Error(ROOT_LISTEN);
    } catch {
      return () => undefined;
    }
    let off: (() => void) | null = null;
    let active = true;
    this.whenReady((c) => {
      if (active) off = c.onChild(this.abs(segs), handlers);
    });
    return () => {
      active = false;
      off?.();
      off = null;
    };
  }

  removeOnDisconnect(path: string): void {
    if (this.closed) return;
    let segs: string[];
    try {
      segs = splitPath(path);
    } catch {
      return;
    }
    this.regs.set(segs.join('/'), segs);
    this.client?.addOnDisconnect(this.abs(segs));
  }

  cancelRemoveOnDisconnect(path: string): void {
    let segs: string[];
    try {
      segs = splitPath(path);
    } catch {
      return;
    }
    this.regs.delete(segs.join('/'));
    this.client?.cancelOnDisconnect(this.abs(segs));
  }

  now(): number {
    return Date.now();
  }

  onStatus(cb: (s: SyncStatus) => void): Unsubscribe {
    if (this.closed) return () => undefined;
    this.statusCbs.add(cb);
    try {
      cb(this.status);
    } catch (e) {
      setTimeout(() => {
        throw e;
      }, 0);
    }
    return () => {
      this.statusCbs.delete(cb);
    };
  }
}
