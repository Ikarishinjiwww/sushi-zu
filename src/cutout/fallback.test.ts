/**
 * Worker の中でできないこと（古い Safari: OffscreenCanvas が無い・2D が作れない・メモリが足りない）があっても、
 * 画面のスレッドでのやりなおしに回るか、やさしい日本語の一文で終わること。
 * node には document も OffscreenCanvas も無いので、Worker の中の状態をそのまま再現できる。
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { decodeFile, friendlyLoadError, isUserFacing } from './codec.ts';
import { Engine, WorkerDecodeFailure } from './engine.ts';
import { cleanOptions } from './pipeline.ts';
import { createWorkerHandler, type Reply, type Request, Worksite } from './protocol.ts';
import { createRaster } from './raster.ts';

const JA = /[ぁ-んァ-ン一-龯]/;
const g = globalThis as Record<string, unknown>;
const saved = new Map<string, unknown>();
function stub(name: string, value: unknown) {
  if (!saved.has(name)) saved.set(name, g[name]);
  g[name] = value;
}
afterEach(() => {
  for (const [k, v] of saved) {
    if (v === undefined) delete g[k];
    else g[k] = v;
  }
  saved.clear();
  vi.restoreAllMocks();
});

function fakeBitmap(width: number, height: number) {
  return { width, height, closed: false, close() { this.closed = true; } };
}
function stubBitmap(width: number, height: number) {
  const bmp = fakeBitmap(width, height);
  stub('createImageBitmap', vi.fn(async () => bmp));
  return bmp;
}

/** 呼ばれた canvas を覚える、OffscreenCanvas のまね。解放したもの（0×0）から描こうとしたら例外 */
function stubOffscreen(opts: { noContext?: boolean; readFails?: boolean } = {}) {
  const made: { width: number; height: number }[] = [];
  class FakeCanvas {
    width: number;
    height: number;
    constructor(w: number, h: number) {
      this.width = w;
      this.height = h;
      made.push(this);
    }
    getContext() {
      if (opts.noContext) return null;
      const self = this;
      return {
        imageSmoothingEnabled: true,
        imageSmoothingQuality: 'low',
        drawImage(src: { width: number; height: number }) {
          if (!(src.width > 0 && src.height > 0)) throw new Error('drew from a released canvas');
          if (!(self.width > 0 && self.height > 0)) throw new Error('drew into a released canvas');
        },
        getImageData(_x: number, _y: number, w: number, h: number) {
          if (opts.readFails) throw new RangeError('Out of memory');
          return { data: new Uint8ClampedArray(w * h * 4), width: w, height: h };
        },
      };
    }
  }
  stub('OffscreenCanvas', FakeCanvas);
  return made;
}

const jpeg = () => new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], { type: 'image/jpeg' });
const loadReq = (): Request => ({ t: 'load', job: 1, imgId: 1, file: jpeg() });

describe('worker: load', () => {
  it('no OffscreenCanvas in the worker (Safari < 16.4) → flagged so the main thread retries', async () => {
    stubBitmap(4032, 3024);
    expect(typeof (globalThis as { document?: unknown }).document).toBe('undefined');
    const { reply } = await new Worksite(true).handle(loadReq(), () => undefined);
    expect(reply.ok).toBe(false);
    expect((reply as Extract<Reply, { ok: false }>).decodeFailure).toBe(true);
  });

  it('a 2D context that cannot be made → flagged for the main thread', async () => {
    stubBitmap(1200, 900);
    stubOffscreen({ noContext: true });
    const { reply } = await new Worksite(true).handle(loadReq(), () => undefined);
    expect(reply.ok).toBe(false);
    expect((reply as Extract<Reply, { ok: false }>).decodeFailure).toBe(true);
  });

  it('an unexpected error (out of memory) → flagged for the main thread', async () => {
    stubBitmap(1200, 900);
    stubOffscreen({ readFails: true });
    const { reply } = await new Worksite(true).handle(loadReq(), () => undefined);
    expect(reply.ok).toBe(false);
    expect((reply as Extract<Reply, { ok: false }>).decodeFailure).toBe(true);
  });

  it('a photo that is too small is the student’s problem: not retried, explained in Japanese', async () => {
    stubBitmap(8, 8);
    const { reply } = await new Worksite(true).handle(loadReq(), () => undefined);
    expect(reply.ok).toBe(false);
    const r = reply as Extract<Reply, { ok: false }>;
    expect(r.decodeFailure).toBeFalsy();
    expect(r.error).toMatch(JA);
  });
});

describe('decodeFile: intermediate canvases are released', () => {
  it('halving steps and the output canvas end at 0×0, and the result is still the right size', async () => {
    const bmp = stubBitmap(12000, 9000);
    const made = stubOffscreen();
    const { image, small } = await decodeFile(jpeg());
    expect([image.width, image.height]).toEqual([4000, 3000]);
    expect(Math.max(small.width, small.height)).toBe(480);
    expect(made.length).toBeGreaterThanOrEqual(3); // 半分の段 + 出力 + 小さい版
    for (const c of made) expect([c.width, c.height]).toEqual([0, 0]);
    expect(bmp.closed).toBe(true);
  });
});

describe('worker message handler', () => {
  function site(handle: Worksite['handle'], warm: Worksite['warm'] = () => undefined) {
    return { handle, warm } as unknown as Worksite;
  }

  it('a throwing warm-up does not block the next job', async () => {
    const posted: Reply[] = [];
    const ok = (job: number): Reply => ({ job, ok: true, kind: 'run', image: { data: new Uint8ClampedArray(0), width: 0, height: 0 }, empty: true, stats: null, workMs: 0, encodeMs: 0 });
    const h = createWorkerHandler(
      site(async (req) => ({ reply: req.t === 'load' ? { job: req.job, ok: true, kind: 'load', image: { data: new Uint8ClampedArray(4), width: 1, height: 1 }, small: { data: new Uint8ClampedArray(4), width: 1, height: 1 }, corners: null, mode: 'line' } : ok(req.job), transfer: [] }), () => {
        throw new RangeError('Out of memory');
      }),
      (m) => posted.push(m),
    );
    h(loadReq());
    h({ t: 'sizes', job: 2, imgId: 1 });
    await vi.waitFor(() => expect(posted.map((p) => p.job)).toEqual([1, 2]));
  });

  it('a reply that cannot be sent becomes an error reply (the page does not wait forever)', async () => {
    const posted: Reply[] = [];
    let first = true;
    const h = createWorkerHandler(
      site(async (req) => ({ reply: { job: req.job, ok: true, kind: 'run', image: { data: new Uint8ClampedArray(0), width: 0, height: 0 }, empty: true, stats: null, workMs: 0, encodeMs: 0 }, transfer: [] })),
      (m) => {
        if (first) {
          first = false;
          throw new Error('DataCloneError');
        }
        posted.push(m);
      },
    );
    h({ t: 'sizes', job: 7, imgId: 1 });
    await vi.waitFor(() => expect(posted.length).toBe(1));
    expect(posted[0]).toMatchObject({ job: 7, ok: false });
  });

  it('a handler that throws still answers', async () => {
    const posted: Reply[] = [];
    const h = createWorkerHandler(
      site(async () => {
        throw new TypeError('boom');
      }),
      (m) => posted.push(m),
    );
    h(loadReq());
    await vi.waitFor(() => expect(posted.length).toBe(1));
    expect(posted[0]).toMatchObject({ job: 1, ok: false, decodeFailure: true });
  });
});

/** Worker のまね: 送られた頼みに、決めた答えを返す */
function stubWorker(answer: (req: Request) => Reply) {
  class FakeWorker {
    onmessage: ((e: { data: Reply }) => void) | null = null;
    onerror: ((e: unknown) => void) | null = null;
    onmessageerror: (() => void) | null = null;
    postMessage(req: Request) {
      setTimeout(() => this.onmessage?.({ data: answer(req) }), 0);
    }
    terminate() {}
  }
  stub('Worker', FakeWorker);
}

describe('engine', () => {
  it('load: a flagged worker failure rejects with the decode-failure flag (index.ts then retries on the main thread)', async () => {
    stubWorker((req) => ({ job: req.job, ok: false, decodeFailure: true, error: 'no canvas' }));
    await expect(new Engine().load(jpeg())).rejects.toBeInstanceOf(WorkerDecodeFailure);
  });

  it('run: an unexpected worker error is retried on the main thread and succeeds', async () => {
    stubWorker((req) => ({ job: req.job, ok: false, retry: true, error: 'RangeError: Out of memory' }));
    const img = createRaster(64, 48);
    img.data.fill(255);
    const e = new Engine();
    const rep = await e.run({ kind: 'run', img, opts: cleanOptions({ mode: 'line' }, 64, 48), maxSide: 64, sizes: false });
    expect(rep.ok).toBe(true);
  });

  it('run: an unexpected error message is never shown as is', async () => {
    stubWorker((req) => ({ job: req.job, ok: false, error: 'TypeError: undefined is not an object' }));
    const img = createRaster(16, 16);
    const e = new Engine();
    const err = await e.run({ kind: 'run', img, opts: cleanOptions({ mode: 'line' }, 16, 16), maxSide: 16, sizes: false }).catch((x: Error) => x);
    expect(err).toBeInstanceOf(Error);
    expect((err as Error).message).toMatch(JA);
  });
});

describe('messages for the student', () => {
  it('user-facing errors keep their text; anything else becomes a helpful Japanese sentence', () => {
    expect(isUserFacing(new Error('画像が小さすぎる。もっと大きく撮って'))).toBe(true);
    expect(isUserFacing(new RangeError('Out of memory'))).toBe(false);
    const m = friendlyLoadError(new RangeError('Out of memory'), jpeg());
    expect(m).toMatch(JA);
    expect(m.length).toBeLessThanOrEqual(80);
    expect(friendlyLoadError(new Error('画像が大きすぎる。写真の大きさを小さくして入れて'), jpeg())).toBe('画像が大きすぎる。写真の大きさを小さくして入れて');
    const heic = new File([new Uint8Array(4)], 'IMG_0001.HEIC', { type: 'image/heic' });
    expect(friendlyLoadError(Object.assign(new Error('x'), { decodeFailure: true }), heic)).toMatch(/HEIC/);
  });
});
