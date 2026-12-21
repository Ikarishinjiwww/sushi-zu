/**
 * 画面のスレッドと Worker のあいだの約束、および両方で同じに動く「仕事をする側」。
 * Worker が使えないとき（古い環境・テスト）は、同じ処理を画面のスレッドで、段の間で手を返しながら動かす。
 */
import type { CutoutMode } from '../contracts/assets.ts';
import { canEncodeHere, decodeFile, type EncodedSizes, encodeSizes, isUserFacing } from './codec.ts';
import { detectPaperRaster, suggestModeRaster } from './detect.ts';
import type { Quad } from './geometry.ts';
import { type CleanOptions, makeSizes, type PipelineStats, Pyramid, runCutout, runCutoutFull, trimTransparent } from './pipeline.ts';
import { type Raster, Scratch } from './raster.ts';

export interface PlainRaster {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

export type Request =
  | {
      t: 'run';
      job: number;
      imgId: number;
      /** Worker がまだ持っていない（または捨てた）ときだけ付ける */
      img?: PlainRaster;
      opts: CleanOptions;
      maxSide: number;
      /** true なら 3 つの大きさも作る（仕上げ） */
      sizes: boolean;
    }
  /** 透明つきの画像をそのまま: 切りつめて 3 つの大きさ */
  | { t: 'sizes'; job: number; imgId: number; img?: PlainRaster }
  /** ファイルを読む（Worker の中で。読んだ画像は imgId で覚える） */
  | { t: 'load'; job: number; imgId: number; file: Blob };

export type Reply =
  | {
      job: number;
      ok: true;
      kind: 'run';
      image: PlainRaster;
      empty: boolean;
      stats: PipelineStats | null;
      /** 書き出し前の 3 つの大きさ（ここで書き出せなかったとき） */
      sizes?: { orig: PlainRaster; screen: PlainRaster; thumb: PlainRaster };
      /** 書き出したもの（Worker の中で書き出せたとき） */
      encoded?: EncodedSizes;
      workMs: number;
      encodeMs: number;
    }
  | {
      job: number;
      ok: true;
      kind: 'load';
      image: PlainRaster;
      small: PlainRaster;
      /** 紙の4すみ（small の座標）と、方法の見当。読みこみのついでにここで出しておく */
      corners: Quad | null;
      mode: CutoutMode;
    }
  /**
   * decodeFailure: 読みこみ（load）を画面のスレッドでやりなおしてよい（読めない形式・canvas が無い・思わぬ例外）。
   * retry: 計算（run / sizes）を画面のスレッドでやりなおしてよい（思わぬ例外。メモリ不足など）。
   * どちらも無い失敗の error は、使う人に見せてよい日本語の一文。
   */
  | { job: number; ok: false; missing?: boolean; decodeFailure?: boolean; retry?: boolean; error?: string };

/** Worker が「生きていて、この仕事をしている」と知らせる印（仕事のはじめと、段の間。画面側の見張りが使う） */
export interface Beat {
  beat: true;
  job: number;
}

/** 生きている印を送る間（これより短い間では送らない） */
export const BEAT_EVERY_MS = 500;

/** 画像をいくつまで覚えておくか（画面側も同じ数でまねる） */
export const IMAGE_CACHE = 2;

const plain = (r: Raster): PlainRaster => ({ data: r.data, width: r.width, height: r.height });
const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

function uniqueBuffers(arrs: Uint8ClampedArray[]): ArrayBuffer[] {
  return [...new Set(arrs.map((a) => a.buffer as ArrayBuffer))];
}

/** 仕事をする側（Worker の中、または画面のスレッドでの代わり） */
export class Worksite {
  private images = new Map<number, { raster: Raster; pyramid: Pyramid }>();
  private previewScratch = new Scratch();
  private readonly encodeHere: boolean;

  /** encode = true なら、3 つの大きさをここで書き出す（Worker の中） */
  constructor(encode: boolean) {
    this.encodeHere = encode && canEncodeHere();
  }

  /** 読みこんだ画像の縮小の段を作っておく（最初のたしかめを速くする） */
  warm(id: number): void {
    this.images.get(id)?.pyramid.warm();
  }

  private keep(id: number, raster: Raster): void {
    this.images.delete(id);
    this.images.set(id, { raster, pyramid: new Pyramid(raster) });
    while (this.images.size > IMAGE_CACHE) this.images.delete(this.images.keys().next().value as number);
  }

  private async finish(
    job: number,
    image: Raster,
    stats: PipelineStats | null,
    t0: number,
    step: () => Promise<void> | void,
  ): Promise<{ reply: Reply; transfer: ArrayBuffer[] }> {
    await step();
    const s = makeSizes(image);
    const workMs = now() - t0;
    if (this.encodeHere) {
      try {
        const t1 = now();
        const encoded = await encodeSizes(s);
        return {
          reply: { job, ok: true, kind: 'run', image: { data: new Uint8ClampedArray(0), width: 0, height: 0 }, empty: false, stats, encoded, workMs, encodeMs: now() - t1 },
          transfer: [],
        };
      } catch {
        /* 画面のスレッドで書き出す */
      }
    }
    const sizes = { orig: plain(s.orig), screen: plain(s.screen), thumb: plain(s.thumb) };
    return {
      reply: { job, ok: true, kind: 'run', image: { data: new Uint8ClampedArray(0), width: 0, height: 0 }, empty: false, stats, sizes, workMs, encodeMs: 0 },
      transfer: uniqueBuffers([sizes.orig.data, sizes.screen.data, sizes.thumb.data]),
    };
  }

  /** step は段の間で呼ばれる（画面のスレッドで動くときに手を返すため） */
  async handle(req: Request, step: () => Promise<void> | void): Promise<{ reply: Reply; transfer: ArrayBuffer[] }> {
    const t0 = now();
    try {
      if (req.t === 'load') {
        const { image, small } = await decodeFile(req.file);
        this.keep(req.imgId, image);
        // 画面のスレッドにも同じ画素を渡す（ここに 1 つ残すので写しを送る）
        const copy = image.data.slice();
        let corners: Quad | null = null;
        let mode: CutoutMode = 'line';
        try {
          corners = detectPaperRaster(small)?.corners ?? null;
          mode = suggestModeRaster(small, corners);
        } catch {
          /* 見つからないことにする */
        }
        return {
          reply: {
            job: req.job,
            ok: true,
            kind: 'load',
            image: { data: copy, width: image.width, height: image.height },
            small: plain(small),
            corners,
            mode,
          },
          transfer: [copy.buffer as ArrayBuffer, small.data.buffer as ArrayBuffer],
        };
      }
      if (req.img) this.keep(req.imgId, req.img);
      const entry = this.images.get(req.imgId);
      if (!entry) return { reply: { job: req.job, ok: false, missing: true }, transfer: [] };
      if (req.t === 'sizes') {
        const r = trimTransparent(entry.raster);
        if (!r) {
          return {
            reply: { job: req.job, ok: true, kind: 'run', image: { data: new Uint8ClampedArray(0), width: 0, height: 0 }, empty: true, stats: null, workMs: 0, encodeMs: 0 },
            transfer: [],
          };
        }
        return this.finish(req.job, r, null, t0, step);
      }
      // 仕上げは大きいので作業用の配列を使いまわさない（終わったら捨てる）
      const sc = req.sizes ? new Scratch() : this.previewScratch;
      const gen = req.sizes ? runCutoutFull(entry.raster, req.opts, sc, entry.pyramid) : runCutout(entry.raster, req.opts, req.maxSide, sc, entry.pyramid);
      let res = gen.next();
      while (!res.done) {
        await step();
        res = gen.next();
      }
      const out = res.value;
      if (!req.sizes || out.empty) {
        return {
          reply: { job: req.job, ok: true, kind: 'run', image: plain(out.image), empty: out.empty, stats: out.stats, workMs: now() - t0, encodeMs: 0 },
          transfer: [out.image.data.buffer as ArrayBuffer],
        };
      }
      return this.finish(req.job, out.image, out.stats, t0, step);
    } catch (e) {
      return { reply: failureReply(req, e), transfer: [] };
    }
  }
}

/**
 * 失敗の答え。こちらで書いた日本語の一文（写真が小さすぎる など、使う人が直すもの）だけは、そのまま返す。
 * それ以外（canvas が無い・2D が作れない・メモリ不足・思わぬ例外）は、画面のスレッドでやりなおせるように印を付ける。
 */
export function failureReply(req: Pick<Request, 't' | 'job'>, e: unknown): Extract<Reply, { ok: false }> {
  const o = (e && typeof e === 'object' ? e : {}) as { decodeFailure?: boolean; canvasUnavailable?: boolean };
  const error = e instanceof Error ? e.message : String(e);
  const env = !!o.canvasUnavailable || !isUserFacing(e);
  if (req.t === 'load') return { job: req.job, ok: false, decodeFailure: !!o.decodeFailure || env, error };
  return env ? { job: req.job, ok: false, retry: true, error } : { job: req.job, ok: false, error };
}

/**
 * Worker の onmessage の中身。仕事は来た順に 1 つずつ。どこでこけても、頼みには必ず答える
 * （答えが届かないと、画面は待ちつづける）。
 */
export function createWorkerHandler(
  site: Worksite,
  post: (msg: Reply, transfer: ArrayBuffer[]) => void,
  beat: (msg: Beat) => void = () => undefined,
): (req: Request) => void {
  let chain: Promise<void> = Promise.resolve();
  const send = (job: number) => {
    try {
      beat({ beat: true, job });
    } catch {
      /* 印が送れなくても仕事は続ける */
    }
  };
  return (req) => {
    chain = chain
      .then(async () => {
        let out: { reply: Reply; transfer: ArrayBuffer[] };
        // はじめに 1 回、そのあとは段の間に（BEAT_EVERY_MS に 1 回まで）
        let last = Date.now();
        send(req.job);
        const step = () => {
          const t = Date.now();
          if (t - last >= BEAT_EVERY_MS) {
            last = t;
            send(req.job);
          }
        };
        try {
          out = await site.handle(req, step);
        } catch (e) {
          out = { reply: failureReply(req, e), transfer: [] };
        }
        try {
          post(out.reply, out.transfer);
        } catch (e) {
          // 送れなかった（写せない値・メモリ不足）: 中身なしの失敗を送る
          try {
            post(failureReply(req, e), []);
          } catch {
            /* もう送れない */
          }
          return;
        }
        // 読みこみの答えを返したあとで、たしかめ用の縮小を作る（画面は待たない。こけても次の仕事は進む）
        if (req.t === 'load' && out.reply.ok) {
          try {
            site.warm(req.imgId);
          } catch {
            /* 縮小はあとで作られる */
          }
        }
      })
      .catch(() => undefined);
  };
}
