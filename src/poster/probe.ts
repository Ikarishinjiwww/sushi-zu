/**
 * 画面の外で描いて測る（PosterProbe、contracts/poster.ts）。
 *
 * - ポスターを 1 枚だけ、画面の外（見えない・ページのレイアウトに影響しない箱）に描き、使い回す。
 * - 呼び出しは 1 つずつ順に処理する。同じ purpose の新しい呼び出しが来たら、古いほうは途中でやめて
 *   { metrics: null, png: null, cancelled: true } を返す（fitTypeScale も、呼ぶ側が渡した purpose ごと）。
 * - 例外は投げない。できなければ null。
 * - 絵（PNG）は、落ち着いたポスターの DOM を SVG の <foreignObject> に写し、スタイルと書体（使っている字だけの
 *   小さな書体ファイルを data URL にしたもの）を中に入れて、<img> → <canvas> で描く。
 * - pack を渡さない render は、必ずダミーの内容包（./packs/dummy.json）で描く。ほかの内容包にはぜったいに替えない。
 */
import { h, render as preactRender } from 'preact';
import type { ContentPack } from '../contracts/content.ts';
import { TYPE_SCALE } from '../contracts/design.ts';
import { whenCalm } from './calm.ts';
import type { DesignState } from '../contracts/design.ts';
import type { PosterAssets, PosterMetrics, PosterProbe } from '../contracts/poster.ts';
import { FONTS } from './fonts.ts';
import { Poster } from './Poster.tsx';
import type { PosterInternalProps } from './Poster.tsx';
import posterCss from './poster.css?inline';
import sceneCss from './scene/scene.css?inline';

export interface ProbeRenderOptions {
  pack?: ContentPack;
  assets?: PosterAssets;
  /** PNG の幅（px）。標準 1400 */
  width?: number;
  png?: boolean;
  /** 同じ purpose の古い呼び出しを打ち切る。省けば打ち切らない */
  purpose?: string;
  /** 書体を絵に埋めこむか（標準 true。false は確かめ用） */
  embedFonts?: boolean;
}

export interface ProbeRenderResult {
  metrics: PosterMetrics | null;
  png: Blob | null;
  /** 新しい呼び出しに打ち切られた */
  cancelled?: boolean;
  /** かかった時間（ms）。描いて落ち着くまで / PNG を作るまで */
  ms?: { settle: number; png: number };
}

export interface FitTypeScaleResult {
  typeScale: number;
  fits: boolean;
  overflowY: number;
  /** 新しい fitTypeScale に打ち切られた（このとき overflowY は NaN） */
  cancelled?: boolean;
  /** 描いて測った回数 */
  renders?: number;
}

export interface PosterProbeEx extends PosterProbe {
  render(design: DesignState, opts?: ProbeRenderOptions): Promise<ProbeRenderResult>;
  /**
   * purpose: 呼ぶ側ごとの名前。同じ purpose の古い呼び出しだけを打ち切る（省けば打ち切らない）。
   * 呼ぶ側どうしで打ち消しあわないように、呼ぶ側は自分の名前を渡す。
   */
  fitTypeScale(design: DesignState, pack: ContentPack, opts?: { purpose?: string }): Promise<FitTypeScaleResult>;
}

const EMPTY_ASSETS: PosterAssets = { src: () => null, meta: () => null };

// ───────────── ダミーの内容包 ─────────────

let dummyPromise: Promise<ContentPack | null> | null = null;

function dummyUrl(): string {
  if (import.meta.env.DEV) return '/packs/dummy.json';
  return new URL('./packs/dummy.json', document.baseURI).href;
}

/** ダミーの内容包だけを読む（kind が dummy でなければ null。ほかのもので代わりにしない） */
export function loadDummyPack(): Promise<ContentPack | null> {
  if (!dummyPromise) {
    const p = fetch(dummyUrl())
      .then((r) => (r.ok ? r.json() : null))
      .then((raw: unknown) => {
        const pk = raw as ContentPack | null;
        return pk && pk.v === 1 && pk.kind === 'dummy' && pk.blocks && pk.blocks.title ? pk : null;
      })
      .catch(() => null);
    dummyPromise = p;
    void p.then((r) => {
      if (!r && dummyPromise === p) dummyPromise = null; // 失敗は覚えない
    });
  }
  return dummyPromise;
}

// ───────────── 小さな道具 ─────────────

function wait(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

/** 次のフレーム（隠れたタブでも 150ms で進む） */
function frame(): Promise<void> {
  return new Promise((r) => {
    let done = false;
    const go = () => {
      if (!done) {
        done = true;
        r();
      }
    };
    requestAnimationFrame(go);
    setTimeout(go, 150);
  });
}

/** キーの順にかかわらず同じ文字列になる JSON */
export function stableStringify(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v) ?? 'null';
  if (Array.isArray(v)) return `[${v.map(stableStringify).join(',')}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o)
    .filter((k) => o[k] !== undefined)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${stableStringify(o[k])}`)
    .join(',')}}`;
}

/** 短い要約（32bit のハッシュを 2 本） */
export function stableHash(v: unknown): string {
  const s = stableStringify(v);
  let a = 0x811c9dc5;
  let b = 0x9747b28c;
  for (let i = 0; i < s.length; i += 1) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193);
    b = Math.imul(b ^ c, 0x5bd1e995);
    b ^= b >>> 13;
  }
  return (a >>> 0).toString(16).padStart(8, '0') + (b >>> 0).toString(16).padStart(8, '0');
}

// ───────────── 書体の埋めこみ ─────────────

const FAMILIES = new Set(Object.values(FONTS).map((f) => f.family));
const faceCache = new Map<string, Promise<string | null>>();

function firstFamily(ff: string): string {
  return (ff.split(',')[0] ?? '').trim().replace(/^["']|["']$/g, '');
}

function toBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/** 1 つの書体・太さの、使っている字だけの @font-face（data URL）。だめなら null */
function fontFace(family: string, weight: number, chars: string): Promise<string | null> {
  const key = `${family}|${weight}|${chars}`;
  const hit = faceCache.get(key);
  if (hit) return hit;
  const p = (async () => {
    try {
      const fam = encodeURIComponent(family).replace(/%20/g, '+');
      const url = `https://fonts.googleapis.com/css2?family=${fam}:wght@${weight}&text=${encodeURIComponent(chars)}`;
      const res = await fetch(url, { mode: 'cors' });
      if (!res.ok) return null;
      const css = await res.text();
      const m = /src:\s*url\(([^)]+)\)\s*format\(['"]?([\w-]+)['"]?\)/.exec(css);
      if (!m) return null;
      const file = await fetch(m[1].replace(/^["']|["']$/g, ''), { mode: 'cors' });
      if (!file.ok) return null;
      const data = toBase64(await file.arrayBuffer());
      const fmt = m[2];
      const mime = fmt === 'woff2' ? 'font/woff2' : fmt === 'woff' ? 'font/woff' : 'font/ttf';
      return `@font-face{font-family:'${family}';font-style:normal;font-weight:${weight};font-display:block;src:url(data:${mime};base64,${data}) format('${fmt}');}`;
    } catch {
      return null;
    }
  })();
  faceCache.set(key, p);
  void p.then((r) => {
    if (r === null) faceCache.delete(key);
  });
  return p;
}

/** 落ち着いたポスターで、書体・太さごとに使っている字を集める */
function usedGlyphs(root: HTMLElement): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const styleOf = new Map<Element, string>();
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const el = n.parentElement;
    const text = n.nodeValue ?? '';
    if (!el || !text.trim()) continue;
    let key = styleOf.get(el);
    if (key === undefined) {
      const cs = getComputedStyle(el);
      const fam = firstFamily(cs.fontFamily);
      key = FAMILIES.has(fam) ? `${fam}|${parseInt(cs.fontWeight, 10) || 400}` : '';
      styleOf.set(el, key);
    }
    if (!key) continue;
    let set = out.get(key);
    if (!set) out.set(key, (set = new Set()));
    for (const ch of text) set.add(ch);
  }
  return out;
}

async function fontCss(root: HTMLElement): Promise<string> {
  const used = usedGlyphs(root);
  const faces = await Promise.all(
    [...used].map(([key, set]) => {
      const [fam, w] = key.split('|');
      const chars = [...set].filter((c) => c.trim()).sort().join('');
      return chars ? fontFace(fam, Number(w), chars) : Promise.resolve(null);
    }),
  );
  return faces.filter(Boolean).join('\n');
}

function escapeXmlText(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
}

/** 落ち着いたポスターを PNG にする。だめなら null（例外を投げない） */
export async function rasterize(root: HTMLElement, width: number, embedFonts = true): Promise<Blob | null> {
  try {
    const W = root.offsetWidth;
    const H = root.offsetHeight;
    if (!(W > 0 && H > 0)) return null;
    const outW = Math.max(16, Math.min(8000, Math.round(width)));
    const outH = Math.round((outW * H) / W);
    const fonts = embedFonts ? await fontCss(root) : '';
    await whenCalm();
    const clone = root.cloneNode(true) as HTMLElement;
    clone.querySelectorAll('.p-spill').forEach((n) => n.remove());
    clone.removeAttribute('data-measuring');
    const html = new XMLSerializer().serializeToString(clone);
    const css = `${fonts}\n${posterCss}\n${sceneCss}`;
    const svg =
      `<svg xmlns="http://www.w3.org/2000/svg" width="${outW}" height="${outH}" viewBox="0 0 ${W} ${H}">` +
      `<foreignObject x="0" y="0" width="${W}" height="${H}">` +
      `<div xmlns="http://www.w3.org/1999/xhtml" style="margin:0;padding:0;width:${W}px;height:${H}px;overflow:hidden"><style>${escapeXmlText(css)}</style>${html}</div>` +
      `</foreignObject></svg>`;
    const img = new Image();
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    await img.decode();
    await whenCalm();
    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const g = canvas.getContext('2d');
    if (!g) return null;
    // 画像の中の書体が使えるようになってから描く（1 回描いて捨て、1 フレームおいて描き直す）
    g.drawImage(img, 0, 0, outW, outH);
    await frame();
    g.clearRect(0, 0, outW, outH);
    g.drawImage(img, 0, 0, outW, outH);
    try {
      g.getImageData(0, 0, 1, 1); // 汚れた（taint）キャンバスなら、ここで例外
    } catch {
      return null;
    }
    return await new Promise<Blob | null>((r) => canvas.toBlob((b) => r(b), 'image/png'));
  } catch {
    return null;
  }
}

// ───────────── probe ─────────────

/** Chromium を使わない WebKit（Safari・iPhone / iPad のブラウザ）か */
export function isWebKitOnly(ua: string = typeof navigator !== 'undefined' ? navigator.userAgent : ''): boolean {
  return /AppleWebKit/.test(ua) && !/Chrome\/|Chromium|Edg\//.test(ua) || /CriOS|FxiOS|EdgiOS/.test(ua);
}

interface Job {
  purpose: string | null;
  cancelled: boolean;
}

export function createPosterProbe(): PosterProbeEx {
  let host: HTMLDivElement | null = null;
  let destroyed = false;
  let tail: Promise<unknown> = Promise.resolve();
  const active = new Set<Job>();
  let token = 0;
  let latest: { token: number; metrics: PosterMetrics; seq: number } | null = null;
  let seq = 0;

  const ensureHost = (): HTMLDivElement | null => {
    if (destroyed || typeof document === 'undefined' || !document.body) return null;
    if (!host) {
      host = document.createElement('div');
      host.setAttribute('aria-hidden', 'true');
      host.setAttribute('data-poster-probe', '');
      // 見えない・場所を取らない・ページのレイアウトに影響しない（中のポスターは測れる）
      host.style.cssText =
        'position:fixed;left:-200000px;top:0;width:0;height:0;overflow:hidden;visibility:hidden;pointer-events:none;contain:strict;z-index:-1;';
      document.body.appendChild(host);
    }
    return host;
  };

  const enqueue = <T,>(purpose: string | null, fn: (job: Job) => Promise<T>, onCancel: () => T): Promise<T> => {
    const job: Job = { purpose, cancelled: false };
    if (purpose) for (const j of active) if (j.purpose === purpose) j.cancelled = true;
    active.add(job);
    const run = async (): Promise<T> => {
      try {
        if (job.cancelled || destroyed) return onCancel();
        return await fn(job);
      } catch {
        return onCancel();
      } finally {
        active.delete(job);
      }
    };
    const p = tail.then(run, run);
    tail = p.catch(() => undefined);
    return p;
  };

  /** 描いて、書体が読めて fit が落ち着くまで待つ。打ち切られたら null */
  const settle = async (design: DesignState, pack: ContentPack, assets: PosterAssets, job: Job): Promise<PosterMetrics | null> => {
    // 舞台を手で動かしているあいだは、描きはじめない
    await whenCalm();
    if (job.cancelled) return null;
    const el = ensureHost();
    if (!el) return null;
    const my = (token += 1);
    const props: PosterInternalProps = {
      pack,
      design,
      assets,
      mode: 'print',
      uncounted: true,
      settleToken: my,
      onSettled: (m, t) => {
        seq += 1;
        latest = { token: t, metrics: m, seq };
      },
    };
    preactRender(h(Poster, props), el);
    const deadline = Date.now() + 25000;
    while (!(latest && latest.token === my)) {
      if (job.cancelled || destroyed || Date.now() > deadline) return null;
      await wait(16);
    }
    // 遅れて届く書体の断片で測り直しが起きることがある。静かになるまで待つ
    for (let i = 0; i < 8; i += 1) {
      const before = latest.seq;
      try {
        await document.fonts.ready;
      } catch {
        /* なくてよい */
      }
      await frame();
      await frame();
      if (job.cancelled || destroyed) return null;
      if (latest.seq === before && document.fonts.status === 'loaded') break;
    }
    if (!(latest && latest.token === my)) return null;
    // まだ書体を読みこみ中なら、その測りものは「書体が読めていない」として返す（使う側が待つか、捨てる）
    try {
      if (document.fonts && document.fonts.status === 'loading') return { ...latest.metrics, fontsReady: false };
    } catch {
      /* なくてよい */
    }
    return latest.metrics;
  };

  const probe: PosterProbeEx = {
    render(design, opts = {}) {
      const cancelled = (): ProbeRenderResult => ({ metrics: null, png: null, cancelled: true });
      return enqueue(
        opts.purpose ?? null,
        async (job) => {
          const t0 = performance.now();
          const pack = opts.pack ?? (await loadDummyPack());
          if (!pack) return { metrics: null, png: null };
          const metrics = await settle(design, pack, opts.assets ?? EMPTY_ASSETS, job);
          if (job.cancelled) return cancelled();
          const t1 = performance.now();
          let png: Blob | null = null;
          // WebKit（Safari・iPhone のブラウザ）は、文字入りの絵を canvas に描くと canvas を汚し、PNG にできない。
          // むだに書体を読みこまないように、はじめから作らない（カードは色の略図になる）
          if (opts.png && metrics && host && !isWebKitOnly()) {
            const root = host.querySelector<HTMLElement>('.poster');
            png = root ? await rasterize(root, opts.width ?? 1400, opts.embedFonts !== false) : null;
            if (job.cancelled) return cancelled();
          }
          return { metrics, png, ms: { settle: Math.round(t1 - t0), png: Math.round(performance.now() - t1) } };
        },
        cancelled,
      );
    },

    fitTypeScale(design, pack, fitOpts = {}) {
      const start = Math.round(Math.min(TYPE_SCALE.max, Math.max(TYPE_SCALE.min, design.type.scale)) * 100) / 100;
      const cancelled = (): FitTypeScaleResult => ({ typeScale: start, fits: false, overflowY: Number.NaN, cancelled: true });
      return enqueue(
        fitOpts.purpose ? `fit:${fitOpts.purpose}` : null,
        async (job) => {
          const steps: number[] = [];
          for (let s = start; s >= TYPE_SCALE.min - 1e-9; s = Math.round((s - TYPE_SCALE.step) * 100) / 100) steps.push(s);
          if (steps[steps.length - 1] > TYPE_SCALE.min + 1e-9) steps.push(TYPE_SCALE.min);
          const memo = new Map<number, number>();
          // ステッカーは高さに効かないので、測るときは描かない
          const over = async (i: number): Promise<number | null> => {
            if (memo.has(i)) return memo.get(i)!;
            const m = await settle({ ...design, type: { scale: steps[i] } }, pack, EMPTY_ASSETS, job);
            if (!m) return null;
            memo.set(i, m.overflowY);
            return m.overflowY;
          };
          const done = (i: number, fits: boolean): FitTypeScaleResult => ({ typeScale: steps[i], fits, overflowY: memo.get(i)!, renders: memo.size });
          if ((await over(0)) === null) return cancelled();
          if (memo.get(0)! <= 0) return done(0, true);
          const last = steps.length - 1;
          if (last === 0) return done(0, false);
          // 高さはおおよそ文字の倍率に比例する。最初の見当をつけてから、二分探索でしぼる
          const o0 = memo.get(0)!;
          let lo = 0; // おさまらない
          let hi = -1; // おさまる
          const guessScale = steps[0] * (1 - o0 / 3000);
          let g = steps.findIndex((s) => s <= guessScale + 1e-9);
          if (g < 1) g = last;
          const og = await over(g);
          if (og === null) return cancelled();
          if (og <= 0) hi = g;
          else {
            lo = g;
            if (g === last) return done(last, false);
            const oL = await over(last);
            if (oL === null) return cancelled();
            if (oL > 0) return done(last, false);
            hi = last;
          }
          while (hi - lo > 1) {
            const mid = (lo + hi) >> 1;
            const om = await over(mid);
            if (om === null) return cancelled();
            if (om <= 0) hi = mid;
            else lo = mid;
          }
          return done(hi, true);
        },
        cancelled,
      );
    },

    destroy() {
      destroyed = true;
      for (const j of active) j.cancelled = true;
      if (host) {
        try {
          preactRender(null, host);
        } catch {
          /* なくてよい */
        }
        host.remove();
        host = null;
      }
    },
  };
  return probe;
}

// ───────────── 小さな絵のキャッシュ（ふんいきのカード用） ─────────────

let shared: PosterProbeEx | null = null;
/**
 * ページに 1 つの測る係。画面（ctx.probe）も小さな絵（thumbUrl）もこれを使うので、描くのは 1 つずつ順になる。
 * destroy したら、次に呼ばれたとき新しく作る。
 */
export function sharedProbe(): PosterProbeEx {
  if (!shared) {
    const p = createPosterProbe();
    const destroy = p.destroy.bind(p);
    p.destroy = () => {
      if (shared === p) shared = null;
      destroy();
    };
    shared = p;
  }
  return shared;
}

const THUMB_MAX = 40;
const thumbs = new Map<string, string>();
const thumbPending = new Map<string, Promise<string | null>>();

/** 内容包の中身の要約（同じ参照なら計算し直さない）。名前だけでは、道具の中で文を直しても古い絵のままになる */
const packHashes = new WeakMap<object, string>();
function packHash(pack: ContentPack): string {
  let h = packHashes.get(pack);
  if (h === undefined) packHashes.set(pack, (h = stableHash(pack)));
  return h;
}

/**
 * デザインの小さな絵（object URL）。同じ (design, 内容包の中身, 幅) には同じ URL を返す。
 * 最近使った 40 枚まで覚え、あふれた分は URL を破棄する。作れなければ null（覚えない）。
 */
export function thumbUrl(design: DesignState, pack: ContentPack, width = 480): Promise<string | null> {
  const key = stableHash({ d: design, p: pack ? packHash(pack) : '', w: Math.round(width) });
  const hit = thumbs.get(key);
  if (hit) {
    thumbs.delete(key);
    thumbs.set(key, hit);
    return Promise.resolve(hit);
  }
  const pending = thumbPending.get(key);
  if (pending) return pending;
  const p = sharedProbe()
    .render(design, { pack, width, png: true })
    .then((r) => {
      if (!r.png) return null;
      const url = URL.createObjectURL(r.png);
      thumbs.set(key, url);
      while (thumbs.size > THUMB_MAX) {
        const first = thumbs.entries().next().value as [string, string];
        thumbs.delete(first[0]);
        URL.revokeObjectURL(first[1]);
      }
      return url;
    })
    .catch(() => null)
    .finally(() => thumbPending.delete(key));
  thumbPending.set(key, p);
  return p;
}
