/**
 * 画面のスレッド側: Worker に仕事を送り、答えを待つ。Worker が使えなければ、画面のスレッドで
 * 段の間に手を返しながら同じ処理をする。
 *
 * たしかめ（preview）は「いちばん新しいものだけ」: 動いている 1 つが終わるまでに来た頼みは、
 * いちばん新しい 1 つだけ残し、古いものは SUPERSEDED で終わる（計算しない）。
 */
import { isUserFacing } from './codec.ts';
import { type Beat, IMAGE_CACHE, type Reply, type Request, Worksite } from './protocol.ts';
import type { CleanOptions } from './pipeline.ts';
import type { Raster } from './raster.ts';

export const SUPERSEDED: unique symbol = Symbol('superseded');
export type RunReply = Extract<Reply, { ok: true; kind: 'run' }>;
export type LoadReply = Extract<Reply, { ok: true; kind: 'load' }>;

export type RunArgs =
  | { kind: 'run'; img: Raster; opts: CleanOptions; maxSide: number; sizes: boolean }
  | { kind: 'sizes'; img: Raster };

type Pending = {
  req: Request;
  img: Raster | null;
  resolve: (r: Extract<Reply, { ok: true }>) => void;
  reject: (e: Error) => void;
};

const yieldToUi = () => new Promise<void>((r) => setTimeout(r, 0));

const RUN_FAILED = '切り抜きに失敗しました。もう一度お試しください';
/** 使う人に見せる一文（こちらで書いた日本語でなければ、決まった一文にする） */
const shown = (msg: string | undefined): string => (msg && isUserFacing(new Error(msg)) ? msg : RUN_FAILED);

const imageIds = new WeakMap<object, number>();
let nextImageId = 1;
function imageId(r: Raster): number {
  let id = imageIds.get(r.data);
  if (!id) {
    id = nextImageId++;
    imageIds.set(r.data, id);
  }
  return id;
}

/**
 * 見張り: Worker から何も届かない（答えも、生きている印も）まま、この時間がたったら、
 * Worker は黙って止まったとみなす（iOS はメモリが足りないと、onerror なしで Worker を止めることがある）。
 *
 * Worker は仕事のはじめと段の間（0.5 秒に 1 回まで）に印を送るので、黙るのは 1 つの段の中だけ。
 * 測った値（Chromium・2 CPU・高負荷）: 読みこみは段を分けられず、12MP で約 1.0 秒、48MP で約 1.4 秒。
 * 仕上げ（切り抜き + 3 つの大きさの書き出し）は全体で約 2〜4 秒。遅いスマホで 10 倍としても
 * 読みこみ約 14 秒・仕上げの 1 段はそれより短い。ゆとりをみて、読みこみ 20 秒・計算と書き出し 30 秒。
 * 遅いだけの仕事は印を送りつづけるので、切られない。
 */
export const LOAD_IDLE_MS = 20_000;
export const RUN_IDLE_MS = 30_000;
/** 黙って止まったのがこの回数になったら、もう Worker を作らず画面のスレッドで動く */
const MAX_SILENT_DEATHS = 2;

/** Worker で読めなかった（画面のスレッドでもう一度ためしてよい） */
export class WorkerDecodeFailure extends Error {
  readonly decodeFailure = true;
}

export class Engine {
  private worker: Worker | null = null;
  private broken = false;
  private jobs = new Map<number, Pending>();
  private nextJob = 1;
  /** Worker が持っている画像の id（Worker の LRU をまねる） */
  private held: number[] = [];
  private local: Worksite | null = null;
  private localChain: Promise<void> = Promise.resolve();
  /** 見張り: Worker から最後に何かが届いた（または、待ちが空のときに頼んだ）時刻 */
  private lastHeard = 0;
  private watchdog: ReturnType<typeof setTimeout> | null = null;
  private silentDeaths = 0;
  private previewRunning = false;
  private previewQueued: { args: RunArgs; resolve: (r: RunReply | typeof SUPERSEDED) => void; reject: (e: Error) => void } | null = null;

  /** Worker を使っているか（使えないときは画面のスレッドで動く） */
  get usingWorker(): boolean {
    return !this.broken && typeof Worker !== 'undefined';
  }

  private ensureWorker(): Worker | null {
    if (this.broken || typeof Worker === 'undefined') return null;
    if (this.worker) return this.worker;
    try {
      const w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
      // 止めた（取りかえた）Worker から遅れて届いたものは、すべて無視する
      w.onmessage = (e: MessageEvent<Reply | Beat>) => {
        if (this.worker !== w) return;
        this.heard();
        const m = e.data;
        if (m && typeof m === 'object' && 'beat' in m) return;
        this.onReply(m as Reply);
      };
      w.onerror = (e) => {
        e.preventDefault?.();
        if (this.worker === w) this.fail();
      };
      w.onmessageerror = () => {
        if (this.worker === w) this.fail();
      };
      this.worker = w;
      return w;
    } catch {
      this.broken = true;
      return null;
    }
  }

  /** Worker がこわれた: 待っている仕事を、画面のスレッドでやりなおす。もう Worker は使わない */
  private fail(): void {
    this.broken = true;
    this.abandon();
  }

  /** Worker が黙って止まった: 止めて、待っている仕事を画面のスレッドでやりなおす。次の仕事は新しい Worker で */
  private silent(): void {
    this.silentDeaths += 1;
    if (this.silentDeaths >= MAX_SILENT_DEATHS) this.broken = true;
    this.abandon();
  }

  // ───── 見張り ─────

  private heard(): void {
    this.lastHeard = Date.now();
    this.arm();
  }

  /** いま待っている仕事に合わせた、黙っていてよい時間 */
  private idleLimit(): number {
    let ms = 0;
    for (const p of this.jobs.values()) ms = Math.max(ms, p.req.t === 'load' ? LOAD_IDLE_MS : RUN_IDLE_MS);
    return ms;
  }

  private disarm(): void {
    if (this.watchdog !== null) clearTimeout(this.watchdog);
    this.watchdog = null;
  }

  private arm(): void {
    this.disarm();
    if (!this.worker || this.jobs.size === 0) return;
    const due = this.lastHeard + this.idleLimit();
    this.watchdog = setTimeout(() => {
      this.watchdog = null;
      if (!this.worker || this.jobs.size === 0) return;
      if (Date.now() - this.lastHeard >= this.idleLimit()) this.silent();
      else this.arm();
    }, Math.max(0, due - Date.now()));
  }

  /** Worker を止めて、待っている仕事を画面のスレッドでやりなおす（読みこみは呼ぶ側が画面のスレッドで読む） */
  private abandon(): void {
    this.disarm();
    try {
      this.worker?.terminate();
    } catch {
      /* もう止まっている */
    }
    this.worker = null;
    this.held = [];
    const pending = [...this.jobs.values()];
    this.jobs.clear();
    for (const p of pending) {
      const req = p.req;
      if (req.t === 'load') {
        p.reject(new WorkerDecodeFailure('worker'));
        continue;
      }
      if (!req.img && p.img) req.img = plainOf(p.img);
      this.runLocal(req).then(p.resolve, p.reject);
    }
  }

  private onReply(r: Reply): void {
    const p = this.jobs.get(r.job);
    if (!p) return;
    if (!r.ok && r.missing && p.req.t !== 'load' && p.img) {
      // Worker が画像を捨てていた: 画素をつけて送りなおす
      p.req.img = plainOf(p.img);
      this.remember(p.req.imgId);
      this.worker?.postMessage(p.req);
      return;
    }
    this.jobs.delete(r.job);
    if (this.jobs.size === 0) this.disarm();
    if (r.ok) p.resolve(r);
    else if (r.decodeFailure) p.reject(new WorkerDecodeFailure(r.error || 'decode'));
    else if (r.retry && p.req.t !== 'load' && (p.req.img || p.img)) {
      // Worker の中で思わぬ失敗（メモリ不足など）: この 1 つを画面のスレッドでやりなおす
      if (!p.req.img && p.img) p.req.img = plainOf(p.img);
      this.held = this.held.filter((x) => x !== p.req.imgId);
      this.runLocal(p.req).then(p.resolve, p.reject);
    } else p.reject(new Error(shown(r.error)));
  }

  private remember(id: number): void {
    this.held = this.held.filter((x) => x !== id);
    this.held.push(id);
    while (this.held.length > IMAGE_CACHE) this.held.shift();
  }

  private async runLocal(req: Request): Promise<Extract<Reply, { ok: true }>> {
    if (!this.local) this.local = new Worksite(false);
    const site = this.local;
    const result = this.localChain.then(() => site.handle(req, yieldToUi));
    this.localChain = result.then(
      () => undefined,
      () => undefined,
    );
    const { reply } = await result;
    if (reply.ok) return reply;
    throw new Error(shown(reply.error));
  }

  private post(req: Request, img: Raster | null): Promise<Extract<Reply, { ok: true }>> {
    const w = this.worker!;
    return new Promise((resolve, reject) => {
      // 待ちが空だったなら、ここから数える（ほかの仕事を待っているなら、最後に届いた時刻のまま）
      if (this.jobs.size === 0) this.lastHeard = Date.now();
      this.jobs.set(req.job, { req, img, resolve, reject });
      this.arm();
      try {
        w.postMessage(req);
      } catch {
        this.fail();
      }
    });
  }

  /**
   * ファイルを Worker の中で読む（読んだ画像は Worker が覚えるので、あとで送りなおさない）。
   * Worker が使えなければ null（呼ぶ側が画面のスレッドで読む）。
   */
  async load(file: Blob): Promise<{ image: ImageData; small: ImageData; corners: LoadReply['corners']; mode: LoadReply['mode'] } | null> {
    const w = this.ensureWorker();
    if (!w) return null;
    const imgId = nextImageId++;
    const rep = (await this.post({ t: 'load', job: this.nextJob++, imgId, file }, null)) as LoadReply;
    const image = new ImageData(rep.image.data as Uint8ClampedArray<ArrayBuffer>, rep.image.width, rep.image.height);
    const small = new ImageData(rep.small.data as Uint8ClampedArray<ArrayBuffer>, rep.small.width, rep.small.height);
    imageIds.set(image.data, imgId);
    this.remember(imgId);
    return { image, small, corners: rep.corners, mode: rep.mode };
  }

  /** 1 つの仕事（順番に処理される） */
  async run(args: RunArgs): Promise<RunReply> {
    const job = this.nextJob++;
    const imgId = imageId(args.img);
    const req: Request =
      args.kind === 'sizes'
        ? { t: 'sizes', job, imgId }
        : { t: 'run', job, imgId, opts: args.opts, maxSide: args.maxSide, sizes: args.sizes };
    const w = this.ensureWorker();
    if (!w) {
      req.img = plainOf(args.img);
      return (await this.runLocal(req)) as RunReply;
    }
    if (!this.held.includes(imgId)) req.img = plainOf(args.img);
    this.remember(imgId);
    return (await this.post(req, args.img)) as RunReply;
  }

  /** いちばん新しいものだけを計算する（古い頼みは SUPERSEDED） */
  preview(args: RunArgs): Promise<RunReply | typeof SUPERSEDED> {
    return new Promise((resolve, reject) => {
      if (this.previewQueued) this.previewQueued.resolve(SUPERSEDED);
      this.previewQueued = { args, resolve, reject };
      this.pump();
    });
  }

  private pump(): void {
    if (this.previewRunning || !this.previewQueued) return;
    const q = this.previewQueued;
    this.previewQueued = null;
    this.previewRunning = true;
    this.run(q.args)
      .then(q.resolve, q.reject)
      .finally(() => {
        this.previewRunning = false;
        this.pump();
      });
  }
}

function plainOf(r: Raster) {
  return { data: r.data, width: r.width, height: r.height };
}
