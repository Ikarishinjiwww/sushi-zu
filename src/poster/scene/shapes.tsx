/** 場面の図の、CSS だけでは描けない形（帯・くくり線・しっぽ・波線）。SVG の線なので、PDF でも線のまま */
import { useContext } from 'preact/hooks';
import type { SceneFlow, SceneZone } from '../../contracts/content.ts';
import { Ctx } from '../ctx.ts';
import type { P } from '../rough.ts';
import { rng, roughPolyline, roughRect, seedOf, smoothPath } from '../rough.ts';
import { headDepth } from './skin.ts';
import type { SceneLook } from './skin.ts';

/** 左の角を丸めた、右が矢じりの形 */
function arrowPath(x: number, y: number, w: number, h: number, d: number, r: number): string {
  const R = x + w;
  const c = r ? `A${r} ${r} 0 0 1 ` : '';
  return `M${x + r} ${y}H${R - d}L${R} ${y + h / 2}L${R - d} ${y + h}H${x + r}${c ? `${c}${x} ${y + h - r}` : ''}V${y + r}${c ? `${c}${x + r} ${y}` : ''}Z`;
}

/** 左から右へ流れて、区画の中へ入っていく帯 */
export function FlowBand({ flow, zones, look }: { flow: SceneFlow; zones: readonly SceneZone[]; look: SceneLook }) {
  const { theme } = useContext(Ctx)!;
  const { x, y, w, h } = flow.rect;
  const d = headDepth(flow.rect, zones);
  if (look.skin === 'akari') {
    // 左から右へ灯りが濃くなる面。SVG の <linearGradient> は使わない: 印刷のときは同じ id のポスターが 2 枚になり、
    // 隠れているほうの id が先に当たって、面が消える
    const box = { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` };
    return (
      <>
        <div class="p-sc-flowglow" aria-hidden="true" style={{ left: `${x + w - 76}px`, top: `${y + h / 2 - 70}px` }} />
        <div class="p-sc-flowlight" data-part="relation" aria-hidden="true" style={{ ...box, clipPath: `path("${arrowPath(0, 0, w, h, d, Math.min(28, h / 2))}")` }} />
      </>
    );
  }
  let shape;
  if (look.skin === 'fukidashi') {
    // 同じ色の太い線（20px）で角を丸めるので、そのぶん内側に描く
    shape = <path class="p-sc-band" d={arrowPath(10, 10, w - 22, h - 20, d, look.variant === 'comic' ? 0 : 50)} />;
  } else if (look.skin === 'kappan') {
    // 上下 2 本の罫と、開いた矢じり
    shape = (
      <>
        <path class="p-sc-band" d={`M0 1H${w - d}M0 ${h - 1}H${w - d}`} />
        <path class="p-sc-bandhead" d={`M${w - d - 2} 1L${w - 4} ${h / 2}L${w - d - 2} ${h - 1}`} />
      </>
    );
  } else if (look.skin === 'fusen') {
    // 手でひいた、左のあいた矢じりの形（線のはしが少し行きすぎる）
    const pts: P[] = [[4, 4], [w - d, 5], [w - 3, h / 2], [w - d, h - 5], [2, h - 3]];
    shape = (
      <>
        <path class="p-sc-band" d={roughPolyline(pts, 'flow', 5)} />
        <path class="p-sc-band" d={roughPolyline([[6, 0], [3, h + 2]], 'flow-l', 5)} />
      </>
    );
  } else if (look.skin === 'mado') {
    shape = <path class="p-sc-band" d={stairArrow(w, h, d)} />;
  } else {
    shape = <path class="p-sc-band" d={arrowPath(0, 0, w, h, d, Math.min(theme.shape.radius, h / 2))} />;
  }
  return (
    <svg class="p-sc-flow" data-part="relation" aria-hidden="true" width={w} height={h} viewBox={`0 0 ${w} ${h}`} style={{ left: `${x}px`, top: `${y}px` }}>
      {shape}
    </svg>
  );
}

/** 先が階段の形の、ブロックの矢じり（線の太さ 4 のぶん、内側に描く） */
function stairArrow(w: number, h: number, d: number): string {
  const n = 5;
  const H = h - 4;
  const step = H / (n * 2 - 1);
  const run = (d - 4) / (n - 1);
  let path = `M2 2H${w - d - 2}`;
  for (let i = 1; i < n; i += 1) path += `V${2 + step * i}H${w - d - 2 + run * i}`;
  for (let i = n - 1; i >= 1; i -= 1) path += `V${2 + step * (n * 2 - 1 - i)}H${w - d - 2 + run * (i - 1)}`;
  return `${path}V${h - 2}H2Z`;
}

/** 手でひいた四角（ふせんの枠・点線の囲み） */
export function RoughBox({ w, h, id, sw, dash, radius = 8 }: { w: number; h: number; id: string; sw: number; dash?: string; radius?: number }) {
  return (
    <svg class="p-sc-rough" aria-hidden="true" width={w} height={h} viewBox={`0 0 ${w} ${h}`}>
      <path d={roughRect(sw, sw, w - sw * 2, h - sw * 2, radius, `sc-${id}`, sw)} stroke-width={sw} stroke-dasharray={dash} />
    </svg>
  );
}

/** 番号をかこむ、手がきの丸（書きはじめと終わりが少し重なる） */
export function NoRing({ n }: { n: string }) {
  const r = rng(seedOf(`ring-${n}`));
  const start = -2.2 + r() * 0.5;
  const pts: P[] = Array.from({ length: 17 }, (_, i) => {
    const a = start + (i / 16) * Math.PI * 2.16;
    const k = 27 + (i / 16) * 3 - 1.5 + r() * 1.6;
    return [32 + Math.cos(a) * k * 1.04, 32 + Math.sin(a) * k];
  });
  return (
    <svg class="p-sc-ring" viewBox="0 0 64 64" aria-hidden="true">
      <path d={smoothPath(pts)} />
    </svg>
  );
}

/** 境目の札の矢印 */
export function StepArrow({ look }: { look: SceneLook }) {
  const long = look.skin === 'kappan';
  if (look.skin === 'fusen')
    return (
      <svg class="p-sc-step-a" viewBox="0 0 46 26" aria-hidden="true">
        <path d="M2 15.500C12 8.500 26 8 42 13.500M33 4.500L43 13.800L31 22" />
      </svg>
    );
  return (
    <svg class="p-sc-step-a" viewBox={long ? '0 0 38 20' : '0 0 14 24'} aria-hidden="true">
      <path d={long ? 'M0 10H35M27 1.5L35.500 10L27 18.500' : 'M3 4l8 8-8 8'} />
    </svg>
  );
}

/** 上の項目をくくる線（両はしが上へ折れる） */
export function SayRule({ w, look, id }: { w: number; look: SceneLook; id: string }) {
  const round = look.skin === 'akari' || (look.skin === 'fukidashi' && look.variant !== 'comic');
  return (
    <svg class="p-sc-srule" aria-hidden="true" width={w} height={24} viewBox={`0 0 ${w} 24`}>
      <path d={look.skin === 'fusen' ? roughPolyline([[4, 1], [3, 19], [w - 3, 20], [w - 4, 0]], `say-${id}`, 4) : round ? `M3 2C3 16 10 20 24 20H${w - 24}C${w - 10} 20 ${w - 3} 16 ${w - 3} 2` : `M2 0V20H${w - 2}V0`} />
    </svg>
  );
}

/** ふきだしのしっぽ。上の場所の人が言っているように、上へ向く */
export function Tail({ x, look }: { x: number; look: SceneLook }) {
  const comic = look.variant === 'comic';
  const side = comic ? 'M2 32L16 2L46 32' : 'M2 32C13 25 17 14 11 3C25 8 40 19 50 32';
  return (
    <svg class="p-sc-tail" aria-hidden="true" width={52} height={32} viewBox="0 0 52 32" style={{ left: `${x}px` }}>
      <path class="p-sc-tail-f" d={`${side}V37H2Z`} />
      <path class="p-sc-tail-l" d={side} />
    </svg>
  );
}

const WAVE_W = 2400;
/** 手でひいたような波線（文字の幅で切れる。同じ文からは、いつも同じ線） */
export function Wave({ seed }: { seed: string }) {
  const r = rng(seedOf(`wave-${[...seed].length}`));
  const pts: P[] = [];
  for (let x = 4, i = 0; x < WAVE_W; i += 1) {
    pts.push([x, 8 + (i % 2 ? 1 : -1) * (3.4 + r() * 1.4)]);
    x += 21 + r() * 5;
  }
  return (
    <svg class="p-sc-wave" aria-hidden="true">
      <path d={smoothPath(pts)} />
    </svg>
  );
}
