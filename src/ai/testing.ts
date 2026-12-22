/**
 * テスト用の道具（vitest と確認ページだけが使う。アプリからは読まない）。
 *   fakeFetch … URL ごとに返事を決められる、呼ばれた中身を全部おぼえる fetch
 *   fakeCutout … 切り抜きの代わり（PNG かどうかだけ確かめて、小さい画像を返す）
 */
import type { CutoutApi, CutoutResult } from '../contracts/assets.ts';
import type { DesignState } from '../contracts/design.ts';
import type { PosterMetrics, PosterProbe } from '../contracts/poster.ts';
import type { ContentPack } from '../contracts/content.ts';
import { tinyImages } from '../store/testkit.ts';
import { isStructValue } from './mask.ts';
import { Raster, bytesToBase64, encodePng, isPng } from './png.ts';
import type { ArtJob, DirectorPlan, LookProposal } from './prompts.ts';
import { ANTHROPIC_URL, OPENAI_URL } from './services.ts';

export interface Call {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: Record<string, unknown> | null;
  raw: string;
  signal: AbortSignal | null;
}

export type Handler = (call: Call, n: number) => Response | Promise<Response>;

export function respond(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
}

/** signal が止まるまで返さない */
export function hang(signal: AbortSignal | null): Promise<Response> {
  return new Promise((_, reject) => {
    const fire = () => {
      const e = new Error('aborted');
      e.name = 'AbortError';
      reject(e);
    };
    if (signal?.aborted) fire();
    signal?.addEventListener('abort', fire, { once: true });
  });
}

export function fakeFetch(route: (call: Call, n: number) => Response | Promise<Response>) {
  const calls: Call[] = [];
  let live = 0;
  let maxLive = { reader: 0, painter: 0 };
  const liveBy = { reader: 0, painter: 0 };
  const fn = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const headers: Record<string, string> = {};
    const h = init?.headers;
    if (h && typeof h === 'object' && !(h instanceof Headers) && !Array.isArray(h)) Object.assign(headers, h);
    const raw = typeof init?.body === 'string' ? init.body : '';
    const call: Call = { url, method: init?.method ?? 'GET', headers, body: raw ? (JSON.parse(raw) as Record<string, unknown>) : null, raw, signal: init?.signal ?? null };
    calls.push(call);
    const kind = url === ANTHROPIC_URL ? 'reader' : url === OPENAI_URL ? 'painter' : null;
    live += 1;
    if (kind) {
      liveBy[kind] += 1;
      maxLive = { ...maxLive, [kind]: Math.max(maxLive[kind], liveBy[kind]) };
    }
    try {
      return await route(call, calls.length);
    } finally {
      live -= 1;
      if (kind) liveBy[kind] -= 1;
    }
  }) as typeof fetch;
  return {
    fn,
    calls,
    get maxLive() {
      return maxLive;
    },
    get live() {
      return live;
    },
  };
}

export const readerOk = (plan: unknown, stop = 'end_turn') =>
  respond({ content: [{ type: 'thinking', thinking: '…' }, { type: 'text', text: typeof plan === 'string' ? plan : JSON.stringify(plan) }], stop_reason: stop });

export const painterOk = (b64: string) => respond({ status: 'completed', output: [{ type: 'image_generation_call', status: 'completed', result: b64 }] });

/** 描き役の返事で、絵の呼び出しが 2 つ以上あるもの（status と result を指定） */
export const painterMany = (calls: { status: string; result?: string }[]) =>
  respond({ status: 'completed', output: calls.map((c) => ({ type: 'image_generation_call', ...c })) });

/**
 * 門番の確かめ用の絵（base64 の PNG、64 四方）。
 *   clean   … 透明の上にまんなかの丸 → ok
 *   dirty   … 丸 + 透明なところが黒で埋まる（こわれた絵）→ broken
 *   film    … 丸 + 透明なところに a=5 の膜（ところどころ 20）→ 膜を取って cleaned
 *   empty   … 小さな点だけ（不透明な点が 3% 未満）→ broken
 *   clipped … 丸が右の端で切れている → clipped
 */
export async function gatePicture(kind: 'clean' | 'dirty' | 'film' | 'empty' | 'clipped'): Promise<string> {
  const n = 64;
  const r = new Raster(n, n);
  const rad = kind === 'empty' ? 4 : 18;
  const cx = kind === 'clipped' ? 54 : 32;
  r.fill((x, y) => (x - cx) ** 2 + (y - 32) ** 2 <= rad * rad, [190, 60, 40]);
  if (kind === 'dirty' || kind === 'film') {
    for (let i = 0; i < r.data.length; i += 4) {
      if (r.data[i + 3] !== 0) continue;
      const a = kind === 'dirty' ? 255 : (i >> 2) % 10 === 0 ? 20 : 5;
      r.data.set([12, 12, 12, a], i);
    }
  }
  return bytesToBase64(await encodePng(r));
}

/** 1×1 の透明な PNG を、それらしい長さにのばした base64（中身は PNG の頭） */
export { PNG_1PX } from '../store/testkit.ts';

export function proposal(over: Partial<LookProposal> = {}, theme?: DesignState['theme']): LookProposal {
  const t = theme ?? {
    v: 1,
    id: 'x',
    name: 'x',
    palette: { paper: '#f6f1e4', ink: '#17233f', accent: '#223a70', mark: '#e9dcb8', soft: '#ece4cf', line: '#17233f', ground: '#f6f1e4', ground2: '#f6f1e4' },
    participants: { A: '#b5452c', B: '#cf7340', C: '#b08a2e' },
    fonts: { title: 'shippori', heading: 'shippori', body: 'zen-kaku', voice: 'klee' },
    titleWeight: 800,
    shape: { radius: 6, line: 3, strong: 9, stroke: 'solid' },
    heading: 'band',
    label: 'number',
    panel: 'line',
    panelShadow: 'none',
    card: { fill: 'paper', shadow: 'none' },
    voice: 'marker',
    background: { kind: 'washi', strength: 0.3 },
    titleBand: 'plain',
    titleStyle: 'plain',
    titleAlign: 'left',
    density: 1,
  };
  const { v: _v, id: _id, name: _n, ...tokens } = t;
  return { label: 'のれん', hint: '紺と白で、きりっと', tokens, typeScale: 0, figureMaxScale: 0, ...over };
}

export function themesPlan(n = 3, over: Partial<LookProposal> = {}): DirectorPlan {
  return {
    kind: 'themes',
    say: '3つのあったかさ',
    themes: Array.from({ length: n }, (_, i) => proposal({ label: `案${i + 1}`, ...over })),
    art: [],
    choices: [],
    arranges: [],
    order: [],
  };
}

export function job(over: Partial<ArtJob> = {}): ArtJob {
  return {
    label: 'まぐろ',
    job: 'NEW',
    subject: 'one piece of tuna nigiri',
    styleLabel: 'ふでの線',
    style: 'Bold sumi-brush outline',
    colors: '#b5452c main, #17233f lines',
    notes: '',
    ...over,
  };
}

export function artPlan(jobs: ArtJob[]): DirectorPlan {
  return { kind: 'art', say: '3つかいてみた', themes: [], art: jobs, choices: [], arranges: [], order: [] };
}

/**
 * 見本から、本物に見立てた内容包を作る（kind: 'real'）。かな・漢字を 1 字ずつ、決まった別の字にずらす。
 * 見本のままだと、マスクの置き文字（すしの言葉）と本文が、たまたま一致する。
 */
export function realLike(pack: ContentPack): ContentPack {
  const shift = (s: string): string =>
    s.replace(/\{[ABC](?:さん)?\}|[\u3041-\u3093]|[\u30a1-\u30f3]|[\u4e00-\u9fff]/g, (c) => {
      if (c.length > 1) return c;
      const n = c.charCodeAt(0);
      if (n < 0x30a0) return String.fromCharCode(0x3041 + ((n - 0x3041 + 29) % 83));
      if (n < 0x3100) return String.fromCharCode(0x30a1 + ((n - 0x30a1 + 29) % 83));
      return String.fromCharCode(0x4e00 + ((n - 0x4e00 + 4001) % 20000));
    });
  const walk = (v: unknown, key: string): unknown => {
    if (typeof v === 'string') return isStructValue(key, v) ? v : shift(v);
    if (Array.isArray(v)) return v.map((x) => walk(x, key));
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x, k)]));
    return v;
  };
  return { ...pack, kind: 'real', blocks: walk(pack.blocks, '') as ContentPack['blocks'], ...(pack.byOrientation ? { byOrientation: walk(pack.byOrientation, '') as ContentPack['byOrientation'] } : {}) };
}

/** 切り抜きの代わり */
export function fakeCutout(opts: { fail?: boolean; hang?: boolean } = {}): CutoutApi & { seen: number } {
  const api = {
    seen: 0,
    async load() {
      throw new Error('使わない');
    },
    detectPaper: () => null,
    suggestMode: () => 'none' as const,
    async preview() {
      throw new Error('使わない');
    },
    async process() {
      throw new Error('使わない');
    },
    async fromImage(file: Blob): Promise<CutoutResult> {
      api.seen += 1;
      if (opts.hang) await new Promise(() => undefined);
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (opts.fail || !isPng(bytes)) throw new Error('画像が読めなかった');
      return tinyImages();
    },
  };
  return api as unknown as CutoutApi & { seen: number };
}

/** ポスターを描いて測る代わり。overflowAt(scale) で、はみ出しを決める */
export function fakeProbe(opts: { overflow?: (d: DesignState) => number; png?: boolean } = {}): PosterProbe & { renders: DesignState[] } {
  const renders: DesignState[] = [];
  const metrics = (d: DesignState): PosterMetrics => ({
    blocks: {},
    splits: {},
    overflowY: opts.overflow ? opts.overflow(d) : -200,
    tooNarrow: [],
    figureScale: 1,
    fit: { shrunk: 0, broken: 0 },
    // 本文 40px（倍率 1 で 10.6mm）、いちばん小さい読む字は行のならび 36px（9.5mm）と同じ割合で縮む
    minBodyMm: 10.6 * d.type.scale,
    minTextMm: 9.5 * d.type.scale,
    minTextAt: 'block',
    fontsReady: true,
  });
  return {
    renders,
    async render(design, o) {
      renders.push(design);
      const png = o?.png && opts.png !== false ? new Blob([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, ...new Array(200).fill(7)])], { type: 'image/png' }) : null;
      return { metrics: metrics(design), png };
    },
    async fitTypeScale(d) {
      return { typeScale: d.type.scale, fits: true, overflowY: -1 };
    },
    destroy() {},
  };
}

/** 記憶だけの Storage */
export function memoryStorage(opts: { throws?: boolean } = {}): Storage & { map: Map<string, string> } {
  const map = new Map<string, string>();
  const s = {
    map,
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    key: (i: number) => [...map.keys()][i] ?? null,
    getItem: (k: string) => {
      if (opts.throws) throw new Error('denied');
      return map.get(k) ?? null;
    },
    setItem: (k: string, v: string) => {
      if (opts.throws) throw new Error('denied');
      map.set(k, String(v));
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
  };
  return s as unknown as Storage & { map: Map<string, string> };
}

export async function until(cond: () => boolean, timeout = 4000, step = 5): Promise<boolean> {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    if (cond()) return true;
    await new Promise((r) => setTimeout(r, step));
  }
  return cond();
}
