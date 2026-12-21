/**
 * 同じブラウザのタブどうしで 1 つの部屋をつなぐ（単機モード）。
 *
 * - 書きこみは BroadcastChannel('sushi-room-' + roomId) で全タブに配る。
 * - 同時に書いたときに、タブによって当てる順がちがうと、木が食いちがったままになる。
 *   そこで書きこみに (lamport, タブの id) の番号を付け、どのタブでもこの順に当てる。
 *   遅れて届いた書きこみが途中に入るときは、最近 3 秒の記録から木を作り直す。
 * - 新しく開いたタブは、ほかのタブに今の木をたずねる。300ms だれも答えなければ、IndexedDB に保存した木を読む。
 * - 木は少し待ってから（0.5 秒）IndexedDB に保存する。切断で消える場所（在室・カーソル・ロック）は保存しない。
 * - 何も言わずに消えたタブ（強制終了など）の在室は、7 秒ほどで残ったタブが消す。
 */
import { applyWrite, getAt, ingest, isValidKey, setAt } from './tree.ts';
import type { Tree, Write } from './tree.ts';
import type { HubSequencer, MemoryHub } from './hub.ts';
import type { KV } from '../idb.ts';

export interface ChannelLike {
  postMessage(m: unknown): void;
  close(): void;
  onmessage: ((e: MessageEvent) => void) | null;
}

export interface BridgeOptions {
  channel: ChannelLike | null;
  kv: KV | null;
  helloWaitMs?: number;
  heartbeatMs?: number;
  deadMs?: number;
  persistDelayMs?: number;
  /** この時間より古い記録は、もとの木に畳みこむ */
  foldAfterMs?: number;
}

interface Entry {
  id: string;
  l: number;
  tab: string;
  w: Write;
  /** このタブが受け取った時刻 */
  t: number;
}

function randomTab(): string {
  const b = new Uint8Array(9);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => (x % 36).toString(36)).join('');
}

function order(a: { l: number; tab: string }, b: { l: number; tab: string }): number {
  if (a.l !== b.l) return a.l - b.l;
  return a.tab < b.tab ? -1 : a.tab > b.tab ? 1 : 0;
}

/** 別のタブから来た書きこみを確かめる（こわれていれば null） */
function readWrite(x: unknown, roomId: string): Write | null {
  try {
    const w = x as Write;
    if (!w || !Array.isArray(w.paths) || !Array.isArray(w.values) || w.paths.length !== w.values.length) return null;
    const paths: string[][] = [];
    for (const p of w.paths) {
      if (!Array.isArray(p) || p[0] !== roomId || !p.every(isValidKey)) return null;
      paths.push([...p]);
    }
    return { paths, values: w.values.map((v) => ingest(v)) };
  } catch {
    return null;
  }
}

function readEntry(x: unknown, roomId: string): Entry | null {
  const e = x as Entry;
  if (!e || typeof e.id !== 'string' || typeof e.tab !== 'string' || typeof e.l !== 'number' || !Number.isFinite(e.l)) return null;
  const w = readWrite(e.w, roomId);
  if (!w) return null;
  return { id: e.id, l: e.l, tab: e.tab, w, t: Date.now() };
}

/** 1 段目の枝がすべて同じ参照か（在室やカーソルを除いたあとの木どうしを比べる） */
function shallowSame(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length) return false;
  return ka.every((k) => (a as Record<string, unknown>)[k] === (b as Record<string, unknown>)[k]);
}

export class TabBridge implements HubSequencer {
  readonly tab = randomTab();
  readonly ready: Promise<void>;
  private resolveReady!: () => void;
  private isReady = false;
  private settling = false;
  private disposed = false;
  private lamport = 0;
  private seq = 0;
  private base: Tree = null;
  private log: Entry[] = [];
  private ids = new Set<string>();
  private peers = new Map<string, { regs: string[][]; seen: number }>();
  private timers = new Set<ReturnType<typeof setTimeout>>();
  private heartbeat: ReturnType<typeof setInterval> | null = null;
  private persistTimer: ReturnType<typeof setTimeout> | null = null;
  /** 最後に保存した木（同じなら保存しない） */
  private persisted: unknown = undefined;
  private readonly o: Required<Omit<BridgeOptions, 'channel' | 'kv'>>;

  private readonly hub: MemoryHub;
  private readonly roomId: string;
  private readonly opts: BridgeOptions;

  constructor(hub: MemoryHub, roomId: string, opts: BridgeOptions) {
    this.hub = hub;
    this.roomId = roomId;
    this.opts = opts;
    this.o = {
      helloWaitMs: opts.helloWaitMs ?? 300,
      heartbeatMs: opts.heartbeatMs ?? 2000,
      deadMs: opts.deadMs ?? 7000,
      persistDelayMs: opts.persistDelayMs ?? 1000,
      foldAfterMs: opts.foldAfterMs ?? 3000,
    };
    this.ready = new Promise((r) => (this.resolveReady = r));
    hub.sequencer = this;
    hub.ready = this.ready;
    hub.onTreeChange = () => this.schedulePersist();
    if (opts.channel) {
      opts.channel.onmessage = (e) => {
        try {
          this.receive(e.data);
        } catch {
          /* こわれた知らせは捨てる */
        }
      };
    }
    this.post({ type: 'hello', tab: this.tab });
    if (opts.channel) this.after(this.o.helloWaitMs, () => void this.loadSaved());
    else void this.loadSaved();
  }

  private after(ms: number, fn: () => void): void {
    const t = setTimeout(() => {
      this.timers.delete(t);
      if (!this.disposed) fn();
    }, ms);
    this.timers.add(t);
  }

  private post(m: unknown): void {
    try {
      this.opts.channel?.postMessage(m);
    } catch {
      /* 閉じたチャンネル */
    }
  }

  private async loadSaved(): Promise<void> {
    if (this.isReady || this.settling) return;
    this.settling = true;
    let saved: unknown = null;
    try {
      saved = this.opts.kv ? await this.opts.kv.get(this.key()) : null;
    } catch {
      saved = null;
    }
    if (this.isReady || this.disposed) return; // その間に、ほかのタブが答えた
    let room: Tree = null;
    try {
      room = ingest(saved);
    } catch {
      room = null;
    }
    this.base = room === null ? null : { [this.roomId]: room };
    this.finish();
  }

  private finish(): void {
    if (this.isReady) return;
    this.isReady = true;
    this.hub.replaceTree(this.rebuild());
    if (this.opts.channel) {
      this.heartbeat = setInterval(() => this.beat(), this.o.heartbeatMs);
      this.beat();
    }
    this.resolveReady();
  }

  private key(): string {
    return `room:${this.roomId}`;
  }

  private rebuild(): Tree {
    let t = this.base;
    for (const e of this.log) t = applyWrite(t, e.w);
    return t;
  }

  private fold(): void {
    const cutoff = Date.now() - this.o.foldAfterMs;
    while (this.log.length > 0 && this.log[0].t < cutoff) {
      const e = this.log.shift()!;
      this.base = applyWrite(this.base, e.w);
      this.ids.delete(e.id);
    }
  }

  /** このタブの書きこみ（hub.commit から） */
  commit(w: Write, tree: Tree): Tree {
    this.lamport += 1;
    this.seq += 1;
    const e: Entry = { id: `${this.tab}:${this.seq}`, l: this.lamport, tab: this.tab, w, t: Date.now() };
    this.log.push(e);
    this.ids.add(e.id);
    this.post({ type: 'op', e: { id: e.id, l: e.l, tab: e.tab, w } });
    this.fold();
    return applyWrite(tree, w);
  }

  private insert(e: Entry): void {
    if (this.ids.has(e.id)) return;
    this.ids.add(e.id);
    this.lamport = Math.max(this.lamport, e.l);
    const last = this.log[this.log.length - 1];
    if (!last || order(last, e) < 0) {
      this.log.push(e);
      if (this.isReady) this.hub.replaceTree(applyWrite(this.hub.tree, e.w));
      return;
    }
    let i = this.log.length;
    while (i > 0 && order(this.log[i - 1], e) > 0) i -= 1;
    this.log.splice(i, 0, e);
    if (this.isReady) this.hub.replaceTree(this.rebuild());
  }

  private receive(m: unknown): void {
    if (this.disposed || !m || typeof m !== 'object') return;
    const msg = m as Record<string, unknown>;
    switch (msg.type) {
      case 'op': {
        const e = readEntry(msg.e, this.roomId);
        if (e) {
          this.insert(e);
          this.fold();
        }
        break;
      }
      case 'hello':
        if (this.isReady && typeof msg.tab === 'string' && msg.tab !== this.tab) {
          this.fold();
          this.post({
            type: 'state',
            to: msg.tab,
            base: this.base,
            log: this.log.map((e) => ({ id: e.id, l: e.l, tab: e.tab, w: e.w })),
            lamport: this.lamport,
          });
          this.beat();
        }
        break;
      case 'state': {
        if (this.isReady || msg.to !== this.tab) return;
        let base: Tree = null;
        try {
          base = ingest(msg.base);
        } catch {
          return;
        }
        if (!Array.isArray(msg.log)) return;
        this.base = base;
        for (const x of msg.log) {
          const e = readEntry(x, this.roomId);
          if (e) this.insert(e);
        }
        if (typeof msg.lamport === 'number' && Number.isFinite(msg.lamport)) this.lamport = Math.max(this.lamport, msg.lamport);
        this.finish();
        break;
      }
      case 'alive': {
        if (typeof msg.tab !== 'string' || msg.tab === this.tab || !Array.isArray(msg.regs)) return;
        const regs = msg.regs.filter((p): p is string[] => Array.isArray(p) && p[0] === this.roomId && p.length > 1 && p.every(isValidKey));
        this.peers.set(msg.tab, { regs, seen: Date.now() });
        break;
      }
      case 'bye':
        if (typeof msg.tab === 'string') this.peers.delete(msg.tab);
        break;
      default:
        break;
    }
  }

  private localRegs(): string[][] {
    const out: string[][] = [];
    for (const c of this.hub.clients) for (const segs of c.onDisconnect.values()) out.push(segs);
    return out;
  }

  private beat(): void {
    if (this.disposed) return;
    this.post({ type: 'alive', tab: this.tab, regs: this.localRegs() });
    const now = Date.now();
    const alive = [this.tab];
    const dead: { tab: string; regs: string[][] }[] = [];
    for (const [tab, p] of this.peers) {
      if (now - p.seen > this.o.deadMs) dead.push({ tab, regs: p.regs });
      else alive.push(tab);
    }
    if (dead.length === 0) return;
    alive.sort();
    for (const d of dead) {
      this.peers.delete(d.tab);
      // 消す係は、生きているタブのうち id がいちばん小さいもの（2 つのタブが同時に消しても、同じ値になるだけ）
      if (alive[0] === this.tab && d.regs.length > 0) {
        this.hub.commit({ paths: d.regs, values: d.regs.map(() => null) });
      }
    }
  }

  private schedulePersist(): void {
    if (!this.opts.kv || this.disposed || !this.isReady) return;
    if (this.persistTimer !== null) return;
    this.persistTimer = setTimeout(() => {
      this.persistTimer = null;
      void this.persist();
    }, this.o.persistDelayMs);
  }

  /** 今の木を保存する（切断で消える場所は除く） */
  persist(): Promise<boolean> {
    if (!this.opts.kv || !this.isReady) return Promise.resolve(false);
    if (this.persistTimer !== null) {
      clearTimeout(this.persistTimer);
      this.persistTimer = null;
    }
    let room = getAt(this.hub.tree, [this.roomId]);
    const eph = [...this.localRegs()];
    for (const p of this.peers.values()) eph.push(...p.regs);
    for (const segs of eph) {
      if (segs[0] === this.roomId) room = setAt(room, segs.slice(1), null);
    }
    // 在室やカーソルだけが変わったときは、保存する中身は同じ参照のまま（木は不変なので、参照を比べればよい）
    if (shallowSame(room, this.persisted)) return Promise.resolve(true);
    this.persisted = room;
    return this.opts.kv.set(this.key(), room);
  }

  dispose(): void {
    if (this.disposed) return;
    void this.persist();
    this.disposed = true;
    for (const t of this.timers) clearTimeout(t);
    this.timers.clear();
    if (this.heartbeat !== null) clearInterval(this.heartbeat);
    this.heartbeat = null;
    if (this.persistTimer !== null) clearTimeout(this.persistTimer);
    this.persistTimer = null;
    this.post({ type: 'bye', tab: this.tab });
    try {
      if (this.opts.channel) this.opts.channel.onmessage = null;
      this.opts.channel?.close();
    } catch {
      /* もう閉じている */
    }
    if (!this.isReady) this.resolveReady();
    if (this.hub.sequencer === this) this.hub.sequencer = null;
    this.hub.onTreeChange = null;
  }
}
