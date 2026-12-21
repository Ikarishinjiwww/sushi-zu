/**
 * Worker が何も言わずに止まった（iOS はメモリが足りないと onerror なしで Worker を止めることがある）ときの見張り。
 * 頼みが永遠に待たないこと・新しい Worker に替わること・遅れて来た答えを無視すること・遅いだけの仕事は切らないこと。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Engine, LOAD_IDLE_MS, RUN_IDLE_MS, WorkerDecodeFailure } from './engine.ts';
import { cleanOptions } from './pipeline.ts';
import { type Beat, createWorkerHandler, type Reply, type Request, Worksite } from './protocol.ts';
import { createRaster } from './raster.ts';

type Msg = Reply | Beat;
interface Fake {
  posted: Request[];
  terminated: boolean;
  send(m: Msg): void;
}

const g = globalThis as Record<string, unknown>;
let saved: unknown;
let workers: Fake[] = [];
/** 何番目の Worker がどうふるまうか（posted を見て、自分で send する。既定: 何も言わない） */
let behave: ((w: Fake, req: Request) => void)[] = [];

beforeEach(() => {
  vi.useFakeTimers();
  saved = g.Worker;
  workers = [];
  behave = [];
  class FakeWorker implements Fake {
    onmessage: ((e: { data: Msg }) => void) | null = null;
    onerror: ((e: unknown) => void) | null = null;
    onmessageerror: (() => void) | null = null;
    posted: Request[] = [];
    terminated = false;
    private readonly i: number;
    constructor() {
      this.i = workers.length;
      workers.push(this);
    }
    postMessage(req: Request) {
      this.posted.push(req);
      behave[this.i]?.(this, req);
    }
    send(m: Msg) {
      // terminate のあとでも、まねとしては送れてしまう（遅れて届いた答え）
      this.onmessage?.({ data: m });
    }
    terminate() {
      this.terminated = true;
    }
  }
  g.Worker = FakeWorker;
});
afterEach(() => {
  vi.useRealTimers();
  if (saved === undefined) delete g.Worker;
  else g.Worker = saved;
});

const okRun = (job: number, workMs: number): Reply => ({ job, ok: true, kind: 'run', image: { data: new Uint8ClampedArray(4), width: 1, height: 1 }, empty: false, stats: null, workMs, encodeMs: 0 });

function runArgs() {
  const img = createRaster(48, 32);
  img.data.fill(255);
  return { kind: 'run' as const, img, opts: cleanOptions({ mode: 'line' }, 48, 32), maxSide: 48, sizes: false };
}
const jpeg = () => new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], { type: 'image/jpeg' });

describe('watchdog', () => {
  it('deadlines are generous: load 20 s, run / sizes 30 s of silence', () => {
    expect(LOAD_IDLE_MS).toBe(20_000);
    expect(RUN_IDLE_MS).toBe(30_000);
  });

  it('a silent worker: the run falls back to the main thread and resolves; the worker is terminated', async () => {
    const e = new Engine();
    let settled: unknown = null;
    const p = e.run(runArgs()).then((r) => (settled = r));
    await vi.advanceTimersByTimeAsync(RUN_IDLE_MS - 1000);
    expect(settled).toBe(null);
    expect(workers[0].terminated).toBe(false);
    await vi.advanceTimersByTimeAsync(2000);
    await vi.runAllTimersAsync();
    const r = (await p) as Extract<Reply, { kind: 'run' }>;
    expect(r.ok).toBe(true);
    expect(r.image.width).toBeGreaterThan(1); // 画面のスレッドで本当に計算した
    expect(workers[0].terminated).toBe(true);
  });

  it('a silent worker during load: rejects with the decode-failure flag (index.ts then reads on the main thread)', async () => {
    const e = new Engine();
    let err: unknown = null;
    const p = e.load(jpeg()).catch((x) => (err = x));
    await vi.advanceTimersByTimeAsync(LOAD_IDLE_MS - 1000);
    expect(err).toBe(null);
    await vi.advanceTimersByTimeAsync(2000);
    await p;
    expect(err).toBeInstanceOf(WorkerDecodeFailure);
    expect(workers[0].terminated).toBe(true);
  });

  it('the next job uses a fresh worker, and a late reply from the dead one is ignored', async () => {
    behave[1] = (w, req) => setTimeout(() => w.send(okRun(req.job, 222)), 10);
    const e = new Engine();
    const first = e.run(runArgs());
    await vi.advanceTimersByTimeAsync(RUN_IDLE_MS + 1000);
    await vi.runAllTimersAsync();
    const r1 = (await first) as Extract<Reply, { kind: 'run' }>;
    expect(r1.workMs).not.toBe(111);

    // 死んだ Worker から、遅れて答えが届く（ほかの頼みの番号でも、何も起きない）
    const deadJob = workers[0].posted[0].job;
    expect(() => workers[0].send(okRun(deadJob, 111))).not.toThrow();
    expect(() => workers[0].send(okRun(deadJob + 1, 111))).not.toThrow();
    expect(() => workers[0].send({ beat: true, job: deadJob + 1 })).not.toThrow();

    const second = e.run(runArgs());
    await vi.advanceTimersByTimeAsync(50);
    const r2 = (await second) as Extract<Reply, { kind: 'run' }>;
    expect(workers.length).toBe(2);
    expect(r2.workMs).toBe(222);
    expect(workers[1].terminated).toBe(false);
  });

  it('a slow but alive worker (beats) is not cut off', async () => {
    behave[0] = (w, req) => {
      // 100 秒かかるが、10 秒ごとに生きている印を送る
      let n = 0;
      const tick = () => {
        n += 1;
        if (n < 10) {
          w.send({ beat: true, job: req.job });
          setTimeout(tick, 10_000);
        } else w.send(okRun(req.job, 100_000));
      };
      setTimeout(tick, 10_000);
    };
    const e = new Engine();
    const p = e.run(runArgs());
    await vi.advanceTimersByTimeAsync(101_000);
    const r = (await p) as Extract<Reply, { kind: 'run' }>;
    expect(r.workMs).toBe(100_000);
    expect(workers[0].terminated).toBe(false);
    expect(workers.length).toBe(1);
  });

  it('a queue of jobs is fine as long as the worker keeps answering', async () => {
    behave[0] = (w, req) => setTimeout(() => w.send(okRun(req.job, 25_000)), 25_000);
    const e = new Engine();
    const ps = [e.run(runArgs()), e.run(runArgs()), e.run(runArgs())];
    // まねの Worker は頼みを並行に答える。最後の答えまで 25 秒、どの答えのあいだも 30 秒は空かない
    await vi.advanceTimersByTimeAsync(26_000);
    const rs = (await Promise.all(ps)) as Extract<Reply, { kind: 'run' }>[];
    expect(rs.every((r) => r.workMs === 25_000)).toBe(true);
    expect(workers[0].terminated).toBe(false);
  });

  it('when the local retry also fails, the student gets the friendly Japanese sentence', async () => {
    // 画面のスレッドでのやりなおしも、思わぬ例外でこける
    const spy = vi.spyOn(Worksite.prototype, 'handle').mockResolvedValue({ reply: { job: 0, ok: false, retry: true, error: 'RangeError: Out of memory' }, transfer: [] });
    const e = new Engine();
    let err: Error | null = null;
    const p = e.run(runArgs()).catch((x: Error) => (err = x));
    await vi.advanceTimersByTimeAsync(RUN_IDLE_MS + 1000);
    await vi.runAllTimersAsync();
    await p;
    expect(err).toBeInstanceOf(Error);
    expect(err!.message).toMatch(/[ぁ-んァ-ン一-龯]/);
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });

  it('after repeated silent deaths, the engine stops spawning workers and works on the main thread', async () => {
    const e = new Engine();
    for (let i = 0; i < 2; i += 1) {
      const p = e.run(runArgs());
      await vi.advanceTimersByTimeAsync(RUN_IDLE_MS + 1000);
      await vi.runAllTimersAsync();
      await p;
    }
    expect(workers.length).toBe(2);
    const p3 = e.run(runArgs());
    await vi.runAllTimersAsync();
    expect((await p3).ok).toBe(true);
    expect(workers.length).toBe(2);
    expect(e.usingWorker).toBe(false);
  });
});

describe('worker handler beats', () => {
  it('beats when a job starts and between stages (throttled), then replies', async () => {
    const posted: Msg[] = [];
    const site = {
      async handle(req: Request, step: () => void) {
        for (let i = 0; i < 6; i += 1) {
          step();
          await new Promise((r) => setTimeout(r, 400));
        }
        return { reply: okRun(req.job, 1), transfer: [] };
      },
      warm() {},
    } as unknown as Worksite;
    const h = createWorkerHandler(site, (m) => posted.push(m), (b) => posted.push(b));
    h({ t: 'sizes', job: 5, imgId: 1 });
    await vi.advanceTimersByTimeAsync(3000);
    const beats = posted.filter((m) => 'beat' in m);
    expect(beats[0]).toEqual({ beat: true, job: 5 });
    expect(beats.length).toBeGreaterThanOrEqual(2); // 2.4 秒のあいだに、はじめ + 何回か
    expect(beats.length).toBeLessThanOrEqual(6); // 毎段ではない（0.5 秒に 1 回まで）
    expect(posted.at(-1)).toMatchObject({ job: 5, ok: true });
  });
});
