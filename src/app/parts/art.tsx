/**
 * 選択肢の小さな絵（56×42）。いま見えているふんいきの色で描く。ことばの代わりに、見て選べるように。
 */
import type { ComponentChildren } from 'preact';
import { luminance, onColor } from '../../contracts/design.ts';
import type { FontId, ThemeTokens } from '../../contracts/design.ts';
import { fontStack, nearestWeight } from '../../poster/index.ts';

type P = ThemeTokens['palette'];

/** マーカーの色（紙と同じ色なら、見えるように うすい灰色で描く） */
function markOf(p: P): string {
  const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
  if (!same(p.mark, p.paper)) return p.mark;
  if (!same(p.soft, p.paper)) return p.soft;
  return luminance(p.paper) < 0.2 ? '#3a4560' : '#e6e1d8';
}

function Frame({ p, children, bg }: { p: P; children: ComponentChildren; bg?: string }) {
  return (
    <svg width="56" height="42" viewBox="0 0 56 42" aria-hidden="true" style={{ display: 'block' }}>
      <rect width="56" height="42" fill={bg ?? p.paper} />
      {children}
    </svg>
  );
}

const lines = (p: P, x: number, y: number, w: number, n = 2, gap = 5, op = 0.35) =>
  Array.from({ length: n }, (_, i) => <rect x={x} y={y + i * gap} width={i === n - 1 ? w * 0.65 : w} height="2" rx="1" fill={p.ink} opacity={op} />);

// ───── 文字 ─────

export function FontArt({ font, sample, weight = 700, p }: { font: FontId; sample: string; weight?: number; p: P }) {
  return (
    <span
      style={{
        display: 'grid',
        placeItems: 'center',
        width: '100%',
        height: '100%',
        background: p.paper,
        color: p.ink,
        fontFamily: fontStack(font),
        fontWeight: nearestWeight(font, weight),
        fontSize: '17px',
        lineHeight: 1,
        letterSpacing: '0',
        whiteSpace: 'nowrap',
        overflow: 'hidden',
      }}
    >
      {sample}
    </span>
  );
}

// ───── 題目 ─────

export function TitleBandArt({ band, p }: { band: ThemeTokens['titleBand']; p: P }) {
  const ink = band === 'filled' ? onColor(p.accent, p.paper, p.ink) : p.ink;
  return (
    <Frame p={p}>
      {band === 'filled' && <rect x="5" y="9" width="46" height="24" rx="3" fill={p.accent} />}
      {band === 'boxed' && <rect x="5.75" y="9.75" width="44.5" height="22.5" rx="3" fill="none" stroke={p.accent} stroke-width="1.5" />}
      <rect x="10" y="15" width="30" height="5" rx="1.5" fill={ink} />
      <rect x="10" y="24" width="20" height="3" rx="1.5" fill={ink} opacity="0.55" />
    </Frame>
  );
}

export function AlignArt({ align, p }: { align: ThemeTokens['titleAlign']; p: P }) {
  const c = align === 'center';
  return (
    <Frame p={p}>
      <rect x={c ? 13 : 7} y="12" width="30" height="5" rx="1.5" fill={p.ink} />
      <rect x={c ? 18 : 7} y="21" width="20" height="3" rx="1.5" fill={p.ink} opacity="0.55" />
      <rect x={c ? 21 : 7} y="28" width="14" height="3" rx="1.5" fill={p.ink} opacity="0.35" />
    </Frame>
  );
}

// ───── 見出し・ラベル ─────

export function HeadingArt({ kind, p }: { kind: ThemeTokens['heading']; p: P }) {
  const textInk = kind === 'band' ? onColor(p.accent, p.paper, p.ink) : p.ink;
  return (
    <Frame p={p}>
      {kind === 'band' && <rect x="5" y="7" width="46" height="13" rx="2" fill={p.accent} />}
      {kind === 'tab' && <rect x="5" y="7" width="4" height="13" rx="1" fill={p.accent} />}
      {kind === 'marker' && <rect x="8" y="13" width="34" height="7" rx="1.5" fill={markOf(p)} />}
      <rect x={kind === 'tab' ? 13 : 9} y="10" width="30" height="6" rx="1.5" fill={textInk} />
      {kind === 'underline' && <rect x="9" y="20" width="38" height="2" rx="1" fill={p.accent} />}
      {kind === 'bar' && <rect x="9" y="4" width="12" height="3" rx="1" fill={p.accent} />}
      {lines(p, 9, 27, 38, 2)}
    </Frame>
  );
}

export function LabelArt({ kind, p }: { kind: ThemeTokens['label']; p: P }) {
  return (
    <Frame p={p}>
      {kind === 'pill' && <rect x="8.75" y="12.75" width="26.5" height="11.5" rx="5.75" fill="none" stroke={p.accent} stroke-width="1.5" />}
      {kind === 'number' && (
        <g>
          <circle cx="15" cy="18.5" r="6" fill={p.accent} />
          <rect x="14" y="15.5" width="2" height="6" rx="1" fill={onColor(p.accent, p.paper, p.ink)} />
        </g>
      )}
      <rect x={kind === 'number' ? 24 : 13} y="16.5" width={kind === 'number' ? 14 : 18} height="4" rx="1.5" fill={kind === 'plain' ? p.accent : p.ink} />
      {lines(p, 9, 30, 38, 1)}
    </Frame>
  );
}

// ───── 語り ─────

export function VoiceArt({ kind, p }: { kind: ThemeTokens['voice']; p: P }) {
  return (
    <Frame p={p}>
      {kind === 'bubble' && <path d="M8 8h40a3 3 0 0 1 3 3v15a3 3 0 0 1-3 3H22l-6 6v-6H8a3 3 0 0 1-3-3V11a3 3 0 0 1 3-3z" fill={p.paper} stroke={p.line} stroke-width="1.3" />}
      {kind === 'marker' && <rect x="8" y="14" width="40" height="6" rx="1" fill={markOf(p)} />}
      {kind === 'marker' && <rect x="8" y="22" width="26" height="6" rx="1" fill={markOf(p)} />}
      {kind === 'tape' && <rect x="5" y="6" width="16" height="7" fill={markOf(p)} opacity="0.95" transform="rotate(-8 13 9.5)" />}
      <text x="9" y="17" font-size="9" fill={p.ink} opacity="0.7" font-family="serif">“</text>
      <rect x="14" y="14" width="32" height="2.5" rx="1.2" fill={p.ink} opacity="0.65" />
      <rect x="14" y="22" width="20" height="2.5" rx="1.2" fill={p.ink} opacity="0.65" />
    </Frame>
  );
}

// ───── ブロックの囲み ─────

export function PanelArt({ kind, p, radius = 6 }: { kind: ThemeTokens['panel']; p: P; radius?: number }) {
  const r = Math.min(10, radius / 3);
  return (
    <Frame p={p}>
      {kind === 'fill' && <rect x="5" y="5" width="46" height="32" rx={r} fill={p.soft === p.paper ? p.mark : p.soft} />}
      {kind === 'box' && <rect x="5.6" y="5.6" width="44.8" height="30.8" rx={r} fill="none" stroke={p.line} stroke-width="1.2" />}
      {kind === 'line' && <rect x="5" y="5" width="46" height="1.6" fill={p.line} />}
      <rect x="10" y="11" width="20" height="4" rx="1.5" fill={p.accent} />
      {lines(p, 10, 20, 36, 3)}
    </Frame>
  );
}

export function RadiusArt({ r, p }: { r: number; p: P }) {
  const rr = Math.min(14, r / 2.6);
  return (
    <Frame p={p}>
      <rect x="8.7" y="7.7" width="38.6" height="26.6" rx={rr} fill={p.soft === p.paper ? p.paper : p.soft} stroke={p.line} stroke-width="1.4" />
    </Frame>
  );
}

export function DensityArt({ d, p }: { d: number; p: P }) {
  const gap = d < 0.97 ? 2 : d > 1.03 ? 6 : 4;
  const h = 7;
  const total = h * 3 + gap * 2;
  const y0 = (42 - total) / 2;
  return (
    <Frame p={p}>
      {[0, 1, 2].map((i) => (
        <rect x="8" y={y0 + i * (h + gap)} width="40" height={h} rx="1.5" fill={p.soft === p.paper ? p.mark : p.soft} stroke={p.line} stroke-width="0.6" />
      ))}
    </Frame>
  );
}

// ───── 図のカード ─────

export function CardFillArt({ fill, p, radius }: { fill: ThemeTokens['card']['fill']; p: P; radius: number }) {
  const bg = fill === 'soft' ? p.soft : fill === 'paper' ? p.paper : 'none';
  return (
    <Frame p={p} bg={fill === 'paper' ? p.soft === p.paper ? '#ece9e3' : p.soft : p.paper}>
      <rect x="9.7" y="7.7" width="36.6" height="26.6" rx={Math.min(10, radius / 2.5)} fill={bg} stroke={p.line} stroke-width={fill === 'none' ? 1 : 1.4} stroke-dasharray={fill === 'none' ? '2.5 2' : undefined} />
      {lines(p, 14, 14, 26, 3)}
    </Frame>
  );
}

export function CardShadowArt({ shadow, p, radius }: { shadow: ThemeTokens['card']['shadow']; p: P; radius: number }) {
  const r = Math.min(10, radius / 2.5);
  return (
    <Frame p={p}>
      {shadow === 'hard' && <rect x="12" y="10" width="36" height="25" rx={r} fill={p.ink} />}
      {shadow === 'soft' && (
        <g opacity="0.35">
          <rect x="11" y="10.5" width="36" height="25" rx={r} fill={p.ink} opacity="0.25" />
          <rect x="10.5" y="9.5" width="36" height="25" rx={r} fill={p.ink} opacity="0.25" />
        </g>
      )}
      <rect x="8.7" y="7.2" width="36" height="25" rx={r} fill={p.paper} stroke={p.line} stroke-width="1.4" />
    </Frame>
  );
}

export function StrokeWeightArt({ w, p }: { w: number; p: P }) {
  return (
    <Frame p={p}>
      <path d="M8 30 L24 14 L48 14" fill="none" stroke={p.line} stroke-width={w} stroke-linecap="round" stroke-linejoin="round" />
    </Frame>
  );
}

export function StrongArt({ w, p, radius }: { w: number; p: P; radius: number }) {
  return (
    <Frame p={p}>
      <rect x={8 + w / 2} y={7 + w / 2} width={40 - w} height={28 - w} rx={Math.min(10, radius / 2.5)} fill="none" stroke={p.accent} stroke-width={w} />
    </Frame>
  );
}

export function StrokeStyleArt({ rough, p, w }: { rough: boolean; p: P; w: number }) {
  return (
    <Frame p={p}>
      {rough ? (
        <path d="M7 28 C 12 25.5, 15 27.5, 20 24 S 28 19, 32 20.5 S 41 15.5, 49 14.5" fill="none" stroke={p.line} stroke-width={w} stroke-linecap="round" />
      ) : (
        <path d="M7 28 L49 14" fill="none" stroke={p.line} stroke-width={w} stroke-linecap="round" />
      )}
      <path d={rough ? 'M44 11.2 L49.6 14.4 L44.6 18.6' : 'M43.6 11.3 L49 14 L44.4 18.7'} fill="none" stroke={p.line} stroke-width={w} stroke-linecap="round" stroke-linejoin="round" />
    </Frame>
  );
}

// ───── 紙 ─────

export function PatternArt({ kind, strength, p }: { kind: ThemeTokens['background']['kind']; strength: number; p: P }) {
  const op = 0.25 + strength * 0.55;
  const id = `pa-${kind}`;
  return (
    <Frame p={p}>
      <defs>
        {kind === 'dots' && (
          <pattern id={id} width="6" height="6" patternUnits="userSpaceOnUse">
            <circle cx="3" cy="3" r="0.9" fill={p.line} />
          </pattern>
        )}
        {kind === 'grid' && (
          <pattern id={id} width="7" height="7" patternUnits="userSpaceOnUse">
            <path d="M7 0H0V7" fill="none" stroke={p.line} stroke-width="0.6" />
          </pattern>
        )}
        {kind === 'stripe' && (
          <pattern id={id} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <path d="M0 0V6" stroke={p.line} stroke-width="1.4" />
          </pattern>
        )}
        {kind === 'washi' && (
          <pattern id={id} width="18" height="12" patternUnits="userSpaceOnUse">
            <path d="M0 4q5 -1.6 10 .4t8 0M2 9.5q4 1 9 -.4" fill="none" stroke={p.line} stroke-width="0.6" />
          </pattern>
        )}
      </defs>
      {kind === 'gradient' && (
        <linearGradient id={id} x1="0" y1="0" x2="0.35" y2="1">
          <stop offset="0" stop-color={p.ground} />
          <stop offset="1" stop-color={p.ground2} />
        </linearGradient>
      )}
      {kind !== 'plain' && <rect width="56" height="42" fill={`url(#${id})`} opacity={kind === 'gradient' ? 1 : op} />}
    </Frame>
  );
}

export function StrengthArt({ strength, kind, p }: { strength: number; kind: ThemeTokens['background']['kind']; p: P }) {
  return <PatternArt kind={kind === 'plain' ? 'dots' : kind} strength={strength} p={p} />;
}

/** 紙の色が暗いか（選択肢の地の色を決めるのに使う） */
export function darkPaper(p: P): boolean {
  return luminance(p.paper) < 0.2;
}

// ───── 12/22 に足した選択肢の絵 ─────

/** 題目の文字の飾り（なし・マーカー・影・ふくろ文字）。「字」の形の代わりに太い棒で描く */
export function TitleStyleArt({ style, p }: { style: ThemeTokens['titleStyle']; p: P }) {
  const light = luminance(p.paper) >= luminance(p.ink) ? p.paper : p.ink;
  const dark = light === p.paper ? p.ink : p.paper;
  const bar = (x: number, y: number, w: number, h: number) => <rect x={x} y={y} width={w} height={h} rx="1.6" />;
  return (
    <Frame p={p}>
      {style === 'marker' && <rect x="7" y="18" width="40" height="7" fill={markOf(p)} />}
      {style === 'shadow' && <g fill={p.accent}>{bar(10, 13, 34, 9)}</g>}
      {style === 'outline' && <g fill={p.accent}>{bar(10, 13, 34, 9)}</g>}
      {style === 'outline' ? (
        <g fill={light} stroke={dark} stroke-width="1.6">
          {bar(8, 11, 34, 9)}
        </g>
      ) : (
        <g fill={p.ink}>{bar(8, 11, 34, 9)}</g>
      )}
      {lines(p, 8, 30, 38, 1)}
    </Frame>
  );
}

/** ブロックの面の影 */
export function PanelShadowArt({ shadow, p, radius }: { shadow: ThemeTokens['panelShadow']; p: P; radius: number }) {
  const r = Math.min(8, radius / 3);
  const bg = p.ground.toLowerCase() !== p.paper.toLowerCase() ? p.ground : p.paper;
  const face = p.ground.toLowerCase() !== p.paper.toLowerCase() ? p.paper : p.soft.toLowerCase() === p.paper.toLowerCase() ? '#f1eee8' : p.soft;
  return (
    <Frame p={p} bg={bg}>
      {shadow === 'hard' && <rect x="11" y="10" width="38" height="26" rx={r} fill={p.ink} />}
      {shadow === 'soft' && <rect x="10" y="9.5" width="38" height="26" rx={r} fill={p.accent} opacity="0.3" />}
      <rect x="7" y="6" width="38" height="26" rx={r} fill={face} stroke={p.line} stroke-width="0.8" stroke-opacity="0.5" />
      {lines(p, 11, 13, 28, 3)}
    </Frame>
  );
}

/** 台紙: 色の地の上に、紙の色のカード 3 枚 */
export function GroundArt({ ground, p }: { ground: string | null; p: P }) {
  const g = ground ?? p.paper;
  const card = ground ? p.paper : p.paper;
  return (
    <Frame p={p} bg={g}>
      {ground ? (
        <g fill={card}>
          <rect x="5" y="6" width="22" height="30" rx="2.5" />
          <rect x="30" y="6" width="21" height="13" rx="2.5" />
          <rect x="30" y="22" width="21" height="14" rx="2.5" />
        </g>
      ) : null}
      {lines(p, 8, 11, 16, 3)}
      {lines(p, 33, 10, 15, 2)}
      {lines(p, 33, 26, 15, 2)}
    </Frame>
  );
}
