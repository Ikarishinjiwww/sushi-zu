/**
 * すしの仲間たち（8 種 + ホストだけのシャリ）。
 * ふだんは、つやのある立体のキャラクターの絵（public/ui/sushi/<kind>.webp、256px・透明つき）を出す。
 * 絵が読めないとき（回線・置き場所のちがい）は、ここに描いてある SVG を代わりに出す（落とさない・空にしない）。
 */
import { useState } from 'preact/hooks';
import type { SushiAvatar } from '../../contracts/room.ts';

const INK = '#2a2f45';
const RICE = '#fffdf7';
const RICE_SHADE = '#efe9dd';
const NORI = '#24302b';
const NORI_HI = '#3a4a42';
const CHEEK = '#f29a94';

/** 名札・つかんでいる印・カーソルの色（文字色つき。どちらもコントラスト 4.5 以上） */
export const SUSHI_COLORS: Record<SushiAvatar, { bg: string; fg: string }> = {
  maguro: { bg: '#ff8fa3', fg: '#2a2f45' },
  ebi: { bg: '#ffb38a', fg: '#2a2f45' },
  tamago: { bg: '#ffd95a', fg: '#2a2f45' },
  ikura: { bg: '#ff9b6b', fg: '#2a2f45' },
  kappa: { bg: '#8fdcb0', fg: '#2a2f45' },
  salmon: { bg: '#ffc4a8', fg: '#2a2f45' },
  ika: { bg: '#8ec9ff', fg: '#2a2f45' },
  anago: { bg: '#d9b48c', fg: '#2a2f45' },
  // 白いシャリ。名札は、白いポスターの上でも形が見えるように、ごくうすい灰
  shari: { bg: '#e2e6ee', fg: '#2a2f45' },
};

type Face = 'smile' | 'open' | 'happy' | 'sparkle' | 'calm' | 'wink' | 'oh' | 'cool';

/** 顔。cx は顔の中心、y は目の高さ。dark = のりの上（白い線で描く） */
function FaceMarks({ kind, cx = 32, y = 44, dark = false }: { kind: Face; cx?: number; y?: number; dark?: boolean }) {
  const c = dark ? RICE : INK;
  const lx = cx - 7;
  const rx = cx + 7;
  const my = y + 4.2;
  const eye = (x: number) => <ellipse cx={x} cy={y} rx="2.1" ry="2.5" fill={c} />;
  const arcEye = (x: number) => <path d={`M${x - 2.6} ${y + 1} q2.6 -3.4 5.2 0`} stroke={c} stroke-width="2" fill="none" stroke-linecap="round" />;
  let eyes;
  let mouth;
  switch (kind) {
    case 'open':
      eyes = [eye(lx), eye(rx)];
      mouth = <path d={`M${cx - 3} ${my - 0.6} q3 5 6 0 z`} fill={dark ? RICE : '#9b2f2f'} stroke={c} stroke-width="1.4" stroke-linejoin="round" />;
      break;
    case 'happy':
      eyes = [arcEye(lx), arcEye(rx)];
      mouth = <path d={`M${cx - 2.6} ${my - 0.4} q2.6 2.8 5.2 0`} stroke={c} stroke-width="1.8" fill="none" stroke-linecap="round" />;
      break;
    case 'sparkle':
      eyes = [lx, rx].map((x) => (
        <g>
          <ellipse cx={x} cy={y} rx="2.7" ry="3.1" fill={c} />
          <circle cx={x + 0.9} cy={y - 1.1} r="1" fill={dark ? NORI : RICE} />
        </g>
      ));
      mouth = <path d={`M${cx - 2.2} ${my} q2.2 2.4 4.4 0`} stroke={c} stroke-width="1.8" fill="none" stroke-linecap="round" />;
      break;
    case 'calm':
      eyes = [eye(lx), eye(rx)];
      mouth = <path d={`M${cx - 2} ${my + 0.4} h4`} stroke={c} stroke-width="1.8" stroke-linecap="round" />;
      break;
    case 'wink':
      eyes = [eye(lx), <path d={`M${rx - 2.6} ${y} h5.2`} stroke={c} stroke-width="2" stroke-linecap="round" />];
      mouth = <path d={`M${cx - 2.6} ${my - 0.4} q2.6 2.8 5.2 0`} stroke={c} stroke-width="1.8" fill="none" stroke-linecap="round" />;
      break;
    case 'oh':
      eyes = [eye(lx), eye(rx)];
      mouth = <ellipse cx={cx} cy={my + 0.6} rx="1.7" ry="2" fill="none" stroke={c} stroke-width="1.7" />;
      break;
    case 'cool':
      eyes = [lx, rx].map((x) => (
        <g>
          <path d={`M${x - 2.4} ${y - 0.4} a2.4 2.4 0 0 0 4.8 0 z`} fill={c} />
          <path d={`M${x - 3} ${y - 0.6} h6`} stroke={c} stroke-width="1.8" stroke-linecap="round" />
        </g>
      ));
      mouth = <path d={`M${cx - 2.4} ${my + 0.2} q2.4 1.6 4.8 -0.6`} stroke={c} stroke-width="1.8" fill="none" stroke-linecap="round" />;
      break;
    default:
      eyes = [eye(lx), eye(rx)];
      mouth = <path d={`M${cx - 2.6} ${my - 0.4} q2.6 2.8 5.2 0`} stroke={c} stroke-width="1.8" fill="none" stroke-linecap="round" />;
  }
  return (
    <g>
      {!dark && (
        <>
          <ellipse cx={lx - 4.6} cy={y + 3.6} rx="2.8" ry="1.7" fill={CHEEK} opacity="0.75" />
          <ellipse cx={rx + 4.6} cy={y + 3.6} rx="2.8" ry="1.7" fill={CHEEK} opacity="0.75" />
        </>
      )}
      {dark && (
        <>
          <ellipse cx={lx - 4.4} cy={y + 3.6} rx="2.5" ry="1.5" fill={CHEEK} opacity="0.55" />
          <ellipse cx={rx + 4.4} cy={y + 3.6} rx="2.5" ry="1.5" fill={CHEEK} opacity="0.55" />
        </>
      )}
      {eyes}
      {mouth}
    </g>
  );
}

/** にぎりの しゃり */
function Rice() {
  return (
    <g>
      <path d="M11 44.5c0-9 8.5-13 21-13s21 4 21 13c0 8-7 12-21 12s-21-4-21-12z" fill={RICE} stroke={INK} stroke-width="2.4" stroke-linejoin="round" />
      <path d="M15.5 50.5c3.6 2.6 9 3.6 16.5 3.6s12.9-1 16.5-3.6" stroke={RICE_SHADE} stroke-width="2.6" fill="none" stroke-linecap="round" />
    </g>
  );
}

/** にぎりのネタの形（まんなかが厚く、両はしが下がる） */
const NETA = 'M5.5 37.5c-1-7 10-15.5 26.5-15.5s27.5 6.5 26.5 14.5c-.3 2.6-3.2 3.3-6 2.2-5.6-2.2-12.6-3.2-20.5-3.2s-15.5 1.4-21 3.6c-2.6 1-5.2.4-5.5-1.6z';

function Nigiri({ fill, children, face }: { fill: string; children?: preact.ComponentChildren; face: Face }) {
  return (
    <>
      <Rice />
      <path d={NETA} fill={fill} stroke={INK} stroke-width="2.4" stroke-linejoin="round" />
      {children}
      <FaceMarks kind={face} />
    </>
  );
}

/** つつ（軍艦・巻きもの）の胴 */
function Roll({ top, h }: { top: number; h: number }) {
  const b = top + h;
  return (
    <g>
      <path d={`M12 ${top}v${h}c0 5 9 7.5 20 7.5s20-2.5 20-7.5v-${h}`} fill={NORI} stroke={INK} stroke-width="2.4" stroke-linejoin="round" />
      <path d={`M16 ${top + 4}v${h - 6}`} stroke={NORI_HI} stroke-width="2.4" stroke-linecap="round" />
      <path d={`M15 ${b + 2.6}c4 2 10 3 17 3`} stroke={NORI_HI} stroke-width="1.6" fill="none" stroke-linecap="round" opacity=".8" />
    </g>
  );
}

function Art({ kind }: { kind: SushiAvatar }) {
  switch (kind) {
    case 'maguro':
      return (
        <Nigiri fill="#c8344a" face="smile">
          <path d="M14 30.5c5-3.6 11-5.4 18-5.6M24 34.2c6-3.8 14-5 22-4.2M38 25.2c5 .2 10 1.6 13.5 3.6" stroke="#e47684" stroke-width="1.9" fill="none" stroke-linecap="round" />
          <path d="M11 32c2-3.4 6-6 10.5-7.4" stroke="#fff" stroke-width="2" fill="none" stroke-linecap="round" opacity=".55" />
        </Nigiri>
      );
    case 'salmon':
      return (
        <Nigiri fill="#f58b55" face="wink">
          <path d="M13 34.5c3-5 7-8.6 11.5-10.6M22 35.2c3.4-5.2 8-8.8 13.5-10.6M32 34.6c3.6-4.6 8.4-7.8 14-9M43 35.6c3-3.6 7-6 11-7" stroke="#ffe3cf" stroke-width="2.3" fill="none" stroke-linecap="round" />
        </Nigiri>
      );
    case 'ebi':
      return (
        <>
          <Rice />
          {/* しっぽ */}
          <path d="M50 27.5c2.5-5.5 7-9 11-9.5-.6 3.6-1.4 6.2-3 8.4 2.6 0 4 1 4.6 2.8-4 1.6-8.6 1.6-12.6.8z" fill="#e5482f" stroke={INK} stroke-width="2.2" stroke-linejoin="round" />
          <path d={NETA} fill="#fff0e8" stroke={INK} stroke-width="2.4" stroke-linejoin="round" />
          <path d="M13 33.6c0-4.6 1.6-8.2 4.6-10.4M23 31.8c0-4 1.2-7.4 3.4-9.4M33 31.4c.2-3.8 1.4-7 3.6-9.2M43 32.6c.6-3.4 2.2-6.2 4.6-8.2M51.5 34.4c.8-2.6 2.2-4.8 4.2-6.4" stroke="#ec5a3a" stroke-width="4.2" fill="none" stroke-linecap="round" />
          <FaceMarks kind="open" />
        </>
      );
    case 'tamago':
      return (
        <>
          <Rice />
          <path d="M8 24.5c0-2.5 2-4 4.5-4h39c2.5 0 4.5 1.5 4.5 4v9.5c0 2.2-1.6 3.4-3.8 3.2-6.2-.6-13-1-20.2-1s-14 .4-20.2 1C9.6 37.4 8 36.2 8 34z" fill="#f6c843" stroke={INK} stroke-width="2.4" stroke-linejoin="round" />
          <path d="M12 26.5h40" stroke="#fbe08f" stroke-width="2.2" stroke-linecap="round" />
          <path d="M12 31.5h10M28 31.5h8" stroke="#e7ac25" stroke-width="1.8" stroke-linecap="round" />
          {/* のりの帯（右によせて、たすきのように） */}
          <path d="M40 19.5h9v35.6c-2.8.8-6 1.2-9 1.3z" fill={NORI} stroke={INK} stroke-width="2.2" stroke-linejoin="round" />
          <path d="M42.6 23v10" stroke={NORI_HI} stroke-width="1.8" stroke-linecap="round" />
          <FaceMarks kind="happy" cx={26} />
        </>
      );
    case 'ikura':
      return (
        <>
          <Roll top={30} h={18} />
          {/* つぶつぶ */}
          {[
            [19, 27.4, 4.6],
            [27.5, 25.2, 4.8],
            [36.5, 25, 4.8],
            [45, 27.4, 4.6],
            [23.5, 30.6, 4.4],
            [32, 29.6, 4.8],
            [40.6, 30.6, 4.4],
            [31.8, 21.4, 4.4],
          ].map(([x, y, r]) => (
            <g>
              <circle cx={x} cy={y} r={r} fill="#f07a2a" stroke={INK} stroke-width="1.8" />
              <circle cx={x - r * 0.32} cy={y - r * 0.34} r={r * 0.3} fill="#fff4dc" />
            </g>
          ))}
          <path d="M12 30.5c0 3.6 9 6 20 6s20-2.4 20-6" fill="none" stroke={INK} stroke-width="2.4" stroke-linecap="round" />
          <FaceMarks kind="sparkle" y={44.5} dark />
        </>
      );
    case 'kappa':
      return (
        <>
          <Roll top={31} h={16} />
          <ellipse cx="32" cy="31" rx="20" ry="7.6" fill={NORI} stroke={INK} stroke-width="2.4" />
          <ellipse cx="32" cy="30.8" rx="16.4" ry="5.6" fill={RICE} />
          <path d="M20 30.5c3-1.2 6-1.8 9-2" stroke={RICE_SHADE} stroke-width="1.6" stroke-linecap="round" />
          <ellipse cx="32" cy="30.8" rx="6.6" ry="2.9" fill="#4f9a49" stroke={INK} stroke-width="1.6" />
          <ellipse cx="32" cy="30.6" rx="3.4" ry="1.3" fill="#bfe08f" />
          <FaceMarks kind="calm" y={42.5} dark />
        </>
      );
    case 'ika':
      return (
        <Nigiri fill="#eef4f8" face="oh">
          <path d="M12 32.6 18 26M19 33.6l7.4-8.4M27 33.4l8-8.8M35.5 33.6l7.4-8M44 34.8l6.2-6.6" stroke="#bfcfdc" stroke-width="1.6" stroke-linecap="round" />
          <path d="M14 26.8 20.5 33M22 24.6l8.4 8.6M31 23.8l8 8.8M40.5 24.4l7.6 8.8" stroke="#bfcfdc" stroke-width="1.6" stroke-linecap="round" />
          <path d="M10 30.5c3-4 9-6.8 15-7.6" stroke="#fff" stroke-width="2.2" fill="none" stroke-linecap="round" />
        </Nigiri>
      );
    case 'anago':
      return (
        <Nigiri fill="#94603a" face="cool">
          <path d="M8 34c9-6 33-9 48-3" stroke="#6b3f22" stroke-width="3.2" fill="none" stroke-linecap="round" />
          <path d="M16 27.4l2.6 4.4M26 25.2l2.4 4.6M36 24.8l2.2 4.6M46 26.2l2 4.4" stroke="#5a341b" stroke-width="1.8" stroke-linecap="round" />
          <path d="M13 29.5c6-4 15-6 25-5.6" stroke="#f1c79a" stroke-width="2" fill="none" stroke-linecap="round" opacity=".75" />
        </Nigiri>
      );
    case 'shari':
      // ネタの無い、シャリだけ（ホストだけのアバター）。まんなかがふっくら高い、にぎりの形
      return (
        <>
          <path d="M9 42c0-12 9.5-19 23-19s23 7 23 19c0 9.5-8 13.5-23 13.5S9 51.5 9 42z" fill="#ffffff" stroke={INK} stroke-width="2.4" stroke-linejoin="round" />
          <path d="M14 49.6c4 2.8 10 3.8 18 3.8s14-1 18-3.8" stroke={RICE_SHADE} stroke-width="2.6" fill="none" stroke-linecap="round" />
          {/* 米粒 */}
          <path d="M19 33.5l3-2.4M27.5 29.4l3.6-1.2M37 28.6l3.6 1.2M45 32.6l2.6 2.6M33 34.2l3.4-.6M24.6 36.2l3-1.6M42 37l3 1.4" stroke="#d9d4c8" stroke-width="2.2" fill="none" stroke-linecap="round" />
          <FaceMarks kind="smile" y={43.5} />
        </>
      );
  }
}

export interface SushiProps {
  kind: SushiAvatar;
  /** 大きさ（px）。既定 40 */
  size?: number;
  class?: string;
  /** 読み上げる名前（無ければ飾り） */
  label?: string;
  /** 描いた SVG を出す（絵を読まない。印刷用の小さい所・試験用） */
  flat?: boolean;
}

/** キャラクターの絵の置き場所。public/ui/sushi/ を、アプリの置き場所（BASE_URL）から引く */
export function sushiSrc(kind: SushiAvatar): string {
  return sushiFile(kind);
}
/** 同じ置き場所の絵（仲間のほかに、大将の顔もここにある） */
export function sushiFile(name: string): string {
  let base = '/';
  try {
    base = import.meta.env?.BASE_URL ?? '/';
  } catch {
    /* 試験の中など */
  }
  if (!base.endsWith('/')) base += '/';
  return `${base}ui/sushi/${name}.webp`;
}

/** 読めなかった絵（同じ種類で何度も読みに行かない） */
const broken = new Set<string>();

/** 描いた SVG の、すし 1 つ */
export function SushiSvg({ kind, size = 40, class: cls, label }: SushiProps) {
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
    >
      <Art kind={kind} />
    </svg>
  );
}

/** すしのキャラクター 1 つ（つやのある立体の絵。読めなければ SVG） */
export function Sushi({ kind, size = 40, class: cls, label, flat }: SushiProps) {
  const src = sushiSrc(kind);
  const [failed, setFailed] = useState(() => broken.has(src));
  if (flat || failed || !(kind in SUSHI_COLORS)) return <SushiSvg kind={kind in SUSHI_COLORS ? kind : 'maguro'} size={size} class={cls} label={label} />;
  return (
    <img
      class={cls}
      src={src}
      width={size}
      height={size}
      alt={label ?? ''}
      aria-hidden={label ? undefined : 'true'}
      draggable={false}
      decoding="async"
      onError={() => {
        broken.add(src);
        setFailed(true);
      }}
      style={{ display: 'block', flex: 'none', width: `${size}px`, height: `${size}px`, objectFit: 'contain', userSelect: 'none' }}
    />
  );
}
