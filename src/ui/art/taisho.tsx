/**
 * 大将（「言葉でリクエスト」に答える店の人）の顔。いなりずしに、白い帽子と紺のはちまき。
 * 仲間のアバター（SushiAvatar）ではないので、SUSHI_COLORS には入れない（メンバーは選べない）。
 * 絵の出し方・読めなかったときの SVG は、すしの仲間（sushi.tsx）と同じ考え。
 */
import { useState } from 'preact/hooks';
import { sushiFile } from './sushi.tsx';

const INK = '#2a2f45';
let broken = false;
let early: HTMLImageElement | null = null;

/** 先に読んでおく（あいさつの文のあとから、顔だけ遅れて出ないように） */
export function preloadTaisho(): void {
  if (early || typeof Image === 'undefined') return;
  early = new Image();
  early.decoding = 'async';
  early.onerror = () => (broken = true);
  early.src = sushiFile('taisho');
}

export interface TaishoProps {
  size?: number;
  class?: string;
  /** 読み上げる名前（すぐ横に名前があるときは省く＝飾り） */
  label?: string;
}

function TaishoSvg({ size = 40, class: cls, label }: TaishoProps) {
  return (
    <svg
      class={cls}
      width={size}
      height={size}
      viewBox="3 7 58 58"
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : 'true'}
      focusable="false"
      style={{ display: 'block', flex: 'none', overflow: 'visible' }}
      data-testid="taisho-svg"
    >
      {/* おあげの袋 */}
      <path d="M8 44c0-11 9-17 24-17s24 6 24 17-7 14-24 14S8 55 8 44z" fill="#d9a04e" stroke={INK} stroke-width="2.4" stroke-linejoin="round" />
      <path d="M13 51.5c4 3 10 4 19 4s15-1 19-4M46 33c3 1.8 5 4 6 7" stroke="#a9742c" stroke-width="2.4" fill="none" stroke-linecap="round" />
      {/* 白い帽子と、紺の帯 */}
      <path d="M17 28c-3.6-1.6-4-7.4 0-8.8 1-4.4 8-6 11-3.4 3.4-2 9 .2 8.6 4.6 2.6 1.8 1.6 6-1 7z" fill="#fffdf7" stroke={INK} stroke-width="2.2" stroke-linejoin="round" />
      <path d="M16.4 28.4c5 1.6 14 1.6 19.6-.6" stroke="#27386f" stroke-width="4" fill="none" stroke-linecap="round" />
      <ellipse cx="25" cy="43" rx="2.1" ry="2.5" fill={INK} />
      <ellipse cx="39" cy="43" rx="2.1" ry="2.5" fill={INK} />
      <path d="M29.4 46.8q2.6 2.8 5.2 0" stroke={INK} stroke-width="1.8" fill="none" stroke-linecap="round" />
      <ellipse cx="20.4" cy="46.6" rx="2.8" ry="1.7" fill="#f29a94" opacity=".8" />
      <ellipse cx="43.6" cy="46.6" rx="2.8" ry="1.7" fill="#f29a94" opacity=".8" />
    </svg>
  );
}

export function Taisho({ size = 40, class: cls, label }: TaishoProps) {
  const [failed, setFailed] = useState(broken);
  if (failed) return <TaishoSvg size={size} class={cls} label={label} />;
  return (
    <img
      class={cls}
      src={sushiFile('taisho')}
      width={size}
      height={size}
      alt={label ?? ''}
      aria-hidden={label ? undefined : 'true'}
      draggable={false}
      decoding="async"
      onError={() => {
        broken = true;
        setFailed(true);
      }}
      style={{ display: 'block', flex: 'none', width: `${size}px`, height: `${size}px`, objectFit: 'contain', userSelect: 'none' }}
    />
  );
}
