/**
 * レーンの小さい見本を、いまのポスターの紙の上にのせた形にする（線の絵は、文字の色で）。
 * できるまでは、もとの小さい見本を使う。作れない環境（canvas が無いなど）でも、もとの見本のまま動く。
 */
import { useEffect, useState } from 'preact/hooks';
import type { AssetMeta } from '../../contracts/assets.ts';

const W = 140;
const H = 124;
const cache = new Map<string, string>();
const pending = new Map<string, Promise<string | null>>();
const CACHE_MAX = 300;

function keyOf(a: AssetMeta, paper: string, ink: string): string {
  return `${a.id}|${a.thumb.length}|${a.thumb.slice(-24)}|${paper}|${a.lineArt ? ink : ''}`;
}

function loadImg(src: string): Promise<HTMLImageElement> {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => res(img);
    img.onerror = () => rej(new Error('img'));
    img.src = src;
  });
}

function roundRect(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}

async function make(a: AssetMeta, paper: string, ink: string): Promise<string | null> {
  if (typeof document === 'undefined' || !a.thumb) return null;
  const img = await loadImg(a.thumb);
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const c = cv.getContext('2d');
  if (!c) return null;
  roundRect(c, 1, 1, W - 2, H - 2, 12);
  c.fillStyle = paper;
  c.fill();
  c.lineWidth = 1.5;
  c.strokeStyle = 'rgba(42,36,32,0.16)';
  c.stroke();
  const pad = 12;
  const k = Math.min((W - pad * 2) / img.naturalWidth, (H - pad * 2) / img.naturalHeight);
  const dw = Math.max(1, img.naturalWidth * k);
  const dh = Math.max(1, img.naturalHeight * k);
  const dx = (W - dw) / 2;
  const dy = (H - dh) / 2;
  if (a.lineArt) {
    const t = document.createElement('canvas');
    t.width = Math.ceil(dw);
    t.height = Math.ceil(dh);
    const tc = t.getContext('2d');
    if (!tc) return null;
    tc.drawImage(img, 0, 0, dw, dh);
    tc.globalCompositeOperation = 'source-in';
    tc.fillStyle = ink;
    tc.fillRect(0, 0, t.width, t.height);
    c.drawImage(t, dx, dy);
  } else {
    c.drawImage(img, dx, dy, dw, dh);
  }
  return cv.toDataURL('image/png');
}

export function paperThumb(a: AssetMeta, paper: string, ink: string): Promise<string | null> {
  const k = keyOf(a, paper, ink);
  const hit = cache.get(k);
  if (hit) return Promise.resolve(hit);
  let p = pending.get(k);
  if (!p) {
    p = make(a, paper, ink)
      .catch(() => null)
      .then((url) => {
        pending.delete(k);
        if (url) {
          if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value as string);
          cache.set(k, url);
        }
        return url;
      });
    pending.set(k, p);
  }
  return p;
}

/** 紙の上にのせた見本（できたものから入る） */
export function usePaperThumbs(list: AssetMeta[], paper: string, ink: string): Record<string, string> {
  const [, bump] = useState(0);
  const want = list.map((a) => [a, keyOf(a, paper, ink)] as const);
  useEffect(() => {
    let alive = true;
    for (const [a, k] of want) {
      if (cache.has(k)) continue;
      void paperThumb(a, paper, ink).then((u) => {
        if (alive && u) bump((n) => n + 1);
      });
    }
    return () => {
      alive = false;
    };
  }, [want.map((w) => w[1]).join(',')]);
  const out: Record<string, string> = {};
  for (const [a, k] of want) out[a.id] = cache.get(k) ?? a.thumb;
  return out;
}
