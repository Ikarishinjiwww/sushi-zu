/**
 * MemoryHub — 1 つの JS の世界（タブ・テスト）の中の「サーバー」。
 *
 * Firebase の動きをまねる:
 * - 書いた本人には、その場で（同期で）イベントが出る（手元の書きこみが先に見える）。
 * - サーバーは書きこみを届いた順に当てる。ほかの人には latency ms 後に届く（latency 0 ならマイクロタスク）。
 * - つながっていない間の書きこみは手元にだけ見え、つながったときに順に送られる。
 * - 切れたとき、その人が予約した removeOnDisconnect の場所をサーバーが消す。予約はそこで消える（つなぎ直したら予約し直す）。
 *
 * テストでは 1 つの hub に何個も LocalAdapter をつなぎ、何人もいる部屋をつくる。
 * hub.setOnline(adapter, false) で、その人だけ回線を切れる。
 */
import type { ChildHandlers } from '../../contracts/sync.ts';
import { applyWrite, childKeys, deepEqual, egress, getAt, isObj, setAt } from './tree.ts';
import type { Tree, Write } from './tree.ts';

export interface HubOptions {
  /** ほかの人に届くまでの ms（0 = すぐ。ただし非同期） */
  latency?: number;
}

/** hub の木を計算する係（タブどうしをつなぐとき用）。無ければ書いた順にそのまま当てる */
export interface HubSequencer {
  commit(w: Write, tree: Tree): Tree;
}

interface Pending {
  w: Write;
  committed: boolean;
  resolve: () => void;
  reject: (e: Error) => void;
}

interface ValueListener {
  kind: 'value';
  segs: string[];
  cb: (v: unknown) => void;
  active: boolean;
  cached: Tree;
}
interface ChildListener {
  kind: 'child';
  segs: string[];
  handlers: ChildHandlers;
  active: boolean;
  cached: Tree;
}
type Listener = ValueListener | ChildListener;

/** コールバックの中の例外は、イベントの流れを止めずに、あとで投げる（Firebase と同じ） */
function guard(fn: () => void): void {
  try {
    fn();
  } catch (e) {
    setTimeout(() => {
      throw e;
    }, 0);
  }
}

export class HubClient {
  online = true;
  detached = false;
  serverTree: Tree;
  private pending: Pending[] = [];
  private pendingVer = 0;
  private listeners: Listener[] = [];
  private viewKey: { server: Tree; ver: number } | null = null;
  private viewTree: Tree = null;
  private notifying = false;
  private again = false;
  syncScheduled = false;
  readonly onDisconnect = new Map<string, string[]>();
  readonly statusCbs = new Set<(online: boolean) => void>();

  readonly hub: MemoryHub;

  constructor(hub: MemoryHub) {
    this.hub = hub;
    this.serverTree = hub.tree;
  }

  /** 手元に見えている木（サーバーから届いた木 + まだ確かめられていない自分の書きこみ） */
  view(): Tree {
    if (this.pending.length === 0) return this.serverTree;
    if (this.viewKey && this.viewKey.server === this.serverTree && this.viewKey.ver === this.pendingVer) return this.viewTree;
    let t = this.serverTree;
    for (const p of this.pending) t = applyWrite(t, p.w);
    this.viewKey = { server: this.serverTree, ver: this.pendingVer };
    this.viewTree = t;
    return t;
  }

  write(w: Write): Promise<void> {
    if (this.detached) return Promise.reject(new Error('adapter is disconnected'));
    return new Promise<void>((resolve, reject) => {
      const p: Pending = { w, committed: false, resolve, reject };
      this.pending.push(p);
      this.pendingVer += 1;
      if (this.online) {
        p.committed = true;
        this.hub.commit(w);
      }
      this.notify();
    });
  }

  /** サーバーの値を 1 回読む */
  get(segs: string[]): Promise<unknown> {
    if (this.detached) return Promise.reject(new Error('adapter is disconnected'));
    if (!this.online) return Promise.resolve(egress(getAt(this.view(), segs)));
    return new Promise((resolve) => {
      this.hub.later(() => resolve(egress(getAt(this.online ? this.hub.tree : this.view(), segs))));
    });
  }

  /** サーバーから届いたことにする（latency のあと） */
  sync(): void {
    this.syncScheduled = false;
    if (this.detached || !this.online) return;
    this.serverTree = this.hub.tree;
    const acked = this.pending.filter((p) => p.committed);
    if (acked.length > 0) {
      this.pending = this.pending.filter((p) => !p.committed);
      this.pendingVer += 1;
    }
    this.notify();
    for (const p of acked) p.resolve();
  }

  setOnline(on: boolean): void {
    if (this.detached || on === this.online) return;
    this.online = on;
    if (!on) {
      for (const cb of [...this.statusCbs]) guard(() => cb(false));
      this.hub.runOnDisconnect(this);
      return;
    }
    for (const p of this.pending) {
      if (!p.committed) {
        p.committed = true;
        this.hub.commit(p.w);
      }
    }
    for (const cb of [...this.statusCbs]) guard(() => cb(true));
    this.hub.scheduleSync(this);
  }

  addOnDisconnect(segs: string[]): void {
    this.onDisconnect.set(segs.join('/'), segs);
  }
  cancelOnDisconnect(segs: string[]): void {
    this.onDisconnect.delete(segs.join('/'));
  }

  /** 新しく購読するときは、サーバーの今の値から始める（Firebase も、手元に無い場所はサーバーに聞く） */
  private fresh(): void {
    if (this.online && !this.detached && this.serverTree !== this.hub.tree) this.sync();
  }

  onValue(segs: string[], cb: (v: unknown) => void): () => void {
    this.fresh();
    const l: ValueListener = { kind: 'value', segs, cb, active: true, cached: getAt(this.view(), segs) };
    this.listeners.push(l);
    const first = egress(l.cached);
    guard(() => {
      if (l.active) cb(first);
    });
    return () => this.drop(l);
  }

  onChild(segs: string[], handlers: ChildHandlers): () => void {
    this.fresh();
    const l: ChildListener = { kind: 'child', segs, handlers, active: true, cached: getAt(this.view(), segs) };
    this.listeners.push(l);
    const node = l.cached;
    for (const k of childKeys(node)) {
      if (!l.active) break;
      const v = egress((node as Record<string, Tree>)[k]);
      guard(() => {
        if (l.active) handlers.added?.(k, v);
      });
    }
    return () => this.drop(l);
  }

  private drop(l: Listener): void {
    l.active = false;
    const i = this.listeners.indexOf(l);
    if (i >= 0) this.listeners.splice(i, 1);
  }

  /** 見えている木が変わったかもしれない。変わった場所の購読者に知らせる（入れ子で呼ばれたら、あとでもう一周） */
  notify(): void {
    if (this.notifying) {
      this.again = true;
      return;
    }
    this.notifying = true;
    try {
      do {
        this.again = false;
        const view = this.view();
        for (const l of this.listeners.slice()) {
          if (!l.active) continue;
          const node = getAt(view, l.segs);
          if (node === l.cached) continue;
          const prev = l.cached;
          l.cached = node;
          if (l.kind === 'value') {
            if (!deepEqual(prev, node)) {
              const v = egress(node);
              guard(() => {
                if (l.active) l.cb(v);
              });
            }
          } else {
            emitChildDiff(l, prev, node);
          }
        }
      } while (this.again);
    } finally {
      this.notifying = false;
    }
  }

  detach(): void {
    if (this.detached) return;
    this.detached = true;
    for (const l of this.listeners) l.active = false;
    this.listeners = [];
    this.statusCbs.clear();
    // 書いたけれどまだ確かめられていないものは、サーバーに届いている（committed）。届いていないものは失敗にする
    for (const p of this.pending) {
      if (p.committed) p.resolve();
      else p.reject(new Error('adapter is disconnected'));
    }
    this.pending = [];
    this.hub.detach(this);
  }

  listenerCount(): number {
    return this.listeners.length;
  }
}

function emitChildDiff(l: ChildListener, prev: Tree, node: Tree): void {
  const a = isObj(prev) ? prev : {};
  const b = isObj(node) ? node : {};
  const h = l.handlers;
  for (const k of childKeys(prev)) {
    if (!Object.prototype.hasOwnProperty.call(b, k)) {
      guard(() => {
        if (l.active) h.removed?.(k);
      });
    }
  }
  for (const k of childKeys(node)) {
    if (!Object.prototype.hasOwnProperty.call(a, k)) {
      const v = egress(b[k]);
      guard(() => {
        if (l.active) h.added?.(k, v);
      });
    }
  }
  for (const k of childKeys(node)) {
    if (Object.prototype.hasOwnProperty.call(a, k) && a[k] !== b[k] && !deepEqual(a[k], b[k])) {
      const v = egress(b[k]);
      guard(() => {
        if (l.active) h.changed?.(k, v);
      });
    }
  }
}

export class MemoryHub {
  /** サーバーの木（全体。根の下に部屋の id） */
  tree: Tree = null;
  latency: number;
  sequencer: HubSequencer | null = null;
  readonly clients = new Set<HubClient>();
  /** 木が変わるたびに呼ぶ（保存用） */
  onTreeChange: (() => void) | null = null;
  /** 使えるようになるまで待つもの（タブどうしをつなぐときは、最初の木がそろうまで） */
  ready: Promise<void> = Promise.resolve();

  constructor(opts: HubOptions = {}) {
    this.latency = Math.max(0, opts.latency ?? 0);
  }

  attach(): HubClient {
    const c = new HubClient(this);
    this.clients.add(c);
    return c;
  }

  detach(c: HubClient): void {
    this.clients.delete(c);
  }

  later(fn: () => void): void {
    if (this.latency > 0) setTimeout(fn, this.latency);
    else queueMicrotask(fn);
  }

  commit(w: Write): void {
    this.tree = this.sequencer ? this.sequencer.commit(w, this.tree) : applyWrite(this.tree, w);
    this.changed();
  }

  /** タブどうしの同期などで、木が丸ごと変わった */
  replaceTree(t: Tree): void {
    if (t === this.tree) return;
    this.tree = t;
    this.changed();
  }

  private changed(): void {
    for (const c of this.clients) this.scheduleSync(c);
    if (this.onTreeChange) guard(this.onTreeChange);
  }

  scheduleSync(c: HubClient): void {
    if (c.syncScheduled || c.detached) return;
    c.syncScheduled = true;
    this.later(() => c.sync());
  }

  runOnDisconnect(c: HubClient): void {
    if (c.onDisconnect.size === 0) return;
    const paths = [...c.onDisconnect.values()];
    c.onDisconnect.clear();
    this.commit({ paths, values: paths.map(() => null) });
  }

  /** テスト用: その adapter の回線を切る・つなぐ */
  setOnline(target: { hubClient(): HubClient | null }, online: boolean): void {
    target.hubClient()?.setOnline(online);
  }

  /** テスト用: サーバーの値を直接読む（部屋の中のパス） */
  peek(roomId: string, path = ''): unknown {
    const segs = [roomId, ...path.split('/').filter(Boolean)];
    return egress(getAt(this.tree, segs));
  }

  /** テスト用: サーバーに直接書く（だれかがこわれた値を書いた、など。検査を通さない） */
  poke(roomId: string, path: string, value: Tree): void {
    const segs = [roomId, ...path.split('/').filter(Boolean)];
    this.tree = setAt(this.tree, segs, value);
    this.changed();
  }
}
