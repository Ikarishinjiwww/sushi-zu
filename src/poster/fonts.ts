/**
 * 書体。FontId → Google Fonts の書体名と、実際にある太さ。
 * 太さは「いちばん近い、ある太さ」に寄せる。ブラウザに太字を作らせない（font-synthesis: none）。
 * 書体が読みこめないとき（ネットワークが止められているときなど）は、各 OS の書体で描く。
 */
import type { FontId } from '../contracts/design.ts';

export interface FontFace {
  family: string;
  /** Google Fonts（css2）で取れる太さ（2026-12 に確かめた） */
  weights: number[];
  kind: 'gothic' | 'mincho' | 'hand';
}

export const FONTS: Record<FontId, FontFace> = {
  'noto-sans': { family: 'Noto Sans JP', weights: [100, 200, 300, 400, 500, 600, 700, 800, 900], kind: 'gothic' },
  'zen-kaku': { family: 'Zen Kaku Gothic New', weights: [300, 400, 500, 700, 900], kind: 'gothic' },
  'zen-maru': { family: 'Zen Maru Gothic', weights: [300, 400, 500, 700, 900], kind: 'gothic' },
  'biz-udp': { family: 'BIZ UDPGothic', weights: [400, 700], kind: 'gothic' },
  'mplus-rounded': { family: 'M PLUS Rounded 1c', weights: [100, 300, 400, 500, 700, 800, 900], kind: 'gothic' },
  shippori: { family: 'Shippori Mincho B1', weights: [400, 500, 600, 700, 800], kind: 'mincho' },
  'zen-old-mincho': { family: 'Zen Old Mincho', weights: [400, 500, 600, 700, 900], kind: 'mincho' },
  klee: { family: 'Klee One', weights: [400, 600], kind: 'hand' },
  yusei: { family: 'Yusei Magic', weights: [400], kind: 'hand' },
  dela: { family: 'Dela Gothic One', weights: [400], kind: 'gothic' },
  'kaisei-decol': { family: 'Kaisei Decol', weights: [400, 500, 700], kind: 'mincho' },
  mochiy: { family: 'Mochiy Pop One', weights: [400], kind: 'gothic' },
  // 12/22 に足した書体。太さは css2 に 1 つずつ問い合わせて、返ってきたものだけを書いた（無い太さを書くと、書体ごと読めなくなる）
  'line-seed': { family: 'LINE Seed JP', weights: [100, 400, 700, 800], kind: 'gothic' },
  'ibm-plex': { family: 'IBM Plex Sans JP', weights: [100, 200, 300, 400, 500, 600, 700], kind: 'gothic' },
  'noto-serif': { family: 'Noto Serif JP', weights: [200, 300, 400, 500, 600, 700, 800, 900], kind: 'mincho' },
  'kaisei-tokumin': { family: 'Kaisei Tokumin', weights: [400, 500, 700, 800], kind: 'mincho' },
  'zen-antique': { family: 'Zen Antique', weights: [400], kind: 'mincho' },
  'shippori-antique': { family: 'Shippori Antique B1', weights: [400], kind: 'gothic' },
  'yuji-syuku': { family: 'Yuji Syuku', weights: [400], kind: 'mincho' },
  'kiwi-maru': { family: 'Kiwi Maru', weights: [300, 400, 500], kind: 'gothic' },
  'hachi-maru': { family: 'Hachi Maru Pop', weights: [400], kind: 'hand' },
  potta: { family: 'Potta One', weights: [400], kind: 'gothic' },
  rocknroll: { family: 'RocknRoll One', weights: [400], kind: 'gothic' },
  reggae: { family: 'Reggae One', weights: [400], kind: 'gothic' },
  wdxl: { family: 'WDXL Lubrifont JP N', weights: [400], kind: 'gothic' },
  dotgothic: { family: 'DotGothic16', weights: [400], kind: 'gothic' },
  rampart: { family: 'Rampart One', weights: [400], kind: 'gothic' },
};

const GOTHIC_FALLBACK = [
  'Yu Gothic UI',
  'Yu Gothic',
  'YuGothic',
  'BIZ UDPGothic',
  'BIZ UDGothic',
  'Meiryo',
  'Hiragino Sans',
  'Hiragino Kaku Gothic ProN',
  'Noto Sans CJK JP',
  'sans-serif',
];
const MINCHO_FALLBACK = ['Yu Mincho', 'YuMincho', 'BIZ UDPMincho', 'BIZ UDMincho', 'Hiragino Mincho ProN', 'Noto Serif CJK JP', 'serif'];

function q(name: string): string {
  return /^[a-z-]+$/.test(name) ? name : `'${name}'`;
}

/** CSS の font-family。本体が読めなくても、同じ系統の書体で描く */
export function fontStack(id: FontId): string {
  const f = FONTS[id] ?? FONTS['noto-sans'];
  const fallback = f.kind === 'mincho' ? MINCHO_FALLBACK : GOTHIC_FALLBACK;
  return [f.family, ...fallback].map(q).join(', ');
}

/** 欲しい太さに、いちばん近い「ある太さ」。同じ距離なら太いほう（強調の意図を残す） */
export function nearestWeight(id: FontId, want: number): number {
  const ws = (FONTS[id] ?? FONTS['noto-sans']).weights;
  let best = ws[0];
  for (const w of ws) {
    const d = Math.abs(w - want);
    const bd = Math.abs(best - want);
    if (d < bd || (d === bd && w > best)) best = w;
  }
  return best;
}

/** 太字が「ふつうの太さ」とちがって見えるか（無ければ、色など別の手段で強調する） */
export function hasDistinctBold(id: FontId, regular = 400): boolean {
  return nearestWeight(id, 700) - nearestWeight(id, regular) >= 150;
}

/** 太い字（700 以上）を持たない書体か。いちばん太い字でも、本文の中ではふつうの字とほとんど見分けがつかない（Klee One の 600 など） */
export function lacksHeavy(id: FontId): boolean {
  return Math.max(...(FONTS[id] ?? FONTS['noto-sans']).weights) < 700;
}

export function cssUrl(id: FontId): string {
  const f = FONTS[id] ?? FONTS['noto-sans'];
  const fam = f.family.replace(/ /g, '+');
  const ws = f.weights.length > 1 ? `:wght@${f.weights.join(';')}` : '';
  return `https://fonts.googleapis.com/css2?family=${fam}${ws}&display=swap`;
}

const injected = new Set<FontId>();
const loads = new Map<string, Promise<void>>();

function wait(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

/**
 * 書体を読みこむ（<link> は書体ごとに 1 回だけ）。
 * 読めても読めなくても、長くても timeoutMs で終わる（例外を投げない）。
 */
export function ensureFonts(ids: FontId[], timeoutMs = 8000): Promise<void> {
  if (typeof document === 'undefined') return Promise.resolve();
  const uniq = [...new Set(ids.filter((id) => FONTS[id]))];
  const key = uniq.slice().sort().join(',');
  const cached = loads.get(key);
  if (cached) return cached;
  const head = document.head || document.documentElement;
  for (const id of uniq) {
    if (injected.has(id)) continue;
    injected.add(id);
    try {
      const pre = document.querySelector('link[data-p-font-preconnect]');
      if (!pre) {
        const a = document.createElement('link');
        a.rel = 'preconnect';
        a.href = 'https://fonts.gstatic.com';
        a.crossOrigin = 'anonymous';
        a.setAttribute('data-p-font-preconnect', '');
        head.appendChild(a);
      }
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = cssUrl(id);
      link.setAttribute('data-p-font', id);
      head.appendChild(link);
    } catch {
      /* 読めなくても OS の書体で描ける */
    }
  }
  const sample = 'あ漢Aa1「」';
  const one = async (id: FontId) => {
    const f = FONTS[id];
    const link = document.querySelector<HTMLLinkElement>(`link[data-p-font="${id}"]`);
    // スタイルシートが届くまで待つ（届かなければ、そこで終わり）
    if (link && !link.sheet) {
      await Promise.race([
        new Promise<void>((r) => {
          link.addEventListener('load', () => r(), { once: true });
          link.addEventListener('error', () => r(), { once: true });
        }),
        wait(timeoutMs),
      ]);
    }
    if (!document.fonts || typeof document.fonts.load !== 'function') return;
    // 使う太さ（ふつう・太字・題目の太さ）だけ先に読む。ほかは描くときに読まれ、loadingdone で測り直す
    const used = [...new Set([400, 500, 700, 800, 900].map((w) => nearestWeight(id, w)))];
    await Promise.all(used.map((w) => document.fonts.load(`${w} 40px '${f.family}'`, sample).catch(() => [])));
  };
  const p = Promise.race([Promise.all(uniq.map(one)).then(() => undefined), wait(timeoutMs)])
    .catch(() => undefined)
    .then(() => undefined);
  loads.set(key, p);
  return p;
}
