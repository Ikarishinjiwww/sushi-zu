/**
 * 紙の地模様（ベクターだけ。ぼかし・ノイズのフィルターは使わない＝A0 でも画像にならない）。
 * 模様は 1 枚分の小さなタイルを <use> でならべる（PDF でもベクターのまま、ファイルも小さい）。
 */
import { memo } from 'preact/compat';
import type { ThemeTokens } from '../contracts/design.ts';
import { rng } from './rough.ts';

const f1 = (n: number) => Math.round(n * 10) / 10;

/** 和紙の繊維のタイル（決まった種から作る） */
export function washiTile(size: number, seed = 7): { fibers: string; flecks: string } {
  const r = rng(seed);
  let fibers = '';
  for (let i = 0; i < 30; i += 1) {
    const x = r() * size;
    const y = r() * size;
    const len = 60 + r() * 180;
    const a = r() * Math.PI * 2;
    const bend = (r() - 0.5) * len * 0.35;
    const x2 = x + Math.cos(a) * len;
    const y2 = y + Math.sin(a) * len;
    const cx = (x + x2) / 2 - Math.sin(a) * bend;
    const cy = (y + y2) / 2 + Math.cos(a) * bend;
    fibers += `M${f1(x)} ${f1(y)}Q${f1(cx)} ${f1(cy)} ${f1(x2)} ${f1(y2)}`;
  }
  let flecks = '';
  for (let i = 0; i < 22; i += 1) {
    const x = r() * size;
    const y = r() * size;
    const l = 2 + r() * 7;
    const a = r() * Math.PI;
    flecks += `M${f1(x)} ${f1(y)}l${f1(Math.cos(a) * l)} ${f1(Math.sin(a) * l)}`;
  }
  return { fibers, flecks };
}

function Grid({ w, h, strength }: { w: number; h: number; strength: number }) {
  const step = 64;
  let minor = '';
  let major = '';
  for (let x = step; x < w; x += step) {
    if ((x / step) % 4 === 0) major += `M${x} 0V${h}`;
    else minor += `M${x} 0V${h}`;
  }
  for (let y = step; y < h; y += step) {
    if ((y / step) % 4 === 0) major += `M0 ${y}H${w}`;
    else minor += `M0 ${y}H${w}`;
  }
  return (
    <g class="p-pat p-pat-grid" style={{ opacity: 0.08 + 0.32 * strength }}>
      <path d={minor} stroke-width="1.5" />
      <path d={major} stroke-width="2.6" />
    </g>
  );
}

function Dots({ w, h, strength, uid }: { w: number; h: number; strength: number; uid: string }) {
  const step = 46;
  let row = '';
  for (let x = step / 2; x < w; x += step) row += `M${f1(x)} 0h0`;
  const rows: number[] = [];
  for (let y = step / 2, i = 0; y < h; y += step, i += 1) rows.push(y);
  return (
    <g class="p-pat p-pat-dots" style={{ opacity: 0.1 + 0.42 * strength }}>
      <defs>
        <path id={`${uid}-dots`} d={row} stroke="currentColor" stroke-width="7" stroke-linecap="round" />
      </defs>
      {rows.map((y, i) => (
        <use key={y} href={`#${uid}-dots`} x={i % 2 ? step / 2 : 0} y={y} />
      ))}
    </g>
  );
}

function Stripe({ w, h, strength }: { w: number; h: number; strength: number }) {
  const step = 84;
  let d = '';
  for (let x = -h; x < w; x += step) d += `M${x} ${h}L${x + h} 0`;
  return (
    <g class="p-pat p-pat-stripe" style={{ opacity: 0.05 + 0.16 * strength }}>
      <path d={d} stroke-width="26" />
    </g>
  );
}

function Washi({ w, h, strength, uid }: { w: number; h: number; strength: number; uid: string }) {
  const size = 640;
  const tile = washiTile(size);
  const uses: [number, number][] = [];
  for (let y = 0; y < h; y += size) for (let x = 0; x < w; x += size) uses.push([x, y]);
  return (
    <g class="p-pat p-pat-washi" style={{ opacity: 0.05 + 0.17 * strength }}>
      <defs>
        <g id={`${uid}-washi`}>
          <path class="p-washi-fiber" d={tile.fibers} stroke="currentColor" fill="none" stroke-width="1.1" />
          <path class="p-washi-fleck" d={tile.flecks} stroke="currentColor" stroke-width="2.4" stroke-linecap="round" opacity="0.7" />
        </g>
      </defs>
      {uses.map(([x, y]) => (
        <use key={`${x}-${y}`} href={`#${uid}-washi`} x={x} y={y} />
      ))}
    </g>
  );
}

export const Paper = memo(function Paper({ theme, w, h, uid }: { theme: ThemeTokens; w: number; h: number; uid: string }) {
  const k = theme.background.kind;
  const s = theme.background.strength;
  // グラデーションは .poster の背景（CSS の linear-gradient）で描く。PDF でもベクターのまま
  if (k === 'plain' || k === 'gradient' || !(s > 0)) return null;
  return (
    <svg class="p-paper" width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true">
      {k === 'grid' ? <Grid w={w} h={h} strength={s} /> : null}
      {k === 'dots' ? <Dots w={w} h={h} strength={s} uid={uid} /> : null}
      {k === 'stripe' ? <Stripe w={w} h={h} strength={s} /> : null}
      {k === 'washi' ? <Washi w={w} h={h} strength={s} uid={uid} /> : null}
    </svg>
  );
});
